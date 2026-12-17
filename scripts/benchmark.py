"""Run paired, synthetic AEGIS replays. Offline unless cloud use is explicitly enabled."""

import argparse
import asyncio
import json
import math
import re
import sys
from copy import deepcopy
from datetime import UTC, datetime
from pathlib import Path
from statistics import mean, median
from tempfile import NamedTemporaryFile, TemporaryDirectory
from time import perf_counter
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from aegis.config import ROOT, Settings
from aegis.evaluation import compare
from aegis.memory import remember
from aegis.planner import Planner
from aegis.providers import ProviderError, Providers
from aegis.scenarios import SCENARIOS, scenario_for
from aegis.simulation import decide, incident, verify
from aegis.store import Store

REPEATED = ("database", "cpu", "memory", "disk", "gateway", "payment")
HELD_OUT = ("network", "crash", "deployment", "hospital")
HISTORY_SEED = 0
TEST_SEEDS = (101, 102, 103)
ARMS = ("baseline", "enabled")
SCHEDULE = tuple((key, seed) for seed in TEST_SEEDS for key in REPEATED + HELD_OUT)
RUNTIME = ROOT / ".runtime"


def usage(providers):
    """Persist numeric SDK counters only, never exception bodies, prompts or credentials."""
    return {
        key: value for key, value in providers.usage().items()
        if re.fullmatch(r"[a-z][a-z0-9_]{0,79}", key)
        and type(value) in (float, int) and math.isfinite(value)
    }


def delta(after, before):
    return {k: round(v - before.get(k, 0), 6) for k, v in after.items() if v != before.get(k)}


class MeasuredPlanner(Planner):
    """Time the actual planning call, excluding the simulator and pacing delays."""

    async def analyze(self, record, options, history, memory):
        before = usage(self.providers)
        start = perf_counter()
        plan = await super().analyze(record, options, history, memory)
        plan["response_ms"] = round((perf_counter() - start) * 1000, 3)
        plan["usage"] = delta(usage(self.providers), before)
        if plan["notices"] or plan["engine"] != self.settings.model:
            raise ProviderError("Configured engine unavailable")
        return plan


def recover(case, options):
    """Run only the in-process simulator and require its health gate to pass."""
    for option in options:
        decide(case, option["id"], approved=True)
        if case["status"] == "Recovered":
            break
    verify(case, "Synthetic benchmark fixture")
    return case


async def prepare(store, providers, settings, keys):
    for key in keys:
        case = incident(key, HISTORY_SEED, settings.environment)
        case["id"] = f"BENCH-{key.upper()}"
        # Use catalog order independent of both rankers and the answer key.
        recover(case, SCENARIOS[key]["options"])
        saved = await remember(case, store, settings, providers)
        if settings.cloud:
            if saved["retention"] != "Retained":
                raise ProviderError("Retention unconfirmed")
            await asyncio.sleep(5)
    # Each test detection must follow verification even with millisecond timestamps.
    await asyncio.sleep(0.01)


def score_trial(pair, case, settings):
    source = "Hindsight" if settings.cloud else "SQLite"
    engine = settings.model if settings.cloud else "Signal rules"
    if (not pair["comparable"] or pair["baseline"]["engine"] != engine
            or pair["enabled"]["engine"] != engine or pair["enabled"]["source"] != source):
        return {"excluded": "Provider degraded or configured engine unavailable"}
    if pair["baseline"]["evidence"] or pair["baseline"]["source"] != "Disabled":
        raise RuntimeError("Unexpected historical evidence in baseline")
    scores = pair["scores"]
    for arm in ARMS:
        order = pair[arm]["recommendations"]
        # Independently run the proposed order to check the projected attempt count.
        replay = recover(deepcopy(case), order)
        observed = len(replay["attempts"])
        if (scores[arm]["attempts"] != observed or scores[arm]["rank"] != observed
                or scores[arm]["correct"] != (order[0]["cause"] == replay["confirmed_cause"])):
            raise RuntimeError(f"Scoring disagrees with simulator for {case['scenario']}")
        scores[arm]["first_action"] = order[0]["id"]
        if settings.cloud:
            # Preserve the provider's ranking separately from the planner's
            # verified-history adjustment. Only catalog action IDs can be emitted.
            model_order = pair[arm]["model_order"]
            if sorted(model_order) != sorted(option["id"] for option in order):
                raise ProviderError("Incomplete model ranking")
            solution = replay["attempts"][-1]["id"]
            scores[arm].update(
                response_ms=pair[arm]["response_ms"], usage=pair[arm]["usage"],
                first_action_effective=observed == 1, reciprocal_rank=round(1 / observed, 6),
                model_first_action=model_order[0], model_effective_rank=model_order.index(solution) + 1,
            )
    return {**scores, "cited_ids": [e["id"] for e in pair["enabled"]["evidence"]]}


def summarize(trials):
    included = [trial for trial in trials if "excluded" not in trial]
    result = {"pairs": len(included), "excluded": len(trials) - len(included)}
    if included:
        for arm in ARMS:
            scores = [t[arm] for t in included]
            result[arm] = {
                "top_cause_matches": sum(s["correct"] for s in scores),
                "first_choice_previously_failed": sum(s["repeated_failure"] for s in scores),
                "pairs_with_evidence": sum(s["evidence"] > 0 for s in scores),
                "total_simulated_attempts": sum(s["attempts"] for s in scores),
                "mean_effective_action_rank": round(mean(s["rank"] for s in scores), 3),
            }
            if "response_ms" in scores[0]:
                durations = sorted(s["response_ms"] for s in scores)
                counters = sorted({key for score in scores for key in score["usage"]})
                result[arm].update(
                    first_action_effective=sum(s["first_action_effective"] for s in scores),
                    model_first_action_effective=sum(s["model_effective_rank"] == 1 for s in scores),
                    planner_changed_first_action=sum(s["model_first_action"] != s["first_action"] for s in scores),
                    mean_reciprocal_rank=round(mean(1 / s["rank"] for s in scores), 6),
                    mean_response_ms=round(mean(durations), 3),
                    median_response_ms=round(median(durations), 3),
                    p95_response_ms=durations[math.ceil(0.95 * len(durations)) - 1],
                    usage={key: round(sum(s["usage"].get(key, 0) for s in scores), 6)
                           for key in counters},
                )
        gains = [t["baseline"]["rank"] - t["enabled"]["rank"] for t in included]
        result["rank_changes"] = {
            "improved": sum(g > 0 for g in gains),
            "unchanged": gains.count(0),
            "worse": sum(g < 0 for g in gains),
        }
        if "response_ms" in included[0]["baseline"]:
            result["paired_changes"] = {
                "new_correct_causes": sum(t["enabled"]["correct"] and not t["baseline"]["correct"]
                                          for t in included),
                "lost_correct_causes": sum(t["baseline"]["correct"] and not t["enabled"]["correct"]
                                           for t in included),
                "mean_attempts_saved": round(mean(gains), 3),
                "mean_added_response_ms": round(mean(t["enabled"]["response_ms"]
                                                     - t["baseline"]["response_ms"] for t in included), 3),
            }
    return result


async def load_history(settings, providers, keys):
    with TemporaryDirectory(prefix="aegis-benchmark-") as tmp:
        path = Path(tmp) / "benchmark.db"
        store = Store(path, settings.bank)
        try:
            await prepare(store, providers, settings, keys)
        finally:
            store.dispose()
        # Read verified history through an independent connection after restart.
        reopened = Store(path, settings.bank)
        try:
            history = reopened.verified()
        finally:
            reopened.dispose()
    if {r["scenario"] for r in history} != set(keys) or len(history) != len(keys):
        raise RuntimeError("Verified history did not survive restart")
    return sorted(history, key=lambda r: r["id"])


def update_totals(report):
    trials = report["trials"]
    report["repeated"] = summarize([t for t in trials if t["scenario"] in REPEATED])
    report["unseen"] = summarize([t for t in trials if t["scenario"] in HELD_OUT])
    report["all"] = summarize(trials)


def checkpoint(report, providers, status):
    """Atomically preserve a private partial result after each completed pair."""
    update_totals(report)
    report.update(status=status, usage_total=usage(providers), updated_at=datetime.now(UTC).isoformat())
    RUNTIME.mkdir(mode=0o700, exist_ok=True)
    target = RUNTIME / f"benchmark-cloud-{report['bank']}.json"
    with NamedTemporaryFile(mode="w", dir=RUNTIME, delete=False) as tmp:
        json.dump(report, tmp, indent=2, allow_nan=False)
        tmp.write("\n")
    Path(tmp.name).replace(target)
    return target


def safe_reason(error):
    """Do not include raw exceptions in the report, even for unexpected SDK errors."""
    if isinstance(error, ProviderError):
        for marker, reason in (
            ("rate limit", "rate_limited"), ("api key", "authentication"),
            ("access denied", "authorization"), ("credits", "credits"),
            ("timed out", "timeout"), ("retention", "retention_unconfirmed"),
        ):
            if marker in str(error).lower():
                return reason
        return "provider_error"
    return "benchmark_error"


async def benchmark(settings, pairs=None):
    if set(REPEATED).intersection(HELD_OUT) or set(REPEATED + HELD_OUT) != set(SCENARIOS):
        raise RuntimeError("Review scenario split before benchmarking")
    if pairs is not None and (not settings.cloud or not 1 <= pairs <= len(SCHEDULE)):
        raise ValueError("Invalid cloud benchmark size")
    schedule = SCHEDULE[:pairs]
    keys = tuple(key for key in REPEATED if any(k == key for k, _ in schedule))
    providers = Providers(settings)
    planner = MeasuredPlanner(settings, providers) if settings.cloud else Planner(settings, providers)
    trials = []
    report = {
        "engine": settings.model if settings.cloud else "Signal rules",
        "memory": "Hindsight" if settings.cloud else "SQLite",
        "history_seed": HISTORY_SEED,
        "history_actions": {},
        "test_seeds": sorted({seed for _, seed in schedule}),
        "repeated": {}, "unseen": {}, "all": {}, "trials": trials,
    }
    if settings.cloud:
        if not (settings.strict and settings.groq.strip() and settings.hindsight.strip()
                and re.fullmatch(r"benchmark-[0-9a-f]{32}", settings.environment)):
            raise ValueError("Strict configuration and an isolated benchmark scope are required")
        report.update(bank=settings.bank, planned_pairs=len(schedule), started_at=datetime.now(UTC).isoformat())
        path = checkpoint(report, providers, "preparing")
        print(f"Isolated bank: {settings.bank}. Private report: {path}", file=sys.stderr)

    active = None
    try:
        history = await load_history(settings, providers, keys)
        report["history_actions"] = {r["scenario"]: r["attempts"] for r in history}
        if settings.cloud:
            report["history_usage"] = usage(providers)
            checkpoint(report, providers, "running")
        for key, seed in schedule:
            if settings.cloud and trials:
                await asyncio.sleep(65)
            case = incident(key, seed, settings.environment)
            if any(datetime.fromisoformat(r["verified_at"]) >= datetime.fromisoformat(case["created"])
                   for r in history):
                raise RuntimeError("Clock changed during benchmark")
            active = {"scenario": key, "seed": seed}
            if settings.cloud:
                before = usage(providers)
            pair = await compare(case, scenario_for(case), history, planner)
            result = score_trial(pair, case, settings)
            if settings.cloud:
                if "excluded" in result:
                    raise ProviderError("Provider degraded")
                # Only synthetic document IDs joined to this scope and provider fact IDs.
                evidence = pair["enabled"]["evidence"]
                if any(e["source"] != "Hindsight" or not e["fact_id"]
                       or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", str(e["fact_id"]))
                       or any(key in str(e["fact_id"]) for key in (settings.groq, settings.hindsight))
                       for e in evidence):
                    raise ProviderError("Unattributed recall")
                result["attribution"] = [
                    {"document_id": e["id"], "fact_id": str(e["fact_id"])} for e in evidence
                ]
                result["usage"] = delta(usage(providers), before)
                result["attempts_saved"] = result["baseline"]["rank"] - result["enabled"]["rank"]
            trials.append({**active, **result})
            active = None
            if settings.cloud:
                checkpoint(report, providers, "running")
                print(f"Pair {len(trials)}/{len(schedule)}: {key} seed {seed}", file=sys.stderr)
    except (KeyboardInterrupt, asyncio.CancelledError):
        if settings.cloud:
            checkpoint(report, providers, "interrupted")
        raise
    except Exception as error:
        if not settings.cloud:
            raise
        report["failure"] = safe_reason(error)
        if active:
            trials.append({**active, "excluded": report["failure"], "usage": delta(usage(providers), before)})
        checkpoint(report, providers, "failed")
        return report

    if settings.cloud:
        checkpoint(report, providers, "complete")
    else:
        update_totals(report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--cloud", action="store_true",
                        help="Use Groq and a new Hindsight bank. Requires confirmed free usage.")
    parser.add_argument("--confirm-free-quota", action="store_true",
                        help="Confirm both services are free-only and cover all calls and storage without charges.")
    parser.add_argument("--pairs", type=int, metavar="N",
                        help=f"Run the first N cloud pairs (1 to {len(SCHEDULE)}). Default: all pairs.")
    args = parser.parse_args()
    if args.cloud:
        settings = Settings(environment="benchmark-" + uuid4().hex, strict=True)
        if not (args.confirm_free_quota and settings.cloud
                and settings.groq.strip() and settings.hindsight.strip()):
            parser.error("Cloud run requires --confirm-free-quota, "
                         "AEGIS_CLOUD=true and both API keys.")
        if args.pairs is not None and not 1 <= args.pairs <= len(SCHEDULE):
            parser.error(f"--pairs must be between 1 and {len(SCHEDULE)}")
    else:
        if args.pairs is not None or args.confirm_free_quota:
            parser.error("Cloud options require --cloud")
        settings = Settings(org="offline", environment="benchmark", cloud=False, groq="", hindsight="")
    report = asyncio.run(benchmark(settings, args.pairs))
    print(json.dumps(report, indent=2))
    if report.get("status") == "failed" or report["all"]["excluded"]:
        raise SystemExit("Benchmark stopped. Check the private report before starting another run.")


if __name__ == "__main__":
    main()
