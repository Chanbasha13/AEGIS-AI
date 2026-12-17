# Security policy

## Supported scope

The default installation is a local, single-operator simulator. Use synthetic logs, feedback and identifiers only. Keep development and live provider sessions on loopback. Never connect recovery actions to real systems. Organization and environment names partition history. They provide no access control.

The [Render demo](docs/RENDER.md) requires HTTP Basic authentication over HTTPS and forces offline operation. Only the health probe is anonymous. All password holders share access to the same temporary data and can reset it. Rotate the generated password after review and keep provider keys off Render. This shared demo is unsuitable for private data or production use.

## Reporting a problem

Use GitHub's private vulnerability reporting option under **Security** when available. If unavailable, request a private contact channel from the maintainer without posting details. Include the version, affected component, expected behavior and minimal reproduction using synthetic data. Exclude tokens, local paths, browser profiles, personal data and private incident records.

## Operating safely

- Leave cloud mode off until you have verified allowed use and free-only limits. Enabling cloud mode may transmit synthetic observations and verified facts. Engineer feedback remains local.
- Store credentials only in the ignored root environment file or the server environment. Never use frontend environment variables for keys. Treat the SQLite file, local reports and any provider evidence as private.
- Keep the approval step, version checks and strict provider failure handling enabled. Missing Hindsight evidence and empty recall are different outcomes. A reflection always requires human review.
- Use `.venv/bin/python scripts/check_secrets.py --history` before sharing. Check staged diffs and inspect media manually. The pattern scan cannot establish complete absence of secrets.
- If a secret appears in version control, stop publication, revoke or rotate it at the provider, investigate exposure, and coordinate remediation before sharing history. Deleting the current line leaves previous commits intact.
- Reset clears local history in the selected scope. Remote documents require separate cleanup.
