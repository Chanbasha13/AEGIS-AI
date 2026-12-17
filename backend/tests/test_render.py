"""Render policy tests. All credentials are temporary fixtures. No network required."""
import asyncio
import secrets
from unittest.mock import patch

import httpx
import pytest

from aegis import main
from aegis.config import Settings
from aegis.providers import Providers

HOST = "aegis-test.onrender.com"


@pytest.fixture
def hosted(monkeypatch, tmp_path):
    password = secrets.token_urlsafe(32)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("RENDER_EXTERNAL_HOSTNAME", HOST)
    monkeypatch.setenv("AEGIS_DEMO_PASSWORD", password)
    # Deliberately conflicting settings must not turn the demo into a cloud client.
    monkeypatch.setenv("AEGIS_CLOUD", "true")
    monkeypatch.setenv("GROQ_API_KEY", "unused-test-value")
    monkeypatch.setenv("HINDSIGHT_API_KEY", "unused-test-value")
    monkeypatch.setenv("AEGIS_DB", str(tmp_path / "private.db"))
    monkeypatch.setattr(main, "ROOT", tmp_path)
    dist = tmp_path / "frontend" / "dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("console")
    (dist / "app.js").write_text("/* test */")
    return password


@pytest.mark.parametrize("host", ["", "*", "*.onrender.com", "https://app.example", "a.b/path",
                                   "x..y", "test.example:443", "a.b,c.d"])
def test_invalid_host_blocks_startup(hosted, monkeypatch, host):
    monkeypatch.setenv("RENDER_EXTERNAL_HOSTNAME", host)
    with pytest.raises(RuntimeError, match="RENDER_EXTERNAL_HOSTNAME"):
        main.server_app()


def test_render_requires_password_host_and_build(hosted, monkeypatch, tmp_path):
    monkeypatch.delenv("RENDER_EXTERNAL_HOSTNAME")
    with pytest.raises(RuntimeError, match="RENDER_EXTERNAL_HOSTNAME"):
        main.server_app()
    monkeypatch.setenv("RENDER_EXTERNAL_HOSTNAME", HOST)
    monkeypatch.delenv("RENDER")
    monkeypatch.delenv("AEGIS_DEMO_PASSWORD")
    with pytest.raises(RuntimeError, match="AEGIS_DEMO_PASSWORD"):
        main.server_app()
    monkeypatch.setenv("AEGIS_DEMO_PASSWORD", " " * 32)
    with pytest.raises(RuntimeError, match="AEGIS_DEMO_PASSWORD"):
        main.server_app()
    monkeypatch.setenv("AEGIS_DEMO_PASSWORD", hosted)
    monkeypatch.setattr(main, "ROOT", tmp_path / "empty")
    with pytest.raises(RuntimeError, match="Build the frontend"):
        main.server_app()


def test_only_health_is_public_and_bad_hosts_never_challenge(hosted):
    async def exercise():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.server_app()),
                                     base_url="https://" + HOST) as api:
            assert (await api.get("/api/health")).json() == {"status": "ready", "simulation": True}
            assert (await api.head("/api/health")).status_code == 200
            for path in ("/", "/app.js", "/docs", "/redoc", "/openapi.json", "/api/state",
                         "/api/health/", "/api/incidents/INC-00000000/report", "/unknown"):
                response = await api.get(path)
                assert response.status_code == 401
                assert response.headers["www-authenticate"].startswith("Basic ")
                assert "no-store" in response.headers["cache-control"]
            for path in ("/api/check", "/api/health", "/api/reset", "/api/incidents"):
                assert (await api.post(path, json={})).status_code == 401
            for auth in (("other", hosted), ("aegis", "wrong")):
                assert (await api.get("/", auth=auth)).status_code == 401
            assert (await api.get("/", headers={"Authorization": "Basic !!!"})).status_code == 401
            for host in ("bad.example", "other.onrender.com", HOST + ".invalid", "localhost"):
                r = await api.get("/api/health", headers={"Host": host, "X-Forwarded-Host": HOST})
                assert r.status_code == 400 and "www-authenticate" not in r.headers
            api.auth = ("aegis", hosted)
            assert (await api.get("/")).text == "console"
            assert (await api.get("/app.js")).status_code == 200
            assert (await api.get("/openapi.json")).status_code == 200
            for origin in ("null", "http://" + HOST, "https://other.example"):
                r = await api.post("/api/check", headers={"Origin": origin}, json={})
                assert r.status_code == 403
            assert (await api.post("/api/check", content="{}")).status_code == 415

    asyncio.run(exercise())


def test_render_cannot_consume_cloud_even_with_keys(hosted, tmp_path):
    assert hosted not in repr(Settings.server())

    async def exercise():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.server_app()),
                                     base_url="https://" + HOST, auth=("aegis", hosted),
                                     headers={"Origin": "https://" + HOST}) as api:
            async def post(path, **body):
                return (await api.post(path, json=body)).raise_for_status().json()

            assert set((await post("/api/check")).values()) == {"Cloud access disabled."}
            case = await post("/api/incidents", scenario="database", memory=False)
            path = "/api/incidents/" + case["id"]
            case = await post(path + "/decide", approved=True, action="drain_batch", version=case["version"])
            saved = await post(path + "/verify", confirmed=True)
            assert saved["retention"] == "Local only"
            for op in ("retain", "reflect"):
                assert (await api.post(path + "/" + op, json={})).status_code == 409
            replay = await post("/api/incidents", scenario="database", memory=True)
            assert replay["analysis"]["evidence"][0]["source"] == "SQLite"
            pair = await post("/api/incidents/" + replay["id"] + "/compare")
            assert pair["comparison"]["mode"] == "offline"
            result = await api.get("/api/state")
            assert hosted not in result.text and "unused-test-value" not in result.text
            data = result.json()
            assert data["settings"]["shared_demo"]
            assert not any(data["settings"][key] for key in ("cloud", "hindsight", "groq"))
            assert data["runtime"]["usage"] == {}
            # Even a separately constructed provider must respect the hosting boundary.
            assert set((await Providers(Settings(cloud=True)).probe()).values()) == {"Cloud access disabled."}

    with patch("aegis.providers.AsyncGroq") as groq, patch("aegis.providers.Hindsight") as hindsight:
        asyncio.run(exercise())
        groq.assert_not_called()
        hindsight.assert_not_called()
    assert not (tmp_path / "private.db").exists()
    assert (tmp_path / ".runtime" / "render-demo.db").exists()


def test_local_cloud_settings_still_work(hosted, monkeypatch):
    monkeypatch.delenv("RENDER")
    monkeypatch.delenv("RENDER_EXTERNAL_HOSTNAME")
    monkeypatch.delenv("AEGIS_DEMO_PASSWORD")
    monkeypatch.setenv("AEGIS_REQUIRE_LIVE", "true")
    cfg = Settings.server()
    assert cfg.cloud and cfg.strict and cfg.groq and cfg.hindsight
    assert not cfg.demo_password and not cfg.render_host
