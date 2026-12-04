"""Per-engine scratch space that the next engine can reclaim after a crash.

Chromium keeps a profile directory, Playwright keeps artifact directories and the
engine keeps printed previews in the process's temporary directory. A clean shutdown
deletes them, but an engine that is killed (a desktop exit that outlives its grace
period, a crash, Task Manager) leaves them behind, and they accumulate session after
session. Each engine therefore works inside its own ``mardas-folio-engine-*``
directory and holds an OS lock on a file inside it for as long as it runs. The OS
releases that lock when the process ends however it ends, so a later engine can tell
an abandoned directory from one that is still in use without trusting PIDs or clocks.
"""

from __future__ import annotations

import logging
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path
from typing import IO

LOGGER = logging.getLogger("mardas_folio.engine_scratch")
PREFIX = "mardas-folio-engine-"
LOCK_NAME = ".owner.lock"
# A directory without a lock file is one whose engine died between creating it and
# locking it. That window is microseconds; an hour is a generous safety margin.
_UNLOCKED_GRACE_SECONDS = 3600
_TEMP_VARIABLES = ("TMPDIR", "TEMP", "TMP")


def _try_lock(handle: IO[bytes]) -> bool:
    try:
        if sys.platform == "win32":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def _unlock(handle: IO[bytes]) -> None:
    try:
        if sys.platform == "win32":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass


def _abandoned(directory: Path) -> bool:
    lock = directory / LOCK_NAME
    try:
        handle = lock.open("r+b")
    except FileNotFoundError:
        try:
            age = time.time() - directory.stat().st_mtime
        except OSError:
            return False
        return age > _UNLOCKED_GRACE_SECONDS
    except OSError:
        # Windows refuses to open a file another live process holds open
        # exclusively; that is an answer, not an error.
        return False
    with handle:
        if not _try_lock(handle):
            return False
        _unlock(handle)
        return True


def reclaim_abandoned(parent: Path) -> list[Path]:
    """Delete the scratch directories of engines that are no longer running."""

    reclaimed: list[Path] = []
    try:
        candidates = [entry for entry in os.scandir(parent) if entry.name.startswith(PREFIX)]
    except OSError:
        return reclaimed
    for entry in candidates:
        directory = Path(entry.path)
        try:
            if not entry.is_dir(follow_symlinks=False) or not _abandoned(directory):
                continue
        except OSError:
            continue
        shutil.rmtree(directory, ignore_errors=True)
        if not directory.exists():
            reclaimed.append(directory)
    return reclaimed


class EngineScratch:
    """Own one locked scratch directory for the lifetime of an engine process."""

    def __init__(self, parent: Path | None = None) -> None:
        self.parent = Path(parent or tempfile.gettempdir())
        self.path: Path | None = None
        self._handle: IO[bytes] | None = None
        self._previous: dict[str, str | None] = {}
        self._previous_tempdir: str | None = None
        self.reclaimed: list[Path] = []

    def open(self) -> Path:
        self.reclaimed = reclaim_abandoned(self.parent)
        path = Path(tempfile.mkdtemp(prefix=PREFIX, dir=self.parent))
        handle = (path / LOCK_NAME).open("w+b")
        handle.write(b"\0")
        handle.flush()
        if not _try_lock(handle):
            handle.close()
            shutil.rmtree(path, ignore_errors=True)
            raise OSError("Could not lock the engine scratch directory.")
        self.path, self._handle = path, handle
        return path

    def adopt_process_environment(self) -> None:
        """Make this directory the process's (and its children's) temporary root.

        Playwright's driver and Chromium are child processes; they read the
        environment when they start, so this must run before the first render.
        """

        if self.path is None:
            raise RuntimeError("Open the engine scratch directory first.")
        for name in _TEMP_VARIABLES:
            self._previous[name] = os.environ.get(name)
            os.environ[name] = str(self.path)
        self._previous_tempdir = tempfile.tempdir
        tempfile.tempdir = str(self.path)

    def close(self) -> None:
        for name, value in self._previous.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
        self._previous.clear()
        if self._previous_tempdir is not None or tempfile.tempdir == str(self.path):
            tempfile.tempdir = self._previous_tempdir
        handle, self._handle = self._handle, None
        if handle is not None:
            _unlock(handle)
            handle.close()
        path, self.path = self.path, None
        if path is not None:
            shutil.rmtree(path, ignore_errors=True)
            if path.exists():
                LOGGER.warning("Engine scratch directory could not be removed: %s", path)

    def __enter__(self) -> "EngineScratch":
        self.open()
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()
