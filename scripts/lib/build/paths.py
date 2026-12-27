"""Ownership checks before build tools replace or recursively clean directories."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

MARKER = ".mardas-build-output.json"


def is_link(path: Path) -> bool:
    """Reject symlinks and Windows junctions, including broken ones."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def check_directory(path: Path) -> None:
    for parent in (*reversed(path.parents), path):
        if is_link(parent):
            raise ValueError(f"Build output must not contain a symlink or junction: {parent}")


@dataclass(frozen=True)
class Inventory:
    digest: str
    size: int
    latest: float


def inventory(path: Path) -> Inventory:
    """Fingerprint a disposable output without traversing links or mounts."""
    check_directory(path)
    digest = hashlib.sha256()
    size = 0
    latest = path.stat().st_mtime
    pending = [path]
    while pending:
        directory = pending.pop()
        if directory.is_mount():
            raise ValueError(f"Refusing mounted output: {directory}")
        for entry in sorted(directory.iterdir()):
            info = entry.lstat()
            if is_link(entry):
                raise ValueError(f"Refusing symlink or junction: {entry}")
            latest = max(latest, info.st_mtime)
            if stat.S_ISDIR(info.st_mode):
                pending.append(entry)
                content = b"directory"
            elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                size += info.st_size
                if entry == path / MARKER:
                    continue
                file_hash = hashlib.sha256()
                with entry.open("rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        file_hash.update(chunk)
                content = file_hash.digest()
            else:
                raise ValueError(f"Refusing hard link or special file: {entry}")
            digest.update(os.fsencode(entry.relative_to(path).as_posix()) + bytes(1) + content)
    return Inventory(digest.hexdigest(), size, latest)


def _owner(path: Path) -> dict[str, object]:
    marker = path / MARKER
    if is_link(marker) or not marker.is_file() or marker.stat().st_size > 512:
        return {}
    try:
        data = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


OWNER = {"schema_version": 1, "producer": "mardas-folio-build"}


def verify_completed(path: Path) -> Inventory:
    check_directory(path)
    data = _owner(path)
    if not data.get("sha256"):
        raise ValueError(f"No completed build inventory: {path}")
    result = inventory(path)
    if data != {**OWNER, "sha256": result.digest}:
        raise ValueError(f"Build output changed since completion: {path}")
    return result


def mark_output(path: Path, *, workspace: Path, completed: bool = False) -> None:
    check_directory(path)
    owner = dict(OWNER)
    if completed:
        if _owner(path) != OWNER:
            raise ValueError(f"Expected a newly prepared build directory: {path}")
        owner["sha256"] = inventory(path).digest
    # Never follow an existing marker symlink during an incremental build.
    descriptor, name = tempfile.mkstemp(prefix=".mardas-owner-", dir=path)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(json.dumps(owner) + "\n")
        os.replace(temporary, path / MARKER)
    finally:
        temporary.unlink(missing_ok=True)


def validate_output(
    path: Path,
    *,
    workspace: Path,
    protected: Iterable[Path] = (),
    generated: Iterable[Path] = (),
    placeholder_files: frozenset[str] = frozenset(),
) -> Path:
    candidate = path.expanduser().absolute()
    # Inspect the spelling before resolve(), which otherwise hides a symlink
    # pointing at a source directory or somebody else's build output.
    check_directory(candidate)
    candidate = candidate.resolve()
    workspace = workspace.resolve()
    home = Path.home().resolve()
    if (
        candidate in (workspace, home)
        or candidate in workspace.parents
        or candidate in home.parents
    ):
        raise ValueError(f"Refusing unsafe build output: {candidate}")
    for source in protected:
        source = source.resolve()
        if candidate == source or candidate in source.parents or source in candidate.parents:
            raise ValueError(f"Build output overlaps an input: {candidate}")
    if candidate in (workspace / "build", workspace / "build/local-containment"):
        raise ValueError(f"Refusing unsafe build output: {candidate}")
    allowed_roots = (workspace / "build", workspace / "dist", *(p.resolve() for p in generated))
    managed = any(candidate == root or root in candidate.parents for root in allowed_roots)
    if workspace in candidate.parents and not managed:
        raise ValueError(f"Build output would replace project sources: {candidate}")
    if candidate.exists():
        if not candidate.is_dir():
            raise ValueError(f"Build output is not a directory: {candidate}")
        entries = {item.name for item in candidate.iterdir()}
        marker = candidate / MARKER
        if candidate.is_mount():
            raise ValueError(f"Refusing mounted output: {candidate}")
        owner = _owner(candidate)
        owned = owner == OWNER and candidate != workspace / "dist"
        if "sha256" in owner:
            verify_completed(candidate)
            owned = True
        # Replacing a lone dangling marker atomically cannot touch its target.
        if entries == {MARKER} and is_link(marker) and candidate != workspace / "dist":
            owned = True
        placeholders = entries.issubset(placeholder_files) and all(
            (candidate / name).is_file() and not (candidate / name).is_symlink() for name in entries
        )
        if entries and not owned and not placeholders:
            raise ValueError(
                f"Refusing to replace an unowned, nonempty build directory: {candidate}. "
                "Choose a new or empty output directory."
            )
    return candidate


def prepare_output(
    path: Path,
    *,
    workspace: Path,
    clean: bool,
    protected: Iterable[Path] = (),
    generated: Iterable[Path] = (),
) -> Path:
    candidate = validate_output(path, workspace=workspace, protected=protected, generated=generated)
    if clean and candidate.exists():
        shutil.rmtree(candidate)
    candidate.mkdir(parents=True, exist_ok=True)
    mark_output(candidate, workspace=workspace)
    return candidate
