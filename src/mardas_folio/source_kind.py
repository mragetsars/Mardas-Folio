"""Lightweight publication source identification."""

from __future__ import annotations

import json
from pathlib import Path


def source_kind(path: Path, content: str | None = None) -> str:
    """Select the publication parser. Format-specific parsers still validate the source."""
    name = path.name.casefold()
    if name.endswith(".sheet.json"):
        return "sheet"
    if (
        path.suffix.casefold() == ".json"
        and not name.endswith(".resume.json")
        and content is not None
    ):
        try:
            source = json.loads(content.removeprefix(chr(0xFEFF)))
        except (ValueError, RecursionError):
            pass  # The format parser reports detailed source errors.
        else:
            if isinstance(source, dict) and source.get("type") == "mardas-folio-sheet":
                return "sheet"
    return {".txt": "note", ".json": "resume"}.get(path.suffix.casefold(), "article")
