"""Synthetic faults and runbooks. Only sample() represents sensor observations.

The simulator uses solution IDs to evaluate approved actions. The planner sees
candidate runbooks and observations, without access to the answer key.
"""

from random import Random


def _action(id: str, label: str, cause: str, diagnostic: str, *indicators: str) -> dict:
    return dict(id=id, label=label, cause=cause, diagnostic=diagnostic,
                indicators=list(indicators))


SCENARIOS = {
    "database": {
        "title": "Database connection exhaustion",
        "service": "checkout-api",
        "description": "Checkout requests queue for a database connection during a burst of traffic.",
        "dependencies": ["orders-db", "payment-service"],
        "options": [
            _action("expand_pool", "Raise connection limit",
                    "The connection pool is too small for peak demand",
                    "Compare active connections with the database limit and request rate.",
                    "pool full", "acquire timeout", "traffic burst"),
            _action("drain_batch", "Pause batch jobs and drain idle transactions",
                    "Batch workers hold idle transactions open",
                    "Group open transactions by client and check idle time for batch workers.",
                    "batch-worker", "acquire timeout", "idle in transaction"),
            _action("reroute_reads", "Route eligible reads to a replica",
                    "Slow reads on the primary are tying up connections",
                    "Check read latency, query duration and replica lag.",
                    "pool full", "slow query", "read backlog"),
        ],
        "solution": "drain_batch",
    },
    "cpu": {
        "title": "CPU saturation",
        "service": "search-index",
        "description": "Product search slows down while indexing and queries compete for CPU.",
        "dependencies": ["catalog-api", "index-store"],
        "options": [
            _action("limit_reindex", "Throttle background indexing",
                    "Parallel index rebuilds saturate the compute pool",
                    "Compare CPU time per worker with the number of active rebuilds.",
                    "rebuild", "run queue", "cpu throttled"),
            _action("scale_search", "Add query workers",
                    "Query volume exceeds serving capacity",
                    "Compare query throughput per worker with the usual peak.",
                    "run queue", "query surge"),
            _action("cache_queries", "Warm the query cache",
                    "Repeated uncached searches consume excess CPU",
                    "Check cache hit rate and the most frequent query plans.",
                    "cache miss", "query repeat"),
        ],
        "solution": "limit_reindex",
    },
    "memory": {
        "title": "Worker memory leak",
        "service": "report-worker",
        "description": "Report exports slow down as heap pressure grows between collection cycles.",
        "dependencies": ["orders-db", "object-store"],
        "options": [
            _action("small_batches", "Reduce export batch size",
                    "Oversized reports exceed the worker memory budget",
                    "Compare input row counts with peak allocation per report.",
                    "heap pressure", "large report", "allocation spike"),
            _action("pause_exports", "Limit concurrent exports",
                    "An overloaded export queue increases live allocations",
                    "Compare active exports with the worker concurrency limit.",
                    "queue delay", "concurrency limit", "job burst"),
            _action("bound_cache", "Cap the render cache and recycle workers",
                    "The render cache retains objects after exports finish",
                    "Compare retained cache entries across full collections after jobs finish.",
                    "retained entries", "post-gc heap", "render cache"),
        ],
        "solution": "bound_cache",
    },
    "disk": {
        "title": "Disk storage exhaustion",
        "service": "audit-store",
        "description": "Audit writes fail as space runs out on the journal volume.",
        "dependencies": ["journal-volume", "object-store"],
        "options": [
            _action("grow_volume", "Extend the journal volume",
                    "Normal write growth exceeds allocated storage",
                    "Check daily byte growth and the expected retention footprint.",
                    "enospc", "write surge"),
            _action("resume_archive", "Resume archival and rotate verified segments",
                    "A stalled archive job prevents journal rotation",
                    "Check the archive checkpoint and verify remote copies before rotation.",
                    "archive stalled", "rotation deferred", "enospc"),
            _action("move_snapshots", "Move snapshots to a separate volume",
                    "Local snapshots occupy the journal partition",
                    "Inspect snapshot sizes and mount points.",
                    "snapshot growth", "enospc", "backup started"),
        ],
        "solution": "resume_archive",
    },
    "gateway": {
        "title": "API gateway failure",
        "service": "api-gateway",
        "description": "Edge requests fail before they reach healthy application instances.",
        "dependencies": ["checkout-api", "catalog-api", "service-registry"],
        "options": [
            _action("refresh_routes", "Refresh upstream endpoints",
                    "The gateway has a stale service registry snapshot",
                    "Compare the endpoint revision on the gateway with the registry revision.",
                    "stale revision", "endpoint removed", "no healthy upstream"),
            _action("restore_cert", "Restore the previous certificate bundle",
                    "A certificate mismatch blocks upstream connections",
                    "Compare certificate names and expiry with handshake failures.",
                    "handshake failed", "certificate mismatch"),
            _action("add_gateway", "Add a gateway replica",
                    "Connection slots on the gateway are exhausted",
                    "Inspect open sockets and listener queue depth.",
                    "http 503", "socket limit", "listener backlog"),
        ],
        "solution": "refresh_routes",
    },
    "network": {
        "title": "Network latency",
        "service": "inventory-api",
        "description": "Stock checks slow down on one network path between availability zones.",
        "dependencies": ["inventory-db", "zone-link"],
        "options": [
            _action("cache_inventory", "Enable short-lived inventory read caching",
                    "Repeated stock queries overload the database",
                    "Compare server query duration with end-to-end read latency.",
                    "slow query", "read timeout", "database busy"),
            _action("refresh_dns", "Refresh resolver entries",
                    "Name resolution delays new connections",
                    "Compare lookup time with connection and transfer time.",
                    "dns timeout", "resolution failed"),
            _action("shift_zone", "Shift reads to the healthy zone",
                    "Packet loss on a cross-zone link triggers retransmission",
                    "Compare loss and round-trip time by zone pair.",
                    "retransmits", "packet loss", "cross-zone"),
        ],
        "solution": "shift_zone",
    },
    "crash": {
        "title": "Service crash loop",
        "service": "order-worker",
        "description": "Order processing repeatedly exits during message handling.",
        "dependencies": ["order-queue", "orders-db"],
        "options": [
            _action("restart_worker", "Restart failed workers",
                    "A transient worker fault stopped consumers",
                    "Check exit reasons and compare the last message on each worker.",
                    "consumer exited", "restart backoff"),
            _action("isolate_message", "Quarantine the failing message for replay",
                    "An unsupported message format crashes the consumer on redelivery",
                    "Compare message offsets across crashes and inspect schema compatibility.",
                    "decode error", "redelivery", "schema mismatch"),
            _action("resize_worker", "Increase worker memory allocation",
                    "A memory limit terminates consumers",
                    "Check termination codes against peak memory usage.",
                    "consumer exited", "oom killed", "exit=137"),
        ],
        "solution": "isolate_message",
    },
    "deployment": {
        "title": "Failed deployment",
        "service": "catalog-api",
        "description": "New replicas fail readiness checks during a rolling release.",
        "dependencies": ["inventory-api", "config-store"],
        "options": [
            _action("rollback_release", "Roll back the failed release",
                    "The new release requires a missing configuration field",
                    "Compare required fields for the new build with the active configuration.",
                    "missing field", "readiness failed", "config validation"),
            _action("extend_probe", "Extend the readiness grace period",
                    "Cold starts exceed the readiness timeout",
                    "Measure initialization duration against the probe deadline.",
                    "readiness failed", "startup timeout"),
            _action("move_replicas", "Reschedule on healthy nodes",
                    "A node capacity shortage prevents replicas starting",
                    "Check scheduling events and available node capacity.",
                    "insufficient capacity", "scheduling failed"),
        ],
        "solution": "rollback_release",
    },
    "payment": {
        "title": "Payment processing disruption",
        "service": "payment-service",
        "description": "Authorization requests time out and payment states remain pending.",
        "dependencies": ["payment-adapter", "ledger-db"],
        "options": [
            _action("switch_processor", "Route new authorizations to a standby",
                    "The primary processor is unavailable",
                    "Compare processor acknowledgements with adapter timeout counts.",
                    "authorization timeout", "pending payments", "upstream deadline"),
            _action("relieve_ledger", "Pause background ledger reconciliation",
                    "Ledger contention delays authorization commits",
                    "Inspect lock waits and the age of pending writes.",
                    "pending payments", "lock wait", "commit delay"),
            _action("limit_retries", "Throttle retries and reconcile pending IDs",
                    "Overlapping retries exhaust the adapter request budget",
                    "Group attempts by idempotency key and check retry volume before replay.",
                    "retry queued", "upstream deadline", "duplicate attempt"),
        ],
        "solution": "limit_retries",
    },
    "hospital": {
        "title": "Hospital appointment outage",
        "service": "appointment-api",
        "description": "Synthetic appointment searches return unavailable slots across clinics.",
        "dependencies": ["schedule-cache", "scheduling-db"],
        "options": [
            _action("add_schedulers", "Add scheduling replicas",
                    "A booking surge saturates scheduling workers",
                    "Check request concurrency against available scheduling slots.",
                    "slot lookup failed", "booking surge", "worker limit"),
            _action("rebuild_slots", "Rebuild availability from the schedule snapshot",
                    "The availability cache missed a schedule update",
                    "Compare cache and schedule revisions before rebuilding the slot index.",
                    "revision gap", "slot lookup failed", "availability stale"),
            _action("restore_calendar", "Restore calendar synchronization",
                    "The upstream calendar feed stopped delivering updates",
                    "Compare feed heartbeat and the most recent schedule change.",
                    "availability stale", "feed missing", "heartbeat lost"),
        ],
        "solution": "rebuild_slots",
    },
}


# Nominal CPU %, memory %, throughput (Mbps), p95 latency (ms), errors %, disk %.
# Each profile includes a symptom, two affected operations and an observation trace.
_PROFILES = {
    "database": (
        (65, 72, 185, 1860, 23, 44), "Checkout requests are timing out",
        ("Cart confirmation", "Order submission"),
        ("INFO traffic burst on checkout", "INFO client=batch-worker sessions={count}",
         "WARN pool full active=80 max=80 waiters={queue}", "ERROR acquire timeout after {latency}ms"),
    ),
    "cpu": (
        (96, 63, 340, 1020, 8, 57), "Search ranking is delayed",
        ("Category search", "Keyword search"),
        ("INFO rebuild started shard={count}", "WARN run queue depth={queue}",
         "WARN cpu throttled utilization={cpu}%", "ERROR query deadline exceeded shard={count}"),
    ),
    "memory": (
        (71, 96, 130, 385, 2, 52), "Report workers show sustained heap pressure",
        ("Weekly export", "Summary export"),
        ("INFO render cache retained entries={queue}00", "WARN post-GC heap {memory}%",
         "WARN queue delay {latency}ms", "ERROR export exceeded deadline job={count}"),
    ),
    "disk": (
        (35, 54, 89, 670, 38, 99), "Audit writes are being buffered",
        ("Journal flush", "Audit append"),
        ("WARN archive stalled checkpoint={count}", "WARN rotation deferred segments={queue}",
         "WARN journal used={disk}%", "ERROR ENOSPC writing journal segment"),
    ),
    "gateway": (
        (42, 49, 55, 280, 51, 30), "The edge returns HTTP 503 responses",
        ("Order route", "Product route"),
        ("INFO registry endpoint removed rev={queue}", "WARN stale revision local={count}",
         "WARN no healthy upstream", "ERROR HTTP 503 target unavailable"),
    ),
    "network": (
        (41, 53, 610, 920, 7, 47), "Inventory reads exceed their latency target",
        ("Stock check", "Reservation lookup"),
        ("INFO cross-zone probe zone={zone}", "WARN packet loss {loss}%",
         "WARN retransmits={queue} rtt={latency}ms", "ERROR read timeout shard={count}"),
    ),
    "crash": (
        (33, 57, 48, 1540, 44, 41), "Order events are accumulating in the queue",
        ("Order acknowledgement", "Dispatch update"),
        ("INFO redelivery offset={queue}", "WARN decode error offset={queue}",
         "ERROR consumer exited code=1", "WARN restart backoff {count}s"),
    ),
    "deployment": (
        (54, 62, 110, 710, 25, 39), "The new deployment cannot serve traffic",
        ("Product detail", "Catalog listing"),
        ("INFO rollout build=r{queue}", "ERROR config validation missing field region",
         "WARN readiness failed replica={count}", "ERROR rollout deadline exceeded"),
    ),
    "payment": (
        (68, 67, 212, 2620, 28, 45), "Pending payments are accumulating",
        ("Card authorization", "Wallet authorization"),
        ("INFO adapter pending={queue}", "WARN upstream deadline exceeded",
         "INFO retry queued delay={count}ms", "ERROR authorization timeout after {latency}ms"),
    ),
    "hospital": (
        (45, 53, 70, 620, 62, 34), "No appointment slots are displayed",
        ("Clinic calendar", "Appointment search"),
        ("INFO schedule snapshot rev={queue}", "WARN revision gap cache={count}",
         "WARN availability stale", "ERROR slot lookup failed clinic={zone}"),
    ),
}


def scenario_for(record: dict) -> dict:
    """Resolve simulator truth without mutating the shared runbook catalog."""
    scenario = SCENARIOS[record["scenario"]]
    if record["scenario"] == "database" and record.get("workload") == "requests-only":
        return {**scenario, "solution": "expand_pool"}
    return scenario


def sample(key: str, seed: int, workload: str = "mixed") -> dict:
    """Generate a reproducible, abnormal sensor window without touching real services."""
    if workload != "mixed" and (key != "database" or workload != "requests-only"):
        raise ValueError("Only the database scenario supports a requests-only workload.")
    rng = Random(f"{key}:{seed}")
    profile, symptom, operations, trace = _PROFILES[key]
    cpu, memory, network, latency, errors, disk = profile
    metrics = {
        "cpu": cpu + rng.randint(-4, 3),
        "memory": memory + rng.randint(-4, 3),
        "network": round(network * rng.uniform(0.8, 1.2)),
        "latency": round(latency * rng.uniform(0.85, 1.15)),
        "error_rate": round(errors + rng.uniform(-1.5, 1.5), 1),
        "disk": min(100, disk + rng.randint(-3, 2)),
    }
    fields = dict(metrics, count=rng.randint(12, 39), queue=rng.randint(42, 190),
                  zone=rng.choice("abc"), loss=rng.randint(3, 12))
    operation = rng.choice(operations)
    symptoms = [symptom, f"{operation} p95 reached {metrics['latency']} ms"]
    logs = [line.format(**fields) for line in trace]
    if key == "database":
        # Match the load and alert profile across workloads. Only the observed
        # composition of the connection pool changes for a given seed.
        metrics["batch_sessions"] = fields["count"] if workload == "mixed" else 0
        if workload == "requests-only":
            logs[1] = "INFO client=checkout-api request sessions=80 batch sessions=0"
    # Probe windows sometimes capture a different part of the failure sequence.
    if key == "crash" and rng.choice((True, False)):
        logs[-1] = f"WARN schema mismatch at offset={fields['queue']}"
    if key == "payment" and rng.choice((True, False)):
        logs[1] = f"WARN duplicate attempt count={fields['count']}"
        logs[-1] = f"ERROR adapter budget exceeded after {metrics['latency']}ms"
    logs.append(f"WARN probe {operation.lower()} errors={metrics['error_rate']}%")
    return {"logs": logs, "symptoms": symptoms, "metrics": metrics}
