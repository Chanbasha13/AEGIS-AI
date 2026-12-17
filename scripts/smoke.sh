#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
.venv/bin/python -B -m uvicorn aegis.main:app --app-dir backend --port 8013 --host 127.0.0.1 &
api=$!
(cd frontend && export AEGIS_DEV_API=http://127.0.0.1:8013 && exec ./node_modules/.bin/vite --configLoader native --port 5193 --strictPort) &
ui=$!
trap 'kill "$api" "$ui" 2>/dev/null || true' EXIT
for attempt in {1..40}; do
  if curl -fs http://127.0.0.1:8013/api/health && curl -fs http://127.0.0.1:5193/ | grep '<title>'; then
    curl -fsS http://127.0.0.1:5193/api/health | grep ready
    exit 0
  fi
  sleep 0.5
done
exit 1
