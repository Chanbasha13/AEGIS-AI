"""Check the private .env credentials before enabling strict cloud mode.

Run after entering keys locally and checking verified free-only access.
No credentials are accepted as command-line options or printed to the terminal.
"""
import argparse
import asyncio
import os
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from aegis.config import Settings
from aegis.providers import Providers


async def enable(path: Path) -> bool:
    if path.is_symlink() or not path.is_file():
        print("Expected a private, regular .env file in the project root.")
        return False
    original = path.read_text()
    values = dotenv_values(path, interpolate=False)
    keys = ("HINDSIGHT_API_KEY", "GROQ_API_KEY")
    if not all((values.get(key) or "").strip() for key in keys):
        print("Both API keys must be saved in .env before enabling cloud mode.")
        return False
    for key in (*keys, "AEGIS_CLOUD", "AEGIS_REQUIRE_LIVE", "AEGIS_ENV", "AEGIS_ORG"):
        if key in os.environ and os.environ[key] != values.get(key):
            print(f"Resolve the shell override for {key} before continuing.")
            return False
    settings = Settings(cloud=True, strict=True, hindsight=values[keys[0]], groq=values[keys[1]],
                        org=values.get("AEGIS_ORG", "demo"), environment=values.get("AEGIS_ENV", "simulation"))
    status = await Providers(settings).probe()
    for key, value in status.items():
        print(f"{key} · {value}")
    if any(status.get(k) != "connected" for k in ("groq", "hindsight")):
        print("Connection checks incomplete. Configuration unchanged.")
        return False
    lines = [line for line in original.splitlines()
             if not re.match(r"^\s*(?:export\s+)?AEGIS_(?:CLOUD|REQUIRE_LIVE)\s*=", line)]
    lines.extend(["AEGIS_CLOUD=true", "AEGIS_REQUIRE_LIVE=true"])
    if path.is_symlink() or path.read_text() != original:
        print("The settings changed during verification. Check them before trying again.")
        return False
    # A private, gitignored sibling keeps the replacement on the same filesystem.
    with NamedTemporaryFile("w", dir=path.parent, prefix=".env.", delete=False) as tmp:
        tmp.write("\n".join(lines) + "\n")
    staged = Path(tmp.name)
    try:
        staged.replace(path)
    finally:
        staged.unlink(missing_ok=True)
    print("Strict cloud mode enabled. Restart AEGIS to load the settings.")
    return True


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--confirm-free-quota", action="store_true", required=True,
                        help="Confirm both services are free-only and cover all calls and storage without charges.")
    parser.parse_args(argv)
    try:
        return 0 if asyncio.run(enable(ROOT / ".env")) else 1
    except (OSError, ValueError):
        print("Could not check the private settings. No credential values were logged.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
