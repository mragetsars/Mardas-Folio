"""The Studio's publication profiles are option bundles; the engine must accept every one of them.

The bundles live in the desktop frontend (``features/export/presets.mjs``), so these tests read them
with Node. They check the real engine validators, then publish one article in every profile and
format, so a profile cannot name an option or a value the engine would reject.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import EngineService
from mardas_folio.render_requests import _validate_option_values

from .._paths import ROOT

SMOKE = os.environ.get("MARDAS_RENDER_SMOKE") == "1"
ARTICLE = (
    "# Typesetting notes\n\nAn opening paragraph with *emphasis* and `code`. متن فارسی.\n\n"
    "## Method\n\n1. Collect.\n2. Publish.\n\n| Name | Value |\n|:--|--:|\n| alpha | 1 |\n"
)


def _profiles() -> dict[str, dict[str, object]]:
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is unavailable")
    script = (
        "import('./frontend/js/features/export/presets.mjs').then(m => console.log("
        "JSON.stringify(Object.fromEntries(Object.values(m.PRESETS).map(p => [p.id, p.options])))))"
    )
    done = subprocess.run(
        [node, "-e", script],
        cwd=ROOT / "apps" / "desktop",
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=60,
        check=True,
    )
    return json.loads(done.stdout)


def test_the_profile_list_is_the_documented_one() -> None:
    assert list(_profiles()) == [
        "general",
        "minimal",
        "technical",
        "report",
        "academic",
        "research",
        "editorial",
        "magazine",
    ]


def test_every_profile_passes_the_engine_option_validators() -> None:
    for name, options in _profiles().items():
        assert _validate_option_values(options), name


@pytest.mark.parametrize("fmt", ["html", "tex", *(["pdf"] if SMOKE else [])])
def test_every_profile_publishes_an_article_in_every_format(fmt: str, tmp_path: Path) -> None:
    source = tmp_path / "article.md"
    source.write_text(ARTICLE, encoding="utf-8")
    service = EngineService()
    try:
        for name, options in _profiles().items():
            target = tmp_path / f"{name}.{fmt}"
            service.dispatch(
                "render.document",
                {
                    "input_path": str(source),
                    "output_path": str(target),
                    "discover_config": False,
                    "options": options,
                },
            )
            assert target.is_file(), name
            if fmt == "pdf":
                text = "".join(page.extract_text() for page in PdfReader(target).pages)
                assert "Typesetting notes" in text and "alpha" in text, name
            else:
                assert "Typesetting notes" in target.read_text(encoding="utf-8"), name
    finally:
        service.close()


def test_plain_and_editorial_profiles_print_no_cover_while_report_does(tmp_path: Path) -> None:
    profiles = _profiles()
    assert profiles["minimal"]["cover"] is False and profiles["editorial"]["cover"] is False
    assert profiles["report"]["cover"] is True and profiles["magazine"]["cover"] is True
    source = tmp_path / "article.md"
    source.write_text(ARTICLE, encoding="utf-8")
    service = EngineService()
    try:
        covers = {}
        for name in ("minimal", "report"):
            target = tmp_path / f"{name}.html"
            service.dispatch(
                "render.document",
                {
                    "input_path": str(source),
                    "output_path": str(target),
                    "discover_config": False,
                    "options": profiles[name],
                },
            )
            soup = BeautifulSoup(target.read_text(encoding="utf-8"), "html.parser")
            covers[name] = soup.find(class_="md2pdf-cover") is not None
    finally:
        service.close()
    assert covers == {"minimal": False, "report": True}
