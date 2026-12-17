# API reference

Start the local demo and open [Swagger UI](http://127.0.0.1:8000/docs) or [OpenAPI JSON](http://127.0.0.1:8000/openapi.json). The server listens on 127.0.0.1 port 8000. All writes require a JSON object and the application rejects foreign browser origins. The server selects one organization and environment from configuration.

| Method and path | Request or result |
| --- | --- |
| GET /api/health | Server readiness and simulation flag |
| GET /api/state | Service graph, 24 five-second sensor windows, scenarios, incident summaries, current scope, configuration flags and runtime activity. No keys. |
| POST /api/check | `{}` checks provider availability using authenticated read operations when enabled. A missing or inaccessible bank can fail the Hindsight check. |
| POST /api/incidents | `{"scenario":"database","memory":false}` generates observations, detects the fault and returns a versioned incident with an analysis. Returns 201. Optional workload defaults to `mixed`. Only the database family allows `requests-only`. |
| GET /api/incidents/{id} | Full incident including initial observations, latest analysis, decisions, timeline and latest paired comparison |
| GET /api/incidents/{id}/log | Current synthetic log sample and trace ID. Poll every five seconds. |
| POST /api/incidents/{id}/analyze | `{"memory":true}` re-ranks an active incident. Previous attempts on this incident are visible in both modes. |
| POST /api/incidents/{id}/decide | `{"action":"expand_pool","approved":true,"version":1}` uses the version from the latest response. A false decision only records a rejection. Approved failures trigger reanalysis. |
| POST /api/incidents/{id}/verify | `{"confirmed":true,"feedback":"Probes healthy"}` requires a successful trial and normal signals. Feedback is optional and limited to 600 characters. |
| POST /api/incidents/{id}/retain | `{}` retries a verified record with the original document ID. Requires Hindsight configuration. |
| POST /api/incidents/{id}/reflect | `{}` requests a Hindsight synthesis scoped to this retained or recalled evidence. Returns unverified `text` and deduplicated `ids` for the documents actually referenced by the response. Rejects empty evidence and references outside the selected scope. |
| POST /api/incidents/{id}/compare | `{}` replays the original detection twice, writes the comparison and returns the updated incident. It never executes recovery. |
| GET /api/incidents/{id}/report | Download a verified postmortem as UTF-8 Markdown |
| POST /api/reset | `{"confirm":"RESET"}` irreversibly clears local records in the selected scope. Leaves Hindsight unchanged. |

## Inspect a baseline

With the default offline settings, run this command against the local server. It creates a synthetic incident in the current workspace.

```sh
curl -fsS http://127.0.0.1:8000/api/incidents \
  -H 'Content-Type: application/json' \
  -d '{"scenario":"database","memory":false}'
```

Select a recovery from `analysis.recommendations` and submit its `id` and the current incident `version`. Refresh the record after a conflict. The OpenAPI page supports trying each operation interactively.

## Status interpretation

**Active → Recovered → Verified** is the allowed progression. An unsuccessful action keeps the incident active. The duration is wall-clock seconds from detection to successful simulated recovery, including operator time. The cause remains unconfirmed until verification.

**Unverified**, **Local only**, **Pending**, **Unconfirmed** and **Retained** describe storage. Only a synchronous, one-item acknowledgement for the expected bank yields Retained. A separate recall must produce an attributable fact to count as memory evidence. In strict cloud mode a failed analysis returns HTTP 503. In explicitly permissive development mode a fallback is labeled. An empty recall stays empty. HTTP 503 after a strict retain failure means the case may already be verified locally. Refresh it and retry retention only. An old plan marked stale returns HTTP 409 on a decision until reanalysis succeeds. Comparison scores are excluded from aggregate progress when either arm degrades.

HTTP 400/403/415 cover host, origin and media type. HTTP 404 means an unknown case or scenario. HTTP 409 signals stale state or unavailable configuration. HTTP 422 signals validation failure. HTTP 503 indicates an unavailable provider when no local equivalent exists. Provider diagnostics omit credential values and raw exceptions.


## Runtime observability

The `runtime` object on GET /api/state reports the server process mode, strict policy, a per-operation last status with UTC time and milliseconds, and cumulative numeric counters. These counters reset when the server restarts. Check individual plans for their stored source and engine. The `model_order` field records a validated Groq permutation before planner adjustments. It is empty for rule-based plans. The `latency_ms` field covers the planning call.

Case summaries link the current analysis and latest lab evidence. When both cite the same source incident, one remote citation takes priority. A fact identifier requires an attributable Hindsight result. A nonempty local history never fills an empty successful remote recall.

## Saved results and service telemetry

The `services` list on `GET /api/state` includes per-service synthetic `metrics`. Incident summaries include `version`, `metrics`, nullable `recovery`, `analysis_mode`, nullable `comparison_mode` and `stale`. The corresponding incident detail uses `analysis.mode`, `analysis.stale` and `comparison.mode`. The values `offline`, `live`, `mixed` and `degraded` describe saved results. Mixed and degraded comparisons have no summary scores. Client-side dependency previews and event playback require no writes. New recovery events carry `phase: "restored"`.
