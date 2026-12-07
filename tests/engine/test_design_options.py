"""The template's semantic design options: accepted everywhere, and each one visible on the page."""

from __future__ import annotations

from pathlib import Path

import pytest
from pypdf import PdfReader

from mardas_folio.application import render_document
from mardas_folio.engine_errors import EngineError
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.render_requests import pdf_options_from_request
from mardas_folio.typeset.canvas import hex_color
from mardas_folio.typeset.theme import TYPE_SCALES, build_theme

SAMPLE = (
    "# Sample heading\n\n## A smaller heading\n\nBody text with a [link](https://example.org).\n"
)


def _source(tmp_path: Path) -> Path:
    source = tmp_path / "sample.md"
    source.write_text(SAMPLE, encoding="utf-8")
    return source


def test_requested_design_options_reach_the_theme(tmp_path: Path) -> None:
    options = pdf_options_from_request(
        input_path=_source(tmp_path),
        discover_config=False,
        options={
            "accent_color": "#2A7B88",
            "body_font": "caladea",
            "heading_font": "serif",
            "type_scale": "dramatic",
        },
    )
    assert options.accent_color == "#2a7b88"
    theme = build_theme(options)
    assert theme.accent == hex_color("#2a7b88")
    assert (theme.family, theme.heading_family) == ("Caladea", "Libertinus Serif")
    assert theme.scale == pytest.approx(TYPE_SCALES["dramatic"])


def test_a_project_configures_the_design(tmp_path: Path) -> None:
    (tmp_path / "mardas.toml").write_text(
        'schema_version = 1\n\n[appearance]\naccent_color = "#abc"\n'
        'heading_font = "caladea"\ntype_scale = "compact"\n',
        encoding="utf-8",
    )
    options = pdf_options_from_request(input_path=_source(tmp_path))
    assert (options.accent_color, options.heading_font, options.type_scale) == (
        "#aabbcc",
        "caladea",
        "compact",
    )


@pytest.mark.parametrize(
    ("option", "value"),
    [("accent_color", "teal"), ("type_scale", "huge"), ("heading_font", "comic")],
)
def test_values_outside_the_design_are_refused(tmp_path: Path, option: str, value: str) -> None:
    with pytest.raises(EngineError) as error:
        pdf_options_from_request(
            input_path=_source(tmp_path), discover_config=False, options={option: value}
        )
    assert error.value.code == "MARDAS-INVALID-PARAMS"


def test_a_legacy_style_presets_the_typeface_and_scale_unless_they_are_chosen() -> None:
    plain = PdfOptions(Path("a.md"), Path("a.pdf"))
    assert build_theme(plain, style="modern").family == "IBM Plex Sans"
    academic = build_theme(plain, style="academic")
    assert academic.family == "Libertinus Serif"
    assert academic.scale == pytest.approx(TYPE_SCALES["compact"])
    assert build_theme(plain, style="textbook").scale == pytest.approx(TYPE_SCALES["expressive"])
    chosen = PdfOptions(Path("a.md"), Path("a.pdf"), body_font="sans", type_scale="expressive")
    theme = build_theme(chosen, style="academic")
    assert theme.family == "IBM Plex Sans"
    assert theme.scale == pytest.approx(TYPE_SCALES["expressive"])


def _page_content(tmp_path: Path, name: str, **design: str) -> bytes:
    options = PdfOptions(_source(tmp_path), tmp_path / f"{name}.pdf", cover=False, **design)
    render_document(options)
    page = PdfReader(options.output_path).pages[0]
    contents = page.get_contents()
    assert contents is not None
    fonts = sorted(str(font["/BaseFont"]) for font in page["/Resources"]["/Font"].values())
    return contents.get_data() + "".join(fonts).encode()


def test_every_design_option_changes_the_printed_page(tmp_path: Path) -> None:
    base = _page_content(tmp_path, "base")
    for name, design in {
        "accent": {"accent_color": "#8a2be2"},
        "heading": {"heading_font": "serif"},
        "scale": {"type_scale": "dramatic"},
        "body": {"body_font": "caladea"},
    }.items():
        assert _page_content(tmp_path, name, **design) != base, name
