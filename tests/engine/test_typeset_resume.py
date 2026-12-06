"""The canonical résumé template set by the native typesetter, with fictional people only."""

from __future__ import annotations

import json
import struct
import zlib
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from pypdf import PdfReader

from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import render_resume
from mardas_folio.typeset.canvas import Page, hex_color
from mardas_folio.typeset.flow import draw_flow_page
from mardas_folio.typeset.images import load_image
from mardas_folio.typeset.pdf import PdfWriter
from mardas_folio.typeset.resume import (
    ACCENT,
    MIN_TEXT_PT,
    _Photo,
    measure_resume,
    plan_resume,
    resume_fonts,
    resume_palette,
)
from mardas_folio.typeset.theme import build_theme

EN_BASICS = {
    "name": "Ava Example",
    "label": "Engineer",
    "location": "Example City",
    "email": "ava@example.org",
}
FA_BASICS = {"name": "آوا نمونه", "label": "مهندس", "location": "شهر نمونه"}


def _source(*, lang="en", basics=None, sections=(), publication=None) -> str:
    return json.dumps(
        {
            "kind": "mardas-resume",
            "version": 1,
            "lang": lang,
            "basics": basics or (FA_BASICS if lang == "fa" else EN_BASICS),
            "sections": list(sections),
            "publication": publication or {},
        },
        ensure_ascii=False,
    )


def _plan(text: str, **options):
    result = render_resume(text, source_path="resume.json")
    lang = result.metadata["lang"]
    pdf_options = PdfOptions(Path("resume.json"), Path("resume.pdf"), **options)
    plan = plan_resume(result, pdf_options, direction="rtl" if lang == "fa" else "ltr", lang=lang)
    return result, pdf_options, plan


def _runs(plan) -> list[tuple[int, float, float, float, object]]:
    """(page, left, right, baseline, run) for every visible run, in drawing order."""
    found = []
    theme = plan.theme
    for number, flow in enumerate(plan.flows):
        page = Page(theme.page_width, theme.page_height)
        draw_flow_page(
            page, flow, theme.margin_x, theme.margin_top, body_height=theme.content_height
        )
        for op in page.ops:
            if op[0] == "text" and op[3].text.strip():
                run = op[3]
                width = sum(glyph.advance for glyph in run.glyphs) * run.size / run.face.upem
                found.append((number, op[1], op[1] + width, op[2], run))
    return found


def _find(runs, text: str):
    return next(item for item in runs if text in item[4].text)


def _work(count: int) -> dict:
    return {
        "id": "work",
        "kind": "work",
        "entries": [
            {
                "title": f"Role {index}",
                "organization": f"Company {index}",
                "startDate": "2015",
                "endDate": "2016",
                "highlights": [f"Delivered result {index}.{n} across teams" for n in range(3)],
            }
            for index in range(count)
        ],
    }


def test_name_and_role_share_a_line_over_the_accent_rule() -> None:
    _, _, plan = _plan(_source(sections=[_work(1)]))
    runs = _runs(plan)
    theme = plan.theme
    name, role = _find(runs, "Ava"), _find(runs, "Engineer")
    assert name[3] == pytest.approx(role[3])
    assert name[1] == pytest.approx(theme.margin_x, abs=0.5)
    assert role[2] == pytest.approx(theme.page_width - theme.margin_x, abs=0.5)
    assert name[4].color == hex_color(ACCENT) and plan.layout.body.family == "Caladea"
    # The contacts follow the rule in the template's order, then the record steps in twice.
    contacts = _find(runs, "City")
    title, detail = _find(runs, "Role"), _find(runs, "Company")
    highlight = _find(runs, "Delivered")
    assert contacts[3] > name[3] and contacts[4].size < plan.layout.body.size
    assert title[1] < detail[1] < highlight[1]
    assert title[4].color == hex_color("#262626")


def test_persian_resume_mirrors_the_template() -> None:
    work = {
        "id": "work",
        "kind": "work",
        "entries": [{"title": "مهندس ارشد", "organization": "شرکت نمونه", "highlights": ["کار"]}],
    }
    _, _, plan = _plan(_source(lang="fa", sections=[work]))
    runs = _runs(plan)
    theme = plan.theme
    right = theme.page_width - theme.margin_x
    name = _find(runs, "آوا")
    # The role and the title both begin with this word; the role comes first.
    role, title = [item for item in runs if item[4].text == "مهندس"][:2]
    assert name[2] == pytest.approx(right, abs=0.5)
    assert role[1] == pytest.approx(theme.margin_x, abs=0.5)
    highlight = _find(runs, "کار")
    assert title[2] > highlight[2] and plan.layout.body.family == "Vazirmatn"


def test_every_customization_changes_the_page() -> None:
    theme = build_theme(SimpleNamespace(), palette="blue")
    assert resume_palette(theme, SimpleNamespace()).accent == hex_color(ACCENT)
    custom = resume_palette(theme, SimpleNamespace(accent_color="#8a2be2"))
    assert custom.accent == hex_color("#8a2be2") and custom.link != hex_color("#467886")
    emerald = build_theme(SimpleNamespace(), palette="emerald")
    assert resume_palette(emerald, SimpleNamespace(palette="emerald")).accent == emerald.accent
    dark = build_theme(SimpleNamespace(), palette="blue", mode="dark")
    night = resume_palette(dark, SimpleNamespace())
    assert night.text == dark.ink and sum(night.accent) > sum(hex_color(ACCENT))

    assert resume_fonts(SimpleNamespace(), "ltr") == ("Caladea", "Vazirmatn")
    assert resume_fonts(SimpleNamespace(), "rtl") == ("Vazirmatn", "Vazirmatn")
    assert resume_fonts(SimpleNamespace(body_font="serif"), "ltr")[0] == "Libertinus Serif"

    text = _source(sections=[_work(2)])
    _, _, base = _plan(text)
    _, _, larger = _plan(text, body_size_pt=13.2)
    assert larger.layout.body.size == pytest.approx(base.layout.body.size * 1.2)
    assert larger.layout.indent == pytest.approx(base.layout.indent * 1.2)
    _, _, night_plan = _plan(text, mode="dark")
    assert night_plan.theme.page is not None and night_plan.layout.body.color == dark.ink


def test_skill_columns_and_the_timeline_keep_their_geometry() -> None:
    sections = [
        {
            "id": "skills",
            "kind": "skills",
            "structure": "skills",
            "layout": "columns",
            "columns": 3,
            "entries": [
                {"keywords": ["Alpha tools", "Beta tools"]},
                {"keywords": ["Gamma methods", "Delta methods"]},
                {"keywords": ["Epsilon craft"]},
            ],
        },
        {
            "id": "education",
            "kind": "education",
            "layout": "timeline",
            "entries": [
                {
                    "title": "Example Degree",
                    "subtitle": "Example University",
                    "period": "2019 – 2023",
                },
                {"title": "Example Diploma", "subtitle": "Example School", "period": "2015 – 2019"},
            ],
        },
    ]
    _, _, plan = _plan(_source(sections=sections))
    runs = _runs(plan)
    alpha, gamma, epsilon = _find(runs, "Alpha"), _find(runs, "Gamma"), _find(runs, "Epsilon")
    assert alpha[3] == pytest.approx(gamma[3]) == pytest.approx(epsilon[3])
    assert alpha[2] < gamma[1] and _find(runs, "Delta")[2] < epsilon[1]
    degree, period = _find(runs, "Degree"), _find(runs, "2019")
    assert degree[3] == pytest.approx(period[3]) and period[2] < degree[1]
    assert _find(runs, "Diploma")[3] > _find(runs, "University")[3]


def test_one_page_fit_shrinks_to_a_readable_size_and_reports_it() -> None:
    text = _source(sections=[_work(11)], publication={"fit": "one-page"})
    _, _, flowing = _plan(_source(sections=[_work(11)]))
    assert len(flowing.flows) == 2 and flowing.show_footer
    result, options, plan = _plan(text)
    assert len(plan.flows) == 1 and 0.8 < plan.fit < 1 and not plan.show_footer
    (record,) = plan.records
    assert record[:2] == ("resume-fit", "passed")
    assert record[3]["smallest_text_pt"] >= MIN_TEXT_PT
    measured = measure_resume(result, options, direction="ltr", lang="en")
    assert measured["fits"] and measured["scale"] == record[3]["scale"]
    assert measured["font_pt"] == record[3]["font_pt"]

    _, _, crowded = _plan(_source(sections=[_work(40)], publication={"fit": "one-page"}))
    assert len(crowded.flows) > 1 and crowded.records[0][1] == "warning"
    assert crowded.layout.small.size == pytest.approx(MIN_TEXT_PT, abs=0.01)


def _png(width: int = 3, height: int = 2) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    rows = b"".join(b"\x00" + b"\x2a\x7b\x88" * width for _ in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


@pytest.mark.parametrize("shape", ["circle", "rounded", "square"])
def test_photo_is_cropped_to_its_shape_and_ringed(shape: str) -> None:
    page = Page(200, 200)
    _Photo(load_image(_png()), 48.0, shape, "end").draw(page, 10, 10, (0.2, 0.5, 0.5), 0.85)
    kinds = [op[0] for op in page.ops]
    assert kinds == ["save", "clip_path", "image", "restore", "path"]
    image = page.ops[2]
    # A wide picture fills the square's height and is centred across it.
    assert image[4] == pytest.approx(48 * 1.5) and image[2] == pytest.approx(10 - 12)
    data = PdfWriter(title="Photo", lang="en").render([page])
    content = PdfReader(BytesIO(data)).pages[0].get_contents()
    assert content is not None and b" W n" in content.get_data()
