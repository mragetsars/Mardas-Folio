"""Inline the same workspace cascade for DOM fixtures that have no base URL."""

import sys

from tests._paths import ROOT

if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from lib.build.frontend import workspace_stylesheets  # noqa: E402


def workspace_styles() -> str:
    entry = ROOT / "apps/desktop/frontend/styles/workspace.css"
    return "\n".join(sheet.read_text(encoding="utf-8") for sheet in workspace_stylesheets(entry))
