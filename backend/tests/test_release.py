"""Exercise the release guard with disposable repositories, never the operator's index."""
import shutil
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize("location", ["index", "history", "file"])
def test_release_guard_rejects_private_data_without_echoing_it(tmp_path, location):
    def git(*args):
        subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                        "-c", "commit.gpgSign=false", *args], cwd=tmp_path, check=True,
                       capture_output=True)

    git("init", "-q")
    tools = tmp_path / "scripts"
    tools.mkdir()
    script = tools / "check_secrets.py"
    shutil.copyfile(Path(__file__).resolve().parents[2] / "scripts" / script.name, script)

    def scan():
        return subprocess.run([sys.executable, str(script), "--history"], cwd=tmp_path,
                              capture_output=True, timeout=15)

    data = tmp_path / "material.jpg"
    data.write_bytes(b"\xff\xd8\x00binary")
    git("add", ".")
    git("commit", "-qm", "Initial fixture")
    assert scan().returncode == 0
    marker = b"ghp" + b"_" + b"test" * 10
    if location == "file":
        (tmp_path / ".env.private").write_bytes(b"")
    else:
        data.write_bytes(data.read_bytes() + b"\x00" + marker)
        git("add", ".")
        if location == "history":
            git("commit", "-qm", "Test marker")
        data.write_bytes(b"clean")
        if location == "history":
            git("commit", "-qam", "Clean current file")
    result = scan()
    assert result.returncode != 0
    assert marker not in result.stderr + result.stdout
    assert b"Private file" in result.stderr or b"Potential credential" in result.stderr
