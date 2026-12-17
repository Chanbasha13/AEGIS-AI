# AEGIS AI · System design

A local, single-operator simulation for synthetic incidents. The API binds to loopback. Each server deployment selects one organization and environment. Each pair has a separate Hindsight bank and a separate SQLite namespace. This isolates demo histories, without providing a multi-user authorization system.

```mermaid
flowchart LR
    UI[React console] -->|same origin| API[FastAPI]
    API -->|service metrics and event history| T[Shared topology and replay]
    T --> W[Three.js or 2D map]
    T -->|scenario selection only| UI
    API --> SIM[Fault simulator and verifier]
    API --> DB[(SQLite audit log)]
    API --> AG[Evidence planner]
    DB -->|verified records| AG
    AG -->|optional structured ranking| G[Groq GPT-OSS]
    AG -->|recall and reflect| H[(Hindsight bank)]
    SIM -->|validated outcome| DB
    DB -->|explicit cloud opt-in, retain| H
```

## Trust boundaries

Only approved action identifiers change simulator state. No shell, network target or production adapter is exposed. A verified recovery requires healthy synthetic signals and human confirmation. Recommendations are hypotheses. The model does not certify its own answers.

Hindsight is the cloud memory system. SQLite keeps the underlying audit records and an offline retrieval option. The baseline excludes both sources of history. Cloud retrieval must resolve to a verified record in the selected scope. Provider failure must remain visible. Learning means retrieving outcomes at decision time. No model weights change.

## Runtime

Python 3.12, FastAPI, Pydantic, SQLAlchemy, SQLite and the official Hindsight and Groq clients. Vite compiles TypeScript, React, Tailwind and Recharts into static assets. Prefer a single serving process for demos. No local model or container runtime is required.

## What changes the ranking

The local planner measures the fraction of each candidate's indicators present in the observed logs and symptoms. When Groq is enabled it instead requests a strict permutation of allowed IDs and an explanation. The inference payload contains the observation, candidate diagnostics and selected historical facts. Hidden solutions, free-form feedback, credentials and open-case hypotheses are excluded.

A case similarity score weights shared symptom and log terms by 0.7, same service by 0.2 and a shared dependency by 0.1. The term component is Jaccard overlap over normalized words. A score of at least 0.5 and at least one shared term are required. A change between zero and nonzero batch sessions excludes a superficially similar database case. That decision uses the observed metric. The UI shows the exclusion reason. At most five prior cases contribute. The displayed percentage is this heuristic similarity, never a probability of success.

Each prior success adds twice the similarity to the action score. Each failure subtracts the same amount. Failed actions with no supporting success are moved behind alternatives. A failed attempt on the current case cannot be executed again. If the evidence changes the top choice, the provider explanation for the former choice is suppressed. The UI identifies observed indicators and prior outcome IDs.

## Evidence and recovery

1. The detector creates a record from synthetic metrics and saves its first investigation. Each decision includes the version the operator reviewed. Stale writes conflict.
2. After an approved simulated trial, the verifier checks for normal metrics and explicit engineer confirmation. A local database commit precedes cloud delivery. Pending and unconfirmed writes can be retried manually.
3. Hindsight stores a stable document ID, an incident ID metadata field, verified and case-specific tags, synthetic observations and verified outcomes. Acknowledgement and retrieval are separate events.
4. Cloud recall requires a nonempty fact ID and text. It resolves a structured document ID or, if absent, agreeing incident metadata and a unique case tag. Conflicting identifiers are rejected. Only acknowledged, verified records in the same scope can join to these facts. This limits fabricated attribution. Losing those local records also removes their eligibility as evidence. Reflection must cite documents in the chosen scope. Reflections stay separate from verified facts.
5. Replays reconstruct the initial observations and apply a verification cutoff. The lab checks the proposed action against the simulator only after ranking. See [benchmark limitations](BENCHMARK.md).

The current implementation reads all cases for a single small workspace. Multi-user operation would require access control, pagination, production-grade retention and deletion policies, and further testing against changing causes. No production adapters are included.

## Phase 6 · Provider boundaries and verification

The API defaults to a strict policy when cloud mode is enabled. The planner checks both keys before any live ranking. A baseline excludes prior cases and makes one Groq call. A memory-enabled investigation also calls Hindsight recall and joins attributable facts to audited outcomes. Remote errors propagate as safe errors. A local plan is possible only in offline mode or explicit permissive development mode. A failed action is saved before reanalysis. If that request fails, AEGIS marks the displayed plan as stale.

Provider counters store operation attempts, errors, elapsed milliseconds and reported token fields. The status endpoint omits key values, prompts, exception bodies and provider payloads. A new process starts with no activity. Probes never establish live inference or recall. A successful API operation alone cannot establish a matched historical document. The explorer requires an attributable fact for each displayed Hindsight citation. Reflection returns only the documents referenced in the provider response. A missing or out-of-scope reference fails validation.

The live validator uses separate processes and one isolated bank. Its first process records a synthetic recovery and closes. Its second process reopens the SQLite audit record, runs paired Groq inference, validates Hindsight recall and requests reflection. The [benchmark](BENCHMARK.md) creates a separate bank, freezes prior cases and never retains evaluation outcomes. Interactive, validation and benchmark histories stay separate. See [live setup](PHASE_6.md).

## Source attribution and interruption

The session badge summarizes recent SDK activity. Each persisted plan and comparison has a separate origin. Reopening an offline case after a cloud restart preserves its offline label. A partial provider pair is mixed. An interrupted request, inconsistent attribution or a stale result is degraded. Only matching, complete arms count for reports. Reports separate offline and live cohorts. A failed trial invalidates the old plan before invoking the provider. Strict failures block further decisions until reanalysis. A failed strict retain returns HTTP 503 after the verified record has been saved locally. The same document ID can be retried.

## Digital twin and time model

- **Spatial layout.** The on-demand [Three.js](https://threejs.org/docs/) module builds a perspective data hall in metres. Four rows hold 25 addressable bays and cooling equipment. A 0.8 m pitch, 1.2 m cabinet depth and 1.88 m central aisle determine the camera and picking bounds. A shared panel atlas, instanced frames, merged cables and [CC0 floor maps](ASSETS.md) limit draw calls. The 2D plan uses the same node IDs and paths.
- **Inspection.** Aisle and Walk place the camera at eye level. Walk checks cabinet boundaries. Inspect frames the selected face and reveals the units inside. Orbit opens the ceiling and exposes the dependency graph. Selecting across rows reframes from an open aisle. Reduced motion disables camera interpolation. If the WebGL context fails, the map retains the selected bay.
- **Observed signals.** Each of ten services has a deterministic five-second healthy sample or the active fault sample. Independent fleet charts summarize their own synthetic time series. The placement of 25 bays is schematic. External dependencies have no independent health readings. The ingress balancer models a route into the API gateway. The monitor represents the probe view.
- **Replay.** The ordered event log drives an operator-controlled scrubber. Historical readings hold the detection sample until the first healthy-probe event, then use the saved recovery sample. Older records use the original probe event text. Playback advances one event per 1.3 seconds, independent of elapsed wall time. Verification stays separate from recovery.
- **Propagation.** Traversing incoming dependency edges estimates exposure, initially one hop at detection during replay and then transitively. Checkout pool pressure highlights the path to orders-db. Potential exposure is distinct from detected failures. What-if views isolate a hypothetical outage, failed intervention or restoration in browser state. They never execute recovery, mutate history or call an AI provider.
- **Rendering budget.** The renderer schedules frames on input, data changes or an active transition. Adaptive mode caps the pixel ratio at 1.5. Four slow frames over 35 ms reduce the ratio, with a floor of 0.8. Low power caps the ratio at 1, omits the environment map, secondary floor maps and real-time shadows. Adaptive uses 1024-pixel shadow maps. High supports a ratio of 2 and 2048-pixel shadow maps. ACES filmic tone mapping, prefiltered environment lighting and contact occlusion preserve detail at aisle scale. Unmount releases listeners, observers, meshes and renderer resources.
- **Knowledge graph.** An inspectable node represents a recorded component, incident, confirmed cause, intervention, verified outcome or citation. Only saved evidence links one case to another. Local service history shown in the twin is a separate lookup, never proof of a Hindsight recall.
