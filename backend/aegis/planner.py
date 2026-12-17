"""Rank candidate runbooks using observed signals and verified case outcomes."""

import re
from time import perf_counter
from collections import Counter

from .config import Settings
from .providers import ProviderError, Providers

# Only observations are available at decision time. Keep simulator truth,
# scenario names, previous analyses and engineer notes outside the prompt.
OBSERVED = ("service", "environment", "severity", "logs", "symptoms", "metrics", "dependencies")


def observe(record: dict) -> dict:
    return {key: record[key] for key in OBSERVED}


def plan_mode(plan: dict) -> str:
    """Classify saved plans by their actual inputs, independent of today's server settings."""
    if plan.get("notices") or plan.get("stale"):
        return "degraded"
    source = plan.get("source")
    evidence = plan.get("evidence", [])
    if plan.get("memory"):
        if source not in ("Hindsight", "SQLite") or any(e.get("source") != source for e in evidence):
            return "degraded"
        if source == "Hindsight" and any(not (e.get("fact_id") or "").strip()
                                          or not (e.get("text") or "").strip() for e in evidence):
            return "degraded"
    elif source != "Disabled" or evidence:
        return "degraded"
    if plan.get("engine") == "Signal rules":
        return "mixed" if source == "Hindsight" else "offline"
    order = plan.get("model_order") or []
    if (not plan.get("engine") or not order
            or sorted(order) != sorted(r["id"] for r in plan.get("recommendations", []))):
        return "degraded"
    return "mixed" if source == "SQLite" else "live"


def matches(record: dict, option: dict) -> list[str]:
    symptoms = " ".join(record["symptoms"] + record["logs"]).lower()
    return [signal for signal in option["indicators"] if signal.lower() in symptoms]


def similarity(current: dict, previous: dict) -> tuple[float, list, list]:
    def terms(case):
        return set(re.findall(r"[a-z][a-z_-]{3,}", " ".join(case["symptoms"] + case["logs"]).lower()))

    left, right = terms(current), terms(previous)
    common = sorted(left & right)
    overlap = len(common) / max(1, len(left | right))
    same = current["service"] == previous["service"]
    shared = set(current["dependencies"]) & set(previous["dependencies"])
    score = 0.7 * overlap + 0.2 * same + 0.1 * bool(shared)
    differences = []
    if not same:
        differences.append(f"Service was {previous['service']}")
    for key, value in current["metrics"].items():
        old = previous["metrics"].get(key)
        if old is not None and old != value:
            differences.append(f"{key.replace('_', ' ')} {old} → {value}")
    if left - right:
        differences.append("New signals: " + ", ".join(sorted(left - right)[:4]))
    return round(score, 3), common[:6], differences[:4]


def evidence_for(record: dict, history: list[dict], facts: list[dict] | None,
                 excluded: list[str] | None = None) -> list[dict]:
    """Join only recalled document IDs when using Hindsight. Never pad cloud results."""
    by_id = {item["id"]: item for item in facts or []
             if (item.get("fact_id") or "").strip() and (item.get("text") or "").strip()}
    evidence = []
    for previous in history:
        key = previous["id"]
        if not previous["verified"] or record["environment"] != previous["environment"] or key == record["id"]:
            continue
        if facts is not None and (key not in by_id or previous.get("retention") != "Retained"):
            continue
        score, common, differences = similarity(record, previous)
        if score < 0.5 or not common:
            continue
        # A common timeout alone does not establish comparable workload. Old
        # records without session instrumentation can still support mixed runs.
        now_batch = record["metrics"].get("batch_sessions")
        old_batch = previous["metrics"].get("batch_sessions")
        if now_batch is not None and (now_batch == 0) != (old_batch == 0):
            if excluded is not None:
                before = "unknown" if old_batch is None else str(old_batch)
                excluded.append(f"{key} excluded · batch sessions changed from {before} to {now_batch}.")
            continue
        fact = by_id[key] if facts is not None else None
        evidence.append({
            "id": key, "source": "Hindsight" if fact else "SQLite",
            "fact_id": fact["fact_id"] if fact else None,
            "text": fact["text"] if fact else previous["confirmed_cause"],
            "cause": previous["confirmed_cause"], "similarity": score, "matched": common,
            "differences": differences,
            "failed": [a["id"] for a in previous["attempts"] if a["outcome"] == "failed"],
            "successful": [a["id"] for a in previous["attempts"] if a["outcome"] == "success"],
        })
    return sorted(evidence, key=lambda x: -x["similarity"])[:5]


def query_for(record: dict) -> str:
    return " ".join([record["service"], *record["symptoms"], *record["logs"][-3:]])[:900]


class Planner:
    def __init__(self, settings: Settings, providers: Providers):
        self.settings, self.providers = settings, providers

    async def analyze(self, record: dict, options: list[dict], history: list[dict], memory: bool) -> dict:
        started = perf_counter()
        if self.settings.strict and not (self.settings.cloud and self.settings.groq.strip()
                                         and self.settings.hindsight.strip()):
            raise ProviderError("Live operation requires both keys and cloud access. No local substitution was made.")
        notices, evidence, excluded = [], [], []
        source, engine, explanation = "Disabled", "Signal rules", ""
        if memory:
            facts = None
            source = "SQLite"
            if self.settings.cloud and self.settings.hindsight.strip():
                try:
                    facts = await self.providers.recall(query_for(record))
                    source = "Hindsight"
                except ProviderError as error:
                    if self.settings.strict:
                        raise
                    notices.append(f"Hindsight recall failed. Using local history. {error}")
            evidence = evidence_for(record, history, facts, excluded)
        signals = {o["id"]: matches(record, o) for o in options}
        order = []
        if self.settings.cloud and self.settings.groq.strip():
            try:
                choices = [{k: o[k] for k in ("id", "label", "diagnostic", "cause")} for o in options]
                result = await self.providers.rank(observe(record), choices, evidence)
                order, explanation = result["order"], result["explanation"]
                engine = self.settings.model
            except ProviderError as error:
                if self.settings.strict:
                    raise
                notices.append(f"Groq unavailable. Using signal rules. {error}")

        current = {a["id"] for a in record["attempts"] if a["outcome"] == "failed"}
        ranked = []
        for option in options:
            key = option["id"]
            failed = [e["id"] for e in evidence if key in e["failed"]]
            worked = [e["id"] for e in evidence if key in e["successful"]]
            # A past failure without counterevidence is flagged even if the LLM ranks it first.
            caution = key in current or bool(failed and not worked)
            prior = sum(e["similarity"] * ((key in e["successful"]) - (key in e["failed"])) for e in evidence)
            strength = (1 - order.index(key) / len(order)) if order else len(signals[key]) / max(1, len(option["indicators"]))
            reasons = ["Observed " + ", ".join(signals[key])] if signals[key] else ["Alternative explanation to check"]
            if worked:
                reasons.append("Recovered " + ", ".join(worked))
            if failed:
                reasons.append("Failed in " + ", ".join(failed))
            if key in current:
                reasons.append("Already failed in this incident")
            ranked.append({**{k: option[k] for k in ("id", "label", "cause", "diagnostic")},
                           "reason": ". ".join(reasons) + ".", "caution": caution, "failed": failed,
                           "successful": worked, "score": round(strength + 2 * prior, 3)})
        ranked.sort(key=lambda item: (item["caution"], -item["score"]))
        if order and order[0] != ranked[0]["id"]:
            # The provider explained its own choice. Never attach it to a different plan.
            explanation = "Verified outcomes or a failed attempt changed the model’s first choice. See the action evidence below."
        if self.settings.strict and (not order or (memory and source != "Hindsight")):
            raise ProviderError("Incomplete cloud analysis. No local substitution was made.")
        plan = {"latency_ms": round((perf_counter() - started) * 1000),
                "model_order": order, "memory": memory, "source": source, "engine": engine, "explanation": explanation,
                "evidence": evidence, "excluded": excluded[:5], "recommendations": ranked, "notices": notices,
                "summary": f"{record['service']} · " + " · ".join(record["symptoms"]), "stale": False}
        plan["mode"] = plan_mode(plan)
        return plan


def recurring(records: list[dict]) -> list[dict]:
    counts = Counter((r["service"], r["confirmed_cause"]) for r in records if r["verified"])
    return [{"service": s, "cause": c, "count": n} for (s, c), n in counts.most_common() if n > 1]
