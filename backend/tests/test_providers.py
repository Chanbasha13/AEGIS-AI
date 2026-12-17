"""Exercise real SDK serialization with offline transport stubs, plus an opt-in cloud test."""

import asyncio
import json
import os
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock

import aiohttp
import httpx
import pytest

from aegis.config import Settings
from aegis.providers import ProviderError, Providers


CONFIG = Settings(org="test", environment="sandbox", cloud=True,
                  hindsight="memory-test", groq="inference-test")
CASE = {
    "id": "SYN-001", "service": "synthetic-orders", "created": "2026-01-01T00:00:00Z",
    "verified": True, "environment": "sandbox", "symptoms": ["orders timing out"],
    "severity": "high", "metrics": {"pool_usage": 100}, "logs": ["connection pool full"],
    "confirmed_cause": "A simulated stuck worker exhausted the database connection pool.",
    "attempts": [
        {"id": "scale", "label": "Scale API", "outcome": "failed"},
        {"id": "drain", "label": "Drain stuck worker", "outcome": "success"},
    ],
    "duration": 80, "hypotheses": ["private"], "feedback": "private",
}
OPTIONS = [
    {"id": "scale", "label": "Scale API", "cause": "traffic", "diagnostic": "Check load"},
    {"id": "drain", "label": "Drain stuck worker", "cause": "stuck worker", "diagnostic": "Inspect pool"},
]


@pytest.fixture
def wire(monkeypatch):
    """Block both SDK transports and record only URLs and request bodies."""
    sent = []
    replies = []

    async def memory(self, method, url, **kwargs):
        sent.append((url, json.loads(kwargs.get("data", "{}"))))
        reply = replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(status=200, reason="OK", headers={"Content-Type": "application/json"},
                               read=AsyncMock(return_value=json.dumps(reply).encode()))

    async def inference(self, request, **kwargs):
        sent.append((str(request.url), json.loads(request.content or b"{}")))
        reply = replies.pop(0)
        if isinstance(reply, int):
            return httpx.Response(reply, request=request, json={"error": "private"})
        return httpx.Response(200, request=request, json=reply)

    monkeypatch.setattr(aiohttp.ClientSession, "request", memory)
    monkeypatch.setattr(httpx.AsyncClient, "send", inference)
    monkeypatch.setenv("HINDSIGHT_BASE_URL", "https://other.invalid")
    monkeypatch.setenv("GROQ_BASE_URL", "https://other.invalid")
    return sent, replies


def test_probe_and_cloud_consent(wire):
    sent, replies = wire
    for cfg in [replace(CONFIG, cloud=False), replace(CONFIG, hindsight="", groq="")]:
        assert "connected" not in asyncio.run(Providers(cfg).probe()).values()
        with pytest.raises(ProviderError):
            asyncio.run(Providers(cfg).recall("query"))
    assert not sent
    replies.extend([{"items": [], "total": 0, "limit": 1, "offset": 0},
                    {"data": [{"id": CONFIG.model}]}])
    assert asyncio.run(Providers(CONFIG).probe()) == {"hindsight": "connected", "groq": "connected"}
    assert CONFIG.bank in sent[0][0] and sent[0][0].startswith("https://api.hindsight.ai/")
    assert sent[1][0] == "https://api.groq.com/openai/v1/models"


def test_retain_requires_verified_scope_and_positive_acknowledgement(wire):
    sent, replies = wire
    provider = Providers(CONFIG)
    for invalid in ({"verified": False}, {"attempts": []}, {"environment": "other"}):
        with pytest.raises(ProviderError, match="verified"):
            asyncio.run(provider.retain(CASE | invalid))
    assert not sent
    ack = {"success": True, "async": False, "items_count": 1, "bank_id": CONFIG.bank}
    for invalid in ({"success": False}, {"async": True}, {"items_count": 0}, {"bank_id": "other"}):
        replies.append(ack | invalid)
        with pytest.raises(ProviderError, match="did not confirm"):
            asyncio.run(provider.retain(CASE))
    replies.append(ack)
    asyncio.run(provider.retain(CASE))
    body = sent[-1][1]
    item = body["items"][0]
    assert item["metadata"]["incident_id"] == CASE["id"]
    assert CASE["id"] == item.get("document_id", body.get("document_id"))
    assert "incident:SYN-001" in item["tags"] and "aegis:verified" in item["tags"]
    assert all(term in item["content"] for term in ("failed", "success", CASE["confirmed_cause"]))
    assert "private" not in json.dumps(body)


def test_select_only_scoped_attributable_facts_and_reflect_on_them(wire):
    sent, replies = wire
    provider = Providers(CONFIG)
    fact = {"id": "a", "text": "Pool full", "document_id": CASE["id"],
            "metadata": {"incident_id": CASE["id"]}}
    replies.append({"results": [fact, fact | {"id": "b"}, fact | {"document_id": "wrong"}]})
    assert asyncio.run(provider.recall("orders")) == [{"id": CASE["id"], "fact_id": "a", "text": "Pool full"}]
    assert sent[0][1]["tags_match"] == "all_strict"
    with pytest.raises(ProviderError):
        asyncio.run(provider.reflect("orders", []))
    assert len(sent) == 1
    replies.append({"text": "Check pool", "based_on": {"memories": [fact]}})
    assert asyncio.run(provider.reflect("orders", [CASE["id"]])) == "Check pool"
    assert sent[-1][1]["tags"] == ["incident:SYN-001"]
    assert sent[-1][1]["tags_match"] == "any_strict"
    replies.append({"text": "Wrong source", "based_on": {"memories": [fact]}})
    with pytest.raises(ProviderError, match="grounded"):
        asyncio.run(provider.reflect("orders", ["other"]))


def test_reflection_reports_only_documents_used_and_rejects_conflicts(wire):
    sent, replies = wire
    provider = Providers(CONFIG)
    allowed = ["case-a", "case-b", "case-c"]
    fact = {"id": "one", "text": "Pool full", "document_id": "case-b"}
    replies.append({"text": "Check capacity", "based_on": {"memories": [
        fact, fact | {"id": "two", "text": "Acquisition timeout"},
    ]}})
    result = asyncio.run(provider.reflect_with_sources("orders", allowed))
    assert result == {"text": "Check capacity", "ids": ["case-b"]}
    assert sent[0][1]["tags"] == [f"incident:{key}" for key in allowed]
    replies.append({"text": "Check capacity", "based_on": {"memories": [
        fact, fact | {"id": "three", "metadata": {"incident_id": "case-a"}},
    ]}})
    with pytest.raises(ProviderError, match="grounded"):
        asyncio.run(provider.reflect_with_sources("orders", allowed))


def test_ranking_schema_permutation_and_privacy(wire):
    sent, replies = wire
    provider = Providers(CONFIG)
    result = {"order": ["drain", "scale"], "explanation": "Check pool pressure first."}
    history = [{"id": "SYN-002", "text": "private", "successful": ["drain"]}]
    for order in [["drain", "drain"], ["scale"], ["scale", "unknown"], result["order"]]:
        content = json.dumps(result | {"order": order})
        replies.append({"choices": [{"message": {"content": content}}]})
        if order == result["order"]:
            assert asyncio.run(provider.rank(CASE, OPTIONS, history)) == result
        else:
            with pytest.raises(ProviderError, match="invalid ranking"):
                asyncio.run(provider.rank(CASE, OPTIONS, history))
    url, body = sent[-1]
    assert url == "https://api.groq.com/openai/v1/chat/completions"
    assert body["response_format"]["json_schema"]["strict"] is True
    assert "private" not in json.dumps(body) and CASE["confirmed_cause"] not in json.dumps(body)
    assert "SYN-002" in body["messages"][1]["content"]


def test_safe_rate_and_connection_errors(wire):
    sent, replies = wire
    replies.extend([429, TimeoutError("private")])
    with pytest.raises(ProviderError, match="Rate limit") as info:
        asyncio.run(Providers(CONFIG).rank(CASE, OPTIONS, []))
    assert "private" not in str(info.value)
    with pytest.raises(ProviderError, match="timed out") as info:
        asyncio.run(Providers(CONFIG).recall("synthetic"))
    assert "private" not in str(info.value)
    assert len(sent) == 2


@pytest.mark.skipif(os.getenv("AEGIS_LIVE_TEST") != "true", reason="Live Hindsight calls use credits")
def test_live_hindsight_roundtrip():
    """A stable, isolated synthetic test document survives client restarts."""
    cfg = Settings(environment="sandbox")
    if not cfg.cloud or not cfg.hindsight:
        pytest.skip("Live test requires AEGIS_CLOUD=true and HINDSIGHT_API_KEY")
    cfg = replace(cfg, org=cfg.org + "-live-test")
    asyncio.run(Providers(cfg).retain(CASE))
    query = "What restored synthetic-orders when its database pool was full?"
    facts = asyncio.run(Providers(cfg).recall(query))
    assert any(item["id"] == CASE["id"] and item["text"] for item in facts)
    assert asyncio.run(Providers(cfg).reflect(query, [CASE["id"]]))


def test_full_sdk_workflow_across_restart(wire, tmp_path):
    """Cross module wiring with actual client serializers and offline HTTP replies."""
    from aegis.memory import remember
    from aegis.planner import Planner
    from aegis.scenarios import SCENARIOS
    from aegis.simulation import decide, incident, verify
    from aegis.store import Store

    sent, replies = wire
    original = incident("database", 1, CONFIG.environment)
    decide(original, "expand_pool", True)
    decide(original, "drain_batch", True)
    verify(original, "private note")
    store = Store(tmp_path / "test.db", CONFIG.bank)
    replies.append({"success": True, "async": False, "items_count": 1, "bank_id": CONFIG.bank})
    saved = asyncio.run(remember(original, store, CONFIG, Providers(CONFIG)))
    assert saved["retention"] == "Retained"
    store.dispose()

    store = Store(tmp_path / "test.db", CONFIG.bank)
    fact = {"id": "returned-fact", "document_id": saved["id"], "text": saved["confirmed_cause"],
            "metadata": {"incident_id": saved["id"]}}
    order = ["expand_pool", "drain_batch", "reroute_reads"]
    rank = json.dumps({"order": order, "explanation": "Check the pool limit."})
    replies.extend([{"results": [fact]}, {"choices": [{"message": {"content": rank}}]},
                    {"text": "Inspect batch work.", "based_on": {"memories": [fact]}}])
    providers = Providers(CONFIG)
    agent = Planner(CONFIG, providers)
    current = incident("database", 222, CONFIG.environment)
    plan = asyncio.run(agent.analyze(current, SCENARIOS["database"]["options"], store.verified(), True))
    assert plan["evidence"][0]["fact_id"] == "returned-fact"
    assert plan["recommendations"][0]["id"] == "drain_batch"
    assert plan["recommendations"][-1]["caution"]
    assert plan["engine"] == CONFIG.model and not plan["notices"]
    assert asyncio.run(providers.reflect("What worked?", [saved["id"]])) == "Inspect batch work."
    assert not replies and "private note" not in json.dumps(sent)
    store.dispose()


def test_runtime_provenance_and_accounting(wire):
    _, replies = wire
    client = Providers(CONFIG)
    assert client.status()["mode"] == "Cloud unverified"
    replies.append({"results": []})
    assert asyncio.run(client.recall("pool")) == []
    assert client.status()["mode"] == "Cloud unverified"
    result = json.dumps({"order": ["drain", "scale"], "explanation": "Check pool pressure."})
    replies.append({"choices": [{"message": {"content": result}}],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 45, "total_tokens": 145}})
    asyncio.run(client.rank(CASE, OPTIONS, []))
    assert client.status()["mode"] == "Live cloud mode"
    assert client.usage()["groq_total_tokens"] == 145
    assert client.usage()["hindsight_recall_calls"] == 1
    assert "hindsight_recall_total_tokens" not in client.usage()
    replies.append(429)
    with pytest.raises(ProviderError):
        asyncio.run(client.rank(CASE, OPTIONS, []))
    assert client.status()["mode"] == "Degraded mode"
    assert client.usage()["groq_rank_errors"] == 1
    assert CONFIG.groq not in json.dumps(client.status())
    assert Providers(replace(CONFIG, cloud=False)).status()["mode"] == "Offline fallback mode"


def test_require_agreeing_structured_identifiers(wire):
    _, replies = wire
    fact = {"id": "returned-fact", "text": "Checkout connections", "tags": ["incident:caseA"],
            "metadata": {"incident_id": "caseA"}}
    replies.append({"results": [
        fact | {"id": "conflicting", "document_id": "caseB"},
        fact | {"id": "wrong-tag", "document_id": "caseA", "tags": ["incident:caseB"]},
        fact | {"id": "unattributed", "tags": [], "text": "Mention caseA in prose"},
        fact,
    ]})
    result = asyncio.run(Providers(CONFIG).recall("orders"))
    assert result == [{"id": "caseA", "fact_id": "returned-fact", "text": "Checkout connections"}]


def test_different_returned_model_rejected(wire):
    _, replies = wire
    result = json.dumps({"order": ["scale", "drain"], "explanation": "Investigate."})
    replies.append({"model": "different", "choices": [{"message": {"content": result}}]})
    with pytest.raises(ProviderError, match="different model"):
        asyncio.run(Providers(CONFIG).rank(CASE, OPTIONS, []))


def test_generated_incident_ids_must_belong_to_actual_evidence(wire):
    _, replies = wire
    provider = Providers(CONFIG)
    text = "Recovery succeeded in INC-DEADBEEF."
    ranking = {"order": ["scale", "drain"], "explanation": text}
    reply = {"choices": [{"message": {"content": json.dumps(ranking)}}]}
    replies.extend([reply, reply, {"text": text, "based_on": {"memories": [
        {"document_id": "INC-AABBCCDD", "text": "Pool busy"},
    ]}}])
    with pytest.raises(ProviderError, match="outside its evidence"):
        asyncio.run(provider.rank(CASE, OPTIONS, []))
    assert asyncio.run(provider.rank(CASE, OPTIONS, [{"id": "INC-DEADBEEF"}])) == ranking
    # A permitted candidate is still unsupported if the returned sources omit it.
    with pytest.raises(ProviderError, match="outside its evidence"):
        asyncio.run(provider.reflect("orders", ["INC-DEADBEEF", "INC-AABBCCDD"]))
