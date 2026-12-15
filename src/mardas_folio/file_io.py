"""Coordination for file mutations shared by document and project services."""

from __future__ import annotations

import logging
import os
import secrets
import stat
import threading
from functools import wraps
from pathlib import Path
from typing import BinaryIO, Callable, ParamSpec, TypeVar

# Book edits can delegate to other file operations. A shared reentrant lock
# keeps their revision checks and name allocation in the same transaction,
# including when callers use multiple EngineService instances in one process.
FILE_WRITE_LOCK = threading.RLock()
_P = ParamSpec("_P")
_R = TypeVar("_R")
LOGGER = logging.getLogger(__name__)


def serialized_file_write(function: Callable[_P, _R]) -> Callable[_P, _R]:
    @wraps(function)
    def locked(*args: _P.args, **kwargs: _P.kwargs) -> _R:
        with FILE_WRITE_LOCK:
            return function(*args, **kwargs)

    return locked


def open_atomic_output(
    path: Path, *, mode: int | None = None, staged_suffix: str = ".tmp"
) -> tuple[int, Path]:
    """Allocate a sibling temporary file without changing the process umask."""
    path = Path(path)
    if mode is None:
        try:
            mode = stat.S_IMODE(path.stat().st_mode)
        except FileNotFoundError:
            pass
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    flags |= getattr(os, "O_BINARY", 0)
    for _attempt in range(100):
        temporary = path.parent / f".{path.name}.{secrets.token_hex(8)}{staged_suffix}"
        try:
            descriptor = os.open(temporary, flags, 0o666)
        except FileExistsError:
            continue
        try:
            if mode is not None:
                if hasattr(os, "fchmod"):
                    os.fchmod(descriptor, mode)
                else:  # pragma: no cover - Windows fallback.
                    os.chmod(temporary, mode)
        except BaseException:
            os.close(descriptor)
            temporary.unlink(missing_ok=True)
            raise
        return descriptor, temporary
    raise FileExistsError(f"Could not allocate an atomic temporary file for: {path}")


def sync_directory(path: Path) -> None:
    """Best-effort durability after replacement; directories cannot be synced on all OSes."""
    try:
        descriptor = os.open(path, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(descriptor)
    except OSError:
        pass
    finally:
        try:
            os.close(descriptor)
        except OSError:
            pass


def paths_refer_to_same_file(left: Path, right: Path) -> bool:
    """Compare path spellings and existing filesystem aliases."""
    left = Path(left).expanduser()
    right = Path(right).expanduser()
    try:
        if os.path.samefile(left, right):
            return True
    except OSError:
        pass
    return os.path.normcase(str(left.resolve(strict=False))) == os.path.normcase(
        str(right.resolve(strict=False))
    )


def atomic_write_bytes(
    path: Path,
    payload: bytes,
    *,
    mode: int | None = None,
    before_replace: Callable[[], None] | None = None,
    validate_staged: Callable[[Path], None] | None = None,
    staged_suffix: str = ".tmp",
    create_only: bool = False,
    preserve_leaf: bool = False,
) -> os.stat_result:
    """Write all bytes atomically using the stream publication path."""
    return atomic_write_stream(
        path,
        lambda stream: stream.write(payload),
        mode=mode,
        before_replace=before_replace,
        validate_staged=validate_staged,
        staged_suffix=staged_suffix,
        create_only=create_only,
        preserve_leaf=preserve_leaf,
    )


def atomic_write_stream(
    path: Path,
    write: Callable[[BinaryIO], object],
    *,
    mode: int | None = None,
    before_replace: Callable[[], None] | None = None,
    validate_staged: Callable[[Path], None] | None = None,
    staged_suffix: str = ".tmp",
    create_only: bool = False,
    preserve_leaf: bool = False,
) -> os.stat_result:
    """Commit a complete file, preserving permissions and returning the written revision.

    The caller owns conflict policy and locking. ``before_replace`` runs after
    flushing and validating the temporary file so it can reject a stale write
    before commit. Validators receive the flushed path and may need its suffix.
    Metadata is captured from that file, never by rereading a possibly changed
    destination. Failed writes, including cancellation, leave no temporary file.
    """
    path = Path(path).expanduser()
    path = path.parent.resolve() / path.name if preserve_leaf else path.resolve(strict=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = open_atomic_output(path, mode=mode, staged_suffix=staged_suffix)
    handle = None
    try:
        handle = os.fdopen(descriptor, "wb")
        with handle:
            write(handle)
            handle.flush()
            os.fsync(handle.fileno())
            written_stat = os.fstat(handle.fileno())
        if validate_staged is not None:
            validate_staged(temporary)
        if before_replace is not None:
            before_replace()
        if create_only and os.name == "nt":
            os.rename(temporary, path)
        elif create_only:
            os.link(temporary, path)
        else:
            os.replace(temporary, path)
        sync_directory(path.parent)
        return written_stat
    finally:
        if handle is None:
            os.close(descriptor)
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            # A failed cleanup must preserve the original error. Once a
            # destination exists, it must also preserve publication success.
            LOGGER.warning("Could not remove an atomic output temporary file.", exc_info=True)


def atomic_write_text(
    path: Path,
    text: str,
    *,
    mode: int | None = None,
    before_replace: Callable[[], None] | None = None,
) -> os.stat_result:
    """Write UTF-8 without platform newline translation."""
    return atomic_write_bytes(path, text.encode("utf-8"), mode=mode, before_replace=before_replace)
