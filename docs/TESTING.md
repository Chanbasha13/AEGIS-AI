# Validation guide

## Data hall interaction checks · 19 December 2026

The production build passed 24 Chrome workflows. The [gesture tests](../frontend/tests/gestures.spec.ts) exercise the first wheel event before focus, the Chromium trackpad event path, actual canvas pixel changes, rack picking after a drag, keyboard movement and touch input at 390 × 844 and 844 × 390. The [navigation tests](../frontend/tests/navigation.spec.ts) cover same-scenario selection, browser history and the mobile drawer. Touch and trackpad inputs use Chrome emulation. These checks do not establish physical iPhone or Safari behavior.

A separate password-protected HTTPS rehearsal on loopback used the Render configuration, desktop Chrome and an emulated phone. It exercised eight screens, two successive checkout incidents, an unsuccessful attempt, an approved recovery, verification, event playback, SQLite citations and comparison. All four material images loaded and no browser error or provider call was recorded. The Python suite passed 96 tests with one live test skipped.

**Deployed acceptance check.** After deployment, sign in privately and reload the service. Start with the pointer over the aisle before clicking. Zoom in and out, drag the view, tap the C6 rack and confirm payment-service. Switch to Walk, step forward and press W. Launch the dashboard, run a synthetic incident, approve and verify recovery, scrub the timeline and open its memory record. Repeat with touch. Check for failed asset and API requests. A healthy probe or a local test result alone cannot establish that the deployed UI works. Never run the resetting Playwright suite against the shared demo.

## Render deployment checks

The [Render Blueprint](../render.yaml) passed the official schema check. Its build commands completed in a fresh macOS directory with Python 3.12.14 and Node 24.20.0. A separate check resolved CPython 3.12 Linux x86-64 wheels and installed the Linux npm dependency tree without running its binaries. No Render service was provisioned.

The deployment revision passed 96 backend tests and 18 Chrome workflows. One live Hindsight test was skipped. [Render policy tests](../backend/tests/test_render.py) cover trusted hosts, anonymous health, authentication, write origins, ignored provider configuration, SQLite isolation and blocked SDK construction. A Chrome rehearsal used a local reverse proxy, temporary password and a nondefault port with the listener restricted to loopback. All eight screens, the 3D viewport, approval, report download, SQLite recurrence and the comparison ran without external browser traffic or provider calls.

## Local test commands

Run from the repository root. The process serving the demo may stay running on port 8000. The smoke test uses 8013 and 5193. The Playwright server uses 8041, one worker, installed Google Chrome and its own database.

```sh
.venv/bin/python -m pip check
.venv/bin/python -m pytest -q
.venv/bin/python scripts/benchmark.py | cmp - docs/benchmark.json
.venv/bin/python scripts/check_secrets.py --history
./scripts/smoke.sh
(cd frontend && npm run build && npm test)
(cd frontend && npm audit --audit-level=moderate)
```

The audit uses npm's registry and requires a network connection. Browser tests overwrite the rehearsal screenshots under docs/screenshots and reset the isolated browser-test database. They explicitly disable cloud requests.

## Recorded local results · 16–17 December 2026

| Check | Observed result |
| --- | --- |
| Python dependencies | pip check reported no broken requirements |
| Pytest | 84 passed in 13.02 s, one live Hindsight test skipped |
| TypeScript and production bundle | Build passed. Main JS 86.10 kB gzip. On-demand scene code 9.92 kB and Three.js 124.00 kB gzip. Insights and charts 125.24 kB gzip. |
| HTTP smoke | Direct API health, Vite HTML and proxied health all responded |
| Browser workflows | 18 passed in installed Chrome in 52.5 s. Desktop rehearsal at 1440 px. Width checks at 320, 390 and 768 px on all eight pages. |
| Offline benchmark | 30 comparable pairs, no exclusions. Multiple runs matched the committed JSON byte for byte. |
| npm advisory check | No known vulnerabilities reported in the resolved npm tree at the time of the check |
| Secrets | Checked ignored paths and scanned repository text and binary assets for common tokens, key assignments and private key headers. Screenshots reviewed separately. |
| Resource sample | The offline benchmark took 0.77 s and peaked at 95,256,576 bytes resident per macOS time. After restart and health checks, port 8000 sampled at 99,280 KiB RSS and rehearsal at 99,824 KiB RSS. |

A single warmed HTTP client issued 20 consecutive GET requests to `/api/state` per server. The two-record workspace returned a median of 2.23 ms and a 95th percentile of 2.55 ms. The single-record rehearsal returned 2.13 ms and 2.34 ms. This includes loopback HTTP overhead and excludes inference.

We checked all 40 pinned Python packages against their [PyPI release advisories](https://docs.pypi.org/api/json/) and found no non-withdrawn entries. The npm audit reported zero vulnerabilities. The release scanner checks tracked and unignored files, the Git index and, with `--history`, reachable history. Three [synthetic tests](../backend/tests/test_release.py) verified that private paths, staged tokens and removed tokens in history block release. The status and demo checks used no live keys.

The memory readings cover individual Python processes. The browser, editor and Band have separate costs. Measurements are from a local development run and are unsuitable for capacity guarantees. Avoid duplicate browser installs, parallel workers and unnecessary rebuilds.

### Interactive viewport sample

In installed Chrome at 1440 × 960, the browser test issued 36 keyboard orbit steps and observed 36 rendered frames. The median interval from dispatch to the next animation frame was 16.7 ms and the 95th percentile was 18.4 ms. The renderer reported four draw calls. Chrome reported 22,985,919 bytes of JavaScript heap at the sample point. This short automated sample includes scheduler delay and excludes dedicated GPU memory. It cannot establish a guaranteed frame rate or the total memory cost of Chrome.

A separate 1109 × 747 viewport sample before and after the row markings and floor geometry changes measured 128,476 → 110,748 triangles in Aisle and 78,250 → 60,522 in Orbit. The draw-call counts remained six and four. Low-power mode uses a 1024² panel atlas and fewer cable segments. These are geometry measurements only.

Reproduce with `cd frontend && npm test -- twin.spec.ts` after building the frontend. Results vary with graphics configuration and system activity. The camera test requires a WebGL 2 capable browser. The other tests cover reduced motion, an idle scene, context loss and 2D recovery. One explicitly suppresses WebGL and exercises the 2D path, replay and persisted preferences.

## Coverage and limits

- Scenario tests exercise 400 seeded observations plus detection severity and catalog checks. The integrated API test rejects unknown actions, false verification, stale versions and repeated failed trials. It verifies all ten families and an additional recurrence.
- [A restart test](../backend/tests/test_offline_restart.py) runs two fresh Python processes. The second recovers feedback, the failed action and the effective action, selects the effective one first, and emits no Hindsight fact ID or provider usage. Other SQLite tests reopen the engine, check chronological ordering, optimistic writes and bank separation. API tests use a shared database across distinct environments and organizations.
- SDK tests exercise installed serializers against controlled transport replies, including a full retain, restart, recall, rank and reflect path. The tests include rate limits, timeouts, bad acknowledgements, missing evidence, malformed model rankings, feedback filtering and empty provider settings.
- Browser tests cover recovery, feedback, a downloaded report, memory comparison, navigation, settings, rejection, log pausing, reset confirmation and a delayed analysis while switching rooms, plus exclusion of an incompatible database workload. Additional workflows cover all ten faults through the UI, concurrent approvals, physical rack picking, walking, keyboard and orbit controls, map selection, non-mutating scenarios, recovery playback, graph inspections and live versus offline report filters. We also inspected [full-page desktop and phone screenshots](ASSETS.md) of all eight pages. Width checks detect horizontal overflow. They do not replace manual assistive-technology testing.
- The secret scanner is a limited pattern check. It cannot identify every possible secret. The npm check covers JavaScript dependencies only. There has been no independent security audit.
- Source tests reopen a local case in a simulated cloud session, interrupt a replay, reject stale decisions and retry a strict retain. Other tests reject mismatched models, contradictory fact identifiers and mixed-provider scores.

### Provider UI boundaries

In the final browser run, the isolated offline server had no provider usage. A controlled browser test intercepted the status and sync endpoints, exercised **Save to Hindsight**, **Retry sync** and **Reflect with Hindsight**, and returned HTTP 503 for every operation. It verified that the prior citation still identified SQLite, no fact ID or reflection appeared, and the stored records remained local. The transport fixture supplied the UI states needed to reach these buttons. The test covers failure handling only. No signed-in provider UI, successful cloud interaction or external account link was exercised.

## Live provider acceptance

Follow [credential and free-only access checks](PHASE_6.md) first. The primary end-to-end validator is `scripts/validate_live.py`. It uses two processes and checks the provider acknowledgement, fact ID, failed-action flag, scoped reflection and Groq ranking. Its offline regression tests replace the SDK transports and exercise real process boundaries. The live capture precheck refused the offline demo as required.

The following narrower pytest check is optional and consumes additional Hindsight credits. It performs a retain, recall and reflection against an isolated Hindsight bank. The bank uses the configured organization with `-live-test` appended and the environment `sandbox`. A key scoped to the demo bank alone will need access to this test bank. Print the test bank ID without accessing any credential values in the output.

```sh
PYTHONPATH=backend .venv/bin/python -c 'from aegis.config import Settings; s=Settings(); print(Settings(org=s.org+"-live-test",environment="sandbox").bank)'
AEGIS_LIVE_TEST=true .venv/bin/python -m pytest -q backend/tests/test_providers.py -k live_hindsight
```

A skipped test supplies no evidence. Check the actual pytest result. Remove the synthetic bank through the Hindsight console after testing to prevent lingering storage. Verify live Groq through **Settings → Check connections** followed by a real lab pair. Both cards must identify the same model, with no notices. For the Hindsight claim, check the returned fact ID against the prior document after a restart. The [cloud benchmark](BENCHMARK.md) requires separate opt-in.

The separate offline rehearsal launcher passed Bash syntax validation and a Chrome smoke check on port 8042. The staged case showed memory off, a rendered 3D viewport and a pending approval button. The main workspace was separate. Both providers were disabled for this server.

## Offline recording check

The [offline demo](DEMO.md#60-second-product-video) used a separate server, temporary database and scripted approvals. The three cases took two, one and zero attempts respectively. The last case was left open and cited both earlier cases. A visual check covered each of 15 shots. FFprobe reported 60.000 seconds, 1,440 frames and 4,078,921 bytes. The H.264 video has no audio. Timing is editorial. These screens supply no live provider evidence.

## Release review

Review the [weighted criteria](SUBMISSION.md) and [development log](../DEVELOPMENT_PROGRESS.md) before recording. Keep screenshots from local and authenticated runs clearly separated. See the [Band task record](BAND.md) for the release guard implementation. A project owner must approve any publication.
