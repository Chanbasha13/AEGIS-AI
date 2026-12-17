"""Offline release checks. Never echo a matching line, path or credential."""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RULES = [
    rb"\b(?:gsk_|sk-|github_pat_|gh[oprsu]_|hs_|hsk_|xox[baprs]-|npm_)[a-zA-Z0-9_-]{20,}",
    rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    rb"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    rb"(?im)^[ \t]*(?:export\s+)?(?:HINDSIGHT_API_KEY|GROQ_API_KEY|AEGIS_DEMO_PASSWORD|GH_TOKEN|GITHUB_TOKEN|"
    rb"OPENAI_API_KEY|BAND_API_KEY|AWS_SECRET_ACCESS_KEY)[ \t]*=[ \t]*['\"]?[^\s#'\"$]+",
    rb"(?i)https?://[^\s/:@]+:[^\s/@]+@[a-z0-9.-]+",
    rb"(?i)authorization:\s*bearer\s+[a-z0-9._~-]{20,}",
]
PATTERNS = [re.compile(pattern) for pattern in RULES]
PRIVATE = {".venv", ".runtime", "node_modules", ".pytest_cache", "__pycache__", "dist",
           ".aws", ".ssh", "playwright-report", "test-results", ".codex"}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def restricted(name):
    file = Path(name)
    return (bool(PRIVATE.intersection(file.parts)) or
            (file.name.startswith(".env") and file.name != ".env.example") or
            file.suffix.lower() in {".db", ".sqlite", ".sqlite3", ".key", ".pem", ".log",
                                    ".p12", ".bundle", ".pfx"})


def check(data, label):
    if any(rule.search(data) for rule in PATTERNS):
        raise SystemExit(f"Potential credential in {label}. Publication blocked. Review privately.")


def inspect_files():
    paths = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split(b"\0")
    count = 0
    for raw in filter(None, paths):
        name = raw.decode(errors="surrogateescape")
        file = ROOT / name
        if restricted(name) or file.is_symlink():
            raise SystemExit("Private file or symlink in release set. Review privately.")
        check(raw, "a file name")
        if file.is_file():
            check(file.read_bytes(), "working files")
            count += 1
    return count


def inspect_objects(history):
    # Include the index even if the working file was changed after git add.
    entries = git("ls-files", "--stage", "-z").split(b"\0")
    objects = {line.split(b" ", 2)[1] for line in entries if line}
    if history:
        objects.update(git("rev-list", "--objects", "--all", "--no-object-names").splitlines())
    with subprocess.Popen(["git", "cat-file", "--batch"], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
        for oid in sorted(objects):
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            header = reader.stdout.readline().split()
            if len(header) != 3:
                raise SystemExit("Unreadable Git object. Publication blocked.")
            _, kind, size = header
            data = reader.stdout.read(int(size))
            if len(data) != int(size) or reader.stdout.read(1) != b"\n":
                raise SystemExit("Incomplete Git object. Publication blocked.")
            if kind == b"tree":
                # Names are NUL terminated, followed by a binary object id.
                while data:
                    entry, _, rest = data.partition(b"\0")
                    mode, name = entry.split(b" ", 1)
                    if mode == b"120000" or restricted(name.decode(errors="surrogateescape")):
                        raise SystemExit("Private path in Git history. Review before publication.")
                    check(name, "a Git path")
                    data = rest[len(oid) // 2:]
            else:
                check(data, "Git object " + oid[:10].decode())
        reader.stdin.close()
        if reader.wait():
            raise SystemExit("Git object scan failed.")
    return len(objects)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--history", action="store_true", help="Also inspect objects reachable from all refs")
    args = cli.parse_args()
    files = inspect_files()
    objects = inspect_objects(args.history)
    print(f"Checked {files} working files and {objects} distinct Git objects. No matching credentials.")
