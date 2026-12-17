import asyncio
from unittest.mock import AsyncMock

from aegis.config import Settings
from aegis.planner import Planner, recurring
from aegis.providers import ProviderError

CASE = dict(id="INC-1", service="orders", environment="simulation", severity="P1",
            logs=["pool busy timeout"], metrics={"cpu": 80}, dependencies=["db"],
            attempts=[], symptoms=["queries stalled"], verified=False)
PAST = dict(CASE, id="INC-0", verified=True, retention="Retained", confirmed_cause="pool leak",
            attempts=[{"id": "reset", "outcome": "failed"}, {"id": "fix", "outcome": "success"}])
OPTIONS = [dict(id=key, cause=key, indicators=signals, diagnostic=key, label=key)
           for key, signals in [("reset", ["timeout"]), ("fix", ["busy", "leak"])]]


def run(agent, memory):
    return asyncio.run(agent.analyze(CASE, OPTIONS, [PAST, CASE, dict(PAST, id="X", environment="private"),
                                                   dict(PAST, verified=False, id="Y")], memory))


def test_learning_without_inference():
    agent = Planner(Settings(cloud=False), None)
    assert run(agent, False)["recommendations"][0]["id"] == "reset"
    out = run(agent, True)
    assert [item["id"] for item in out["evidence"]] == ["INC-0"]
    assert out["source"] == "SQLite"
    assert out["recommendations"][0]["id"] == "fix"
    assert out["recommendations"][1]["caution"]
    assert recurring([PAST, CASE, dict(PAST, id="2")])[0]["count"] == 2


def test_remote_misses_stay_empty_and_baseline_skips_recall():
    remote = AsyncMock()
    remote.recall.return_value = []
    remote.rank.return_value = {"order": ["reset", "fix"], "explanation": "check"}
    agent = Planner(Settings(cloud=True, groq="test", hindsight="test"), remote)
    assert run(agent, False)["source"] == "Disabled"
    remote.recall.assert_not_awaited()
    assert remote.rank.call_args.args[-1] == []
    assert run(agent, True)["evidence"] == []
    remote.recall.return_value = [dict(id="INC-0", fact_id="fact", text="pool leak"), dict(id="unknown")]
    out = run(agent, True)
    assert out["source"] == "Hindsight"
    assert "changed" in out["explanation"]
    assert out["evidence"][0]["fact_id"] == "fact"
    assert out["recommendations"][0]["id"] == "fix"


def test_unavailable_services_explicit_fallback():
    remote = AsyncMock()
    remote.recall.side_effect = ProviderError("rate limited")
    remote.rank.side_effect = ProviderError("timeout")
    out = run(Planner(Settings(cloud=True, groq="test", hindsight="test"), remote), True)
    assert out["source"] == "SQLite" and len(out["notices"]) == 2
    assert out["engine"] == "Signal rules"
