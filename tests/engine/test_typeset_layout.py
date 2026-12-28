"""Native document layout: page breaking, SVG drawing input, design tokens and the HTML flow."""

from __future__ import annotations

import math
from types import SimpleNamespace

import pytest

from mardas_folio.typeset import svg
from mardas_folio.typeset.canvas import Page
from mardas_folio.typeset.document import _draw_details
from mardas_folio.typeset.flow import Box, Frame, Gap, PageBreak, page_of_names, paginate
from mardas_folio.typeset.htmlflow import LayoutBuilder, LineObject
from mardas_folio.typeset.mathlayout import MathFormula
from mardas_folio.typeset.theme import TYPE_SCALES, build_theme


def _boxes(flow) -> list[Box]:
    return [placement.box for placement in flow.placements]


def test_paginate_breaks_pages_and_drops_gaps_at_the_top() -> None:
    a, b, c = Box(40), Box(40), Box(40)
    pages = paginate([a, Gap(15), b, Gap(15), c], body_height=100)
    assert [_boxes(page) for page in pages] == [[a, b], [c]]
    assert pages[1].placements[0].y == 0.0
    assert pages[0].placements[1].y == pytest.approx(55.0)


def test_paginate_collapses_adjacent_gaps_and_honours_forced_breaks() -> None:
    a, b, c = Box(10), Box(10), Box(10)
    pages = paginate([a, Gap(5), Gap(12), b, PageBreak(), PageBreak(), c], body_height=500)
    assert len(pages) == 2
    assert pages[0].placements[1].y == pytest.approx(22.0)
    assert _boxes(pages[1]) == [c]


def test_paginate_carries_keep_with_next_chains() -> None:
    body = Box(60)
    heading = Box(20, keep=True)
    after = Box(30)
    pages = paginate([body, heading, after], body_height=100)
    assert [_boxes(page) for page in pages] == [[body], [heading, after]]


def test_paginate_keeps_the_gap_below_a_heading_carried_to_a_new_page() -> None:
    body = Box(60)
    heading = Box(20, keep=True)
    after = Box(30)
    pages = paginate([body, Gap(10), heading, Gap(6), after], body_height=100)
    assert [_boxes(page) for page in pages] == [[body], [heading, after]]
    # The gap above the heading goes at the top of the page; the one below it stays.
    assert pages[1].placements[0].y == 0.0
    assert pages[1].placements[1].y == pytest.approx(26.0)


def test_paginate_repeats_table_headers_and_pads_continued_frames() -> None:
    frame = Frame(0, 100, pad=5)
    header = Box(10, frames=(frame,))
    rows = [Box(30, frames=(frame,), header=header) for _ in range(4)]
    frame.first, frame.last = header, rows[-1]
    pages = paginate([header, *rows], body_height=80)
    assert len(pages) == 2
    second = pages[1].placements
    assert second[0].box is header and second[0].y == pytest.approx(5.0)
    assert second[1].box is rows[2]


def test_paginate_reserves_room_for_footnotes_on_the_citing_page() -> None:
    note = Box(30, names=("fn-1",))
    citing = Box(20, notes=(note,))
    filler = [Box(20) for _ in range(3)]
    pages = paginate([citing, *filler], body_height=100, note_separator=10)
    # 20 + 30 + 10 of notes leaves room for two more lines, not three.
    assert len(pages[0].placements) == 3
    assert pages[0].notes == [note]
    assert page_of_names(pages)["fn-1"] == 0


def test_svg_path_parser_resolves_relative_commands_and_arcs() -> None:
    commands = svg.parse_path("M10 10 h20 v20 l-20 0 z")
    assert commands[0] == ("M", 10.0, 10.0)
    assert ("L", 30.0, 10.0) in commands and ("L", 30.0, 30.0) in commands
    assert commands[-1] == ("Z",)
    arc = svg.parse_path("M0 0 A10 10 0 0 1 20 0")
    assert arc[0] == ("M", 0.0, 0.0)
    assert all(command[0] == "C" for command in arc[1:])
    end = arc[-1]
    assert end[-2] == pytest.approx(20.0) and end[-1] == pytest.approx(0.0, abs=1e-9)


def test_svg_transforms_compose_in_document_order() -> None:
    assert svg.parse_transform("translate(10 20) scale(2)") == (2.0, 0.0, 0.0, 2.0, 10.0, 20.0)
    a, b, c, d, e, f = svg.parse_transform("rotate(90)")
    assert (a, b, c, d) == pytest.approx((0.0, 1.0, -1.0, 0.0), abs=1e-12)
    assert svg.parse_transform("matrix(1 0 0 1 3 4)") == (1.0, 0.0, 0.0, 1.0, 3.0, 4.0)


def test_svg_colors_cover_names_hex_rgb_and_none() -> None:
    assert svg.parse_color("none") == (None, 1.0)
    color, alpha = svg.parse_color("#ff0000")
    assert color == pytest.approx((1.0, 0.0, 0.0)) and alpha == 1.0
    color, alpha = svg.parse_color("rgba(0, 0, 255, 0.5)")
    assert color == pytest.approx((0.0, 0.0, 1.0)) and alpha == pytest.approx(0.5)
    color, _ = svg.parse_color("currentColor", (0.2, 0.3, 0.4))
    assert color == (0.2, 0.3, 0.4)


def test_theme_settings_each_change_the_design() -> None:
    base = build_theme(SimpleNamespace())
    custom = build_theme(
        SimpleNamespace(
            accent_color="#ff6600",
            body_font="serif",
            body_size_pt=13,
            body_leading=1.8,
            type_scale="dramatic",
            margin_x="25mm",
        )
    )
    assert custom.accent != base.accent
    assert custom.family != base.family and custom.rtl_family != base.rtl_family
    assert custom.size == 13 and custom.leading == 1.8
    assert custom.scale == TYPE_SCALES["dramatic"]
    assert custom.heading_size(1) / custom.size == pytest.approx(TYPE_SCALES["dramatic"] ** 4)
    assert custom.margin_x > base.margin_x
    dark = build_theme(SimpleNamespace(), mode="dark")
    assert dark.page is not None and dark.ink != base.ink
    clamped = build_theme(SimpleNamespace(body_size_pt=99, type_scale="9"))
    assert clamped.size == 30 and clamped.scale == 1.5


def _layout(markup: str, **theme_options) -> LayoutBuilder:
    theme = build_theme(SimpleNamespace(**theme_options))
    builder = LayoutBuilder(theme)
    builder.html(markup)
    return builder


def test_flow_lays_out_semantic_html_into_boxes() -> None:
    builder = _layout(
        "<h1 id='intro'>Intro</h1><p>Hello <strong>world</strong>.</p>"
        "<ul><li>One</li><li>Two</li></ul>"
        "<table><thead><tr><th>A</th><th>B</th></tr></thead>"
        "<tbody><tr><td>1</td><td>2</td></tr></tbody></table>"
        "<pre><code>print(1)\nprint(2)</code></pre>"
    )
    boxes = [item for item in builder.items if isinstance(item, Box)]
    assert len(boxes) >= 7
    assert "intro" in boxes[0].names
    assert not builder.warnings


def test_local_footnotes_ride_on_the_citing_line_with_nested_lists() -> None:
    builder = _layout(
        "<p>Cited<sup id='fnref-1'><a href='#fn-1'>1</a></sup> here.</p>"
        "<section class='footnotes footnotes--local'><ol>"
        "<li id='fn-1'><span class='footnote-marker'>1.</span><div class='footnote-body'>"
        "<p>Note text.</p><ul><li>alpha</li><li>beta</li></ul></div> "
        "<span class='footnote-backrefs'><a class='footnote-backref' href='#fnref-1'>↩</a>"
        "</span></li></ol></section>"
    )
    boxes = [item for item in builder.items if isinstance(item, Box)]
    citing = [box for box in boxes if box.notes]
    assert len(citing) == 1
    # Marker line plus the two list items, and nothing duplicated into the body.
    assert len(citing[0].notes) == 3
    assert "fn-1" in citing[0].notes[0].names
    assert len(boxes) == 1


@pytest.mark.parametrize(("direction", "label"), [("rtl", "نسخه"), ("ltr", "Version")])
def test_cover_versions_keep_visual_order_and_align_with_the_label(direction, label) -> None:
    theme = build_theme(SimpleNamespace(), direction=direction)
    builder = LayoutBuilder(theme)
    page = Page(theme.page_width, theme.page_height)
    version = "2.3.4-beta.16"
    _draw_details(
        page,
        theme,
        builder.composer,
        [(label, [version])],
        builder.body,
        theme.margin_x,
        theme.content_width,
        theme.rtl,
        0,
    )
    text = [op for op in page.ops if op[0] == "text"]
    runs = sorted((op[1], op[3]) for op in text if op[2] > text[0][2])
    assert "".join(run.text for _, run in runs) == version
    if theme.rtl:
        assert runs[-1][0] + runs[-1][1].width == pytest.approx(theme.page_width - theme.margin_x)
    else:
        assert runs[0][0] == pytest.approx(theme.margin_x)


def test_rtl_document_mirrors_list_markers_into_the_right_margin() -> None:
    rtl = LayoutBuilder(build_theme(SimpleNamespace(), direction="rtl", lang="fa"))
    rtl.html("<ul><li>یک</li></ul>")
    box = next(item for item in rtl.items if isinstance(item, Box))

    drawn: list[float] = []

    class Recorder:
        def __getattr__(self, name):
            def record(*args, **kwargs):
                if name == "text":
                    drawn.append(args[0])

            return record

    assert box.draw is not None
    box.draw(Recorder(), 0.0, 0.0)  # type: ignore[arg-type]
    width = rtl.theme.content_width
    assert drawn and all(0 < x < width for x in drawn)
    assert max(drawn) > width * 0.9


def test_display_math_is_typeset_natively() -> None:
    builder = _layout("<div class='math display'>\\[\\frac{a}{b}\\]</div>")
    boxes = [item for item in builder.items if isinstance(item, Box)]
    assert boxes and not builder.warnings
    assert math.isfinite(boxes[0].height) and boxes[0].height > 10


def test_math_off_prints_each_formula_as_the_tex_its_author_wrote() -> None:
    source = "\\(\\frac{a}{b}\\)"
    on = LayoutBuilder(build_theme(SimpleNamespace()))
    off = LayoutBuilder(build_theme(SimpleNamespace(no_mathjax=True)))
    assert isinstance(on.formula(source, on.body, display=False), MathFormula)
    shown = off.formula(source, off.body, display=False)
    assert isinstance(shown, LineObject) and not off.warnings
    runs = [placed.run for placed in shown.line.items if placed.run is not None]
    assert "".join(run.text for run in runs) == source
    assert {run.face.family for run in runs} == {off.theme.mono_family}
