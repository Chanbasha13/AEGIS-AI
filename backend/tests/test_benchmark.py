"""Integration tests with the simulator and a local, in-memory provider boundary."""

import asyncio
import json
import sys
from collections import Counter
from importlib.util import module_from_spec, spec_from_file_location
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import aiohttp
import httpx
import pytest

from aegis.config import ROOT, Settings
from aegis.providers import ProviderError

spec = spec_from_file_location("benchmark", ROOT / "scripts" / "benchmark.py")
bench = module_from_spec(spec)
spec.loader.exec_module(bench)


def test_offline_report_stays_reproducible(monkeypatch):
    monkeypatch.setenv("AEGIS_CLOUD", "true")
    settings = Settings(org="offline", environment="benchmark", cloud=False, groq="", hindsight="")
    report = asyncio.run(bench.benchmark(settings))
    expected = (ROOT / "docs" / "benchmark.json").read_text()
    assert json.dumps(report, indent=2) + "\n" == expected


@pytest.fixture
def live(monkeypatch, tmp_path):
    cfg = Settings(org="test", environment="benchmark-" + uuid4().hex, strict=True,
                   cloud=True, groq="private-model-key", hindsight="private-history-key")

    class TestProviders:
        def __init__(self):
            self.counts = Counter()
            self.ranks = []
            self.history = []

        async def retain(self, case):
            assert case["verified"] and case["environment"] == cfg.environment
            self.history.append(case["id"])
            self.counts["retain_calls"] += 1

        async def recall(self, query):
            self.counts["recall_calls"] += 1
            return [
                {"id": key, "text": "private-fact-text", "fact_id": str(uuid4())}
                for key in self.history + ["FUTURE-DOCUMENT"]
            ]

        async def rank(self, observation, choices, evidence):
            self.counts["groq_calls"] += 1
            self.counts["groq_prompt_tokens"] += 20 + len(evidence)
            self.ranks.append((observation, choices, evidence))
            return {"order": [o["id"] for o in choices], "explanation": "private-explanation"}

        def usage(self):
            return dict(self.counts, metadata="private-metadata")

    fake = TestProviders()
    monkeypatch.setattr(bench, "Providers", lambda _: fake)
    monkeypatch.setattr(bench, "RUNTIME", tmp_path)
    sleep = asyncio.sleep

    async def fast_sleep(delay):
        if delay < 1:
            await sleep(delay)

    monkeypatch.setattr(bench.asyncio, "sleep", fast_sleep)
    return cfg, fake


def saved_report(folder):
    files = list(folder.glob("benchmark-cloud-*.json"))
    assert len(files) == 1
    assert files[0].stat().st_mode & 0o077 == 0
    raw = files[0].read_text()
    assert "private-" not in raw
    return json.loads(raw)


def test_one_pair_uses_only_its_fixture_and_reports_usage(live, tmp_path):
    cfg, fake = live
    report = asyncio.run(bench.benchmark(cfg, 1))
    assert report == saved_report(tmp_path)
    assert report["status"] == "complete" and report["planned_pairs"] == 1
    assert report["history_usage"] == {"retain_calls": 1}
    assert fake.history == ["BENCH-DATABASE"]
    first, second = fake.ranks
    assert first[:2] == second[:2] and first[2] == []
    assert not {"attempts", "confirmed_cause", "feedback", "solution"} & first[0].keys()
    assert [e["id"] for e in second[2]] == fake.history
    trial = report["trials"][0]
    assert trial["attribution"] == [{"document_id": "BENCH-DATABASE", "fact_id": second[2][0]["fact_id"]}]
    assert trial["baseline"]["usage"] == {"groq_calls": 1, "groq_prompt_tokens": 20}
    assert trial["enabled"]["usage"] == {"groq_calls": 1, "groq_prompt_tokens": 21, "recall_calls": 1}
    assert trial["usage"] == {"groq_calls": 2, "groq_prompt_tokens": 41, "recall_calls": 1}
    assert report["usage_total"] == dict(fake.counts)
    assert trial["attempts_saved"] == 1 and trial["enabled"]["first_action_effective"]
    assert report["repeated"]["paired_changes"]["new_correct_causes"] == 1
    assert report["all"]["baseline"]["mean_reciprocal_rank"] == 0.5
    for arm in bench.ARMS:
        assert trial[arm]["response_ms"] >= 0
        assert report["all"][arm]["mean_response_ms"] == trial[arm]["response_ms"]
        assert report["all"][arm]["usage"] == trial[arm]["usage"]


def test_full_schedule_keeps_feedback_frozen(live, tmp_path):
    cfg, fake = live
    report = asyncio.run(bench.benchmark(cfg))
    assert report == saved_report(tmp_path)
    assert report["all"]["pairs"] == 30 and report["unseen"]["pairs"] == 12
    assert len(fake.history) == 6 and len(fake.ranks) == 60
    assert all(not evidence for _, _, evidence in fake.ranks[::2])
    for trial in report["trials"]:
        if trial["scenario"] in bench.HELD_OUT:
            assert not trial["attribution"] and not trial["cited_ids"]
    assert report["usage_total"]["recall_calls"] == 30


@pytest.mark.parametrize(("message", "reason"), [
    ("Rate limit reached", "rate_limited"), ("Check the API key", "authentication"),
    ("Access denied", "authorization"), ("Request timed out", "timeout"),
])
def test_provider_failure_excludes_half_pair_and_halts(live, tmp_path, message, reason):
    cfg, fake = live
    original = fake.recall

    async def fail_second(query):
        if fake.counts["recall_calls"]:
            fake.counts["errors"] += 1
            raise ProviderError(message + " private-raw-response")
        return await original(query)

    fake.recall = fail_second
    report = asyncio.run(bench.benchmark(cfg, 3))
    assert report == saved_report(tmp_path)
    assert report["failure"] == reason and report["status"] == "failed"
    assert report["all"]["pairs"] == 1 and report["all"]["excluded"] == 1
    assert len(fake.ranks) == 3
    assert report["trials"][1]["usage"]["errors"] == 1
    assert report["usage_total"]["groq_calls"] == 3


def test_failed_retain_stops_before_ranking(live, tmp_path):
    cfg, fake = live

    async def unconfirmed(case):
        raise ProviderError("private-server-message")

    fake.retain = unconfirmed
    report = asyncio.run(bench.benchmark(cfg, 1))
    assert report == saved_report(tmp_path)
    assert report["status"] == "failed" and not fake.ranks and not report["trials"]


def test_cancellation_preserves_completed_pairs(live, tmp_path):
    cfg, fake = live
    original = fake.recall

    async def stop_on_second(query):
        if fake.counts["recall_calls"]:
            raise asyncio.CancelledError
        return await original(query)

    fake.recall = stop_on_second
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(bench.benchmark(cfg, 3))
    report = saved_report(tmp_path)
    assert report["status"] == "interrupted" and report["all"]["pairs"] == 1
    assert report["usage_total"]["groq_calls"] == 3


@pytest.mark.parametrize("flags", [
    "--cloud", "--confirm-free-quota", "--cloud --promo-verified", "--pairs 1",
    "--cloud --confirm-free-quota --pairs 0",
    "--cloud --confirm-free-quota --pairs 31",
])
def test_gate_rejects_missing_consent_and_invalid_counts(monkeypatch, flags):
    monkeypatch.setenv("AEGIS_CLOUD", "true")
    monkeypatch.setenv("GROQ_API_KEY", "private-model-key")
    monkeypatch.setenv("HINDSIGHT_API_KEY", "private-history-key")
    monkeypatch.setattr(sys, "argv", ["benchmark.py", *flags.split()])
    monkeypatch.setattr(bench, "Providers", lambda _: pytest.fail("Provider constructed before consent"))
    with pytest.raises(SystemExit) as failure:
        bench.main()
    assert failure.value.code == 2


def test_real_sdk_counters_with_local_transports(monkeypatch, tmp_path):
    """Exercise SDK parsing and accounting without contacting either service."""
    cfg = Settings(org="test", environment="benchmark-" + uuid4().hex, strict=True,
                   cloud=True, groq="private-model-key", hindsight="private-history-key")
    memory_replies = [
        {"success": True, "async": False, "items_count": 1, "bank_id": cfg.bank,
         "usage": {"input_tokens": 270, "output_tokens": 31, "total_tokens": 301}},
        {"results": [{"id": "fact-01", "document_id": "BENCH-DATABASE", "text": "private-text",
                      "metadata": {"incident_id": "BENCH-DATABASE"}}]},
    ]

    async def memory(self, method, url, **kwargs):
        data = json.dumps(memory_replies.pop(0)).encode()
        return SimpleNamespace(status=200, reason="OK", headers={"Content-Type": "application/json"},
                               read=AsyncMock(return_value=data))

    async def inference(self, request, **kwargs):
        answer = {"order": ["expand_pool", "drain_batch", "reroute_reads"],
                  "explanation": "private-explanation"}
        return httpx.Response(200, request=request, json={
            "choices": [{"message": {"content": json.dumps(answer)}}],
            "usage": {"prompt_tokens": 130, "completion_tokens": 22, "total_tokens": 152},
        })

    sleep = asyncio.sleep
    monkeypatch.setattr(bench, "RUNTIME", tmp_path)
    monkeypatch.setattr(bench.asyncio, "sleep", lambda delay: sleep(min(delay, 0.01)))
    monkeypatch.setattr(aiohttp.ClientSession, "request", memory)
    monkeypatch.setattr(httpx.AsyncClient, "send", inference)
    report = asyncio.run(bench.benchmark(cfg, 1))
    assert report == saved_report(tmp_path)
    assert report["status"] == "complete" and not memory_replies
    assert report["history_usage"]["hindsight_retain_total_tokens"] == 301
    assert report["usage_total"]["groq_total_tokens"] == 304
    assert report["usage_total"]["groq_calls"] == 2
    assert report["usage_total"]["hindsight_calls"] == 2
    trial = report["trials"][0]
    assert "hindsight_calls" not in trial["baseline"]["usage"]
    assert trial["enabled"]["usage"]["hindsight_recall_calls"] == 1
    assert trial["enabled"]["model_first_action"] == "expand_pool"
    assert trial["enabled"]["first_action"] == "drain_batch"
    assert report["all"]["enabled"]["planner_changed_first_action"] == 1
