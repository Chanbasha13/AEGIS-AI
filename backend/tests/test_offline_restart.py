"""Exercise the actual offline API twice with different Python interpreters."""

import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path


async def exercise_api(stage):
    import httpx
    from aegis.main import app

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                 base_url="http://localhost/api/") as api:
        async def post(path, **body):
            return (await api.post(path, json=body)).raise_for_status().json()

        state = (await api.get("state")).raise_for_status().json()
        assert state["runtime"]["mode"] == "Offline fallback mode"
        assert state["runtime"]["usage"] == {}
        if stage == "seed":
            assert not state["incidents"]
            case = await post("incidents", scenario="database")
            path = "incidents/" + case["id"]
            for action in ("expand_pool", "drain_batch"):
                case = await post(path + "/decide", approved=True, action=action, version=case["version"])
            saved = await post(path + "/verify", confirmed=True, feedback="Checked simulated probes")
            assert saved["verified"] and saved["retention"] == "Local only"
            return saved["id"]

        previous, = state["incidents"]
        assert previous["verified"] and previous["analysis_mode"] == "offline"
        assert previous["feedback"] == "Checked simulated probes"
        assert [a["outcome"] for a in previous["attempts"]] == ["failed", "success"]
        new = await post("incidents", scenario="database")
        assert new["id"] != previous["id"]
        plan = new["analysis"]
        assert plan["mode"] == "offline" and plan["source"] == "SQLite"
        evidence, = plan["evidence"]
        assert evidence["fact_id"] is None and evidence["source"] == "SQLite"
        assert evidence["failed"] == ["expand_pool"] and evidence["successful"] == ["drain_batch"]
        assert plan["recommendations"][0]["id"] == "drain_batch"
        pair = (await post("incidents/" + new["id"] + "/compare"))["comparison"]
        assert pair["comparable"] and pair["mode"] == "offline"
        assert not pair["baseline"]["evidence"]
        assert pair["enabled"]["evidence"] == [evidence]
        assert (await api.get("state")).json()["runtime"]["usage"] == {}
        return evidence["id"]


def test_verified_recovery_survives_fresh_process(tmp_path):
    env = {
        "PYTHONPATH": str(Path(__file__).resolve().parents[1]),
        "PYTHON_DOTENV_DISABLED": "1",
        "AEGIS_DB": str(tmp_path / "audit.db"),
        "AEGIS_ENV": "simulation",
        "AEGIS_ORG": "restart-test",
        "AEGIS_CLOUD": "false",
        "AEGIS_LIVE_TEST": "false",
        "GROQ_API_KEY": "",
        "HINDSIGHT_API_KEY": "",
    }

    def launch(stage):
        result = subprocess.run([sys.executable, str(Path(__file__).resolve()), stage],
                                env=env, cwd=tmp_path, capture_output=True, timeout=30, text=True)
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)

    saved = launch("seed")
    recalled = launch("replay")
    assert saved["pid"] != recalled["pid"]
    assert saved["incident"] == recalled["incident"]


if __name__ == "__main__":
    print(json.dumps({"pid": os.getpid(), "incident": asyncio.run(exercise_api(sys.argv[1]))}))
