"""All exports use a single design with explicit options."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import EngineService

SMOKE = os.environ.get("MARDAS_RENDER_SMOKE") == "1"
ARTICLE = (
    "# Typesetting notes\n\nAn opening paragraph with *emphasis* and `code`. متن فارسی.\n\n"
    "## Method\n\n1. Collect.\n2. Publish.\n\n| Name | Value |\n|:--|--:|\n| alpha | 1 |\n"
)


@pytest.mark.parametrize("fmt", ["html", "tex", *(["pdf"] if SMOKE else [])])
def test_article_publishes_with_explicit_options_in_every_format(fmt: str, tmp_path: Path) -> None:
    source = tmp_path / "article.md"
    source.write_text(ARTICLE, encoding="utf-8")
    service = EngineService()
    try:
        for name, options in (
            ("default", {}),
            ("styled", {"palette": "emerald", "body_font": "serif"}),
        ):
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


def test_explicit_cover_setting_controls_the_html_cover(tmp_path: Path) -> None:
    source = tmp_path / "article.md"
    source.write_text(ARTICLE, encoding="utf-8")
    service = EngineService()
    try:
        covers = {}
        for name in ("without", "with"):
            target = tmp_path / f"{name}.html"
            service.dispatch(
                "render.document",
                {
                    "input_path": str(source),
                    "output_path": str(target),
                    "discover_config": False,
                    "options": {"cover": name == "with"},
                },
            )
            soup = BeautifulSoup(target.read_text(encoding="utf-8"), "html.parser")
            covers[name] = soup.find(class_="md2pdf-cover") is not None
    finally:
        service.close()
    assert covers == {"without": False, "with": True}


@pytest.mark.parametrize("fmt", ["html", "latex"])
def test_preview_shares_inherited_typography_and_explicit_palette(tmp_path: Path, fmt: str) -> None:
    from mardas_folio.render_requests import pdf_options_from_request

    (tmp_path / "mardas.toml").write_text(
        'schema_version = 1\n[appearance]\naccent_color = "#ab3322"\nmode = "dark"\n'
        "body_size_pt = 13\n",
        encoding="utf-8",
    )
    source = tmp_path / "sample.md"
    source.write_text(ARTICLE, encoding="utf-8")
    options = {"palette": "neutral"}
    assert pdf_options_from_request(input_path=source, options=options).accent_color is None
    service = EngineService()
    try:
        result = service.dispatch(
            "preview.publication",
            {"input_path": str(source), "content": ARTICLE, "format": fmt, "options": options},
        )
    finally:
        service.close()
    assert result["appearance"]["palette"] == "neutral"
    assert result["appearance"].get("mode") == ("dark" if fmt == "latex" else None)
    assert result["typography"]["body_size_pt"] == {"value": 13, "from_project": True}
