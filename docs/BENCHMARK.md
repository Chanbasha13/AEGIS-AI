# AEGIS AI paired benchmark

**Reproduced locally on 17 December 2026.** The two arms used the same deterministic signal rules. The memory arm retrieved verified outcomes from SQLite. The [trial data](benchmark.json) contains every first choice, score, cited case ID and historical action outcome.

**Live status on 17 December 2026** — The project key fields were empty and remaining free-only access could not be verified. The advertised promo is outside the permitted setup flow. No live run was started. There are no measured Groq or Hindsight Cloud scores, latencies, token counts or charges to report. The cloud path was tested with local transport stubs.

## Offline results

Across 30 paired simulations, memory improved the effective action's rank in 5 cases. The other 25 rankings stayed the same. No pairs were excluded. Repeating the benchmark produced byte-identical JSON, including after the replay cutoff was tightened. Only records with a verification timestamp on or after their own detection and strictly before the replayed detection qualify.

| Cohort | Mode | Top cause matched | First action failed before | Pairs citing history | Mean effective action rank | Total simulated attempts |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Repeated families | Baseline | 13/18 | 5 | 0 | 1.278 | 23 |
| Repeated families | Memory | 18/18 | 0 | 18 | 1.000 | 18 |
| Held-out families | Baseline | 10/12 | 0 | 0 | 1.167 | 14 |
| Held-out families | Memory | 10/12 | 0 | 0 | 1.167 | 14 |
| All | Baseline | 23/30 | 5 | 0 | 1.233 | 37 |
| All | Memory | 28/30 | 0 | 18 | 1.067 | 32 |

The 17 December rerun matched SHA-256 `cfb5ce6e14c195385d16a694e6b22f01135271aa0bc317014cc2696d4330ac14` for `docs/benchmark.json`.

Three database replays changed the leading action from raising the connection limit to pausing batch jobs and draining idle transactions. Two payment replays changed from switching processors to controlling retries and reconciling pending IDs. Both modes missed the leading cause in service crash seeds 101 and 103. Neither used any history in the held-out families.

## Reproduce offline

From the repository root with backend dependencies installed, run the following commands.

```sh
.venv/bin/python scripts/benchmark.py
.venv/bin/python scripts/benchmark.py | cmp - docs/benchmark.json
```

The second command prints nothing on an exact match. On this Mac a separate timed run took 0.78 s and used 96,272,384 bytes peak process RSS. Those measurements cover the whole offline command, including startup. The default run explicitly disables both cloud providers even if the application has credentials. It creates a temporary database, closes and reopens it to load verified history, then removes the temporary files. Your dashboard history is untouched.

On 16 December, the saved offline JSON matched the new output byte for byte. All 19 tests in the following two files passed. They cover scoring, time cutoffs, provider accounting, isolation, consent checks, interrupted runs and failure handling. They use local fixtures and SDK transport stubs.

```sh
.venv/bin/pytest -q backend/tests/test_benchmark.py backend/tests/test_evaluation.py
```

## Protocol

1. Seed one synthetic incident per repeated family using seed 0. The families are database, CPU, memory, disk, gateway and payment. Try candidate actions in catalog order until the simulator returns a healthy recovery. The test harness confirms the outcome automatically and records successes and failures.
2. Freeze these six records. Keep network, crash, deployment and hospital incidents entirely out of history. Every family receives three fresh sensor windows from seeds 101, 102 and 103. Test outcomes never enter memory.
3. Run the [same paired evaluator as the learning lab](../backend/aegis/evaluation.py). Both arms receive the same detection snapshot and candidate diagnostics, without the simulator answer or attempted actions. Only the memory arm can use verified history available before detection.
4. Compare the top hypothesis to the confirmed simulator cause. Flag the first recommendation if it failed in any similar prior case, even when retrieval missed that case. Count evidence by distinct incident ID. Rank 1 means the effective action came first.
5. Check the projected attempts by executing each plan's ordered actions on separate in-memory simulator copies. The count equals the successful action's rank because each scenario has one effective action. These are two views of the same result.

Each family has a fixed solution within this benchmark. The separate requests-only database challenge in the simulator is tested outside this cohort. Different seeds vary telemetry and, in some families, the visible log window. Repeated cases therefore favor reuse. The three trials per family are correlated. These results demonstrate retrieval behavior on synthetic recurrences and provide no evidence of improvement on unseen families. They do not establish production accuracy, response time savings or model retraining.

## Live benchmark instructions

The [benchmark runner](../scripts/benchmark.py) requests `openai/gpt-oss-120b` with identical generation settings in both arms. It runs the baseline first, then queries Hindsight and ranks the memory-enabled plan. Retrieval and the planner's verified-outcome weighting both contribute to that plan. Raw model choices are reported separately.

### Check free coverage first

1. Follow [the configuration guide](CONFIGURATION.md) to put both private API keys in the root `.env`. Keep credentials out of shell arguments, screenshots and Git.
2. Verify sufficient free-only access, including storage, through the [allowed account checks](PHASE_6.md) and the [Groq organization limits](https://console.groq.com/settings/limits). Leave the promotion unused.
3. Use the guarded setup utility only after confirming the run cannot result in a charge. The flag records the operator’s confirmation. It does not independently check account allowances.

Choose one command after these checks. The first runs a single database pair with seed 101. The second runs the full schedule. Both create a new isolated bank, so doing both consumes additional quota.

```sh
.venv/bin/python scripts/benchmark.py --cloud --confirm-free-quota --pairs 1
```

```sh
.venv/bin/python scripts/benchmark.py --cloud --confirm-free-quota
```

| Schedule | Hindsight retains | Hindsight recalls | Groq completions |
| --- | ---: | ---: | ---: |
| One pair | 1 | 1 | 2 |
| Full 30 pairs | 6 | 30 | 60 |

These are planned requests. A failure can stop the run early. The runner waits five seconds after each retain and 65 seconds between pairs. Allow roughly 32 minutes plus provider latency for a full run. The benchmark does not request reflection.

`--pairs N` selects the first 1–30 pairs in schedule order. For each seed, the six repeated families precede the four held-out families in the order listed above. Only selected repeated families contribute historical records. A short run checks integration and can omit entire cohorts. Compare results across runs only when the schedule and history match.

### Read a live report

- **Relevance** — `first_action_effective` measures whether the first action restored simulated service. `reciprocal_rank` is one divided by the effective action's rank. Higher mean reciprocal rank means the solution appears earlier.
- **Model and planner** — `model_first_action` and `model_effective_rank` record Groq's choice before the planner applies verified successes and failures. Compare them with `first_action` and `rank`. The aggregate `planner_changed_first_action` counts differences.
- **Paired changes** — `new_correct_causes` and `lost_correct_causes` count changes in top-cause correctness in either direction. `attempts_saved` subtracts memory-enabled attempts from baseline attempts. Negative values mean more attempts. Read `repeated` and `unseen` separately to distinguish reuse from transfer.
- **Evidence** — `attribution` records Hindsight fact IDs and synthetic document IDs for matching cases that entered the plan. The evaluator excludes the current case, other environments, unverified records and outcomes verified at or after detection. The baseline receives no history. A successful recall with no suitable match stays in the denominator.
- **Latency** — `response_ms` measures elapsed time for each planner call, including its provider requests. It excludes pacing delays, initial history preparation and simulated recovery. Summaries show the mean, median and nearest-rank 95th percentile. `mean_added_response_ms` subtracts baseline time from memory-enabled time. Requests run in a fixed order, and network conditions can vary.
- **Usage** — `history_usage` covers seed retention. Each arm and trial has a `usage` delta. `usage_total` covers the whole run, including preparation and failed operations. Arm summaries include completed pairs only. Provider totals such as `groq_calls` overlap operation counters such as `groq_rank_calls`. Count either view once. Counters ending in `_calls`, `_errors` and `_ms` track SDK attempts, failures and cumulative client elapsed milliseconds. Token fields reflect available SDK usage. Missing counters may be unreported or unchanged. A token total already includes its components. These counters cannot establish remaining credit.

### Checkpoints, failures and privacy

The runner prints the bank ID and writes an owner-only report under `.runtime/benchmark-cloud-<bank>.json`. The directory is ignored by Git. The report includes synthetic action IDs, timings, counters and evidence identifiers. It omits secrets, prompts, free-text engineer feedback, recalled text and raw provider errors.

The runner saves progress atomically after each completed pair. Authentication errors, rate limits, unconfirmed retention and degraded providers stop the run with a nonzero exit. Strict cloud mode prevents a switch to local inference or history. Failed pairs are excluded from scores. A graceful interruption saves completed results with status `interrupted`. An abrupt process exit can leave the last `running` checkpoint. Treat a run as complete only when `status` is `complete`, `all.pairs` equals `planned_pairs` and `all.excluded` is zero.

A new invocation starts from scratch. Review the private checkpoint before retrying. Remove each temporary benchmark bank through the [Hindsight console](https://ui.hindsight.ai/) when finished, including after interrupted runs, to avoid ongoing storage. The dashboard bank remains separate.
