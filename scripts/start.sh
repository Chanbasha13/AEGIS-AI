#!/bin/bash
# One process serves the built console, API and local SQLite store.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! test -x .venv/bin/python || ! test -d frontend/node_modules; then
  echo "Dependencies unavailable. Mount the development volume or follow the fresh install steps in README.md." >&2
  exit 1
fi
if ! test -f frontend/dist/index.html || test "${1:-}" = "--build"; then
  (cd frontend && npm run build)
fi
exec .venv/bin/python -m uvicorn aegis.main:app --app-dir backend --host 127.0.0.1 --port 8000
