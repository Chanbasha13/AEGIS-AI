# Live validation under the ₹0 constraint

**Release 1.0 · Live validation pending.** The public demonstration uses SQLite and local signal rules. Live Hindsight persistence, recall and reflection, authenticated Groq rankings, live benchmark results and live screenshots remain unverified. SDK tests and connection checks cannot establish those outcomes. The [Band development task](BAND.md) has separate evidence requirements.

Keep the event promotion unused because redemption requires billing access. Do not open billing pages, enter payment details, start trials, enable paid services, buy credits, upgrade or enable automatic recharge. No project script redeems a promotion or verifies a financial balance.

## Check eligibility without billing access

| Service | Where to check | What must be established |
| --- | --- | --- |
| Hindsight Cloud | [Official overview](https://hindsight.ai/oss/), [organization settings](https://docs.hindsight.ai/cloud/settings/) and [usage analytics](https://docs.hindsight.ai/cloud/usage-analytics/) | Confirm the actual remaining allowance for this organization, including storage. An advertised signup grant or past usage does not establish available credit or prevent charges. |
| Groq | [Free plan limits](https://console.groq.com/docs/rate-limits) and [organization limits](https://console.groq.com/settings/limits) | Confirm a Free organization with sufficient request and token headroom for `openai/gpt-oss-120b`. Include other activity under the same organization. |

**Keep cloud mode off** unless both providers can independently establish free-only access, sufficient remaining allowance for the entire run including storage, and no possibility of paid usage. Stop if a payment instrument or upgrade is required. A working API key and a successful connection probe cannot establish these conditions.

If eligibility is unclear, the [Hindsight community](https://hindsight.ai/slack) may be able to explain how to check free access and storage coverage without opening billing. Never share account details, API keys or logs in a community channel.

## Self-hosting limitations

The adapter targets Hindsight Cloud. An [open-source installation](https://hindsight.ai/oss/developer/installation) would require a separate loopback endpoint, isolated storage, capacity for the database and embedding model, verified free inference and a new end-to-end test. The [no-LLM configuration](https://hindsight.ai/oss/developer/configuration) omits fact extraction and reflection. The [offline walkthrough](DEMO.md) runs without that infrastructure. SQLite alone cannot satisfy the Hindsight requirement.

## Conditional validation sequence

Use these steps **only after all free-access conditions above are verified**. Otherwise stay in [offline mode](CONFIGURATION.md).

1. Follow [Hindsight setup](https://docs.hindsight.ai/cloud/getting-started/) for an eligible account. Use **Connect → Create API Key**. A short-lived [scoped key](https://docs.hindsight.ai/cloud/api-keys/) must cover the intended demo bank. The validator and benchmark each need separate temporary banks. Verify permissions before attempting them.
2. In a verified Groq Free organization, select **Create API Key** on the [keys page](https://console.groq.com/keys). Save both credentials directly to the private root `.env`. Keep cloud mode off during preparation.
3. The confirmation flag below records the operator’s assessment. It cannot check or enforce a free allowance. The first command probes both credentials and enables strict mode only if both succeed. The second runs the isolated validation.

```sh
.venv/bin/python scripts/enable_cloud.py --confirm-free-quota
.venv/bin/python scripts/validate_live.py --confirm-free-quota
```

4. Inspect `.runtime/live-validation/<run>/report.json`. A successful run requires a verified retained incident, recall of its document ID after a process restart, a scoped reflection, two Groq rankings and a failed-action warning. A tie or worse result is valid evidence. Keep any failed report.
5. Restart with `./scripts/start.sh` and follow the [demo](DEMO.md) in its separate database. **Settings → Check connections** only probes access. Confirm a real retention acknowledgement, a recalled fact ID, its verified source case and the model on both lab cards. Treat reflection as an unverified synthesis.
6. For the [benchmark](BENCHMARK.md), budget separately for validation, demonstrations, previous organization usage and storage. A single pair with `--pairs 1` requests two Groq completions, one Hindsight retain and one recall. Label this a limited integration check. The complete 30-pair schedule can require 60 completions, six retains and 30 recalls. Stop on uncertainty. Remove temporary validation and benchmark banks after reviewing evidence to prevent ongoing storage.

## Evidence and submission

The following local capture commands inspect an existing console at port 8000. Capture requires genuine strict live evidence and a matching verified document. The tool masks private operator fields and writes images under `.runtime/live-screenshots/`.

```sh
node frontend/capture-live.mjs --check
node frontend/capture-live.mjs --capture
```

Review screenshots locally. Keep offline and live results separate. Compare the [submission checklist](SUBMISSION.md) with the organizer’s final rules and [event listing](https://devnovate.co/event/hack-with-hyderabad-40/team-formation). Only reviewed, redacted evidence belongs in public release materials. Keep raw validation files private. The team handles the hackathon submission separately.
