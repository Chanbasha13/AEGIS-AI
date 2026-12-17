"""Same-origin API and frontend for the AEGIS simulation console."""
import base64
import os
import secrets
import time
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .config import ROOT, Settings
from .evaluation import compare, comparison_mode
from .memory import event, remember
from .planner import Planner, plan_mode, query_for, recurring
from .providers import ProviderError, Providers
from .scenarios import SCENARIOS, scenario_for
from .simulation import decide, incident, live_log, postmortem, telemetry, verify
from .store import Conflict, Store


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Analysis(Body):
    memory: StrictBool = True


class Trigger(Analysis):
    scenario: str
    workload: Literal["mixed", "requests-only"] = "mixed"


class Decision(Body):
    action: str
    approved: StrictBool
    version: int = Field(gt=0)


class Confirmation(Body):
    confirmed: Literal[True]
    feedback: str = Field(default="", max_length=600)

    @field_validator("confirmed", mode="before")
    @classmethod
    def explicit_approval(cls, value):
        if value is not True:
            raise ValueError("Explicit confirmation required.")
        return value


class Reset(Body):
    confirm: Literal["RESET"]


def create_app(settings: Settings, database: Path) -> FastAPI:
    # Swagger and ReDoc load third-party scripts. Keep those viewers local.
    app = FastAPI(title="AEGIS AI", version="1.0.0", description="Single-operator simulation API",
                  docs_url=None if settings.render_host else "/docs",
                  redoc_url=None if settings.render_host else "/redoc")
    store = Store(database, settings.bank)
    providers = Providers(settings)
    planner = Planner(settings, providers)
    expected = base64.b64encode(("aegis:" + settings.demo_password).encode())

    def authorized(request: Request) -> bool:
        # Only this exact, data-free probe may bypass the password.
        if request.method in {"GET", "HEAD"} and request.scope["path"] == "/api/health":
            return True
        headers = request.headers.getlist("authorization")
        if len(headers) != 1:
            return False
        scheme, _, token = headers[0].partition(" ")
        return scheme.lower() == "basic" and secrets.compare_digest(token.encode(), expected)

    @app.middleware("http")
    async def access_boundary(request: Request, call_next):
        if settings.demo_password and not authorized(request):
            response = JSONResponse({"detail": "Demo authentication required."}, 401, headers={
                "WWW-Authenticate": 'Basic realm="AEGIS AI", charset="UTF-8"',
            })
        elif request.method not in {"GET", "HEAD"}:
            # Render terminates HTTPS upstream. Never take the trusted host from forwarded headers.
            origins = request.headers.getlist("origin")
            host = request.headers.get("host")
            allowed = ({f"https://{settings.render_host}"} if settings.render_host
                       else {f"http://{host}", f"https://{host}"})
            if origins and (len(origins) != 1 or origins[0] not in allowed):
                response = JSONResponse({"detail": "Cross-origin writes disabled."}, 403)
            elif request.headers.get("content-type", "").split(";")[0] != "application/json":
                response = JSONResponse({"detail": "Send JSON only."}, 415)
            else:
                response = await call_next(request)
        else:
            response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        if settings.demo_password:
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["X-Robots-Tag"] = "noindex, nofollow"
        elif request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        return response

    # Registered last so invalid hosts are rejected before any authentication challenge.
    hosts = [settings.render_host] if settings.render_host else ["127.0.0.1", "localhost", "testserver"]
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts, www_redirect=False)

    @app.exception_handler(Conflict)
    async def stale(request, error):
        return JSONResponse({"detail": "Incident changed. Refresh and try again."}, 409)

    @app.exception_handler(ProviderError)
    async def provider_error(request, error):
        return JSONResponse({"detail": str(error)}, 503)

    @app.exception_handler(ValueError)
    async def invalid(request, error):
        return JSONResponse({"detail": str(error)}, 422)

    def provenance(record: dict):
        # A restart can change provider configuration. Preserve the origin of
        # each persisted result independently of this session's status badge.
        if record.get("analysis"):
            plan = record["analysis"]
            plan.setdefault("stale", any("predates your last trial" in n for n in plan["notices"]))
            plan["mode"] = plan_mode(plan)
        if record.get("comparison"):
            pair = record["comparison"]
            for arm in ("baseline", "enabled"):
                pair[arm]["mode"] = plan_mode(pair[arm])
            pair["mode"] = comparison_mode(pair)
            pair["comparable"] = pair["comparable"] and pair["mode"] in ("offline", "live")
        return record

    def fetch(key: str):
        try:
            return provenance(store.get(key))
        except KeyError:
            raise HTTPException(404, "Incident not found.") from None

    async def investigate(record: dict, memory: bool):
        try:
            plan = await planner.analyze(record, SCENARIOS[record["scenario"]]["options"],
                                         store.verified() if memory else [], memory)
        except ProviderError:
            if record.get("analysis"):
                warning = ("Cloud reanalysis failed. This plan predates your last trial. Reanalyze to update it."
                           if record["attempts"] else
                           "Cloud analysis failed. The previous plan is stale. Reanalyze before taking action.")
                record["analysis"].update(stale=True, mode="degraded", notices=[warning])
                event(record, warning)
                store.save(record)
            raise
        record["analysis"] = plan
        record["hypotheses"] = [item["cause"] for item in plan["recommendations"]]
        event(record, f"Investigated with {plan['engine']} · memory {plan['source']} · "
                      f"{len(plan['evidence'])} verified " + ("match." if len(plan["evidence"]) == 1 else "matches."))
        return store.save(record)

    @app.get("/api/health")
    @app.head("/api/health", include_in_schema=False)
    def health():
        return {"status": "ready", "simulation": True}

    def citations(record: dict) -> list[dict]:
        # Lab replays can retrieve remote evidence even for a baseline room.
        live = (record.get("analysis") or {}).get("evidence", [])
        replay = (record.get("comparison") or {}).get("enabled", {}).get("evidence", [])
        found = {}
        for evidence in live + replay:
            key = evidence["id"]
            if key not in found or evidence["source"] == "Hindsight":
                found[key] = evidence
        return list(found.values())

    @app.get("/api/state")
    def state():
        records = store.all()
        tick = int(time.time() // 5)
        fields = ("id", "version", "metrics", "recovery", "created", "severity", "status", "title", "service", "scenario", "verified",
                  "retention", "duration", "confirmed_cause", "attempts", "timeline", "feedback",
                  "verified_at", "dependencies")
        items = []
        for record in records:
            provenance(record)
            item = {k: record.get(k) for k in fields}
            item["evidence"] = citations(record)
            result = record["comparison"]
            item["analysis_mode"] = record["analysis"]["mode"]
            item["stale"] = record["analysis"]["stale"]
            item["comparison_mode"] = result["mode"] if result else None
            item["scores"] = result["scores"] if result and result["comparable"] else None
            items.append(item)
        return {
            "runtime": providers.status(),
            **telemetry(records, tick), "incidents": items, "recurring": recurring(records),
            "scenarios": [{"key": key, **{k: v[k] for k in ("title", "description", "service", "dependencies")}}
                          for key, v in SCENARIOS.items()],
            "settings": {"org": settings.org, "environment": settings.environment, "bank": settings.bank,
                         "shared_demo": bool(settings.render_host),
                         "cloud": settings.cloud, "model": settings.model, "groq": bool(settings.groq.strip()),
                         "hindsight": bool(settings.hindsight.strip())},
        }

    @app.post("/api/check")
    async def check(body: Body):
        return await providers.probe()

    @app.post("/api/incidents", status_code=201)
    async def trigger(body: Trigger):
        if body.scenario not in SCENARIOS:
            raise HTTPException(404, "Scenario not found.")
        record = incident(body.scenario, secrets.randbelow(1_000_000), settings.environment, body.workload)
        return await investigate(record, body.memory)

    @app.get("/api/incidents/{key}")
    def detail(key: str):
        return fetch(key)

    @app.get("/api/incidents/{key}/log")
    def log(key: str):
        return live_log(fetch(key), int(time.time() // 5))

    @app.post("/api/incidents/{key}/analyze")
    async def analyze(key: str, body: Analysis):
        record = fetch(key)
        if record["status"] != "Active":
            raise HTTPException(409, "Use the lab to replay a closed incident.")
        return await investigate(record, body.memory)

    @app.post("/api/incidents/{key}/decide")
    async def decision(key: str, body: Decision):
        record = fetch(key)
        if record["version"] != body.version:
            raise Conflict()
        if record["analysis"]["stale"]:
            raise HTTPException(409, "This plan is stale. Reanalyze the incident before taking action.")
        decide(record, body.action, body.approved)
        if body.approved and record["status"] == "Active":
            # The old plan must be unusable even if the server stops mid-refresh.
            record["analysis"].update(stale=True, mode="degraded",
                                      notices=["This plan predates your last trial. Reanalyze to update it."])
            record = store.save(record)
            return await investigate(record, record["analysis"]["memory"])
        return store.save(record)

    async def save_outcome(record: dict):
        saved = await remember(record, store, settings, providers)
        if settings.strict and saved["retention"] != "Retained":
            raise ProviderError("Verified locally. Hindsight storage is unconfirmed. Retry saving the verified case.")
        return saved

    @app.post("/api/incidents/{key}/verify")
    async def confirm(key: str, body: Confirmation):
        record = fetch(key)
        verify(record, body.feedback)
        return await save_outcome(record)

    @app.post("/api/incidents/{key}/retain")
    async def retry(key: str, body: Body):
        if not (settings.cloud and settings.hindsight.strip()):
            raise HTTPException(409, "Enable Hindsight first.")
        return await save_outcome(fetch(key))

    @app.post("/api/incidents/{key}/reflect")
    async def reflect(key: str, body: Body):
        record = fetch(key)
        ids = [e["id"] for e in citations(record) if e["source"] == "Hindsight"]
        if record["retention"] == "Retained":
            ids.append(record["id"])
        if not ids:
            raise HTTPException(409, "No Hindsight evidence for this incident.")
        query = "What failed and what should an engineer check first in a recurrence? " + query_for(record)
        return await providers.reflect_with_sources(query, ids)

    @app.post("/api/incidents/{key}/compare")
    async def comparison(key: str, body: Body):
        record = fetch(key)
        try:
            record["comparison"] = await compare(record, scenario_for(record), store.verified(), planner)
        except ProviderError:
            if record["comparison"]:
                previous = record["comparison"]
                previous.update(stale=True, mode="degraded", comparable=False)
                warning = "Latest replay failed. These plans are from an earlier comparison."
                for arm in ("baseline", "enabled"):
                    previous[arm].update(stale=True, mode="degraded", notices=[warning])
                event(record, warning)
                store.save(record)
            raise
        event(record, "Replayed detection with and without memory in the learning lab.")
        return store.save(record)

    @app.get("/api/incidents/{key}/report")
    def report(key: str):
        text = postmortem(fetch(key))
        return PlainTextResponse(text, headers={"Content-Disposition": f'attachment; filename="{key}.md"'})

    @app.post("/api/reset")
    def clear(body: Reset):
        return {"cleared": store.clear()}

    dist = ROOT / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="console")
    return app


def server_app() -> FastAPI:
    settings = Settings.server()
    if settings.render_host:
        if not (ROOT / "frontend" / "dist" / "index.html").is_file():
            raise RuntimeError("Build the frontend before starting the Render demo.")
        database = ROOT / ".runtime" / "render-demo.db"
    else:
        database = Path(os.getenv("AEGIS_DB", ROOT / ".runtime" / "aegis.db"))
    return create_app(settings, database)


app = server_app()
