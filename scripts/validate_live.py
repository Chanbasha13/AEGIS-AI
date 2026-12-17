"""Validate one synthetic recurrence against Hindsight and Groq in two fresh processes.

Each run creates a new isolated bank. Check free-only access and remaining allowances first.
A complete run calls retain, recall and reflect once each and Groq twice.
"""

import argparse
import asyncio
import hashlib
import json
import multiprocessing
import os
import sys
from collections import Counter
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from aegis.config import Settings
from aegis.evaluation import compare
from aegis.memory import now, remember
from aegis.planner import Planner
from aegis.providers import Providers
from aegis.scenarios import scenario_for
from aegis.simulation import decide, incident, verify
from aegis.store import Store

OUTPUT = ROOT / ".runtime" / "live-validation"


class CheckFailed(Exception):
    """Only static messages from the validation checks may enter the report."""


def _configured(settings):
    return settings.cloud and bool(settings.hindsight.strip() and settings.groq.strip())


async def _retain(settings, store, providers):
    case = incident("database", 0, settings.environment)
    # Trial in catalog order. Only the simulator determines success and health.
    for option in scenario_for(case)["options"]:
        decide(case, option["id"], approved=True)
        if case["status"] == "Recovered":
            break
    verify(case, "Automated synthetic validation fixture")
    if not any(a["outcome"] == "failed" for a in case["attempts"]):
        raise CheckFailed("The fixture did not exercise a failed action.")
    saved = await remember(case, store, settings, providers)
    if saved["retention"] != "Retained":
        raise CheckFailed("Hindsight did not acknowledge retention. Check the bank before retrying.")
    return {"incident_id": saved["id"], "acknowledged": True, "verified_at": saved["verified_at"]}


async def _replay(settings, store, providers, expected):
    history = store.verified()
    if (len(history) != 1 or history[0]["id"] != expected or history[0]["retention"] != "Retained"
            or history[0]["environment"] != settings.environment):
        raise CheckFailed("The verified, acknowledged incident did not survive restart.")
    case = incident("database", 101, settings.environment)
    scenario = scenario_for(case)
    pair = await compare(case, scenario, history, Planner(settings, providers))
    baseline, enabled = pair["baseline"], pair["enabled"]
    if (not pair["comparable"] or baseline["engine"] != settings.model
            or enabled["engine"] != settings.model
            or baseline["source"] != "Disabled" or baseline["evidence"]
            or enabled["source"] != "Hindsight"):
        raise CheckFailed("The comparison did not use two live Groq rankings and live Hindsight recall.")
    matches = enabled["evidence"]
    if len(matches) != 1:
        raise CheckFailed("Expected one matching Hindsight fact after restart.")
    match = matches[0]
    if (match["id"] != expected or match["source"] != "Hindsight"
            or not (match["fact_id"] or "").strip() or not match["text"].strip()):
        raise CheckFailed("Hindsight recall lacked an attributable fact for the retained incident.")

    # The cloud fact links to the local verified action log. Never infer outcomes
    # by parsing generated prose or send that prose to the other provider.
    plans = {p["id"]: p for p in enabled["recommendations"]}
    for field, outcome in (("failed", "failed"), ("successful", "success")):
        actions = [a["id"] for a in history[0]["attempts"] if a["outcome"] == outcome]
        if not actions or actions != match[field] or any(expected not in plans[a][field] for a in actions):
            raise CheckFailed("The plan lost a verified outcome or its incident reference.")
    if not all(plans[action]["caution"] for action in match["failed"]):
        raise CheckFailed("The plan failed to warn about a previous failed action.")
    answer = await providers.reflect(
        "Which action failed and what restored the simulated checkout connection pool?", [expected]
    )
    if not answer.strip():
        raise CheckFailed("The scoped Hindsight reflection was empty.")

    # Both arms have already completed before the simulator answer is used here.
    result = {}
    for arm in ("baseline", "enabled"):
        order = pair[arm]["model_order"]
        if sorted(order) != sorted(option["id"] for option in scenario["options"]):
            raise CheckFailed("Groq did not return the expected action identifiers.")
        result[arm] = {
            "latency_ms": pair[arm]["latency_ms"],
            "groq_order": order,
            "groq_effective_action_rank": 1 + order.index(scenario["solution"]),
            "planner_order": [p["id"] for p in pair[arm]["recommendations"]],
            "planner_scores": pair["scores"][arm],
        }
    warnings = []
    if result["baseline"]["groq_effective_action_rank"] <= result["enabled"]["groq_effective_action_rank"]:
        warnings.append("Groq alone did not rank the effective action higher with memory.")
    if pair["scores"]["baseline"]["rank"] <= pair["scores"]["enabled"]["rank"]:
        warnings.append("The final plan did not improve the effective action rank on this replay.")
    return {
        "incident_id": case["id"], "recalled_id": match["id"], "source": match["source"],
        "fact_id_sha256": hashlib.sha256(match["fact_id"].encode()).hexdigest(),
        "verified_failed": match["failed"], "verified_successful": match["successful"],
        "failure_warning": True, "scoped_reflection_received": True,
        "reflection_sha256": hashlib.sha256(answer.encode()).hexdigest(),
        "comparison": result, "warnings": warnings,
    }


def _worker(pipe, directory, bank, expected):
    """Reconstruct credentials from settings in each process. Never serialize them."""
    result = {"pid": os.getpid(), "passed": False}
    try:
        settings = Settings(strict=True, environment="validation-" + directory.name)
        if not _configured(settings) or settings.bank != bank:
            raise CheckFailed("Cloud configuration changed between processes.")
        providers = Providers(settings)
        store = Store(directory / "validation.db", bank)
        try:
            step = (_replay(settings, store, providers, expected) if expected
                    else _retain(settings, store, providers))
            result.update(asyncio.run(step))
        finally:
            store.dispose()
            result["usage"] = {key: value for key, value in providers.usage().items() if type(value) is int}
        required = {"hindsight_recall": 1, "hindsight_reflect": 1, "groq_rank": 2} if expected else {"hindsight_retain": 1}
        if any(result["usage"].get(op + "_calls") != calls or result["usage"].get(op + "_errors")
               for op, calls in required.items()):
            raise CheckFailed("Provider usage counters did not confirm all operations.")
        result["passed"] = True
    except CheckFailed as error:
        result["failure"] = str(error)
    except Exception:
        # SDK exception bodies, logs, generated content and keys must stay private.
        result["failure"] = "Validation interrupted. Check connectivity, permissions and free quota."
    pipe.send(result)
    pipe.close()


def _fresh_process(directory, bank, expected=None):
    ctx = multiprocessing.get_context("spawn")
    reader, writer = ctx.Pipe(duplex=False)
    process = ctx.Process(target=_worker, args=(writer, directory, bank, expected))
    process.start()
    writer.close()
    try:
        if reader.poll(120):
            result = reader.recv()
            process.join(10)
            if process.exitcode == 0:
                return result
    except EOFError:
        pass
    finally:
        reader.close()
        if process.is_alive():
            process.kill()
            process.join()
    return {"passed": False, "failure": "Validation worker stopped or timed out."}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--confirm-free-quota", action="store_true", required=True,
                        help="Confirm both services are free-only and cover all calls and storage without charges.")
    parser.parse_args(argv)
    if not _configured(Settings()):
        parser.error("Requires AEGIS_CLOUD=true, HINDSIGHT_API_KEY and GROQ_API_KEY.")

    directory = OUTPUT / uuid4().hex
    directory.mkdir(mode=0o700, parents=True)
    settings = Settings(strict=True, environment="validation-" + directory.name)
    report = {
        "started_at": now(), "bank": settings.bank, "model": settings.model,
        "free_quota_confirmed_by_operator": True,
        "scenario": "database", "seeds": [0, 101], "passed": False,
    }
    path = directory / "report.json"
    print(f"Isolated validation bank {settings.bank}. Review it after the run.", flush=True)
    print(f"Local evidence {path}", flush=True)
    usage = Counter()
    expected = None
    for stage in ("retain", "replay"):
        result = _fresh_process(directory, settings.bank, expected)
        report[stage] = result
        usage.update(result.get("usage", {}))
        report["usage"] = dict(usage)
        if stage == "replay" and result["passed"]:
            report["passed"] = True
        report["updated_at"] = now()
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)
        if not result["passed"]:
            print(stage, result["failure"], file=sys.stderr)
            return 1
        expected = result["incident_id"]
    print(json.dumps(report["replay"]["comparison"], indent=2))
    for warning in report["replay"]["warnings"]:
        print("Warning.", warning, file=sys.stderr)
    print("Live integration checks passed. One synthetic replay cannot establish a general benefit.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
