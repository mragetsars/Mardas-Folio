"""The native Sheet and Résumé guides are user documentation and regression fixtures at once.

docs/DOCUMENTATION.md ("Native guide policy") states the rules these tests hold them to.
"""

from __future__ import annotations

import json
import os
import re
import unicodedata

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import EngineService, render_document
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import SECTION_TITLES, parse_resume
from mardas_folio.sheet import parse_sheet
from tests._paths import ROOT

GUIDES = ROOT / "docs" / "guides"
SHEETS = [GUIDES / f"GUIDE.{lang}.sheet.json" for lang in ("en", "fa")]
RESUMES = [GUIDES / f"GUIDE.{lang}.resume.json" for lang in ("en", "fa")]
ALL = [*SHEETS, *RESUMES]
SHRINK_DEMO = "fitting-shrink"
# The one link outside the reserved example domains is the design system the Sheet guide cites.
_PUBLIC_HOSTS = {"vercel.com"}
_FICTIONAL_PHONE = re.compile(r"\b555[ -]?01\d\d\b|\b0000[ -]?\d{4}\b")
_smoke = pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Render smoke test (MARDAS_RENDER_SMOKE=1)"
)


def _strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from _strings(value)
    elif isinstance(node, list):
        for value in node:
            yield from _strings(value)


def _flat(text):
    # PDF text holds shaped Persian letters and drops spaces and zero-width non-joiners;
    # compare without them, after compatibility normalisation restores the letters.
    return re.sub(r"[\s‌]+", "", unicodedata.normalize("NFKC", text))


def _hidden_section_titles(resume):
    return [section.title for section in resume.sections if section.id in resume.hidden_sections]


def _page_lines(pdf_path):
    """Each page's printed lines, as lists of (character, left, right, bottom) in points."""
    pypdfium2 = pytest.importorskip("pypdfium2")

    pages = []
    with pypdfium2.PdfDocument(pdf_path) as pdf:
        for page in pdf:
            textpage = page.get_textpage()
            lines, line = [], []
            for index in range(textpage.count_chars()):
                char = textpage.get_text_range(index, 1)
                if char in "\r\n":
                    if line:
                        lines.append(line)
                    line = []
                elif char.strip():
                    left, bottom, right, _top = textpage.get_charbox(index)
                    line.append((char, left, right, bottom))
            if line:
                lines.append(line)
            pages.append(lines)
    return pages


def _keys(node, schema, defs, pointer="$"):
    """Yield every property name in ``node`` that its schema object does not define."""
    if "$ref" in schema:
        schema = defs[schema["$ref"].rsplit("/", 1)[1]]
    if isinstance(node, dict):
        known = schema.get("properties", {})
        for key, value in node.items():
            if key not in known:
                yield f"{pointer}.{key}"
            else:
                yield from _keys(value, known[key], defs, f"{pointer}.{key}")
    elif isinstance(node, list) and "items" in schema:
        for index, value in enumerate(node):
            yield from _keys(value, schema["items"], defs, f"{pointer}[{index}]")


@pytest.mark.parametrize("path", SHEETS, ids=lambda path: path.name)
def test_sheet_guides_are_valid_sheets_that_round_trip(path):
    text = path.read_text(encoding="utf-8")
    sheet = parse_sheet(text)
    assert len(sheet.pages) >= 6
    assert sheet.to_json() == text
    assert any(cell.id == SHRINK_DEMO for page in sheet.pages for cell in page.cells)


@pytest.mark.parametrize("path", RESUMES, ids=lambda path: path.name)
def test_resume_guides_use_every_section_kind_and_only_defined_properties(path):
    text = path.read_text(encoding="utf-8")
    resume = parse_resume(text)
    kinds = {section.kind for section in resume.sections}
    assert kinds == {*SECTION_TITLES, "custom"}
    assert resume.hidden_sections and any(
        entry.hidden for section in resume.sections for entry in section.entries
    )
    schema = json.loads((ROOT / "schemas/resume/v1/source.schema.json").read_text("utf-8"))
    assert list(_keys(json.loads(text), schema, schema["$defs"])) == []


@pytest.mark.parametrize("path", ALL, ids=lambda path: path.name)
def test_guides_hold_only_fictional_contacts_and_no_local_paths(path):
    texts = list(_strings(json.loads(path.read_text(encoding="utf-8"))))
    for text in texts:
        for host in re.findall(r"https?://([^/\s)>\"'…]+)", text):
            assert re.search(r"(^|\.)example\.(com|org|edu)$", host) or host in _PUBLIC_HOSTS
        for domain in re.findall(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)", text):
            assert re.fullmatch(r"example\.(com|org|edu)", domain)
        assert not re.search(r"/home/|/Users/|\b[A-Za-z]:\\|file:", text)
    if path in RESUMES:
        phone = json.loads(path.read_text(encoding="utf-8"))["basics"]["phone"]
        assert _FICTIONAL_PHONE.search(phone)


@pytest.mark.parametrize("path", ALL, ids=lambda path: path.name)
def test_guides_publish_html_and_latex(path, tmp_path):
    html = PdfOptions(path, tmp_path / f"{path.stem}.html")
    render_document(html)
    page = BeautifulSoup(html.output_path.read_text(encoding="utf-8"), "html.parser")
    tex = PdfOptions(path, tmp_path / f"{path.stem}.tex")
    render_document(tex)
    source = tex.output_path.read_text(encoding="utf-8")
    assert r"\begin{document}" in source and r"\end{document}" in source
    if path in RESUMES:
        resume = parse_resume(path.read_text(encoding="utf-8"))
        assert page.select_one("h1").get_text(strip=True) == resume.basics["name"]
        for title in _hidden_section_titles(resume):
            assert title not in page.get_text() and title not in source
        for section in resume.sections:
            for entry in section.entries:
                if entry.hidden:
                    assert entry.organization not in page.get_text()
    else:
        cells = page.select("[data-sheet-cell]")
        sheet = parse_sheet(path.read_text(encoding="utf-8"))
        assert [cell["data-sheet-cell"] for cell in cells] == [
            cell.id for sheet_page in sheet.pages for cell in sheet_page.cells
        ]


@_smoke
@pytest.mark.parametrize("path", SHEETS, ids=lambda path: path.name)
def test_sheet_guides_print_every_page_with_only_the_demo_cell_shrunk(path, tmp_path):
    service = EngineService()
    try:
        measured = service.dispatch(
            "sheet.measure",
            {"input_path": str(path), "content": path.read_text(encoding="utf-8")},
        )
    finally:
        service.close()
    assert measured["overflowing"] == 0
    shrunk = [item["cell"] for item in measured["cells"] if item["fitted_pt"] < item["base_pt"]]
    assert shrunk == [SHRINK_DEMO]
    options = PdfOptions(path, tmp_path / f"{path.stem}.pdf")
    render_document(options)
    assert len(PdfReader(options.output_path).pages) == measured["pages"]


@_smoke
@pytest.mark.parametrize("path", RESUMES, ids=lambda path: path.name)
def test_resume_guides_print_without_their_hidden_notes(path, tmp_path):
    options = PdfOptions(path, tmp_path / f"{path.stem}.pdf")
    render_document(options)
    reader = PdfReader(options.output_path)
    assert len(reader.pages) > 1
    text = _flat("".join(page.extract_text() for page in reader.pages))
    resume = parse_resume(path.read_text(encoding="utf-8"))
    assert _flat(resume.basics["name"]) in text
    for title in _hidden_section_titles(resume):
        assert _flat(title) not in text
    assert not re.search(r"/home/|/Users/|[A-Za-z]:\\", text)


@_smoke
@pytest.mark.parametrize("path", RESUMES, ids=lambda path: path.name)
def test_resume_guides_print_no_part_of_a_page_opening_on_the_page_before(path, tmp_path):
    # The Persian guide's third page opens with a title whose dot rose above its line box, and
    # Chromium painted that dot at the foot of the second page too, as a lone letter in the text:
    # a few glyphs low on a page, at the same places as in the next page's first lines.
    options = PdfOptions(path, tmp_path / f"{path.stem}.pdf")
    render_document(options)
    pages = _page_lines(options.output_path)
    for number, (lines, following) in enumerate(zip(pages, pages[1:]), start=1):
        opening = [glyph for line in following[:3] for glyph in line]

        def repeated(glyph):
            char, left, right, _bottom = glyph
            return any(
                char == other[0] and abs(left - other[1]) < 0.6 and abs(right - other[2]) < 0.6
                for other in opening
            )

        ghosts = [
            "".join(glyph[0] for glyph in line)
            for line in lines
            if len(line) <= 8 and max(g[3] for g in line) < 120 and all(map(repeated, line))
        ]
        assert ghosts == [], f"page {number} repeats the next page's opening"
