from mardas_folio.appearance import PALETTES_ORDER
from mardas_folio.markdown import render_markdown
from mardas_folio.renderer import PdfOptions, build_html
from mardas_folio.typeset.canvas import hex_color, mix
from mardas_folio.typeset.document import theme_for
from mardas_folio.typeset.theme import css_hex
from tests._paths import ROOT

STYLE_DIR = ROOT / "src" / "mardas_folio" / "assets"


def _theme(md, input_path, *, direction="ltr", lang="en", **appearance):
    """The native theme an export with these options is set with."""
    options = PdfOptions(input_path=input_path, output_path=input_path.with_suffix(".pdf"))
    for key, value in appearance.items():
        setattr(options, key, value)
    return theme_for(render_markdown(md), options, direction=direction, lang=lang)


def _code_band(html):
    return html.split(".md2pdf-article .codehilite .hll {", 1)[1].split("}", 1)[0]


def test_toc_can_split_across_pages_without_moving_whole_sections():
    for style in STYLE_DIR.glob("style-*.css"):
        css = style.read_text(encoding="utf-8")
        assert ".md2pdf-toc" in css
        assert "page-break-inside: auto" in css
        assert "break-inside: auto" in css
        assert "page-break-inside: avoid" in css


def test_dark_style_overrides_details_and_mermaid_for_contrast():
    from mardas_folio.appearance import palette_css

    css = palette_css("neutral", "dark", "modern")
    assert "--md2pdf-details-bg: #171717" in css
    assert "--md2pdf-details-ink: #eeeeee" in css
    assert "--md2pdf-code-highlight-bg: color-mix(in srgb, var(--accent) 30%, #101010)" in css
    assert "--md2pdf-code-highlight-border: color-mix(in srgb, var(--accent) 68%, #333333)" in css
    assert "--md2pdf-mermaid-figure-bg: color-mix(in srgb, #0a0a0a 90%, var(--accent) 4%)" in css
    assert "--md2pdf-mermaid-figure-border: color-mix(in srgb, var(--accent) 28%, #333333)" in css
    assert "--md2pdf-mermaid-bg: color-mix(in srgb, #0a0a0a 94%, #000000 6%)" in css
    assert "--md2pdf-mermaid-node-bg: color-mix(in srgb, #222222 88%, var(--accent) 8%)" in css
    assert "--md2pdf-mermaid-node-ink: #ffffff" in css
    assert "--md2pdf-mermaid-stroke: color-mix(in srgb, var(--accent) 76%, #ffffff 24%)" in css
    assert "--md2pdf-mermaid-edge-ink: #ffffff" in css
    assert "--md2pdf-mermaid-label-bg: color-mix(in srgb, #0a0a0a 84%, #000000 16%)" in css
    assert "--md2pdf-mermaid-label-border: color-mix(in srgb, var(--accent) 38%, #333333)" in css
    assert "--md2pdf-mermaid-label-halo: #0a0a0a" in css
    assert "background: var(--md2pdf-mermaid-figure-bg) !important;" in css
    assert "border-color: var(--md2pdf-mermaid-figure-border) !important;" in css


def test_all_dark_appearance_styles_emit_complete_mermaid_contrast_contract():
    from mardas_folio.appearance import PALETTES_ORDER, STYLES, palette_css

    required_vars = [
        "--md2pdf-mermaid-figure-bg:",
        "--md2pdf-mermaid-figure-border:",
        "--md2pdf-mermaid-figure-ink:",
        "--md2pdf-mermaid-bg:",
        "--md2pdf-mermaid-border:",
        "--md2pdf-mermaid-node-bg:",
        "--md2pdf-mermaid-node-ink:",
        "--md2pdf-mermaid-stroke:",
        "--md2pdf-mermaid-edge-ink:",
        "--md2pdf-mermaid-label-bg:",
        "--md2pdf-mermaid-label-border:",
        "--md2pdf-mermaid-label-halo:",
        "--md2pdf-mermaid-caption-ink:",
        "--md2pdf-code-highlight-bg:",
        "--md2pdf-code-highlight-border:",
    ]
    for style in STYLES:
        for palette in PALETTES_ORDER:
            css = palette_css(palette, "dark", style)
            for var in required_vars:
                assert var in css
            assert "body.md2pdf-mode-dark .mermaid-diagram" in css
            assert "background: var(--md2pdf-mermaid-figure-bg) !important;" in css
            assert "border-color: var(--md2pdf-mermaid-figure-border) !important;" in css


def test_only_the_modern_stylesheet_is_packaged():
    assert sorted(file.name for file in STYLE_DIR.glob("style-*.css")) == ["style-modern.css"]


def test_palette_overrides_are_emitted_for_every_palette(tmp_path):
    md = "---\ntitle: Palette QA\ncover_label: Label\n---\n\n# Heading\n\n> [!NOTE]\n> Callout\n"
    input_path = tmp_path / "palette.md"
    input_path.write_text(md, encoding="utf-8")
    accents: set[str] = set()
    for palette in PALETTES_ORDER:
        html = build_html(
            render_markdown(md),
            PdfOptions(
                input_path=input_path,
                output_path=tmp_path / f"{palette}.pdf",
                style="modern",
                palette=palette,
                mode="light",
            ),
        )
        theme = _theme(md, input_path, style="modern", palette=palette, mode="light")
        accent = css_hex(theme.accent)
        assert f"--folio-accent: {accent};" in html
        note = hex_color("#0969da") if theme.monochrome else theme.accent
        assert f"--folio-note: {css_hex(note)};" in html
        assert f"--folio-note-fill: {css_hex(mix(theme.background, note, 0.055))};" in html
        accents.add(accent)
    assert len(accents) == len(PALETTES_ORDER)


def test_neutral_callouts_keep_distinct_colours_in_both_modes(tmp_path):
    from mardas_folio.markdown import CALLOUT_KIND_ALIASES
    from mardas_folio.typeset.theme import callout_style

    kinds = set(CALLOUT_KIND_ALIASES.values())
    styles = {callout_style(["callout", f"callout-{kind}"]) for kind in kinds}
    assert styles == {"note", "tip", "important", "warning", "caution", "quotation"}
    assert callout_style(["blockquote"]) is None
    for mode in ("light", "dark"):
        theme = _theme("# Example", tmp_path / "report.md", palette="neutral", mode=mode)
        assert theme.monochrome
        colours = [theme.callout_colors(kind) for kind in styles - {"quotation"}]
        for channel in zip(*colours, strict=True):
            assert len(set(channel)) == 5
            assert all(len(set(rgb)) > 1 for rgb in channel)


def test_all_appearance_combinations_emit_clean_palette_css(tmp_path):
    from mardas_folio.appearance import MODES, PALETTES_ORDER, STYLES
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = "---\ntitle: Matrix\ncover_label: Complete Guide\n---\n\n# Heading\n\n`code` and <mark>mark</mark>.\n"
    result = render_markdown(md)
    input_path = tmp_path / "matrix.md"
    input_path.write_text(md, encoding="utf-8")
    for style in STYLES:
        for palette in PALETTES_ORDER:
            for mode in MODES:
                html = build_html(
                    result,
                    PdfOptions(
                        input_path=input_path,
                        output_path=tmp_path / f"{style}-{palette}-{mode}.pdf",
                        style=style,
                        palette=palette,
                        mode=mode,
                    ),
                )
                assert f"md2pdf-style-{style}" in html
                assert f"md2pdf-palette-{palette}" in html
                assert f"md2pdf-mode-{mode}" in html
                theme = _theme(md, input_path, style=style, palette=palette, mode=mode)
                assert f"--folio-page: {css_hex(theme.background)};" in html
                assert f"--folio-mark: {css_hex(theme.mark)};" in html
                hll = css_hex(mix(theme.code, theme.accent, 0.12))
                assert f"--folio-code-hll: {hll};" in html
                assert "background: var(--folio-code-hll);" in _code_band(html)
                assert f"color-scheme: {'dark' if theme.dark else 'light'};" in html


def test_dark_code_highlight_overrides_root_light_code_surface(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = (
        '```python title="renderer.py" {2} linenos\n'
        "def convert(markdown: str) -> bytes:\n"
        "    html = render_markdown(markdown)\n"
        "    return html\n"
        "```\n"
    )
    input_path = tmp_path / "dark-highlight.md"
    input_path.write_text(md, encoding="utf-8")

    html = build_html(
        render_markdown(md),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "dark-highlight.pdf",
            style="modern",
            palette="slate",
            mode="dark",
        ),
    )

    assert "md2pdf-style-modern" in html
    assert "md2pdf-mode-dark" in html
    theme = _theme(md, input_path, style="modern", palette="slate", mode="dark")
    assert theme.dark
    # The band is the dark code surface tinted with the accent, never the light surface.
    assert f"--folio-code: {css_hex(theme.code)};" in html
    assert f"--folio-code-hll: {css_hex(mix(theme.code, theme.accent, 0.12))};" in html
    assert sum(theme.code) < 1.5


def test_code_highlight_uses_code_surface_not_pale_callout_color(tmp_path):
    md = '```python title="renderer.py" {2} linenos\ndef convert(markdown: str) -> bytes:\n    html = render_markdown(markdown)\n    return html\n```\n'
    input_path = tmp_path / "highlight.md"
    input_path.write_text(md, encoding="utf-8")
    html = build_html(
        render_markdown(md),
        PdfOptions(
            input_path=input_path,
            output_path=tmp_path / "highlight.pdf",
            style="modern",
            palette="emerald",
            mode="light",
        ),
    )

    assert "code-block--highlighted" in html
    theme = _theme(md, input_path, style="modern", palette="emerald", mode="light")
    assert f"--folio-code-hll: {css_hex(mix(theme.code, theme.accent, 0.12))};" in html
    assert "background: var(--folio-code-hll);" in _code_band(html)
    assert "accent-soft" not in _code_band(html)


def test_dark_mode_palettes_use_screen_safe_accent_tokens():
    from mardas_folio.appearance import DARK_PALETTES, DARK_STYLE_SURFACES, palette_css

    def relative_luminance(hex_color: str) -> float:
        channels = [int(hex_color[index : index + 2], 16) / 255 for index in (1, 3, 5)]
        linear = [
            value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4
            for value in channels
        ]
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

    def contrast_ratio(first: str, second: str) -> float:
        lighter, darker = sorted(
            [relative_luminance(first), relative_luminance(second)], reverse=True
        )
        return (lighter + 0.05) / (darker + 0.05)

    slate_css = palette_css("slate", "dark", "modern")
    neutral_css = palette_css("neutral", "dark", "modern")
    emerald_css = palette_css("emerald", "dark", "modern")

    assert "--accent: #cbd5e1" in slate_css
    assert "--accent: #d4d4d4" in neutral_css
    assert "--accent: #34d399" in emerald_css
    assert "body.md2pdf-mode-dark .md2pdf-toc a" in slate_css
    for palette in DARK_PALETTES.values():
        for surface in DARK_STYLE_SURFACES.values():
            assert contrast_ratio(palette["accent"], surface["page"]) >= 4.5
            assert contrast_ratio(palette["accent"], surface["panel"]) >= 4.5


def test_rtl_script_code_blocks_use_persian_font_fallback(tmp_path):
    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import PdfOptions, build_html

    md = '---\nlang: fa\ndir: rtl\n---\n\n```yaml\ntitle: "گزارش فنی من"\nversion: "1.0.0"\n```\n'
    input_path = tmp_path / "rtl-code.md"
    input_path.write_text(md, encoding="utf-8")

    html = build_html(
        render_markdown(md), PdfOptions(input_path=input_path, output_path=tmp_path / "out.pdf")
    )

    assert "code-block--rtl-script" in html
    assert "code-block--mixed-script" in html
    # Persian letters in code fall back to the document's Persian face, as in the PDF.
    assert '--folio-mono: "IBM Plex Mono", "Vazirmatn", monospace;' in html
    assert 'font-family: "IBM Plex Mono"' in html and 'font-family: "Vazirmatn"' in html


def test_modern_emerald_palette_has_strong_guide_identity_contract():
    from mardas_folio.appearance import palette_css

    css = palette_css("emerald", "light", "modern")

    assert "md2pdf-style-modern.md2pdf-palette-emerald" in css
    assert "#10b981" in css
    assert "callout-warning" in css
    assert "md2pdf-cover__brand" in css
    assert "box-shadow: none !important;" in css
    assert "0 8px 22px" not in css
    assert "md2pdf-cover__brand--product .md2pdf-cover__mark" in css
    assert (
        "background: transparent !important;"
        in css.split(".md2pdf-cover__mark {")[-1].split("}")[0]
    )
    assert "#047857" in css
    assert "md2pdf-cover__brand--custom" not in css
    assert "linear-gradient(180deg, #ecfdf5 0%, #ffffff 100%)" in css
