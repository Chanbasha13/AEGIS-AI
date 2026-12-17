"""Offline checks. Both real SDKs terminate at mocked transports in every worker."""

import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import aiohttp
import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from scripts import validate_live

FLAGS = ["--confirm-free-quota"]


@pytest.fixture
def configured(tmp_path, monkeypatch):
    monkeypatch.setenv("AEGIS_CLOUD", "true")
    monkeypatch.setenv("AEGIS_ORG", "offline-tests")
    monkeypatch.setenv("HINDSIGHT_API_KEY", "memory-secret")
    monkeypatch.setenv("GROQ_API_KEY", "groq-secret")
    monkeypatch.setattr(validate_live, "OUTPUT", tmp_path)
    # A spawn target is imported fresh. Install transport stubs in that process.
    monkeypatch.setattr(validate_live, "_worker", _offline_worker)
    return tmp_path


def _offline_worker(pipe, directory, bank, expected):
    mode = os.getenv("TEST_VALIDATION_FAILURE", "")
    rankings = 0

    async def memory(self, method, url, **kwargs):
        assert url.startswith("https://api.hindsight.ai/") and bank in url
        body = json.loads(kwargs["data"])
        if not expected:
            item = body["items"][0]
            assert item["metadata"]["incident_id"].startswith("INC-")
            assert "failed" in item["content"] and "success" in item["content"]
            assert "Automated synthetic validation fixture" not in item["content"]
            response = {"success": mode != "ack", "async": False, "items_count": 1, "bank_id": bank}
        else:
            document = "different" if mode == "unrelated" else expected
            fact = {"document_id": document, "id": "private-fact-id", "text": "private-fact-text",
                    "metadata": {"incident_id": document}}
            if url.endswith("/reflect"):
                assert body["tags"] == ["incident:" + expected] and body["tags_match"] == "any_strict"
                response = {"text": "private-reflection", "based_on": {"memories": [fact]}}
            else:
                assert body["tags_match"] == "all_strict"
                response = {"results": [fact]}
        return SimpleNamespace(status=200, reason="OK", headers={"Content-Type": "application/json"},
                               read=AsyncMock(return_value=json.dumps(response).encode()))

    async def groq(self, request, **kwargs):
        nonlocal rankings
        assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
        if mode == "error":
            return httpx.Response(429, request=request, json={"error": "private-error"})
        payload = json.loads(request.content)
        data = json.loads(payload["messages"][1]["content"])
        if rankings == 0 or mode == "unrelated":
            assert data["history"] == []
        else:
            assert data["history"][0]["id"] == expected
            assert data["history"][0]["failed"] == ["expand_pool"]
            assert data["history"][0]["successful"] == ["drain_batch"]
        order = ["drain_batch", "expand_pool", "reroute_reads"]
        if rankings == 0 and mode == "improved":
            order[0], order[1] = order[1], order[0]
        rankings += 1
        content = json.dumps({"order": order, "explanation": "private-explanation"})
        return httpx.Response(200, request=request, json={"choices": [{"message": {"content": content}}]})

    with (patch.object(aiohttp.ClientSession, "request", memory),
          patch.object(httpx.AsyncClient, "send", groq)):
        validate_live._worker(pipe, directory, bank, expected)


@pytest.mark.parametrize("flags,missing", [
    ([], None), (["--promo-verified"], None), (["--confirm-free"], None),
    (FLAGS, "AEGIS_CLOUD"), (FLAGS, "HINDSIGHT_API_KEY"), (FLAGS, "GROQ_API_KEY"),
])
def test_all_gates_precede_any_operation(configured, monkeypatch, flags, missing):
    if missing:
        monkeypatch.setenv(missing, " ")
    monkeypatch.setattr(validate_live, "_fresh_process", lambda *args: pytest.fail("Unexpected worker"))
    with pytest.raises(SystemExit) as exc:
        validate_live.main(flags)
    assert exc.value.code == 2
    assert not list(configured.iterdir())


@pytest.mark.parametrize("mode,passed", [
    ("tie", True), ("improved", True), ("ack", False), ("unrelated", False), ("error", False)
])
def test_restart_with_stubbed_sdk_transports(configured, monkeypatch, capsys, mode, passed):
    monkeypatch.setenv("TEST_VALIDATION_FAILURE", mode)
    rc = validate_live.main(FLAGS)
    assert rc == (0 if passed else 1)
    path, = configured.glob("*/report.json")
    output = capsys.readouterr()
    text = path.read_text()
    for sensitive in ("memory-secret", "groq-secret", "private-", "offline-tests"):
        assert sensitive not in text + output.out + output.err
    report = json.loads(text)
    assert report["passed"] is passed
    assert report["bank"] != validate_live.Settings().bank
    assert report["bank"] == validate_live.Settings(environment="validation-" + path.parent.name).bank
    assert report["usage"]["hindsight_retain_calls"] == 1
    if mode == "ack":
        assert "replay" not in report and "acknowledge" in report["retain"]["failure"]
        return
    retained, replay = report["retain"], report["replay"]
    assert retained["pid"] != replay["pid"]
    assert retained["passed"] and retained["acknowledged"]
    if not passed:
        assert replay["failure"] and "comparison" not in replay
        return
    assert replay["recalled_id"] == retained["incident_id"] != replay["incident_id"]
    assert replay["verified_failed"] == ["expand_pool"]
    assert replay["verified_successful"] == ["drain_batch"]
    assert replay["scoped_reflection_received"] and replay["failure_warning"]
    assert report["usage"]["hindsight_calls"] == 3
    assert report["usage"]["groq_rank_calls"] == 2
    assert replay["comparison"]["enabled"]["planner_scores"]["rank"] == 1
    assert replay["comparison"]["baseline"]["groq_effective_action_rank"] == (2 if mode == "improved" else 1)
    assert bool(replay["warnings"]) is (mode == "tie")
