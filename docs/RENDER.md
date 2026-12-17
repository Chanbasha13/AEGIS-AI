# Render Free demo

The [Blueprint](../render.yaml) on `main` defines one Python web service on the Free plan. FastAPI serves the React build and API on the same origin. Automatic deployments are off. There is no separate static site, worker, disk or managed database.

## Before creating a service

To keep spending at ₹0, use only a workspace without a payment method and with enough included build minutes, bandwidth and free instance hours. If you cannot confirm these conditions without opening billing, stay local. Stop if asked for payment details, an upgrade or a paid resource. Free compute alone does not cap all workspace charges. Read [Render’s free limits](https://render.com/docs/free).

## Setup

1. In the Render Dashboard choose **New → Blueprint** and select the AEGIS-AI repository and `main`. Leave the root at the repository root. Review the proposed service and confirm **Free** before creating it. Creation starts a build.
2. The Blueprint pins Python and Node, installs the locked dependencies, builds the console and starts one Uvicorn worker on `0.0.0.0` using `PORT` (fallback 10000). [Render native runtimes](https://render.com/docs/native-runtimes) include Node and npm. If configuring manually, copy the build and start commands and version settings from the Blueprint.
3. Render supplies `RENDER_EXTERNAL_HOSTNAME` and `PORT`. Keep the default `onrender.com` address. Do not attach a custom domain. [Render health checks](https://render.com/docs/health-checks) may send a verified custom domain as the Host, which this allowlist rejects.
4. The Blueprint generates `AEGIS_DEMO_PASSWORD`. Obtain it privately from the service environment. For manual setup, supply a unique random value of at least 16 characters. A missing or short password, invalid hostname or missing frontend build prevents startup. Never place passwords in URLs, source, screenshots or `VITE_*` variables.
5. Set the health check path to `/api/health` if configuring manually. Open the HTTPS service URL and sign into the browser prompt with username **aegis** and the generated password. Render terminates TLS before forwarding to Uvicorn. Use a private window and close it after the demo. Rotate the password after review.

## Verification and limitations

- In an anonymous session, `GET /api/health` should return HTTP 200 with only `{"status":"ready","simulation":true}`. The same path supports HEAD. All other routes, including scripts, textures, API calls, report downloads and OpenAPI JSON, require authentication. Anonymous requests return 401. Untrusted hosts return 400.
- Open **Settings**. Confirm **Offline fallback mode**, missing provider keys and zero calls. The connection check reports disabled cloud access. Simulate checkout exhaustion, approve a recovery, verify it and repeat the scenario. Expect only SQLite citations.
- Everyone with the password shares a temporary simulation. Reviewers can see feedback, approve simulated changes, download reports and reset history. Use synthetic notes only. Render Free may spin down after 15 idle minutes. SQLite data can disappear on sleep, restart or redeploy. Download reports first.
- Render skips the project environment file and ignores cloud settings, provider keys, local organization and database overrides. It uses the `demo / public-simulation` scope and a dedicated ephemeral SQLite file. The provider layer refuses SDK sessions on Render. CDN-backed Swagger and ReDoc viewers remain local. The protected schema is available at `/openapi.json`.
- For persistent history use [local startup](../README.md#fresh-local-installation). Keep any [live Hindsight and Groq setup](PHASE_6.md) on loopback with separate credentials and verified free access. Do not set Render platform variables locally.
