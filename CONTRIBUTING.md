# Contributing to AEGIS AI

Start with [local installation](README.md#fresh-local-installation) and [the design](docs/ARCHITECTURE.md). The offline profile is sufficient for routine development. Keep production data and provider keys out of fixtures.

## Changes and tests

1. Describe the incident, expected result and smallest reproducible synthetic example.
2. For planner changes, add a test that distinguishes observations from the simulator’s answer key. Cover an earlier failure or a misleading historical match.
3. For interface changes, check keyboard operation, reduced motion, phone widths and WebGL fallback. Equipment labels and citations must be traceable to the underlying record.
4. For provider work, test with intercepted transports. Treat a live run as a separate, optional activity subject to [free-access verification](docs/PHASE_6.md).
5. Run the checks from the repository root.

```sh
AEGIS_CLOUD=false AEGIS_LIVE_TEST=false .venv/bin/python -m pytest -q
.venv/bin/python scripts/benchmark.py | cmp - docs/benchmark.json
(cd frontend && npm run build && npm test)
git diff --check
.venv/bin/python scripts/check_secrets.py --history
```

Chrome tests use a disposable simulator on port 8041 and regenerate screenshots. Review the changes. Include refreshed images only for intentional visual changes. Explain any changes to measured results, including regressions and ties. Cite licenses for new assets. See [the security policy](SECURITY.md) for private reports.
