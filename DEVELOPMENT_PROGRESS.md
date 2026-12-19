# AEGIS AI development log

## Interaction fixes · 19 December 2026

On the original production build in local Chrome, a wheel event scrolled the page by 110 px with no new camera frame. Selecting the highlighted directory row left the camera in Aisle, and pressing W after Step forward produced no movement.

The scene now accepts wheel input on hover, trackpad zoom and two-finger pinch. Dragging and tapping use separate movement thresholds. Directory selections can reopen the same rack, camera buttons return pointer users to the scene, and the mobile layout leaves space for page scrolling. Auto quality caps the drawing buffer at 2.1 million pixels while retaining the original geometry, textures and lighting.

Local validation passed 96 Python tests and 24 Chrome workflows. One live provider test was skipped. A separate local HTTPS rehearsal used a temporary password, Render mode and synthetic SQLite incidents. The [testing guide](docs/TESTING.md) separates local results from the authenticated deployment check.

## Release 1.0 · 17 December 2026

The release contains a single-operator incident simulator. A production system would need separate authentication, authorization and operational validation.

| Milestone | Completed work and evidence |
| --- | --- |
| Environment | Python 3.12, FastAPI, Vite and React run locally with SQLite. The default configuration disables cloud calls. [Setup](README.md#fresh-local-installation) |
| Intelligence | Added the official Hindsight and Groq clients. Verified the SDK contracts with intercepted transports, including failure paths. Source and acknowledgement appear separately. [Design](docs/ARCHITECTURE.md) |
| Simulation | Implemented ten families, an alternative checkout workload, approval and version checks, probe verification, reports and a source-separated benchmark. [Protocol](docs/BENCHMARK.md) |
| Operator experience | Linked eight screens to shared incident history. Added aisle walking, cabinet inspection, dependency views, replay, knowledge graph, reduced motion and a 2D fallback. [Visual review](docs/ASSETS.md) |
| Validation | 84 Python tests passed, one live test skipped and 18 Chrome workflows passed. SQLite memory survived a new interpreter. Across 30 paired offline cases, first cause matches changed from 23 to 28. Both arms matched 10 of 12 held-out cases. [Testing](docs/TESTING.md) |
| Release safety | [Band Desktop task #1](docs/BAND.md) added Git history and index checks. The public snapshot omits private development metadata. The [demo](docs/DEMO.md) uses a dedicated simulator and scripted approval controls. |

### Final review findings

- A model could mention an incident identifier missing from its evidence. The provider adapter now rejects unsupported references in rankings and reflections. Only cited document IDs appear in the reflection result.
- The previous camera view lacked row labels at aisle ends. New physical signs and floor markings orient the operator. Unobserved dependencies have neutral lights. Low-power mode reduces panel texture size and cable geometry.
- The comparison excludes uncertain timestamps. Earlier verification must precede the replayed detection. The current policy deliberately favors traceability over using every possible memory.

### Open items

The provider keys and free-only protections were unavailable for this release. [Live validation](docs/PHASE_6.md) still needs genuine retain, recall after restart, scoped reflection, Groq evidence and paired measurement. No production improvement or adoption is claimed. The [submission kit](docs/SUBMISSION.md) awaits team review. No hackathon entry has been submitted.
