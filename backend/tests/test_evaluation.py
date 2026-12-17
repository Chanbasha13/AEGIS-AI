import asyncio
from copy import deepcopy
from unittest.mock import AsyncMock

from aegis.config import Settings
from aegis.evaluation import compare
from aegis.planner import Planner
from aegis.providers import ProviderError

OPTIONS = [
    dict(id=key, cause=cause, label=key, diagnostic=key, indicators=signals)
    for key, cause, signals in [
        ("scale", "peak demand", ["busy"]),
        ("release", "lease leak", ["pool", "leak"]),
        ("revert", "bad deploy", ["version"]),
    ]
]
SCENARIO = {"solution": "release", "options": OPTIONS}
RECORD = dict(id="current", created="2026-10-01T10:00:00Z", service="catalog",
              environment="demo", severity="P1", dependencies=["database"],
              symptoms=["requests stalled"], logs=["pool busy"], metrics={"cpu": 40},
              attempts=[{"id": "scale", "outcome": "failed"}], verified=False)
PAST = dict(RECORD, id="old", created="2026-10-01T08:00:00Z", verified=True,
            verified_at="2026-10-01T09:30:00Z", confirmed_cause="lease leak",
            attempts=[*RECORD["attempts"], {"id": "release", "outcome": "success"}])


def offline():
    return Planner(Settings(cloud=False), None)


def test_genuine_pair_and_projected_attempts():
    original = deepcopy(RECORD)
    result = asyncio.run(compare(RECORD, SCENARIO, [PAST], offline()))
    assert result["comparable"] and original == RECORD
    assert result["scores"] == {
        "baseline": dict(correct=False, rank=2, repeated_failure=True, evidence=0, attempts=2),
        "enabled": dict(correct=True, rank=1, repeated_failure=False, evidence=1, attempts=1),
    }
    assert result["baseline"]["evidence"] == []


def test_no_history_leakage_or_manufactured_gain():
    history = [
        dict(PAST, id="current"),
        dict(PAST, id="open", verified=False),
        dict(PAST, id="later", created="2026-10-01T11:00:00Z"),
        dict(PAST, id="resolved-later", verified_at="2026-10-01T06:30:00-04:00"),
        dict(PAST, id="same-instant", verified_at="2026-10-01T15:30:00+05:30"),
        dict(PAST, id="other", environment="production"),
        dict(PAST, id="unrelated", logs=["disk full"], symptoms=["writes blocked"]),
    ]
    result = asyncio.run(compare(RECORD, SCENARIO, history, offline()))
    assert result["scores"]["baseline"] == result["scores"]["enabled"]
    assert result["scores"]["enabled"]["evidence"] == 0
    assert not result["scores"]["baseline"]["repeated_failure"]


def test_unproven_verification_times_are_excluded_before_both_arms():
    history = [
        {key: value for key, value in PAST.items() if key != "verified_at"},
        dict(PAST, id="unknown", verified_at=None),
        dict(PAST, id="impossible", verified_at="2026-10-01T07:00:00Z"),
    ]
    result = asyncio.run(compare(RECORD, SCENARIO, history, offline()))
    assert result["enabled"]["evidence"] == []
    assert not result["scores"]["baseline"]["repeated_failure"]
    assert result["scores"]["baseline"] == result["scores"]["enabled"]


def test_detection_snapshot_only_and_provider_failure():
    provider = AsyncMock()
    provider.rank.side_effect = [
        {"order": ["scale", "release", "revert"], "explanation": "test"},
        ProviderError("rate limited"),
    ]
    provider.recall.return_value = []
    planner = Planner(Settings(cloud=True, groq="test", hindsight="test"), provider)
    closed = dict(RECORD, observed={"logs": RECORD["logs"]}, logs=["lease leak solved"],
                  feedback="private", confirmed_cause="lease leak", verified=True)
    result = asyncio.run(compare(closed, SCENARIO, [PAST], planner))
    assert not result["comparable"]
    assert provider.recall.await_count == 1
    assert provider.rank.await_count == 2
    first, second = [call.args for call in provider.rank.await_args_list]
    assert first == second
    assert first[0]["logs"] == RECORD["logs"]
    assert {"confirmed_cause", "attempts", "verified", "feedback", "solution"}.isdisjoint(first[0])
    assert first[-1] == []
    assert result["scores"]["enabled"]["repeated_failure"]
