# AEGIS AI 1.0 · HackwithHyderabad 4.0 submission kit

**Self-Learning Critical Infrastructure Incident Response Agent**

*Every Failure Makes the System Smarter.*

[Watch the 60-second offline demo](media/AEGIS-offline.mp4) · [Read the operator and video scripts](DEMO.md) · [Inspect the benchmark](BENCHMARK.md) · [Review the architecture](ARCHITECTURE.md)

**Status.** The offline demonstration is reproducible. Band Desktop task #1 is complete. Live Hindsight and Groq evidence remains outstanding. The hackathon entry requires team review and submission.

## Elevator pitch

Checkout is down again. The last engineer raised the connection limit and it failed. AEGIS AI brings that failed attempt and the verified recovery into the next investigation. Inspect the affected equipment, trace the recommendation to its source, approve a simulated recovery and see what the next incident remembers.

## Project description

**Problem.** Engineers have minutes to respond to an outage. The clues that matter may be buried in a previous incident report, including which plausible fixes wasted time. The same alert can also have a different cause under a new workload.

**Solution.** AEGIS AI lets an operator investigate ten synthetic faults in an interactive 3D data center. Select a rack, trace dependencies, inspect the logs and compare recovery plans with history off and on. A recovery requires approval. After health checks pass, an engineer verifies the outcome. The next investigation can cite the verified case, including unsuccessful trials.

**Innovation.** A rejected idea, a failed trial and a verified recovery carry different evidence. AEGIS uses those distinctions to rank actions, warn about past failures and explain exclusions. The simulator can reproduce the same checkout symptom with no batch workers connected. In that case the earlier batch-related recovery is excluded. Judges can test both reuse and restraint.

**Architecture.** React, TypeScript and Three.js present the equipment and investigation views. FastAPI runs the simulator, version checks and planner. SQLite preserves decisions, measurements, outcomes and citations. Offline ranking uses deterministic signal rules. The cloud path uses the official Hindsight and Groq clients. The planner checks recalled document IDs against verified cases in the same scope. A scoped reflection remains an interpretation for review. Each saved plan identifies its engine and memory source.

**Potential impact.** A responder handling payment timeouts or unavailable appointment slots could see which checks helped in a similar incident. The current product operates entirely on simulated infrastructure. A next evaluation would compare read-only advice against independently reviewed, de-identified incidents, including cases where following past advice would be harmful.

## Evidence for judges

In [30 paired offline replays](benchmark.json), signal rules matched the leading cause in **23/30** cases without history and **28/30** with verified SQLite history. An action that failed previously ranked first in **5** baseline replays and **0** memory-enabled replays. All five gains came from repeated fault families. **Held-out accuracy did not improve. Both modes scored 10/12.** These measurements establish neither production time savings nor live provider performance.

| Requirement | Evidence and next action |
| --- | --- |
| Persistent Hindsight memory | The [adapter](../backend/aegis/providers.py) implements retain, recall and scoped reflection. **Pending live proof.** Follow the [provider checks](PHASE_6.md) before any authenticated run. |
| Band Desktop development use | **Completed.** [Task #1](BAND.md) coordinated the Git history guard and three offline regression tests. Show the redacted board result if requested. |
| Improvement through history | **Demonstrated offline.** [Benchmark protocol](BENCHMARK.md) and [restart validation](TESTING.md) document the local results and limitations. |
| Documented GitHub repository | [Source](https://github.com/Chanbasha13/AEGIS-AI) · [v1.0.0 release](https://github.com/Chanbasha13/AEGIS-AI/releases/tag/v1.0.0) |
| Demo, video and content | The [offline recording](media/AEGIS-offline.mp4), slide outline and scripts are ready. The article, LinkedIn and social drafts are separate private review materials. Confirm each participant’s deliverables against the final event instructions. |

## Six-slide presentation outline

| Slide | Visual | Presenter’s point |
| --- | --- | --- |
| 1 · Checkout is failing again | [Live incident room](screenshots/incident.png) | “The pool is full. Who remembers what happened the last time we raised its limit?” |
| 2 · Preserve the failed attempt | One real postmortem with both trial outcomes highlighted | A rejected action was never tested. A failed action was tested. Only a verified recovery enters incident history. |
| 3 · Trace one memory | [Architecture diagram](ARCHITECTURE.md) and a returned fact ID if available | Walk from local verification to Hindsight retain, recall and scoped reflection. Explain scope, provenance and fallback. |
| 4 · Change one variable | [Learning laboratory](screenshots/lab.png) and the [timed demonstration](DEMO.md) | Read the engine, memory source and actual ranking from both cards. Mention ties and missing evidence. |
| 5 · Inspect the decision | [Memory explorer](screenshots/memory.png) and [reports](screenshots/reports.png) | Trace the citation to a verified recovery. Use the [offline benchmark](benchmark.json) to distinguish repeated faults from held-out scenarios. Explain exclusions and the limits of simulated attempts. |
| 6 · Where this could help | [Command center](screenshots/dashboard.png) with the simulated appointment service selected during the talk | Proposed next step — evaluate read-only suggestions against de-identified, independently reviewed incident histories. No deployment or customer claims. |

Use the bundled images as offline rehearsal visuals. Add cloud evidence only from a recorded authenticated run. Show Band development evidence separately from the product architecture.

## Judging review

| Criterion from the brief | Demonstrable strength | Remaining weakness and validation |
| --- | --- | --- |
| Innovation · 30% | Incident replay separates recorded recovery from projected dependency risk. Failed attempts affect later rankings. An engineer can inspect the specific case behind a warning. | The database workload test changes the cause under similar symptoms. Other families still use a single effective action. Test additional changes before claiming generalization. |
| Hindsight memory · 25% | The official client implements retain, recall and evidence-scoped reflect. Acknowledged storage and retrieval have distinct UI states. | **Outstanding until authenticated.** Retain a synthetic case, restart, retrieve its ID in another incident and capture the actual reflection and sources. Local history cannot establish this criterion. |
| Technical implementation · 20% | Persistence, version checks, service boundaries and paired evaluation can be inspected in code and tests. | Record exact test output and provider failures. Single-operator isolation requires additional authorization controls for shared deployment. |
| User experience · 15% | Trace outcomes through the room, graph, comparison and downloadable report. | Rehearse keyboard navigation, small-screen readability and an empty or unavailable provider state on the presentation machine. |
| Real-world impact · 10% | The demo represents checkout and scheduling failures without touching live infrastructure. | Estimate no savings. Seek incident responder review of the proposed checks and measure misleading advice as well as correct advice. |

The weights describe the judging brief. No scores have been awarded.

## Judge questions and technical answers

**What exactly learns?** Verified experience changes the evidence available to the planner. The planner weighs prior success and failure under comparable conditions. Model weights stay fixed. Rejections remain timeline entries and carry no outcome weight.

**How do you prevent the simulator from leaking the answer?** The planner receives detection signals and candidate diagnostics. The simulator keeps the effective action separate for trial execution and scoring. Paired replay uses the original observations and excludes the case itself, later verifications and outcomes from other environments.

**What would prove Hindsight contributed?** Retain a verified synthetic case, restart, retrieve its document ID and fact ID on a later incident, then follow the citation back to the original actions. Show scoped reflection sources separately. The offline recording provides SQLite evidence only.

**What changes if a provider fails?** Strict mode stops on provider failure. Where fallback is enabled, inspect the saved engine, source and warnings. A mixed or degraded comparison cannot enter the live score group. A connection check alone says nothing about the quality of recall.

**How does the comparison isolate memory?** Both arms receive the same incident snapshot and recovery candidates. The offline evaluator uses identical signal rules. Only one arm can use verified history. A future cloud comparison would use the same Groq model for both arms and show its initial ranking separately from the planner’s final order.

**Can the system make an outage worse?** The product can change only simulator state. The API checks the current incident version, rejects stale approvals and disallows a second attempt of an already failed action in the same incident. A previous failure on a different case prompts review. The system can still rank the wrong cause first.

**Why did the held-out cases tie?** None of those families had a matching verified case. Both arms missed the same two crash scenarios. The benchmark measures reuse under recurrence, and its fixed solutions favor reuse. We have no evidence of broader generalization.

**What would be needed for operational use?** Start with a read-only trial. Add shared-user authentication, scoped authorization, data minimization and independent incident review. Evaluate misleading recommendations, missed causes and time to a sound first diagnostic before considering any production action.

## Team checklist

Each participant should complete the checklist below and take ownership of one or more roles. Adjust the roles to the actual team size. Check the [event listing](https://devnovate.co/event/hack-with-hyderabad-40/team-formation) and final organizer instructions for formats, deadlines and individual posting requirements.

- [ ] Describe your own contribution and cite the relevant revision, test, design or recording.
- [ ] Rehearse the failure, approval and verification sequence. Identify the source of every result you discuss.
- [ ] Review the Hindsight and Band evidence status. Claim only the tasks and provider operations you can document.
- [ ] Prepare your original contribution note, article credit and individual post draft. Check attribution and consent with a teammate.
- [ ] Check every shared asset for private data and confirm the final repository and video links. Record completion privately.

| Member | Suggested responsibility | Contribution and evidence | Draft | Peer review |
| --- | --- | --- | --- | --- |
| 1 | Demo lead | Record timed walkthrough and technical backup | □ | □ |
| 2 | Memory integration | Verify retention, citation and reflection against the same incident IDs | □ | □ |
| 3 | Simulator | Explain one failure, attempted actions and verification | □ | □ |
| 4 | Interface | Capture readable desktop and mobile views plus an empty state | □ | □ |
| 5 | Evaluation | Archive reproducible results with engine and memory source | □ | □ |
| 6 | Editorial and release | Check links, attribution, captions, permissions and privacy | □ | □ |

### Before submitting the entry

- [x] Complete the [authenticated Band Desktop task](BAND.md). Keep private account and room details out of shared evidence.
- [ ] Verify remaining free-only coverage for both providers without visiting billing pages. Leave the promotional code unused.
- [ ] Complete the Hindsight evidence sequence. Keep real provider results distinct from offline examples, mocked tests and conditional scripts.
- [x] Build and validate the release locally, check staged files and inspect media for sensitive information.
- [ ] Confirm each contributor’s name, consent, assigned work, article credit and original post draft. Keep a private list of final evidence links when available.
- [ ] Verify public GitHub access and the release assets. Keep article and social drafts unpublished until the authors approve them. The team submits the hackathon entry separately.
