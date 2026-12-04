"""A killed engine's temporary files are reclaimed; a running engine's never are."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from mardas_folio.engine_scratch import LOCK_NAME, PREFIX, EngineScratch, reclaim_abandoned

from .._paths import ROOT

SOURCE_ROOT = ROOT / "src"


def test_scratch_is_locked_while_open_and_removed_on_close(tmp_path: Path) -> None:
    scratch = EngineScratch(tmp_path)
    path = scratch.open()
    try:
        assert path.parent == tmp_path and path.name.startswith(PREFIX)
        assert (path / LOCK_NAME).is_file()
        # Another engine starting beside it must leave it alone.
        assert reclaim_abandoned(tmp_path) == []
        assert path.is_dir()
    finally:
        scratch.close()
    assert not path.exists()


def test_abandoned_directories_are_reclaimed_and_others_kept(tmp_path: Path) -> None:
    abandoned = tmp_path / f"{PREFIX}dead"
    (abandoned / "playwright_chromiumdev_profile-x").mkdir(parents=True)
    (abandoned / LOCK_NAME).write_bytes(b"\0")
    starting = tmp_path / f"{PREFIX}starting"
    starting.mkdir()
    stale_unlocked = tmp_path / f"{PREFIX}stale"
    stale_unlocked.mkdir()
    old = time.time() - 2 * 3600
    os.utime(stale_unlocked, (old, old))
    unrelated = tmp_path / "playwright_chromiumdev_profile-other-app"
    unrelated.mkdir()

    reclaimed = reclaim_abandoned(tmp_path)

    assert sorted(reclaimed) == sorted([abandoned, stale_unlocked])
    assert not abandoned.exists() and not stale_unlocked.exists()
    # A directory created this instant may not have been locked yet.
    assert starting.is_dir()
    # Only the engine's own prefix is ever touched.
    assert unrelated.is_dir()


def test_environment_and_tempfile_follow_the_scratch_directory(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("TMPDIR", "/previous")
    monkeypatch.delenv("TEMP", raising=False)
    previous_tempdir = tempfile.tempdir
    with EngineScratch(tmp_path) as scratch:
        scratch.adopt_process_environment()
        assert os.environ["TMPDIR"] == os.environ["TEMP"] == os.environ["TMP"] == str(scratch.path)
        assert tempfile.gettempdir() == str(scratch.path)
    assert os.environ["TMPDIR"] == "/previous"
    assert "TEMP" not in os.environ
    assert tempfile.tempdir == previous_tempdir


def test_a_killed_engine_is_reclaimed_by_the_next_one(tmp_path: Path) -> None:
    holder = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import sys,time; from pathlib import Path;"
            "from mardas_folio.engine_scratch import EngineScratch;"
            "s=EngineScratch(Path(sys.argv[1])); p=s.open(); (p/'work.pdf').write_text('x');"
            "print(p, flush=True); time.sleep(60)",
            str(tmp_path),
        ],
        stdout=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONPATH": str(SOURCE_ROOT)},
    )
    try:
        assert holder.stdout is not None
        path = Path(holder.stdout.readline().strip())
        assert path.is_dir()
        assert reclaim_abandoned(tmp_path) == []
        holder.kill()
        holder.wait(timeout=10)
        assert reclaim_abandoned(tmp_path) == [path]
        assert not path.exists()
    finally:
        if holder.poll() is None:
            holder.kill()
            holder.wait(timeout=10)
