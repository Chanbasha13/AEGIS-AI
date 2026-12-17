"""Phase 6 cloud controls, using offline responses exclusively."""
import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from aegis.config import Settings
from aegis.planner import Planner
from aegis.providers import ProviderError, Providers
from aegis.scenarios import SCENARIOS
from aegis.simulation import incident

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import enable_cloud


def test_local_setup_is_atomic_and_private(tmp_path, monkeypatch, capsys):
    path = tmp_path / ".env"
    for name in ["GROQ_API_KEY", "HINDSIGHT_API_KEY", "AEGIS_CLOUD", "AEGIS_REQUIRE_LIVE",
                 "AEGIS_ORG", "AEGIS_ENV"]:
        monkeypatch.delenv(name, raising=False)
    probe = AsyncMock()
    monkeypatch.setattr(Providers, "probe", probe)
    with pytest.raises(SystemExit):
        enable_cloud.main([])
    path.write_text("AEGIS_CLOUD=false\n")
    assert not asyncio.run(enable_cloud.enable(path))
    probe.assert_not_awaited()
    original = "GROQ_API_KEY=groq-private\nHINDSIGHT_API_KEY=hs-private\nAEGIS_CLOUD=false\n"
    path.write_text(original)
    probe.return_value = {"groq": "connected", "hindsight": "Access denied"}
    assert not asyncio.run(enable_cloud.enable(path))
    assert path.read_text() == original
    probe.return_value = {"groq": "connected", "hindsight": "connected"}
    assert asyncio.run(enable_cloud.enable(path))
    assert path.stat().st_mode & 0o077 == 0
    updated = path.read_text()
    assert updated.count("AEGIS_CLOUD=") == 1 and "AEGIS_CLOUD=true" in updated
    assert "AEGIS_REQUIRE_LIVE=true" in updated
    output = capsys.readouterr()
    assert "groq-private" not in output.out + output.err
    assert "hs-private" not in output.out + output.err


def test_server_defaults_to_strict_cloud(monkeypatch):
    monkeypatch.setenv("AEGIS_CLOUD", "true")
    monkeypatch.delenv("AEGIS_REQUIRE_LIVE", raising=False)
    assert Settings.server().strict
    monkeypatch.setenv("AEGIS_CLOUD", "false")
    assert not Settings.server().strict


@pytest.mark.parametrize("failure", ["credentials", "recall", "rank"])
def test_strict_mode_cannot_fall_back(failure):
    fake = AsyncMock()
    fake.recall.return_value = []
    if failure != "credentials":
        getattr(fake, failure).side_effect = ProviderError("Rate limited")
    cfg = Settings(strict=True, cloud=True, groq="test", hindsight="" if failure == "credentials" else "test")
    with pytest.raises(ProviderError):
        asyncio.run(Planner(cfg, fake).analyze(incident("database", 35, "demo"),
                                              SCENARIOS["database"]["options"], [], True))
    if failure == "credentials":
        fake.recall.assert_not_awaited()
    if failure != "rank":
        fake.rank.assert_not_awaited()


def test_remote_failure_persists_action_without_local_reanalysis(tmp_path, monkeypatch):
    import httpx
    from aegis.main import create_app

    fake = AsyncMock()
    cfg = Settings(strict=True, cloud=True, groq="test", hindsight="test")
    fake.recall.side_effect = [[], ProviderError("Rate limited"), []]
    fake.rank.return_value = {"order": ["expand_pool", "drain_batch", "reroute_reads"],
                              "explanation": "Check capacity."}
    monkeypatch.setattr(Providers, "recall", fake.recall)
    monkeypatch.setattr(Providers, "rank", fake.rank)
    app = create_app(cfg, tmp_path / "trial.db")

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost/api/") as api:
            case = (await api.post("incidents", json={"scenario": "database"})).json()
            path = "incidents/" + case["id"]
            trial = {"version": case["version"], "approved": True, "action": "expand_pool"}
            failed = await api.post(path + "/decide", json=trial)
            assert failed.status_code == 503
            stale = (await api.get(path)).json()
            assert stale["attempts"][0]["outcome"] == "failed"
            assert stale["analysis"]["source"] == "Hindsight"
            assert stale["analysis"]["stale"] and stale["analysis"]["mode"] == "degraded"
            blocked = await api.post(path + "/decide", json=trial | {"version": stale["version"],
                                                                    "action": "drain_batch"})
            assert blocked.status_code == 409
            assert "predates" in stale["analysis"]["notices"][0]
            assert fake.rank.await_count == 1
            fresh = (await api.post(path + "/analyze", json={"memory": True})).json()
            assert fresh["analysis"]["recommendations"][-1]["caution"]
            assert not fresh["analysis"]["notices"] and fresh["analysis"]["mode"] == "live"

    asyncio.run(run())
