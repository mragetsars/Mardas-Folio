"""Frontend manifest contract shared by build and verification."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

from lib.paths import ROOT

MAX_FILES = 1_000
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_TOTAL_BYTES = 32 * 1024 * 1024


def project_version() -> str:
    namespace: dict[str, str] = {}
    exec((ROOT / "src" / "mardas_folio" / "__init__.py").read_text(encoding="utf-8"), namespace)
    return str(namespace["__version__"])


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def workspace_stylesheets(entry: Path) -> tuple[Path, ...]:
    """Resolve the ordered local imports shared by packaged and inline views."""
    source = re.sub(r"/\*.*?\*/", "", entry.read_text(encoding="utf-8"), flags=re.S)
    local_import = re.compile(r'@import\s+"\./(workspace-[\w-]+\.css)"\s*;')
    names = local_import.findall(source)
    if not names or local_import.sub("", source).strip() or len(set(names)) != len(names):
        raise ValueError(f"Expected unique local stylesheet imports in {entry}")
    return tuple(entry.with_name(name) for name in names)
