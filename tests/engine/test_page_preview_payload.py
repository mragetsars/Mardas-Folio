"""The published-page preview must be the page, not an approximation of it.

The export screen exists to answer one question: what will the PDF look like.
Every assertion here holds some part of the answer — the sheet's real size, the
margin box, the cover the exporter prints full-bleed, the running footer, the
contents and bibliography that used to be dropped — against the composition the
renderer actually hands to Chromium.
"""

from __future__ import annotations

import base64
from pathlib import Path

import pytest
from pypdf import PdfReader

from mardas_folio import application, renderer
from mardas_folio.application import EngineService
from mardas_folio.markdown import render_markdown_text
from mardas_folio.renderer import PdfOptions, build_html, compose_document, page_geometry

DOCUMENT = """---
title: Quarterly Report
author: Mardas
subtitle: Second edition
---

# سرفصل نخست

متن فارسی همراه با English inline text.

## Details

| Column | Value |
| --- | --- |
| One | 1 |

```python
print("hello")
```
"""


def _options(tmp_path: Path, **overrides: object) -> PdfOptions:
    source = tmp_path / "doc.md"
    source.write_text(DOCUMENT, encoding="utf-8")
    return PdfOptions(input_path=source, output_path=tmp_path / "doc.pdf", **overrides)


def _payload(tmp_path: Path, **overrides: object) -> dict:
    options = _options(tmp_path, **overrides)
    result = render_markdown_text(
        DOCUMENT,
        source_path=options.input_path,
        toc=options.toc,
        toc_depth=options.toc_depth,
    )
    return renderer.preview_page_payload(result, options)


def test_page_geometry_reports_the_sheet_and_its_margin_box(tmp_path: Path) -> None:
    geometry = page_geometry(_options(tmp_path))
    assert geometry["width_mm"] == 210.0
    assert geometry["height_mm"] == 297.0
    assert geometry["orientation"] == "portrait"
    # The content box is what decides how much fits on a page.
    assert geometry["content_width_mm"] == pytest.approx(210 - 16 * 2)
    assert geometry["content_height_mm"] == pytest.approx(297 - 18 - 20)


def test_page_geometry_follows_size_orientation_and_custom_margins(tmp_path: Path) -> None:
    geometry = page_geometry(
        _options(
            tmp_path,
            page_size="A4 landscape",
            margin_top="1cm",
            margin_bottom="1cm",
            margin_x="0.5in",
        )
    )
    assert geometry["width_mm"] == 297.0
    assert geometry["height_mm"] == 210.0
    assert geometry["orientation"] == "landscape"
    assert geometry["margin_top_mm"] == pytest.approx(10.0)
    assert geometry["margin_x_mm"] == pytest.approx(12.7)


def test_margins_wider_than_the_paper_still_leave_a_printable_box(tmp_path: Path) -> None:
    # A misconfiguration must not produce a negative page that the preview
    # would then try to divide by.
    geometry = page_geometry(_options(tmp_path, page_size="A5", margin_x="120mm"))
    assert geometry["content_width_mm"] >= 10.0


def test_preview_payload_carries_the_whole_published_page(tmp_path: Path) -> None:
    payload = _payload(tmp_path, toc=True, cover=True)

    # Contents and bibliography were silently dropped by the old preview, which
    # is exactly the sort of difference the screen is supposed to show.
    assert "md2pdf-toc" in payload["content_html"] or "toc" in payload["content_html"]
    assert payload["css"]["style"] and payload["css"]["palette"]
    assert payload["css"]["pygments"]
    assert "md2pdf-style-modern" in payload["body_classes"]
    # The direction the renderer settled on is carried through, so the preview
    # lays the page out the same way round as the PDF.
    assert payload["direction"] in {"rtl", "ltr"}
    assert f"md2pdf-dir-{payload['direction']}" in payload["body_classes"]
    assert payload["page"]["width_mm"] == 210.0


def test_the_cover_is_returned_the_way_the_exporter_prints_it(tmp_path: Path) -> None:
    payload = _payload(tmp_path, cover=True)
    cover = payload["cover"]
    assert cover is not None
    assert "md2pdf-cover" in cover["html"]
    # The exporter renders the cover as its own full-bleed PDF, so the preview
    # gets the full-bleed layout rather than the content page's margins.
    assert "md2pdf-cover-full-bleed" in cover["body_classes"]
    assert "@page { size: 210.0mm 297.0mm; margin: 0; }" in cover["layout_css"]


def test_no_cover_option_means_no_cover_sheet(tmp_path: Path) -> None:
    assert _payload(tmp_path, cover=False)["cover"] is None


def test_the_running_footer_matches_the_one_chromium_prints(tmp_path: Path) -> None:
    payload = _payload(tmp_path)
    footer = payload["footer"]
    assert footer["enabled"] is True
    assert "pageNumber" in footer["html"] and "totalPages" in footer["html"]

    persian = _payload(tmp_path, document_language="fa-IR")
    assert persian["footer"]["page_label"] == "صفحه"
    assert _payload(tmp_path, document_language="en-US")["footer"]["page_label"] == "Page"

    disabled = _payload(tmp_path, no_header_footer=True)
    assert disabled["footer"]["enabled"] is False


@pytest.mark.parametrize(
    ("explicit_mode", "expected_mode", "color"),
    [(None, "dark", "#cbd5e1"), ("light", "light", "#64748b")],
)
def test_preview_footer_follows_resolved_appearance(
    tmp_path: Path, explicit_mode: str | None, expected_mode: str, color: str
) -> None:
    options = _options(tmp_path, cover=True, mode=explicit_mode)
    result = render_markdown_text(
        "---\nappearance:\n  mode: dark\n---\n\n# Report\n", source_path=options.input_path
    )

    payload = renderer.preview_page_payload(result, options)

    assert payload["appearance"]["mode"] == expected_mode
    assert f"md2pdf-mode-{expected_mode}" in payload["body_classes"]
    assert f"md2pdf-mode-{expected_mode}" in payload["cover"]["body_classes"]
    assert f"color:{color};" in payload["footer"]["html"]
    assert options.mode == explicit_mode


def test_the_watermark_travels_with_the_page(tmp_path: Path) -> None:
    payload = _payload(tmp_path, watermark_text="DRAFT")
    assert "DRAFT" in payload["watermark_html"]
    assert _payload(tmp_path)["watermark_html"] == ""


def test_math_is_reported_rather_than_pretended(tmp_path: Path) -> None:
    source = tmp_path / "math.md"
    source.write_text("Value $x^2$ and\n\n$$y = 1$$\n", encoding="utf-8")
    options = PdfOptions(input_path=source, output_path=tmp_path / "math.pdf")
    result = render_markdown_text(source.read_text(encoding="utf-8"), source_path=source)
    payload = renderer.preview_page_payload(result, options)
    assert payload["math"]["typeset_at_export"] is True
    assert payload["math"]["expressions"] >= 2


def test_the_preview_never_ships_the_two_megabyte_mathjax_bundle(tmp_path: Path) -> None:
    payload = _payload(tmp_path)
    serialized = repr(payload)
    assert "MathJax" not in serialized


def test_build_html_still_produces_what_it_always_did(tmp_path: Path) -> None:
    # compose_document was extracted out of build_html; the exporter's own
    # output must be unchanged by that refactor.
    options = _options(tmp_path, cover=True, toc=True)
    result = render_markdown_text(DOCUMENT, source_path=options.input_path, toc=True)
    document = build_html(result, options)
    composed = compose_document(result, options)
    assert composed.cover_html in document
    assert composed.content_html in document
    assert composed.style_css in document
    assert document.startswith("<!doctype html>")
    assert f'dir="{composed.document_direction}"' in document


def test_the_engine_service_exposes_the_page_preview(tmp_path: Path) -> None:
    source = tmp_path / "doc.md"
    source.write_text(DOCUMENT, encoding="utf-8")
    service = EngineService()
    assert "preview.document_page" in service.capabilities()["methods"]
    payload = service.dispatch(
        "preview.document_page",
        {
            "input_path": str(source),
            "content": DOCUMENT,
            "discover_config": False,
            "options": {"cover": True, "page_size": "Letter"},
        },
    )
    assert payload["page"]["width_mm"] == pytest.approx(215.9)
    assert payload["cover"] is not None
    assert payload["document"]["outline"]
    assert payload["diagnostics"] == []


def test_a_document_that_cannot_publish_fails_the_page_preview(tmp_path: Path) -> None:
    # A preview that renders a document the exporter would refuse is worse than
    # no preview: it promises an output that will never exist.
    source = tmp_path / "doc.md"
    source.write_text("# ok\n", encoding="utf-8")
    options = PdfOptions(
        input_path=source,
        output_path=tmp_path / "doc.pdf",
        citations_enabled=True,
    )
    with pytest.raises(application.EngineValidationError):
        application.preview_page_document_text(options, "See [@missing-key].\n")


def test_typography_payload_identifies_inherited_and_explicit_values(tmp_path: Path) -> None:
    source = tmp_path / "doc.md"
    source.write_text(DOCUMENT, encoding="utf-8")
    (tmp_path / "mardas.toml").write_text(
        'schema_version = 1\n[appearance]\nbody_size_pt = 13\nbody_font = "serif"\n',
        encoding="utf-8",
    )
    service = EngineService()
    options = {"body_size_pt": 14}
    payload = service.dispatch(
        "preview.document_page",
        {"input_path": str(source), "content": DOCUMENT, "options": options},
    )
    assert payload["typography"] == {
        "body_font": {"value": "serif", "from_project": True},
        "body_size_pt": {"value": 14, "from_project": False},
        "body_leading": {"value": 1.6, "from_project": False},
        "paragraph_align": {"value": "justify", "from_project": False},
    }

    payload = service.dispatch(
        "preview.document_page",
        {"input_path": str(source), "content": DOCUMENT, "options": {}},
    )
    assert payload["typography"]["body_size_pt"] == {"value": 13, "from_project": True}


def test_printed_preview_uses_export_page_count_and_never_writes_user_outputs(
    tmp_path: Path, engine_service: EngineService
) -> None:
    pytest.importorskip("pypdfium2")
    source = tmp_path / "doc.md"
    source.write_text(DOCUMENT, encoding="utf-8")
    output = source.with_suffix(".pdf")
    report = tmp_path / "quality.json"
    options = {
        "toc": True,
        "toc_page_break": True,
        "cover": True,
        "page_size": "A5 landscape",
        "margin_x": "12mm",
        "body_size_pt": 12,
        "title": "عنوان نمونه",
        "document_direction": "rtl",
        "no_header_footer": True,
    }
    assert "preview.pdf" in engine_service.capabilities()["methods"]
    preview = engine_service.dispatch(
        "preview.pdf",
        {"input_path": str(source), "options": {**options, "quality_report": str(report)}},
    )
    assert not output.exists()
    assert not report.exists()
    assert preview["has_cover"]
    engine_service.dispatch(
        "render.document",
        {"input_path": str(source), "output_path": str(output), "options": options},
    )
    with output.open("rb") as stream:
        pdf = PdfReader(stream)
        assert preview["page_count"] == len(pdf.pages) >= 3
        assert pdf.metadata.title == options["title"]
        assert preview["page"]["width_mm"] == pytest.approx(210, abs=1)
        assert preview["page"]["height_mm"] == pytest.approx(148, abs=1)
        assert preview["page"]["height_mm"] == pytest.approx(
            float(pdf.pages[0].mediabox.height) * 25.4 / 72
        )
    params = {"pdf_id": preview["pdf_id"], "page_number": preview["page_count"]}
    image = engine_service.dispatch("preview.pdf_page", params)
    assert base64.b64decode(image["png_base64"], validate=True).startswith(b"\x89PNG\r\n\x1a\n")
    # Without a size, landscape A5 (595 pt wide) is drawn at the default 2.5x.
    assert image["width_px"] == pytest.approx(595.28 * 2.5, abs=2)
    # The viewer asks for the width it displays; the PNG header agrees.
    sized = engine_service.dispatch("preview.pdf_page", {**params, "width_px": 640})
    png = base64.b64decode(sized["png_base64"], validate=True)
    assert sized["width_px"] == pytest.approx(640, abs=1)
    assert int.from_bytes(png[16:20], "big") == sized["width_px"]
    assert int.from_bytes(png[20:24], "big") == sized["height_px"]
    # A small page at a large zoom stops at four pixels per point.
    capped = engine_service.dispatch("preview.pdf_page", {**params, "width_px": 4000})
    assert capped["width_px"] == pytest.approx(595.28 * 4, abs=2)
    for invalid in (10, 5000, "640", True):
        with pytest.raises(application.EngineError) as error:
            engine_service.dispatch("preview.pdf_page", {**params, "width_px": invalid})
        assert error.value.code == "MARDAS-INVALID-PARAMS"

    assert engine_service.dispatch("preview.pdf_release", {"pdf_id": "older"}) == {
        "released": False
    }
    assert engine_service.dispatch("preview.pdf_release", {"pdf_id": preview["pdf_id"]}) == {
        "released": True
    }
    assert engine_service._pdf_preview._directory is None
    with pytest.raises(application.EngineError) as error:
        engine_service.dispatch("preview.pdf_page", params)
    assert error.value.code == "MARDAS-PREVIEW-EXPIRED"


def test_publication_options_reject_margins_that_leave_no_printable_space() -> None:
    with pytest.raises(application.EngineError, match="leave no space"):
        application.pdf_options_from_request(
            input_path="note.md",
            options={"page_size": "A5", "margin_x": "74mm"},
            discover_config=False,
        )


def test_printed_preview_is_reused_only_while_its_inputs_are_unchanged(
    tmp_path: Path, engine_service: EngineService
) -> None:
    pytest.importorskip("pypdfium2")
    source = tmp_path / "doc.md"
    source.write_text("# Title\n\nBody text.\n", encoding="utf-8")

    def preview(**options: object) -> dict[str, object]:
        return engine_service.dispatch(
            "preview.pdf", {"input_path": str(source), "options": {"cover": False, **options}}
        )

    first = preview()
    assert not first.get("reused")
    again = preview()
    assert again["reused"] is True and again["pdf_id"] == first["pdf_id"]
    assert engine_service.dispatch(
        "preview.pdf_page", {"pdf_id": first["pdf_id"], "page_number": 1}
    )

    # Content, settings and neighbouring assets each invalidate the preview.
    source.write_text("# Title\n\nBody text, edited.\n", encoding="utf-8")
    edited = preview()
    assert not edited.get("reused") and edited["pdf_id"] != first["pdf_id"]
    changed = preview(page_size="A5")
    assert not changed.get("reused") and changed["pdf_id"] != edited["pdf_id"]
    (tmp_path / "figure.png").write_bytes(b"x")
    assert not preview(page_size="A5").get("reused")
    assert preview(page_size="A5")["reused"] is True

    # References that leave the source tree cannot be fingerprinted, so they never reuse.
    source.write_text("![x](../outside.png)\n\ntext\n", encoding="utf-8")
    preview(page_size="A5")
    assert not preview(page_size="A5").get("reused")


@pytest.mark.parametrize("option", ["cover_logo", "brand_logo", "watermark_image"])
def test_pdf_preview_invalidates_when_external_artwork_changes(
    tmp_path: Path, engine_service: EngineService, option: str
) -> None:
    pytest.importorskip("pypdfium2")
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    source = source_dir / "document.md"
    source.write_text("# Title\n\nBody text.\n", encoding="utf-8")
    artwork = tmp_path / "outside-source-tree.svg"
    image = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>'
    artwork.write_text(image, encoding="utf-8")
    params = {"input_path": str(source), "options": {option: str(artwork), "cover": False}}

    first = engine_service.dispatch("preview.pdf", params)
    same = engine_service.dispatch("preview.pdf", params)
    assert same["reused"] and same["pdf_id"] == first["pdf_id"]
    artwork.write_text(image + "\n", encoding="utf-8")
    changed = engine_service.dispatch("preview.pdf", params)
    assert not changed.get("reused") and changed["pdf_id"] != first["pdf_id"]


def test_preview_reuse_ignores_prose_that_only_mentions_paths(
    tmp_path: Path, engine_service: EngineService
) -> None:
    pytest.importorskip("pypdfium2")
    source = tmp_path / "doc.md"
    source.write_text(
        "Paths such as `../secret.png` or file: URLs are rejected.\n", encoding="utf-8"
    )
    request = {"input_path": str(source), "options": {"cover": False}}
    engine_service.dispatch("preview.pdf", request)
    assert engine_service.dispatch("preview.pdf", request)["reused"] is True


def test_pdf_preview_does_not_change_publication_destinations(tmp_path):
    pytest.importorskip("pypdfium2")
    from mardas_folio.pdf_preview import PdfPreview
    from mardas_folio.renderer import PdfOptions, RenderSession

    source = tmp_path / "note.md"
    source.write_text("# Preview\n", encoding="utf-8")
    options = PdfOptions(
        source,
        tmp_path / "output.pdf",
        debug_html=tmp_path / "debug.html",
        quality_report=tmp_path / "quality.json",
        cover=False,
    )
    preview = PdfPreview()
    with RenderSession() as session:
        try:
            first = preview.render(options, session=session)
            assert preview.render(options, session=session)["pdf_id"] == first["pdf_id"]
        finally:
            preview.close()

    assert options.output_path == tmp_path / "output.pdf"
    assert options.debug_html == tmp_path / "debug.html"
    assert options.quality_report == tmp_path / "quality.json"
    assert not options.quality_log.events
    assert list(tmp_path.iterdir()) == [source]
