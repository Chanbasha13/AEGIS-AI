"""Paired evaluation at initial detection, with truth available only to scoring."""

from datetime import UTC, datetime

from .planner import Planner, evidence_for, observe, plan_mode


def _instant(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _prior(record: dict, history: list[dict]) -> list[dict]:
    detected = _instant(record["created"])
    # A legacy record can be verified now without proving when its outcome
    # became available. Never infer that time from the start of the incident.
    return [
        case for case in history
        if case["verified"] and case["id"] != record["id"]
        and case["environment"] == record["environment"]
        and case.get("verified_at")
        and _instant(case["created"]) <= _instant(case["verified_at"]) < detected
    ]


def _score(plan: dict, solution: dict, failed: set[str]) -> dict:
    ranked = plan["recommendations"]
    position = 1 + [option["id"] for option in ranked].index(solution["id"])
    return {
        "correct": ranked[0]["cause"] == solution["cause"],
        "rank": position,
        "repeated_failure": ranked[0]["id"] in failed,
        "evidence": len({item["id"] for item in plan["evidence"]}),
        # The sandbox has one effective action. Trying each plan once in order
        # takes this many simulated attempts, with no claim about elapsed time.
        "attempts": position,
    }


def comparison_mode(pair: dict) -> str:
    """Only homogeneous, successful runs belong in offline or live aggregates."""
    baseline, enabled = pair["baseline"], pair["enabled"]
    modes = {plan_mode(baseline), plan_mode(enabled)}
    if ("degraded" in modes or baseline["engine"] != enabled["engine"]
            or baseline["memory"] or not enabled["memory"] or pair.get("stale")):
        return "degraded"
    return modes.pop() if len(modes) == 1 else "mixed"


async def compare(record: dict, scenario: dict, history: list[dict], planner: Planner) -> dict:
    """Replay the original signals with and without verified historical evidence."""
    observation = observe({**record, **record.get("observed", {})})
    case = dict(observation, id=record["id"], attempts=[])
    prior = _prior(record, history)
    options = scenario["options"]
    baseline = await planner.analyze(case, options, [], memory=False)
    enabled = await planner.analyze(case, options, prior, memory=True)

    # Score against the same earlier incidents even when recall missed a case.
    # Check each case so the planner's top-five display limit cannot hide a failure.
    failed = {
        action for past in prior
        for match in evidence_for(case, [past], None)
        for action in match["failed"]
    }
    answer = next(o for o in options if o["id"] == scenario["solution"])
    mode = comparison_mode({"baseline": baseline, "enabled": enabled})
    return {
        "baseline": baseline,
        "enabled": enabled,
        "mode": mode,
        "comparable": mode in ("offline", "live"),
        "scores": {
            "baseline": _score(baseline, answer, failed),
            "enabled": _score(enabled, answer, failed),
        },
    }
