# AEGIS AI demonstration

**Every Failure Makes the System Smarter.** Follow one checkout fault through three synthetic incidents. A supplies the prior experience. B is the next investigation. C checks whether the new experience can be retrieved.

## 60-second product video

Watch the [captioned offline walkthrough](media/AEGIS-offline.mp4). The video has no audio. The table below doubles as a voiceover script. The edit holds real screens for legibility and includes scripted approvals against a temporary database. All results in this cut use signal rules and SQLite. It supplies no proof of cloud operations, human response times or an authenticated Band task.

| Seconds | Narration for the offline cut |
| --- | --- |
| 00–07 | “What happens when checkout runs out of connections? Watch rack C5. We’ll trigger a fault with history switched off.” |
| 07–17 | “The first suggestion is to raise the connection limit. We try it in the simulator. Checkout is still down.” |
| 17–25 | “Idle batch sessions were holding those connections. Draining them restores service. After probe checks, verification saves both attempts locally.” |
| 25–38 | “Now it happens again. Same evidence, same rules. With SQLite history, the failed fix carries a warning and the successful action moves to first place.” |
| 38–47 | “Here is the exact record behind that decision. The system still needs approval before it can intervene.” |
| 47–56 | “This recovery takes one simulated attempt. After verification, a third incident cites both earlier cases.” |
| 56–60 | “Two recoveries. One recurring fault. Now we know where to investigate.” |

To reproduce, use the existing Chrome, Playwright and an FFmpeg build with libx264. Choose a fresh output filename. The [recorder](../frontend/record-rehearsal.mjs) refuses to overwrite existing video and uses port 8044. It starts an offline server, verifies the fresh scope, clears provider credentials and blocks browser requests outside that origin. It checks for two visible local records on the third incident. A failed run can leave a partial MP4. Use only a run that prints **Saved** and passes a duration check.

```sh
(cd frontend && npm run build)
mkdir -p .runtime
node frontend/record-rehearsal.mjs .runtime/AEGIS-rehearsal-02.mp4
ffprobe -v error -show_entries stream=duration,nb_frames,width,height .runtime/AEGIS-rehearsal-02.mp4
```

## Rehearse offline

Install dependencies using the [README](../README.md). Run the following command from the repository root.

```sh
./scripts/rehearse.sh
```

The launcher disables cloud requests, clears provider variables for the rehearsal process and uses a dedicated SQLite database on a separate server. It creates no incidents and approves no actions. A fresh rehearsal starts empty. Restarting preserves history. Rebuild frontend changes with `(cd frontend && npm run build)` before restarting.

Open the rehearsal [Command center](http://127.0.0.1:8042/#dashboard) and check the server label. Use **Inspect equipment → checkout-api**, then **Orders DB unavailable** to examine the projected impact on other services. Restore **Current simulation** before triggering a fault. Use **Trigger incident** to create a fault. If graphics are unavailable, select bays on the 2D map.

For the operator-led timed demo, prepare case A below first. Use the one-minute sequence with the words “local SQLite history” whenever the source is SQLite. Keep the server label visible. The [screen captures](screenshots/dashboard.png) and [benchmark](BENCHMARK.md) document rehearsal results. The live Hindsight recording still needs the account checks below.

## Conditions for recording a cloud run

Use the [provider validation guide](PHASE_6.md) first. The screenshots in the repository show an offline rehearsal. A live recording requires independently verified free-only Hindsight access, a configured free Groq account, strict cloud mode and actual Hindsight fact IDs. During B, show **Original Groq ranking** on both lab cards and distinguish it from the final action order. Do not claim an improvement if both arms tie. In Memory explorer, show **Hindsight document** and **Fact ID** on the same recall link.

The first server startup shows **Cloud unverified** until actual provider operations succeed. The badge can change to **Live cloud mode** after the first successful ranking and recall. A status check does not establish fact retrieval. If an operation fails, show the error and resume when the provider is available. Use the separate offline rehearsal only with the offline label.

## Choose the evidence source

| Mode | What the audience can verify |
| --- | --- |
| Local rehearsal | The plan says **Signal rules**. Memory uses SQLite. The database scenario consistently favors raising the limit without history. This is a reproducible rules comparison. |
| Hindsight and Groq | Only describe this as an LLM comparison when both cards display the same Groq model and no provider warnings. The model may already suggest the correct action without history. |

For a cloud recording, first follow [provider setup](CONFIGURATION.md). Leave the promotion unused. Confirm sufficient free-only coverage for every request and for persisted storage. After the guarded activation succeeds, stop the main server on port 8000 and run `AEGIS_ENV=judges AEGIS_DB=.runtime/judges.db ./scripts/start.sh` with strict cloud settings. Use the [main console](http://127.0.0.1:8000/). The rehearsal launcher always stays offline. Open **Settings → Check connections**. A connection check alone proves neither retention nor retrieval. Keep the same database and environment throughout A, B and C.

### Create case A before the timed segment

1. In [Incident simulator](http://127.0.0.1:8042/#simulator) on the rehearsal server, or the same page on the eligible cloud console, select **Database connection exhaustion** for `checkout-api`. Leave **Workload** at **Requests + batch**. Uncheck **Use incident memory** and click **Trigger incident**. Note the real incident ID.
2. Under **Recovery plan**, expand **Raise connection limit** and choose **Approve**. This intentional trial only affects the simulator. Capture the failed attempt and continuing alert.
3. Expand **Pause batch jobs and drain idle transactions** and approve. Inspect the new readings under **Health checks passed**. Enter “Check batch transaction age before expanding the pool.” Click **Verify recovery**. The note stays local.
4. Confirm **Saved locally**. Cloud runs also require **Hindsight · Retained**. If unconfirmed, inspect the timeline, check connectivity and verified free coverage, then use **Save to Hindsight** if appropriate. In **Memory explorer**, select A and inspect both attempts. Save this view for the recording.

## Operator-led one-minute script for an eligible live run

Capture a 16:9 browser window with legible labels, hidden notifications and no account screens. Use the actual incident IDs throughout. Record complete operations, then trim waiting time with a visible “wait shortened” caption. Keep an unedited copy. The narration below assumes the displayed results support it.

| Time | Screen action | Voiceover |
| --- | --- | --- |
| 00–07 | Trigger B with the same scenario and memory off. Frame the alert, highlighted checkout rack and original logs. | “Checkout is timing out again. The connection pool is full. This is a controlled simulation.” |
| 07–15 | **Compare modes → Run comparison**. Focus on **Baseline**, its engine and **First check**. | “With no history, the planner checks capacity and suggests raising the limit. That sounds reasonable.” |
| 15–25 | Show **AEGIS AI**, source, A’s ID and its new first check. | “With memory, the same snapshot points to a verified case. Raising the limit failed. Check which batch workers are holding transactions open.” |
| 25–34 | **Open incident room**. Enable **Memory**, click **Reanalyze**, then open **Historical evidence → Compare signals**. | “Here’s the earlier incident, what changed, and the action that actually restored service.” |
| 34–44 | Expand **Pause batch jobs and drain idle transactions**. Click **Approve**. Frame the before and after readings. | “I approve the simulated recovery. The health checks now pass. I still have to verify the result.” |
| 44–51 | **Verify recovery**. Hold on the actual storage status and B’s ID. | “My confirmation records a new outcome. We can see exactly where it was saved.” |
| 51–60 | Trigger C with memory enabled. Show B under **Historical evidence** if returned and the warning on the previous failure. | “The next incident can cite this recovery and flag the failed approach. The evidence changed. The model weights stayed the same.” |

**Adjust the narration to the run.** Say “Hindsight returned this fact” only with the Hindsight source and actual fact ID visible. For local runs, label the recording “Offline rehearsal · SQLite and signal rules.” If the baseline already ranks the recovery first, say “The plans agree. Only the memory-enabled plan cites why the alternative failed.” If C retrieves only A, identify A and say B has yet to appear. If recall is empty or a fallback appears, show that state and explain it. Keep cloud and local rehearsals in separate recordings.

## Longer technical walkthrough

| Time | Demonstration | Evidence for judges |
| --- | --- | --- |
| 0–1 min | Open **Command center**, select the checkout rack, isolate its paths and preview an orders database outage. Restore the simulation and reproduce A. | Detection thresholds operate on synthetic metrics. **Service logs** distinguishes live samples from original observations. |
| 1–2 min | Reject a candidate, then run the failed and successful trials from A. Pause before verification. | **Incident timeline** records rejection separately from execution. **Recovered** still awaits human review. |
| 2–3 min | Verify A. Scrub from the initial fault through the failed trial to the restored probe. Download the report and restart using the same configuration. | A survives restart. Explain that amber paths show possible exposure. Show retention status separately. Trace the document ID in `backend/aegis/providers.py`. |
| 3–4 min | Trigger B with memory enabled. Open **Historical evidence** and **Compare signals**. | Inspect matched terms, metric differences, storage source and ID. AEGIS joins returned document IDs to verified records within the selected environment. |
| 4–5 min | Run B through the lab. Expand both recommendation lists. | The same observations and candidate actions reach both planners. Earlier verified outcomes enter only the memory arm. Projected attempts equal the effective action’s position in the ranking. |
| 5–6 min | Verify B, trigger C and open **Memory explorer → Recall evidence**. Select a graph node. If available, click **Reflect with Hindsight**. | A scoped reflection is an unverified synthesis. Compare it with the recorded outcomes. Distinguish dependency edges from actual retrieval links. |
| 6–7 min | Open **Reports & analytics**. Check **Recurring risks**. Trigger **Hospital appointment outage** for a different service. | The repeated confirmed checkout cause is visible. Review whether any checkout record passed the new case’s relevance checks. Explain unexpected matches or misses. |

Close with the main limitation. The simulator assigns one effective action per workload. Real incidents can have multiple interacting causes. Recovery time includes operator decisions, and this exercise establishes no production speedup.

## Optional challenge for judges

After A has been verified, trigger the database scenario with **Workload → Requests only** and memory enabled. The timeout remains. The sensor log now reports zero batch sessions. Inspect **Historical evidence** for an exclusion message if A was retrieved. Approve **Raise connection limit** to see a different recovery under changed conditions. This probe is separate from the 30 benchmark pairs.
