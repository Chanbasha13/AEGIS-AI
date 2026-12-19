# AEGIS AI 1.0

**Self-Learning Critical Infrastructure Incident Response Agent**

*Every Failure Makes the System Smarter.*

A checkout service runs out of database connections. Last time, increasing the limit failed. Pausing a batch worker restored service. AEGIS surfaces the earlier incident, the failed attempt and the diagnostic that could distinguish the two causes.

[Live setup](docs/PHASE_6.md) · [Run the demo](docs/DEMO.md) · [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Tests](docs/TESTING.md) · [Benchmark](docs/BENCHMARK.md) · [Submission kit](docs/SUBMISSION.md)

[![Open the offline demonstration from the data hall](docs/screenshots/overview.png)](docs/media/AEGIS-offline.mp4)

**[Watch the 60-second demo](docs/media/AEGIS-offline.mp4)** · [Download MP4](https://github.com/Chanbasha13/AEGIS-AI/releases/download/v1.0.0/AEGIS-offline.mp4)

The clip follows checkout from rack C5 through a failed change, an approved recovery and two recurrences. The approvals are scripted. All three incidents use the offline simulator.

[All eight screens and material credits](docs/ASSETS.md) · [Recording guide](docs/DEMO.md#60-second-product-video) · [Mandatory requirements](docs/SUBMISSION.md#evidence-for-judges)

## Explore the simulation

Enter [Data hall 01](http://127.0.0.1:8000/). Scroll over the scene or pinch to zoom. Drag to look around. Click or tap a rack, or choose a service in the directory, to inspect its chassis and patch panels. **Walk** supports WASD to move, R and F to change height, and on-screen step buttons. **Orbit** shows the topology from above. On touchscreens, swipe outside the scene to scroll the page.

Open [Command center](http://127.0.0.1:8000/#dashboard). Select a rack or use **Inspect equipment** and the keyboard camera controls. Choose **Orders DB unavailable** to trace which services might be affected. This preview changes no records. To introduce a real simulator fault, use **Simulate incident** and confirm the service in **Fault to trigger**.

Choose a recorded incident in the command center to scrub between its observed detection and recovery samples. Open [Memory explorer](http://127.0.0.1:8000/#memory) and select an attempt or a citation to inspect its source. **Settings → Rendering quality → 2D map** works without WebGL. All dashboard data comes from synthetic infrastructure.

## What works

- Ten synthetic fault families produce service dependencies, timestamped detections, logs, resource readings and a changing health view.
- Each investigation ranks three diagnostic and recovery options. The console distinguishes hypotheses, rejected suggestions, failed trials, healthy probes and engineer-confirmed outcomes.
- A [Hindsight](https://hindsight.ai/oss/sdks/python) adapter retains verified facts, recalls attributable cases and requests scoped reflections. Optional [Groq](https://console.groq.com/docs/structured-outputs) inference ranks the same candidate actions with GPT-OSS 120B. Server-side code validates the ranking. Only the simulator can change state.
- The offline path ranks observed signals and uses SQLite history. Both paths expose the actual engine, memory source, warnings and supporting incident IDs. Learning happens at retrieval time, with no model retraining.
- The lab compares the same initial observations with memory off and on. Reports provide downloadable Markdown postmortems, recurrent causes and recovery trends.

**Release validation** · 84 backend tests and [18 Chrome workflows](docs/TESTING.md) passed. One live Hindsight test was skipped. [Band Desktop task #1](docs/BAND.md) covered the Git release guard. Live Hindsight operations, Groq inference and a paired cloud benchmark remain unverified. All published measurements use synthetic data.

## Live operation and the ₹0 limit

Follow the [free-only access checklist](docs/PHASE_6.md) before making any provider call. Leave the promotional code unused. The project excludes billing pages, payment methods and paid services. The console badge links to the current session's API activity. **Offline fallback mode** uses signal rules and SQLite. **Live cloud mode** requires successful Groq ranking and Hindsight recall. A live recall may have no relevant facts. Inspect the document and fact identifiers in Memory explorer to verify a specific retrieval.

With cloud enabled, the server defaults to strict operation. Provider failure stops the analysis. A failed trial stays in the audit log and any old recommendation is marked for reanalysis. The lab exposes Groq’s original order separately from the history-adjusted ranking. The restart validator and the benchmark write private reports under `.runtime`. The [capture tool](frontend/capture-live.mjs) checks live provenance before it creates images. All images currently in this README are from offline tests.

## Architecture and memory workflow

React and TypeScript present Three.js equipment, Recharts plots and accessible controls. Vite builds the frontend with Tailwind and Lucide icons. FastAPI serves the UI and API from one process. Pydantic validates decisions. SQLAlchemy stores each incident and its version in SQLite.

1. A simulated fault supplies logs and metrics. The planner receives observations and candidate actions. The simulator keeps the answer key.
2. Only an approved simulation can change health. After probes recover, an operator verifies the outcome. In cloud mode this triggers a Hindsight retain. The interface distinguishes a local save from an acknowledged retain.
3. On a recurrence, the agent joins recalled fact IDs to eligible verified records within the configured scope. A failed action changes the ranking. Groq explanations referencing unsupported incident IDs are rejected.
4. An operator can request a reflection on cited documents. It remains an interpretation. The [architecture diagram](docs/ARCHITECTURE.md) shows the trust boundaries.

![Verified history and linked incidents in the memory explorer](docs/screenshots/memory.png)

## Fresh local installation

The tested setup uses Python 3.12, Node 24 with npm, Git and Chrome for browser tests. Start in a writable directory. If you already have the checkout, run the setup commands from its root and skip the first two lines. No local model, container or GPU is needed.

```sh
git clone https://github.com/Chanbasha13/AEGIS-AI.git
cd AEGIS-AI
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
(cd frontend && npm ci)
test -e .env || (umask 077 && cp .env.example .env)
AEGIS_CLOUD=false ./scripts/start.sh --build
```

Open [the console](http://127.0.0.1:8000/) or [the API reference](http://127.0.0.1:8000/docs). Use Ctrl+C to stop. Subsequent offline starts use `AEGIS_CLOUD=false ./scripts/start.sh`. Rebuild after changing frontend source. For a separate offline database, run `./scripts/rehearse.sh` and open [port 8042](http://127.0.0.1:8042/#simulator).

Cloud requests default off. For the hackathon integration, follow [account setup, Band and free-credit checks](docs/CONFIGURATION.md). Keep both provider keys in the root `.env` and out of the browser. Verify remaining free allowance and spending protection before enabling cloud mode.

For hot reload, start the following processes in separate terminals instead of the single-process demo.

```sh
.venv/bin/python -m uvicorn aegis.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload --reload-dir backend
```

```sh
cd frontend
npm run dev
```

## Try a recurrence

1. Open **Incident simulator** and trigger **Database connection exhaustion** with memory off. Approve **Raise connection limit**. The simulated health probe still fails.
2. Approve **Pause batch jobs and drain idle transactions**. Review the healthy readings and choose **Verify recovery**. Confirm the displayed storage status.
3. Trigger the same family with memory enabled. Open **Compare modes → Run comparison**. Inspect the first diagnostic, citation, prior failure and effective action rank. A successful cloud lookup displays a Hindsight fact ID under **Compare signals**.
4. Open **Memory explorer** for the relationship graph, then **Reports & analytics** for history and postmortems. The [recording guide](docs/DEMO.md) covers the one-minute and technical demos.

**Challenge the recommendation.** After verifying a mixed checkout incident, repeat the database fault with **Workload → Requests only**. The pool still fills, but there are zero batch sessions. AEGIS explains why the earlier batch case was excluded. In this variant raising the limit can work.

![Side-by-side local replay using the same initial observations](docs/screenshots/lab.png)

## Measured offline results

Thirty paired synthetic replays used identical signal rules in both arms. The enabled arm used verified SQLite history. The top cause matched in **23/30** baseline runs and **28/30** memory runs. Both matched **10/12** held-out cases, so the evaluation showed no improvement on unseen families. Previously failed first actions fell from five to zero. Reuse helped five recurrences. The benchmark holds each family’s effective action fixed, which favors reuse. These results support no prediction about production performance or cloud model quality.

```sh
.venv/bin/python -m pytest -q
.venv/bin/python scripts/benchmark.py | cmp - docs/benchmark.json
.venv/bin/python scripts/check_secrets.py --history
(cd frontend && npm run build && npm test)
```

See [method, raw results and cloud run requirements](docs/BENCHMARK.md). Browser tests use installed Chrome and a separate local test database.

## Project map

| Location | Purpose |
| --- | --- |
| `backend/aegis/main.py` | FastAPI endpoints, approval validation and static console |
| `backend/aegis/scenarios.py`, `simulation.py` | Synthetic sensors, hidden outcome keys, health gates and reports |
| `backend/aegis/planner.py`, `evaluation.py` | Evidence weighting, failure warnings and paired scoring |
| `backend/aegis/providers.py`, `memory.py`, `store.py` | Official SDKs, acknowledgement state and scoped SQLite records |
| `frontend/src` | React, TypeScript, Tailwind, Lucide, Recharts and a lazy-loaded Three.js scene |
| `backend/tests`, `frontend/tests` | Pytest, SDK contracts and Playwright workflows |
| `scripts`, `docs` | Local launch, validation, benchmark and judging materials |

## Password-protected Render demo

The optional [Render Free setup](docs/RENDER.md) uses a single web service with a generated server password. Hosted analysis always uses signal rules and SQLite. Only the health probe is public. Reviewers share temporary history that can disappear on sleep, restart or redeployment. Check the free-only conditions before creating a service.

## Safety and limitations

The local simulator binds to loopback. Keep all data synthetic. Organization and environment names select history partitions. They do not authenticate users. Keep live provider access local. Never connect recovery to operational systems or enter private incident data. SQLite records live under `.runtime`. Clearing local history cannot remove cloud documents. Keep the local database to preserve provenance for recalled facts.

[Development log and remaining work](DEVELOPMENT_PROGRESS.md) · [Dashboard](docs/screenshots/dashboard.png) · [Memory graph](docs/screenshots/memory.png) · [Simulator](docs/screenshots/simulator.png) · [Learning lab](docs/screenshots/lab.png) · [Reports](docs/screenshots/reports.png) · [Settings](docs/screenshots/settings.png) · [Incident room](docs/screenshots/incident.png) · [Mobile](docs/screenshots/mobile.png) · [Product overview](docs/screenshots/overview.png)

## Next validation milestones

- Run the authenticated Hindsight restart validator and the Groq comparison under verified no-charge limits. Preserve ties, failures and missing evidence.
- Vary the cause within more scenario families and test whether the agent excludes misleading history.
- Seek incident responder review of the diagnostic steps before any study with operational data.

## License and acknowledgments

[MIT](LICENSE) covers original AEGIS AI code. Dependencies retain their own licenses. [Asset sources and notices](docs/ASSETS.md) document the CC0 ambientCG surface and Lucide icons. Thanks to the Hindsight, Groq, Band and Three.js maintainers for the tools used in this project.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)
