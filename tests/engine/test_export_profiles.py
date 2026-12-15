"""All exports use a single design with explicit options."""

from __future__ import annotations

import json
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


@pytest.mark.parametrize("fmt", ["html", "tex", *(["pdf"] if SMOKE else [])])
def test_sheet_export_scales_cell_sizes_and_uses_its_palette(fmt: str, tmp_path: Path) -> None:
    source = tmp_path / "cells.sheet.json"
    original = json.dumps(
        {
            "type": "mardas-folio-sheet",
            "version": 1,
            "id": "sample",
            "appearance": {"font_size_pt": 10, "align": "center", "line_height": 1.1},
            "pages": [{"id": "one", "cells": [{"id": "message", "markdown": "Hello"}]}],
        }
    )
    source.write_text(original, encoding="utf-8")
    target = tmp_path / f"sheet.{fmt}"
    service = EngineService()
    try:
        service.dispatch(
            "render.document",
            {
                "input_path": str(source),
                "output_path": str(target),
                "discover_config": False,
                "options": {
                    "body_size_pt": 16.5,
                    "paragraph_align": "end",
                    "body_leading": 1.5,
                    "palette": "blue",
                    "watermark_text": "DRAFT",
                    "watermark_opacity": 0.0,
                },
            },
        )
    finally:
        service.close()
    assert source.read_text(encoding="utf-8") == original
    if fmt == "html":
        doc = BeautifulSoup(target.read_text(encoding="utf-8"), "html.parser")
        style = doc.select_one(".folio-sheet-cell")["style"]
        assert "--sheet-font-size:15pt" in style
        assert "--sheet-align:end" in style
        assert "--sheet-line-height:1.5" in style
        assert "--watermark-opacity: 0" in doc.select_one(".md2pdf-watermark")["style"]
    elif fmt == "tex":
        tex = target.read_text(encoding="utf-8")
        assert r"\FolioSheetSize=15bp\FolioSheetLeading=22.5bp" in tex
        assert r"\color{foliogridline}\framebox" in tex
        assert "DRAFT" not in tex
    else:
        page = PdfReader(target).pages[0]
        assert "DRAFT" not in page.extract_text()
        assert "Hello" in page.extract_text()
        assert b" 15 Tf" in page.get_contents().get_data()


def test_web_metadata_and_end_alignment_without_cover(tmp_path: Path) -> None:
    from mardas_folio.application import render_document
    from mardas_folio.render_contracts import PdfOptions

    src = tmp_path / "text.md"
    src.write_text("Body", encoding="utf-8")
    html = tmp_path / "text.html"
    render_document(
        PdfOptions(
            src, html, cover=False, author="A & B", description='My "text"', paragraph_align="end"
        )
    )
    output = html.read_text(encoding="utf-8")
    doc = BeautifulSoup(output, "html.parser")
    assert doc.select_one("meta[name=author]")["content"] == "A & B"
    assert doc.select_one("meta[name=description]")["content"] == 'My "text"'
    assert "--folio-align: end" in output


@pytest.mark.skipif(not SMOKE, reason="requires native PDF rendering")
def test_note_controls_change_the_rendered_page(tmp_path: Path) -> None:
    import hashlib

    pypdfium2 = pytest.importorskip("pypdfium2")

    from mardas_folio.application import render_document
    from mardas_folio.render_contracts import PdfOptions

    src = tmp_path / "note.txt"
    src.write_text("First line\n\nAnother line\nمتن فارسی", encoding="utf-8")

    def pixels(name: str, **settings):
        out = tmp_path / f"{name}.pdf"
        render_document(PdfOptions(src, out, cover=False, no_header_footer=True, **settings))
        with pypdfium2.PdfDocument(out) as pdf:
            return hashlib.sha256(pdf[0].render(scale=1).to_pil().tobytes()).digest()

    plain = pixels("plain")
    assert pixels("neutral", palette="neutral") == plain
    assert pixels("emerald", palette="emerald") != plain
    assert pixels("custom", accent_color="#eb0066") != plain
    assert pixels("font", body_font="serif") != plain
    assert pixels("end", paragraph_align="end") != plain
    assert pixels("size", body_size_pt=14) != plain
    assert pixels("leading", body_leading=2) != plain
    assert pixels("zero", watermark_text="DRAFT", watermark_opacity=0) == plain
    logo = Path("src/mardas_folio/assets/mardas-folio-logo.png").resolve()
    small = pixels("small", watermark_image=logo, watermark_width="20%")
    assert small == pixels("absolute", watermark_image=logo, watermark_width="42mm")
    assert small != pixels("large", watermark_image=logo, watermark_width="40%")
