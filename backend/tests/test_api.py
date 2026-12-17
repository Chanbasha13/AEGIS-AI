import asyncio

import httpx

from aegis.config import Settings
from aegis.main import create_app
from aegis.scenarios import SCENARIOS
from aegis.simulation import detect, normal


def test_complete_simulation(tmp_path):
    app = create_app(Settings(cloud=False), tmp_path / "test.db")

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost/api/") as api:
            assert not detect(normal(42))
            assert (await api.get("state")).json()["incidents"] == []
            assert (await api.post("incidents", json={"scenario": "external"})).status_code == 404
            assert (await api.post("incidents", json={"scenario": "database", "verified": True})).status_code == 422
            assert (await api.post("reset", json={"confirm": "RESET"}, headers={"Origin": "https://other.invalid"})).status_code == 403
            for key, scenario in SCENARIOS.items():
                case = (await api.post("incidents", json={"scenario": key})).json()
                path = f"incidents/{case['id']}/"
                assert detect(case["metrics"]) and not case["verified"]
                assert "solution" not in case
                assert (await api.get(path + "log")).json()["trace"]
                assert (await api.post(path + "verify", json={"confirmed": True})).status_code == 422
                assert (await api.get(path + "report")).status_code == 422
                assert (await api.post(path + "decide", json={"action": "other", "approved": True,
                                                             "version": case["version"]})).status_code == 422
                wrong = next(o["id"] for o in scenario["options"] if o["id"] != scenario["solution"])
                decision = dict(action=wrong, approved=False, version=case["version"])
                rejected = (await api.post(path + "decide", json=decision)).json()
                assert not rejected["attempts"]
                assert (await api.post(path + "decide", json=decision)).status_code == 409
                decision.update(approved=True, version=rejected["version"])
                failed = (await api.post(path + "decide", json=decision)).json()
                assert failed["attempts"][0]["outcome"] == "failed"
                decision.update(version=failed["version"])
                assert (await api.post(path + "decide", json=decision)).status_code == 422
                decision.update(action=scenario["solution"])
                recovered = (await api.post(path + "decide", json=decision)).json()
                assert recovered["status"] == "Recovered" and not detect(recovered["recovery"])
                assert not recovered["verified"] and recovered["confirmed_cause"] is None
                assert (await api.post(path + "verify", json={"confirmed": 1})).status_code == 422
                saved = (await api.post(path + "verify", json={"confirmed": True, "feedback": "Checked"})).json()
                assert saved["retention"] == "Local only" and saved["verified"]
                assert "Checked" in (await api.get(path + "report")).text
                assert (await api.post(path + "verify", json={"confirmed": True})).status_code == 422
            state = (await api.get("state")).json()
            assert len(state["incidents"]) == 10 and len(state["services"]) == 10
            again = (await api.post("incidents", json={"scenario": "database", "memory": False})).json()
            assert not again["analysis"]["evidence"]
            result = (await api.post(f"incidents/{again['id']}/compare", json={})).json()["comparison"]
            assert result["comparable"]
            assert result["scores"]["baseline"]["repeated_failure"]
            assert result["scores"]["enabled"]["correct"] and result["scores"]["enabled"]["evidence"] == 1
            assert (await api.post("reset", json={"confirm": "typo"})).status_code == 422
            assert (await api.post("reset", json={"confirm": "RESET"})).json()["cleared"] == 11

    asyncio.run(run())


def test_private_scope_and_no_secret_echo(tmp_path):
    db = tmp_path / "shared.db"

    async def run():
        for org, environment in [("a", "lab"), ("a", "demo"), ("b", "lab"), ("a", "lab")]:
            settings = Settings(org=org, environment=environment, cloud=False,
                                groq="private-inference-value", hindsight="private-memory-value")
            app = create_app(settings, db)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost/") as api:
                state = await api.get("/api/state")
                assert "private-" not in state.text
                assert "private-" not in (await api.post("/api/check", json={})).text
                assert (await api.get("/api/state", headers={"host": "example.invalid"})).status_code == 400
                assert (await api.post("/api/reset", content='{"confirm":"RESET"}')).status_code == 415
                if (org, environment) == ("a", "lab"):
                    if not state.json()["incidents"]:
                        record = (await api.post("/api/incidents", json={"scenario": "cpu"})).json()
                        key = record["id"]
                    else:
                        assert state.json()["incidents"][0]["id"] == key
                else:
                    assert not state.json()["incidents"]
                    assert (await api.get(f"/api/incidents/{key}")).status_code == 404
                    assert (await api.post("/api/reset", json={"confirm": "RESET"})).json()["cleared"] == 0

    asyncio.run(run())


def test_changed_workload_can_reverse_effective_action(tmp_path):
    """The same overloaded service can have a different cause on a later run."""
    app = create_app(Settings(cloud=False), tmp_path / "alternate.db")

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost/api/") as api:
            assert (await api.post("incidents", json={"scenario": "cpu", "workload": "requests-only"})).status_code == 422
            prior = (await api.post("incidents", json={"scenario": "database"})).json()
            path = f"incidents/{prior['id']}/"
            for action in ("expand_pool", "drain_batch"):
                trial = dict(action=action, approved=True, version=prior["version"])
                prior = (await api.post(path + "decide", json=trial)).json()
            await api.post(path + "verify", json={"confirmed": True})
            await asyncio.sleep(.01)
            case = (await api.post("incidents", json={"scenario": "database", "workload": "requests-only"})).json()
            assert case["metrics"]["batch_sessions"] == 0
            assert case["analysis"]["evidence"] == []
            assert prior["id"] in case["analysis"]["excluded"][0]
            assert case["analysis"]["recommendations"][0]["id"] == "expand_pool"
            path = f"incidents/{case['id']}/"
            result = (await api.post(path + "compare", json={})).json()
            assert result["comparison"]["scores"]["enabled"]["correct"]
            decision = dict(action="expand_pool", approved=True, version=result["version"])
            assert (await api.post(path + "decide", json=decision)).json()["status"] == "Recovered"

    asyncio.run(run())
