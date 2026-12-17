# Changelog

## 1.0.0 · 17 December 2026

First public source release of the AEGIS AI incident response simulator.

- Ten synthetic fault families with versioned recovery approvals, independent health probes and engineer verification.
- Eight connected screens, including the navigable rack hall, replay, evidence graph and comparison lab. A map supports devices without WebGL 2.
- Persistent SQLite history, downloadable postmortems and a deterministic 30-pair benchmark.
- Optional Hindsight retain, recall and scoped reflection plus Groq rankings. The release rejects invented incident references and separates observed sources from session configuration.
- Private release checks for staged, historical and binary data. The authenticated [Band development task](docs/BAND.md) records this work.

### Evidence and limits

[Validation](docs/TESTING.md) recorded 84 passing Python tests, one skipped live test and 18 passing Chrome workflows. [Offline results](docs/BENCHMARK.md) improved first-cause matches from 23/30 to 28/30. Held-out families tied at 10/12. No live provider results are claimed. The simulator binds to loopback and never runs recovery commands on infrastructure.
