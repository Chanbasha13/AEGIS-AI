#!/bin/bash
# Keep the timed rehearsal separate from the operator's normal history.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! test -x .venv/bin/python || ! test -d frontend/node_modules; then
  echo "Mount the project dependencies or follow README.md." >&2
  exit 1
fi
if ! test -f frontend/dist/index.html; then
  (cd frontend && npm run build)
fi
export AEGIS_CLOUD=false AEGIS_ORG=rehearsal AEGIS_ENV=checkout
export HINDSIGHT_API_KEY='' GROQ_API_KEY=''
export AEGIS_DB=.runtime/rehearsal-checkout.db
exec .venv/bin/python -m uvicorn aegis.main:app --app-dir backend --host 127.0.0.1 --port 8042
