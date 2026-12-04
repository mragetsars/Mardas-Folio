from __future__ import annotations

import os
from pathlib import Path

from mardas_folio import runtime


def test_playwright_fallback_prefers_sibling_headless_shell(tmp_path: Path) -> None:
    name = "chrome-headless-shell.exe" if os.name == "nt" else "chrome-headless-shell"
    full = tmp_path / "chromium-1217" / "chrome-linux64" / "chrome"
    shell = tmp_path / "chromium_headless_shell-1217" / "chrome-headless-shell-linux64" / name
    for path in (full, shell):
        path.parent.mkdir(parents=True)
        path.write_bytes(b"")
    assert runtime._prefer_headless_shell(full) == shell.resolve()
    shell.unlink()
    assert runtime._prefer_headless_shell(full) == full
