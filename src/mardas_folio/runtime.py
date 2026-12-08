from __future__ import annotations

import os
import platform
import sys
from dataclasses import dataclass
from pathlib import Path

_RUNTIME_ROOT_ENV = "MARDAS_RUNTIME_ROOT"


@dataclass(frozen=True, slots=True)
class RuntimeInfo:
    """Resolved process/runtime information exposed to desktop clients."""

    frozen: bool
    executable: Path
    bundle_root: Path
    runtime_root: Path
    platform: str
    architecture: str
    python_version: str

    def to_dict(self) -> dict[str, object]:
        return {
            "frozen": self.frozen,
            "executable": str(self.executable),
            "bundle_root": str(self.bundle_root),
            "runtime_root": str(self.runtime_root),
            "typesetter": "native",
            "platform": self.platform,
            "architecture": self.architecture,
            "python_version": self.python_version,
        }


def is_frozen() -> bool:
    """Return whether the process is running from a frozen application bundle."""

    return bool(getattr(sys, "frozen", False))


def executable_path() -> Path:
    return Path(sys.executable).expanduser().resolve(strict=False)


def bundle_root() -> Path:
    """Return the immutable application-bundle root.

    PyInstaller exposes ``sys._MEIPASS`` for collected files. In onedir mode the
    executable directory remains a useful fallback and in source/wheel mode the
    package root is used.
    """

    temporary_root = getattr(sys, "_MEIPASS", None)
    if temporary_root:
        return Path(str(temporary_root)).expanduser().resolve(strict=False)
    if is_frozen():
        return executable_path().parent
    return Path(__file__).resolve().parent


def runtime_root() -> Path:
    """Return the root containing optional frozen-runtime resources."""

    explicit = os.environ.get(_RUNTIME_ROOT_ENV)
    if explicit:
        return Path(explicit).expanduser().resolve(strict=False)
    root = bundle_root()
    candidates = (
        root / "runtime",
        executable_path().parent / "runtime",
        root,
    )
    for candidate in candidates:
        if candidate.is_dir():
            return candidate.resolve(strict=False)
    return root


def runtime_info() -> RuntimeInfo:
    """Describe the running engine."""

    return RuntimeInfo(
        frozen=is_frozen(),
        executable=executable_path(),
        bundle_root=bundle_root(),
        runtime_root=runtime_root(),
        platform=platform.system().lower() or sys.platform,
        architecture=platform.machine().lower() or "unknown",
        python_version=platform.python_version(),
    )
