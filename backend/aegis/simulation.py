"""Synthetic telemetry and state transitions. Production access is intentionally absent."""
from datetime import datetime, UTC
from random import Random
from uuid import uuid4

from .memory import event, now
from .scenarios import SCENARIOS, sample, scenario_for


def detect(metrics: dict) -> str | None:
    if metrics["error_rate"] >= 20 or metrics["latency"] >= 2000:
        return "P1"
    if metrics["error_rate"] >= 5 or metrics["latency"] >= 500:
        return "P2"
    if max(metrics["cpu"], metrics["memory"], metrics["disk"]) >= 90:
        return "P3"
    return None


def normal(seed: int) -> dict:
    rng = Random(seed)
    return dict(cpu=rng.randint(18, 40), memory=rng.randint(38, 56),
                network=rng.randint(65, 150), latency=rng.randint(52, 118),
                disk=rng.randint(46, 62), error_rate=round(rng.random() / 3, 2))


def incident(key: str, seed: int, environment: str, workload: str = "mixed") -> dict:
    scenario = SCENARIOS[key]
    data = sample(key, seed, workload)
    severity = detect(data["metrics"])
    if not severity:
        raise ValueError("No abnormal telemetry detected.")
    record = {
        "id": "INC-" + uuid4().hex[:8].upper(), "created": now(), "scenario": key,
        "environment": environment, "workload": workload, "severity": severity, "status": "Active",
        "service": scenario["service"], "dependencies": scenario["dependencies"],
        "title": scenario["title"], "seed": seed, **data, "verified": False,
        "attempts": [], "hypotheses": [], "confirmed_cause": None, "timeline": [],
        "duration": None, "feedback": "", "retention": "Unverified", "comparison": None,
        "analysis": None, "recovery": None,
    }
    event(record, f"{severity} detected from simulated telemetry on {record['service']}.")
    return record


def decide(record: dict, action: str, approved: bool):
    if record["status"] != "Active":
        raise ValueError("This incident is no longer active.")
    scenario = scenario_for(record)
    option = next((o for o in scenario["options"] if o["id"] == action), None)
    if not option:
        raise ValueError("Unknown recovery action.")
    if not approved:
        event(record, f"Rejected · {option['label']}")
        return
    if any(a["id"] == action for a in record["attempts"]):
        raise ValueError("This action already failed. Choose a different recovery.")
    event(record, f"Approved · {option['label']}")
    success = action == scenario["solution"]
    record["attempts"].append({"id": action, "label": option["label"],
                               "outcome": "success" if success else "failed"})
    if success:
        record["recovery"] = normal(record["seed"])
        if "batch_sessions" in record["metrics"]:
            record["recovery"]["batch_sessions"] = 0
        record["status"] = "Recovered"
        elapsed = datetime.now(UTC) - datetime.fromisoformat(record["created"])
        record["duration"] = round(elapsed.total_seconds(), 2)
        event(record, "Health probes normal. Waiting for engineer verification.")
        record["timeline"][-1]["phase"] = "restored"
    else:
        event(record, "Recovery failed. Alert threshold still exceeded.")


def verify(record: dict, feedback: str):
    if record["status"] != "Recovered" or not record["recovery"] or detect(record["recovery"]):
        raise ValueError("A healthy recovery is required before verification.")
    scenario = scenario_for(record)
    success = next(a for a in record["attempts"] if a["outcome"] == "success")
    cause = next(o["cause"] for o in scenario["options"] if o["id"] == success["id"])
    record.update(verified=True, verified_at=now(), feedback=feedback.strip(), status="Verified",
                  confirmed_cause=cause)
    event(record, "Engineer verified the simulated outcome and confirmed the cause.")


def postmortem(record: dict) -> str:
    if not record["verified"]:
        raise ValueError("Verify recovery before generating the postmortem.")
    failed = [a["label"] for a in record["attempts"] if a["outcome"] == "failed"]
    success = next(a["label"] for a in record["attempts"] if a["outcome"] == "success")
    lesson = f"Check for {record['confirmed_cause']} before considering {success}."
    if failed:
        lesson += " Reassess before retrying " + ", ".join(failed) + "."
    lines = [f"# {record['id']} · {record['title']}", "",
             f"Simulation · {record['environment']} · {record['service']} · {record['severity']}",
             record["created"], "", "## Symptoms", *record["symptoms"], "", "## Confirmed cause",
             record["confirmed_cause"], "", "## Recovery", f"Successful — {success}",
             "Failed — " + (", ".join(failed) or "None"),
             f"Verified healthy after {record['duration']} seconds from detection to recovery.",
             "", "## Lessons learned", lesson, "", "## Engineer feedback",
             *["    " + line for line in (record["feedback"] or "No additional feedback.").splitlines()],
             "", "## Timeline"]
    lines.extend(f"- {entry['at']}  {entry['message']}" for entry in record["timeline"])
    return "\n".join(lines) + "\n"


def telemetry(records: list[dict], tick: int) -> dict:
    """Render the last two minutes of the deterministic, five-second simulation clock."""
    active = [r for r in records if r["status"] == "Active"]
    series = []
    for i in range(tick - 23, tick + 1):
        metrics = normal(i)
        for record in records:
            start = datetime.fromisoformat(record["created"]).timestamp()
            stop = start + record["duration"] if record["duration"] is not None else None
            if i * 5 + 5 < start or (stop and i * 5 + 5 >= stop):
                continue
            rng = Random(record["seed"] + i)
            for k, v in record["metrics"].items():
                if k == "batch_sessions":
                    metrics[k] = max(metrics.get(k, 0), v)
                    continue
                jitter = rng.uniform(-1.5, 1.5)
                value = round(v + jitter, 1)
                if k in ("cpu", "memory", "error_rate", "disk"):
                    value = min(value, 100)
                metrics[k] = max(metrics.get(k, 0), value)
        series.append({"time": i * 5, **metrics})
    services = []
    for key, scenario in SCENARIOS.items():
        match = next((r for r in active if r["scenario"] == key), None)
        # Stable five-second samples per service. The fleet series remains a separate signal.
        sample_metrics = match["metrics"] if match else normal(tick * 100 + len(services))
        services.append({"metrics": sample_metrics, "name": scenario["service"], "dependencies": scenario["dependencies"],
                         "incident": match["id"] if match else None, "key": key})
    return {"series": series, "services": services}


def live_log(record: dict, tick: int) -> dict:
    rng = Random(tick + record["seed"])
    if record["status"] == "Active":
        message = rng.choice(record["logs"])
    else:
        message = f"INFO health check passed · p95={normal(tick)['latency']}ms"
    stamp = max(tick * 5, datetime.fromisoformat(record["created"]).timestamp())
    return {"time": stamp, "message": message, "trace": f"{rng.getrandbits(32):08x}"}
