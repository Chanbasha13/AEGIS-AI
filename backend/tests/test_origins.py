"""Check source attribution across restarts, mixed providers and interrupted saves."""
import asyncio
from unittest.mock import AsyncMock

import httpx
import pytest

from aegis.config import Settings
from aegis.main import create_app
from aegis.planner import evidence_for, plan_mode
from aegis.providers import ProviderError, Providers
from aegis.simulation import incident, decide, verify, telemetry

RANK = {"order": ["expand_pool", "drain_batch", "reroute_reads"], "explanation": "Check limits."}


def client(settings, folder):
    app = create_app(settings, folder / "cases.db")
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost/api/")


def test_provenance_survives_switch_to_cloud_and_interrupted_replay(tmp_path, monkeypatch):
    rank = AsyncMock(return_value=RANK)
    recall = AsyncMock(return_value=[])
    monkeypatch.setattr(Providers, "rank", rank)
    monkeypatch.setattr(Providers, "recall", recall)

    async def run():
        async with client(Settings(cloud=False), tmp_path) as api:
            case = (await api.post("incidents", json={"scenario": "database"})).json()
            path = "incidents/" + case["id"]
            result = (await api.post(path + "/compare", json={})).json()
            assert result["comparison"]["mode"] == "offline"
        async with client(Settings(cloud=True, strict=True, hindsight="h", groq="g"), tmp_path) as api:
            item = (await api.get("state")).json()["incidents"][0]
            assert item["analysis_mode"] == item["comparison_mode"] == "offline"
            assert item["metrics"] == case["metrics"] and item["scores"]
            recall.side_effect = ProviderError("Unavailable")
            assert (await api.post(path + "/compare", json={})).status_code == 503
            item = (await api.get("state")).json()["incidents"][0]
            assert item["comparison_mode"] == "degraded" and item["scores"] is None
            assert (await api.get(path)).json()["comparison"]["stale"]
            recall.side_effect = None
            fresh = (await api.post(path + "/compare", json={})).json()["comparison"]
            assert fresh["mode"] == "live" and fresh["comparable"]
            assert fresh["enabled"]["evidence"] == []
            assert (await api.get(path)).json()["analysis"]["source"] == "SQLite"

    asyncio.run(run())


@pytest.mark.parametrize("memory,model", [("h", ""), ("", "g")])
def test_partial_providers_do_not_contribute_live_scores(tmp_path, monkeypatch, memory, model):
    monkeypatch.setattr(Providers, "rank", AsyncMock(return_value=RANK))
    monkeypatch.setattr(Providers, "recall", AsyncMock(return_value=[]))

    async def run():
        async with client(Settings(cloud=True, hindsight=memory, groq=model), tmp_path) as api:
            case = (await api.post("incidents", json={"scenario": "database"})).json()
            assert case["analysis"]["mode"] == "mixed"
            pair = (await api.post("incidents/" + case["id"] + "/compare", json={})).json()["comparison"]
            assert not pair["comparable"] and pair["mode"] == "mixed"
            assert (await api.get("state")).json()["incidents"][0]["scores"] is None

    asyncio.run(run())


def test_retry_after_strict_retain_failure(tmp_path, monkeypatch):
    monkeypatch.setattr(Providers, "rank", AsyncMock(return_value=RANK))
    monkeypatch.setattr(Providers, "recall", AsyncMock(return_value=[]))
    retain = AsyncMock(side_effect=[ProviderError("test"), None])
    monkeypatch.setattr(Providers, "retain", retain)

    async def run():
        async with client(Settings(cloud=True, strict=True, hindsight="h", groq="g"), tmp_path) as api:
            case = (await api.post("incidents", json={"scenario": "database"})).json()
            path = "incidents/" + case["id"]
            response = await api.post(path + "/decide", json={"version":case["version"],
                                      "approved":True, "action":"drain_batch"})
            assert response.json()["status"] == "Recovered"
            assert (await api.post(path + "/verify", json={"confirmed":True})).status_code == 503
            item = (await api.get(path)).json()
            assert item["verified"] and item["retention"] == "Unconfirmed"
            assert (await api.post(path + "/retain", json={})).json()["retention"] == "Retained"
            assert retain.await_count == 2
    asyncio.run(run())


def test_unacknowledged_or_empty_facts_do_not_enter_live_plans():
    old = incident("database", 0, "test")
    decide(old, "drain_batch", True)
    verify(old, "")
    item = incident("database", 101, "test")
    fact = {"id":old["id"], "fact_id":"f", "text":"pool full"}
    assert evidence_for(item, [old], [fact]) == []
    old["retention"] = "Retained"
    assert evidence_for(item, [old], [fact | {"text":" "}]) == []
    assert evidence_for(item, [old], [fact])[0]["source"] == "Hindsight"
    assert plan_mode({"memory": True, "source":"Hindsight", "evidence":[{"source":"SQLite"}]}) == "degraded"


def test_twin_service_snapshot_tracks_recovery_and_deterministic_sampling():
    record = incident("database", 13, "sim")
    sample = telemetry([record], 133)
    assert sample == telemetry([record], 133)
    target = next(s for s in sample["services"] if s["incident"])
    assert target["metrics"] == record["metrics"]
    decide(record, "drain_batch", True)
    assert record["timeline"][-1]["phase"] == "restored"
    assert not any(s["incident"] for s in telemetry([record], 134)["services"])
