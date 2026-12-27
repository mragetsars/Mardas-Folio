import json

import pytest

from mardas_folio.publishing.resume_measure import resume_layout_request
from mardas_folio.publishing.sheet_measure import sheet_layout_request
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.renderer import _css_page_size, validate_page_size
from mardas_folio.sheet import SHEET_TYPE


def test_css_page_size_accepts_named_orientation_and_dimensions():
    assert _css_page_size("A4 landscape") == "297mm 210mm"
    assert _css_page_size("B0") == "1000mm 1414mm"
    assert _css_page_size("210mm 297mm") == "210mm 297mm"
    assert _css_page_size("bad; value") == "210mm 297mm"
    assert _css_page_size("not-a-size") == "210mm 297mm"


def test_page_size_validation_rejects_unknown_named_sizes():
    import pytest

    assert validate_page_size("Letter") == "Letter"
    assert validate_page_size("A4 landscape") == "A4 landscape"
    assert validate_page_size("148mm 210mm") == "148mm 210mm"
    for invalid in ("0mm 0mm", "0.1mm 0.1mm", "999999mm 999999mm"):
        with pytest.raises(ValueError, match="page dimensions"):
            validate_page_size(invalid)
    with pytest.raises(ValueError, match="page size"):
        validate_page_size("not-a-size")


def test_font_faces_warns_for_missing_font_directory(tmp_path):
    import pytest

    from mardas_folio.renderer import _font_faces

    with pytest.warns(RuntimeWarning, match="Font directory not found"):
        assert _font_faces(tmp_path / "missing-fonts") == ""


def test_manual_pagebreak_css_breaks_after_marker_not_before(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = 'A\n\n<div class="md2pdf-page-break"></div>\n\n# B\n'
    result = render_markdown(md)
    input_path = tmp_path / "pagebreak.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(result, PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf"))

    marker_css = html.split(".md2pdf-article .md2pdf-page-break {", 1)[1].split("}", 1)[0]
    assert "break-after: page;" in marker_css
    assert "break-before" not in marker_css


def test_footer_template_isolates_mixed_title_in_ltr_footer_slot():
    from mardas_folio.renderer import _footer_template

    footer = _footer_template("راهنمای Mardas Folio", "modern")

    assert 'dir="ltr"' in footer
    assert "direction:ltr" in footer
    assert "unicode-bidi:isolate" in footer
    assert "راهنمای Mardas Folio" in footer
    assert "text-align:left" in footer
    assert "position:absolute; left:50%; transform:translateX(-50%)" in footer


def test_print_css_hides_heading_permalink_markers(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "# Heading\n"
    input_path = tmp_path / "heading.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert 'class="heading-anchor"' in html
    printed = html.split("@media print {\n  main.md2pdf-document", 1)[1]
    assert ".md2pdf-article .heading-anchor {\n    display: none;" in printed


def test_callout_direction_follows_resolved_document_direction(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\nlang: en\ndir: ltr\n---\n\n> [!NOTE]\n> English callout text.\n"
    input_path = tmp_path / "callout.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md),
        PdfOptions(
            input_path=input_path, output_path=tmp_path / "out.pdf", style="textbook", mode="light"
        ),
    )

    # The callout inherits the document's direction; its text starts at that edge.
    assert '<html lang="en" dir="ltr">' in html
    assert "md2pdf-dir-ltr" in html
    assert ".md2pdf-article blockquote.callout p {\n  text-align: start;" in html
    assert "border-inline-start: 2.4pt solid var(--callout);" in html


def test_mermaid_css_uses_appearance_color_variables(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "```mermaid\nflowchart LR\nA[A] --> B[B]\n```\n"
    input_path = tmp_path / "diagram.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    # The diagram colours are the theme's, the ones the PDF draws with.
    for token in ("node", "node-line", "edge", "ink", "muted", "label-fill"):
        assert f"--folio-diagram-{token}: #" in html
        assert f"var(--folio-diagram-{token})" in html
    # No panel behind the diagram.
    assert ".md2pdf-mermaid-bg {\n  fill: none;\n  stroke: none;" in html


def test_mermaid_css_caps_diagram_height_for_print_layout(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "```mermaid\nflowchart TD\nA[A] --> B[B]\nB --> C[C]\nC --> D[D]\n```\n"
    input_path = tmp_path / "diagram.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    # The PDF's height limits: 185 mm, 108 mm for a wide diagram and 165 mm for a tall one.
    assert "max-block-size: 185mm;" in html
    assert ".mermaid-diagram--tall .md2pdf-mermaid-svg {\n  max-block-size: 165mm;" in html
    assert ".mermaid-diagram--wide .md2pdf-mermaid-svg {\n  max-block-size: 108mm;" in html


def test_cli_accepts_legacy_browser_flags_without_advertising_them():
    from mardas_folio.cli import build_parser

    parser = build_parser()
    args = parser.parse_args(
        ["in.md", "--chromium-path", "chrome", "--chromium-sandbox", "off", "--timeout-ms", "5000"]
    )
    assert (args.chromium_path, args.chromium_sandbox, args.timeout_ms) == ("chrome", "off", 5000)
    help_text = parser.format_help()
    assert "chromium" not in help_text.lower()
    assert "--timeout-ms" not in help_text


def test_outline_source_entries_follow_markdown_headings():
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import _outline_source_entries

    result = render_markdown("# Intro\n\n## Details\n\n### Deep dive\n")

    assert _outline_source_entries(result) == [
        (1, "Intro", "intro"),
        (2, "Details", "details"),
        (3, "Deep dive", "deep-dive"),
    ]


def test_locate_outline_pages_uses_start_page_and_monotonic_lookup():
    from mardas_folio.renderer import _locate_outline_pages

    page_texts = [
        "cover",
        "introoverview",
        "detailsmoretext",
        "deepdiveappendix",
    ]
    entries = [
        (1, "Intro", "intro"),
        (2, "Details", "details"),
        (3, "Deep dive", "deep-dive"),
        (2, "Missing", "missing"),
    ]

    assert _locate_outline_pages(page_texts, entries, start_page=1) == [
        (1, "Intro", 1, None),
        (2, "Details", 2, None),
        (3, "Deep dive", 3, None),
        (2, "Missing", 3, None),
    ]


def test_add_pdf_outline_writes_nested_bookmarks(tmp_path):
    from pypdf import PdfReader, PdfWriter

    from mardas_folio.renderer import _add_pdf_outline

    output_path = tmp_path / "outlined.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_blank_page(width=200, height=200)
    _add_pdf_outline(writer, [(1, "Intro", 0, None), (2, "Details", 1, None)])
    with output_path.open("wb") as fh:
        writer.write(fh)
    writer.close()

    reader = PdfReader(str(output_path))
    outline = reader.outline

    assert outline[0].title == "Intro"
    assert outline[1][0].title == "Details"


def test_cli_rejects_invalid_page_size(tmp_path):
    import pytest

    from mardas_folio.cli import main

    input_path = tmp_path / "doc.md"
    input_path.write_text("# Title\n", encoding="utf-8")
    with pytest.raises(SystemExit):
        main([str(input_path), "--page-size", "not-a-size"])


def test_cli_exposes_remote_asset_opt_in():
    from mardas_folio.cli import build_parser

    parser = build_parser()
    action = next(
        action for action in parser._actions if "--allow-remote-assets" in action.option_strings
    )

    assert action.default is False


def test_blocked_image_placeholder_css_is_print_friendly(tmp_path):
    from mardas_folio.markdown import render_markdown_file
    from mardas_folio.renderer import PdfOptions, build_html

    input_path = tmp_path / "missing.md"
    input_path.write_text("![Missing](missing.png)\n", encoding="utf-8")
    result = render_markdown_file(input_path)
    html = build_html(result, PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf"))

    assert 'class="md2pdf-image-placeholder' in html.split("<body", 1)[1]
    rule = html.split(".md2pdf-article .md2pdf-image-placeholder {", 1)[1].split("}", 1)[0]
    assert "overflow-wrap: anywhere" in rule
    assert "break-inside: avoid" in rule


def test_wide_table_css_fits_columns_for_print(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    columns = "|" + "|".join(f"C{i}" for i in range(1, 13)) + "|"
    divider = "|" + "|".join("---" for _ in range(12)) + "|"
    values = "|" + "|".join(f"Value {i}" for i in range(1, 13)) + "|"
    md = "\n".join([columns, divider, values])
    input_path = tmp_path / "wide.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    # A wide table scrolls inside its frame on a screen instead of widening the page.
    assert "table-wrap--wide" in html or "table-wrap--very-wide" in html
    frame = html.split(".md2pdf-article .table-wrap {", 1)[1].split("}", 1)[0]
    assert "overflow-x: auto;" in frame


def test_pdf_date_honors_source_date_epoch(monkeypatch):
    from mardas_folio.renderer import _pdf_date

    monkeypatch.setenv("SOURCE_DATE_EPOCH", "1735689600")

    assert _pdf_date() == "D:20250101000000+00'00'"


def test_watermark_css_overlays_content_with_mode_aware_blending(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    input_path = tmp_path / "watermark.md"
    input_path.write_text("# Watermark\n", encoding="utf-8")
    html = build_html(
        render_markdown("# Watermark\n"),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "out.pdf",
            watermark_text="DRAFT",
            style="textbook",
            mode="dark",
        ),
    )

    assert '<div class="md2pdf-watermark md2pdf-watermark--text"' in html
    rule = html.split(".md2pdf-watermark {", 1)[1].split("}", 1)[0]
    # Behind the text, in the page's muted colour, untouchable.
    assert "position: fixed;" in rule
    assert "pointer-events: none;" in rule
    assert "color: var(--folio-muted);" in html
    assert "color-scheme: dark;" in html


def test_build_html_uses_resolved_appearance_classes_and_palette_css(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    input_path = tmp_path / "appearance.md"
    input_path.write_text("# Appearance\n", encoding="utf-8")
    html = build_html(
        render_markdown("# Appearance\n"),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "out.pdf",
            style="modern",
            palette="emerald",
            mode="dark",
        ),
    )

    assert "md2pdf-style-modern" in html
    assert "md2pdf-palette-emerald" in html
    assert "md2pdf-mode-dark" in html
    # The tokens are the native theme's own colours for this appearance.
    from mardas_folio.typeset.document import theme_for
    from mardas_folio.typeset.theme import css_hex

    options = PdfOptions(
        input_path=input_path,
        output_path=tmp_path / "out.pdf",
        style="modern",
        palette="emerald",
        mode="dark",
    )
    theme = theme_for(render_markdown("# Appearance\n"), options, direction="ltr", lang="en")
    assert theme.dark
    assert f"--folio-accent: {css_hex(theme.accent)};" in html
    assert f"--folio-page: {css_hex(theme.background)};" in html


def test_front_matter_appearance_is_used_when_cli_keeps_defaults(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\nappearance:\n  style: textbook\n  palette: rose\n  mode: dark\n---\n\n# Title\n"
    input_path = tmp_path / "frontmatter.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "md2pdf-style-modern" in html
    assert "md2pdf-palette-rose" in html
    assert "md2pdf-mode-dark" in html


def test_cli_lists_appearance_choices_without_input(capsys):
    from mardas_folio.cli import main

    assert main(["--list-styles"]) == 0
    styles_output = capsys.readouterr().out
    assert "Styles" in styles_output
    assert "modern" in styles_output
    assert "textbook" not in styles_output

    assert main(["--list-palettes"]) == 0
    palettes_output = capsys.readouterr().out
    assert "Palettes" in palettes_output
    assert "blue" in palettes_output
    assert "emerald" in palettes_output

    assert main(["--list-modes"]) == 0
    modes_output = capsys.readouterr().out
    assert "Modes" in modes_output
    assert "light" in modes_output
    assert "dark" in modes_output


def test_dark_appearance_css_uses_black_paper():
    from mardas_folio.appearance import PALETTES_ORDER, palette_css

    for palette in PALETTES_ORDER:
        assert "background: #000000 !important" in palette_css(palette, "dark")


def test_dark_appearance_css_overrides_full_bleed_cover_background():
    from mardas_folio.appearance import palette_css

    css = palette_css("emerald", "dark", "textbook")

    assert "body.md2pdf-mode-dark.md2pdf-cover-full-bleed .md2pdf-cover" in css
    assert "linear-gradient(180deg, #000000 0%, #171717 100%) !important" in css
    assert "var(--accent)" in css


def test_light_appearance_css_tints_cover_with_palette():
    from mardas_folio.appearance import palette_css

    css = palette_css("rose", "light", "modern")

    assert "body.md2pdf-palette-rose:not(.md2pdf-mode-dark) .md2pdf-cover" in css
    assert "color-mix(in srgb, var(--accent) 14%" in css
    assert "--accent: #e11d48" in css


def test_cover_eyebrow_is_not_rendered_as_badge_highlight(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = """---
title: Guide
cover_label: Complete Guide
---

# Body
"""
    input_path = tmp_path / "cover.md"
    input_path.write_text(md, encoding="utf-8")

    light_html = build_html(
        render_markdown(md),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "out-light.pdf",
            style="github",
            palette="amber",
            mode="light",
        ),
    )
    dark_html = build_html(
        render_markdown(md),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "out-dark.pdf",
            style="github",
            palette="amber",
            mode="dark",
        ),
    )

    # The cover label uses plain accent text on the paper in either mode.
    for html in (light_html, dark_html):
        assert '<span class="md2pdf-cover__eyebrow">Complete Guide</span>' in html
        rule = html.split(".md2pdf-cover__eyebrow {", 1)[1].split("}", 1)[0]
        assert "background:" not in rule and "border-radius:" not in rule
        assert "color: var(--folio-accent);" in rule
        assert "box-shadow" not in rule and "border:" not in rule
    assert "color-scheme: light;" in light_html
    assert "color-scheme: dark;" in dark_html


def test_numbered_code_css_aligns_line_numbers_with_code_rows(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = '```python title="main.py" linenos\nprint(1)\nprint(2)\n```\n'
    input_path = tmp_path / "code.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "code-block--numbered" in html
    # Numbers and code share one font, size and line height, so each number stays on its row.
    pre = html.split(".md2pdf-article figure.code-block > pre {", 1)[1].split("}", 1)[0]
    assert "font-size: var(--folio-code-size);" in pre
    assert "line-height: 1.5;" in pre
    assert "white-space: pre;" in pre
    cells = html.split(".md2pdf-article table.codehilitetable td {", 1)[1].split("}", 1)[0]
    assert "padding: 0;" in cells and "vertical-align: top;" in cells
    numbers = html.split(".md2pdf-article table.codehilitetable td.linenos pre {", 1)[1]
    numbers = numbers.split("}", 1)[0]
    assert "color: var(--folio-muted);" in numbers
    assert "font-variant-numeric: tabular-nums;" in numbers
    assert "user-select: none;" in html


def test_highlighted_code_css_preserves_indentation_and_line_metrics(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = (
        '```python title="renderer.py" {2} linenos\n'
        "def convert(markdown: str) -> bytes:\n"
        "    html = render_markdown(markdown)\n"
        "    pdf = render_pdf(html)\n"
        "    return pdf\n"
        "```\n"
    )
    input_path = tmp_path / "highlighted-code.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    # A highlighted line is a full-width band in the PDF's highlight colour, its indentation kept.
    band = html.split(".md2pdf-article .codehilite :is(.hll, .code-change) {", 1)[1]
    assert "display: block;" in band.split("}", 1)[0]
    assert ".md2pdf-article .codehilite .hll {\n  background: var(--folio-code-hll);" in html
    assert "--folio-code-hll: #" in html
    assert '<span class="hll">    <span class="n">html</span>' in html
    assert '</span>\n    <span class="n">pdf</span>' in html


def test_cover_branding_is_off_by_default(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\ntitle: User Report\n---\n\n# Body\n"
    input_path = tmp_path / "report.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "md2pdf-cover--branding-off" in html
    assert '<div class="md2pdf-cover__brand' not in html
    assert '<span class="md2pdf-cover__brand-copy' not in html
    assert "<strong>Mardas Folio</strong>" not in html
    assert "<em>Markdown to PDF Engine</em>" not in html


def test_cover_branding_full_is_explicit(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\ntitle: Guide\nbranding:\n  mode: full\n---\n\n# Body\n"
    input_path = tmp_path / "guide.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "md2pdf-cover--branding-full" in html
    assert "md2pdf-cover__brand--full" in html
    assert "md2pdf-cover__brand--product" in html
    assert "md2pdf-cover__brand--custom" not in html
    # The printed cover's brand: an 11 mm mark, then the name and the footer line.
    assert 'class="md2pdf-cover__mark"><img class="md2pdf-cover__logo"' in html
    mark = html.split(".md2pdf-cover__mark {", 1)[1].split("}", 1)[0]
    assert "inline-size: calc(11 * var(--mm));" in mark
    assert "background:" not in mark and "border-radius:" not in mark
    assert 'class="md2pdf-cover__logo" src="data:image/svg+xml;base64,' in html
    assert '<svg class="md2pdf-cover__decor"' in html
    assert "Mardas Folio" in html
    assert "Markdown to PDF Engine" in html


def test_cover_branding_uses_custom_brand_metadata(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = """---
title: Internal Report
branding:
  mode: full
brand:
  name: Acme Research Lab
  footer: Internal Report
---

# Body
"""
    input_path = tmp_path / "branded.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "md2pdf-cover--branding-full" in html
    assert "md2pdf-cover__brand--full md2pdf-cover__brand--custom" in html
    assert "md2pdf-cover__brand--full md2pdf-cover__brand--product" not in html
    assert "Acme Research Lab" in html
    assert "Internal Report" in html
    assert "Markdown to PDF Engine" not in html


def test_cover_branding_subtle_is_not_a_large_brand_block(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\ntitle: Report\n---\n\n# Body\n"
    input_path = tmp_path / "subtle.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md),
        PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf", branding="subtle"),
    )

    assert "md2pdf-cover--branding-subtle" in html
    assert "md2pdf-cover__brand--subtle" in html
    assert "Generated with Mardas Folio" in html
    assert '<span class="md2pdf-cover__mark"' not in html


def _strict_source(tmp_path, body):
    source = tmp_path / "in.md"
    source.write_text(f"# Title\n\n{body}\n", encoding="utf-8")
    return source


def test_strict_publication_fails_when_required_font_is_missing(tmp_path):
    import pytest

    from mardas_folio.quality import FontValidationError
    from mardas_folio.renderer import PdfOptions, convert

    options = PdfOptions(
        input_path=_strict_source(tmp_path, "Text."),
        output_path=tmp_path / "out.pdf",
        quality_profile="strict-publication",
        required_fonts=("Folio Missing Family",),
        cover=False,
    )
    with pytest.raises(FontValidationError, match="Folio Missing Family"):
        convert(options)
    assert not (tmp_path / "out.pdf").exists()


def test_strict_publication_fails_when_a_formula_cannot_be_set(tmp_path):
    import pytest

    from mardas_folio.quality import MathJaxRenderError
    from mardas_folio.renderer import PdfOptions, convert

    options = PdfOptions(
        input_path=_strict_source(tmp_path, r"$$\frac{1}{$$"),
        output_path=tmp_path / "out.pdf",
        quality_profile="strict-publication",
        cover=False,
    )
    with pytest.raises(MathJaxRenderError):
        convert(options)
    assert not (tmp_path / "out.pdf").exists()


def test_quality_report_serializes_font_and_typesetting_evidence(tmp_path):
    import json

    from mardas_folio.renderer import PdfOptions, convert

    report_path = tmp_path / "quality.json"
    options = PdfOptions(
        input_path=_strict_source(tmp_path, r"Inline $x^2$ math."),
        output_path=tmp_path / "out.pdf",
        quality_report=report_path,
        required_fonts=("Vazirmatn",),
        cover=False,
    )
    convert(options)
    payload = json.loads(report_path.read_text(encoding="utf-8"))
    assert payload["ok"] is True
    categories = {event["category"] for event in payload["events"]}
    assert {"fonts", "typesetting", "render"} <= categories


@pytest.mark.parametrize("kind", ["sheet", "resume"])
def test_layout_measurement_preserves_a_callers_quality_report(tmp_path, kind):
    options = PdfOptions(
        input_path=tmp_path / f"source.{kind}.json",
        output_path=tmp_path / "output.pdf",
        quality_profile="strict-publication",
    )
    report = options.quality_log
    report.record("previous", "passed", "A completed publication")
    before = report.payload()
    if kind == "sheet":
        source = {
            "type": SHEET_TYPE,
            "version": 1,
            "id": "layout",
            "pages": [{"id": "p1", "cells": [{"id": "c1", "markdown": "Test"}]}],
        }
        result = sheet_layout_request(
            "sheet.measure", options, json.dumps(source), page_id=None, cell_id=None, session=None
        )
        assert result["cells"][0]["fits"]
    else:
        source = {"kind": "mardas-resume", "version": 1, "basics": {"name": "Aria Fiction"}}
        assert resume_layout_request(options, json.dumps(source), session=None)

    assert options.quality_log is report
    assert report.payload() == before
    assert not options.output_path.exists()
