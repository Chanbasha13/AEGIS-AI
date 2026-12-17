# Local configuration

**Use the offline profile by default.** AEGIS runs the simulator, signal rules, SQLite history and paired replays without a provider account. For the current ₹0 boundary and outstanding live requirements, see the [free-access review](PHASE_6.md).

From the repository root, after [installation](../README.md), start an explicitly offline session with the following command.

```sh
AEGIS_CLOUD=false ./scripts/start.sh
```

An exported shell variable takes precedence over the environment file. Keep `AEGIS_CLOUD=false` in the root `.env` as well. Switching off **Use incident memory** changes the analysis. It does **not** disable provider traffic when cloud mode is enabled.

The optional `./scripts/rehearse.sh` launcher forces offline mode, clears both keys for its child process and binds port 8042 using `.runtime/rehearsal-checkout.db`. It leaves the main workspace and private settings intact.

## Server settings

The [Render demo](RENDER.md) enforces its own offline policy. The settings below describe local operation. Leave Render platform variables unset locally.

Copy `.env.example` only on a fresh install. Keep `.env` owner-only and outside Git. The server reads it on startup. Restart after editing it. Keep secrets out of the browser, frontend code, command arguments, screenshots, chat, logs and Band tasks.

| Variable | Local setting and effect |
| --- | --- |
| `AEGIS_DEMO_PASSWORD` | Blank by default locally. Setting it requires browser authentication with username `aegis`. The Blueprint generates a required secret on Render. |
| `AEGIS_ORG` | Defaults to `demo`. Use a non-sensitive organization label. |
| `AEGIS_ENV` | Defaults to `simulation`. Each organization and environment pair has a separate history and bank identifier. |
| `AEGIS_DB` | Optional SQLite path. Defaults to `.runtime/aegis.db`. Reuse the same database and scope to demonstrate persistence. |
| `AEGIS_CLOUD` | Defaults to `false`. Leave off unless the [free-access conditions](PHASE_6.md) are met. |
| `AEGIS_REQUIRE_LIVE` | Keep `true`. In cloud mode, analysis stops on a missing provider or failed request. A verified local outcome may still be saved if retention fails. |
| `HINDSIGHT_API_KEY` | Leave empty offline. For a confirmed free deployment only, use a short-lived [Hindsight key](https://docs.hindsight.ai/cloud/api-keys/) with access to the intended banks. |
| `GROQ_API_KEY` | Leave empty offline. For a confirmed free deployment only, use a dedicated key from a [Groq Free organization](https://console.groq.com/keys). |

The server uses the [official Hindsight Cloud API](https://docs.hindsight.ai/cloud/api-integration/) and asks Groq for [structured rankings](https://console.groq.com/docs/structured-outputs) with `openai/gpt-oss-120b`. Enabled providers receive synthetic observations and relevant case facts. Free-text engineer notes stay local. Resetting the local database leaves remote data intact.

## Band Desktop

Band Desktop was used to coordinate the [release security task](BAND.md). Running the simulator requires no Band account. To use Band for development, follow its [installation guide](https://docs.band.ai/band-desktop/install) and check **Settings → Band ID**. Use private tasks and keep secrets and logs outside the task board.
