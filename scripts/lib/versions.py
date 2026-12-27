"""Product versions carried by the application, signed manifests and packages."""

from __future__ import annotations

import re
from pathlib import Path

PENDING_NOTES = "<!-- Add reviewed release notes before tagging. -->"
_COMPONENT = r"(?:0|[1-9][0-9]*)"
_CORE = rf"{_COMPONENT}\.{_COMPONENT}\.{_COMPONENT}"
PRODUCT_VERSION = rf"{_CORE}(?:-(?:alpha|beta|rc)\.[1-9][0-9]*)?"
_VERSION = re.compile(PRODUCT_VERSION)
_PYTHON = re.compile(rf"({_CORE})(?:(a|b|rc)([1-9][0-9]*))?")
_PYTHON_STAGES = {"alpha": "a", "beta": "b", "rc": "rc"}
_PRODUCT_STAGES = {suffix: stage for stage, suffix in _PYTHON_STAGES.items()}


def validate_version(value: str) -> str:
    if not _VERSION.fullmatch(value):
        raise ValueError(f"Expected X.Y.Z or X.Y.Z-(alpha|beta|rc).N with N >= 1, got {value!r}")
    return value


def project_version(root: Path) -> str:
    source = (root / "src/mardas_folio/__init__.py").read_text(encoding="utf-8")
    matches = re.findall(r'^__version__ = "([^"]+)"$', source, re.MULTILINE)
    if len(matches) != 1:
        raise ValueError("Expected one product __version__ declaration")
    return validate_version(matches[0])


def python_version(product: str) -> str:
    core, _, suffix = validate_version(product).partition("-")
    if not suffix:
        return core
    stage, _, number = suffix.partition(".")
    return f"{core}{_PYTHON_STAGES[stage]}{number}"


def product_version(distribution: str) -> str:
    match = _PYTHON.fullmatch(distribution)
    if not match:
        raise ValueError(f"Unsupported Python distribution version {distribution!r}")
    core, stage, number = match.groups()
    return f"{core}-{_PRODUCT_STAGES[stage]}.{number}" if stage else core


def macos_versions(product: str) -> dict[str, str]:
    core, _, suffix = validate_version(product).partition("-")
    major, minor, patch = map(int, core.split("."))
    if not (1 <= major <= 9999 and minor <= 99 and patch <= 99):
        raise ValueError(f"Version outside macOS bundle component limits: {product}")
    if suffix and int(suffix.split(".")[1]) > 255:
        raise ValueError("macOS development build numbers must be between 1 and 255")
    return {
        "CFBundleShortVersionString": core,
        "CFBundleVersion": python_version(product).replace("rc", "fc"),
    }
