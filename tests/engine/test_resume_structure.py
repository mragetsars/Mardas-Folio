"""Compatibility and validation of optional résumé composition properties."""

import json
import os
import re
import shutil
import subprocess
from datetime import date

import pytest
from pypdf import PdfReader

from mardas_folio.application import render_document
from mardas_folio.publishing.latex import build_latex
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import ResumeValidationError, ordered_entries, parse_resume, render_resume
from mardas_folio.resume_dates import date_interval
from tests._paths import ROOT


def source(*entries, **settings):
    return json.dumps(
        {
            "kind": "mardas-resume",
            "version": 1,
            "lang": "en",
            "basics": {
                "name": "Avery Quinn",
                "displayName": "Avery",
                "contacts": [{"label": "Email", "url": "mailto:avery@example.org", "hidden": True}],
            },
            "sections": [{"id": "career", "kind": "work", "entries": entries, **settings}],
            "publication": {"lang": "fa"},
            "additionalNotes": {"retain": True},
        }
    )


DATE_CASES = json.loads((ROOT / "tests/fixtures/resume_dates.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    "example", DATE_CASES, ids=lambda item: f"{item['calendar']}-{item['date']}"
)
def test_parser_accepts_the_shared_resume_source_dates(example):
    text = source({"startDate": example["date"], "calendar": example["calendar"]})
    if example["valid"]:
        entry = parse_resume(text).sections[0].entries[0]
        assert entry.start_date == example["date"]
        assert entry.calendar == example["calendar"]
    else:
        with pytest.raises(ResumeValidationError, match="startDate"):
            parse_resume(text)


def test_chronology_preserves_precision_calendars_and_source_order():
    text = source(
        {"title": "Newest", "startDate": "2024-02-29", "endDate": "2024"},
        {"title": "Persian term", "startDate": "1403-01-31", "calendar": "persian"},
        {"title": "No date", "period": "Spring term"},
        {"title": "Earliest", "startDate": "2016"},
        {"title": "Earlier Persian term", "startDate": "1398-09", "calendar": "persian"},
        layout="timeline",
        order="chronological",
    )
    resume = parse_resume(text)
    assert resume.language == "en"
    assert resume.publication_lang == "fa"
    assert resume.display_name == "Avery" and resume.contacts[0].hidden
    assert resume.source == json.loads(text)
    section = resume.sections[0]
    assert [index for index, _ in ordered_entries(section)] == [3, 4, 2, 0, 1]
    assert section.entries[0].end_date == "2024"
    assert section.entries[2].period == "Spring term"


@pytest.mark.parametrize(
    ("entry", "path"),
    [
        ({"calendar": "persian", "startDate": "1403-07-31"}, "startDate"),
        ({"startDate": "2023-02-29"}, "startDate"),
        ({"startDate": "2024-04", "endDate": "2024-02-29"}, "endDate"),
        ({"current": True, "expected": True}, "expected"),
        ({"fields": [{"value": "Example", "url": "file:///example"}]}, "fields[0].url"),
    ],
)
def test_invalid_record_fields_point_at_the_affected_value(entry, path):
    with pytest.raises(ResumeValidationError) as error:
        parse_resume(source(entry))
    assert error.value.path == f"$.sections[0].entries[0].{path}"


@pytest.mark.parametrize(
    ("solar_hijri", "gregorian"),
    [
        ("1178-01-01", "1799-03-21"),
        ("1375-01-01", "1996-03-20"),
        ("1403-01-01", "2024-03-20"),
        ("1403-12-30", "2025-03-20"),
        ("1404-01-01", "2025-03-21"),
    ],
)
def test_solar_hijri_date_conversion_anchors(solar_hijri, gregorian):
    expected = date.fromisoformat(gregorian).toordinal()
    assert date_interval(solar_hijri, "persian") == (expected, expected)


@pytest.mark.parametrize(
    ("order", "expected"),
    [("chronological", [1, 2, 3, 0, 4, 5]), ("reverse", [0, 1, 2, 3, 4, 5])],
)
def test_sorting_respects_disjoint_precise_days_across_overlapping_partial_dates(order, expected):
    text = source(
        {"title": "Farvardin", "startDate": "1403-01", "calendar": "persian"},
        {"title": "Within this calendar year", "startDate": "2024"},
        {"title": "Leap day", "startDate": "2024-02-29"},
        {"title": "Same leap day in Solar Hijri", "startDate": "1402-12-10", "calendar": "persian"},
        {"title": "Original slot", "period": "First quarter"},
        {"title": "Earlier than conversion bounds", "startDate": "1177", "calendar": "persian"},
        order=order,
    )
    parsed = parse_resume(text)
    assert [index for index, _ in ordered_entries(parsed.sections[0])] == expected
    result = render_resume(text, source_path="resume.json")
    assert [diagnostic.code for diagnostic in result.diagnostics] == ["MARDAS-R203"]
    assert parse_resume(text).source == json.loads(text)


def test_solar_hijri_outside_upper_bound_stays_where_the_author_put_it():
    text = source(
        {"title": "Modern", "startDate": "1499", "calendar": "persian"},
        {"title": "After conversion bounds", "startDate": "1502", "calendar": "persian"},
        {"title": "Earlier", "startDate": "2000"},
        order="chronological",
    )
    assert [index for index, _ in ordered_entries(parse_resume(text).sections[0])] == [2, 1, 0]


def test_non_leap_esfand_day_is_rejected_with_field_location():
    with pytest.raises(ResumeValidationError, match=r"entries\[0\]\.startDate"):
        parse_resume(source({"startDate": "1402-12-30", "calendar": "persian"}))


def test_persian_publication_keeps_latin_skills_in_rtl_list_and_iso_month_as_a_unit(tmp_path):
    text = source(
        {
            "title": "Programming Languages and Technical Platforms",
            "startDate": "2020-08",
            "current": True,
            "keywords": ["Python", "Rust", "TypeScript"],
        },
        structure="skills",
    )
    input_path = tmp_path / "resume.json"
    result = render_resume(text, source_path=input_path)
    tex = build_latex(result, PdfOptions(input_path, tmp_path / "resume.tex")).source
    assert '<ul class="folio-resume-skills" dir="rtl">' in result.body_html
    assert "اوت ۲۰۲۰ – اکنون" in tex
    assert "\\begin{itemize}\n\\item\\relax \\textenglish{Python}" in tex
    assert "\\begin{english}\n\\begin{itemize}" not in tex


@pytest.mark.skipif(os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires XeLaTeX")
@pytest.mark.parametrize(
    ("lang", "groups", "lines", "fits"), [("en", 6, 5, True), ("fa", 85, 130, False)]
)
def test_native_columns_and_timeline_fit_or_flow_on_later_pages(
    tmp_path, lang, groups, lines, fits
):
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    skills = [f"Technology{i:03d}" for i in range(groups)]
    record = [f"Record{i:03d} with a full paragraph for layout checks." for i in range(lines)]
    profile = {
        "kind": "mardas-resume",
        "version": 1,
        "lang": lang,
        "basics": {"name": "Ava Sample" if lang == "en" else "آوا آزاده"},
        "publication": {"fit": "one-page", "template": "academic"},
        "sections": [
            {
                "id": "skills",
                "kind": "skills",
                "structure": "skills",
                "layout": "columns",
                "columns": 3,
                "entries": [
                    {"title": f"Group {i:03d}", "keywords": [skill, f"Project{i:03d}"]}
                    for i, skill in enumerate(skills)
                ],
            },
            {
                "id": "experience",
                "kind": "work",
                "layout": "timeline",
                "entries": [
                    {
                        "title": "Citrus",
                        "startDate": "2020-03",
                        "current": True,
                        "summary": "\n".join(record),
                    },
                    {"title": "Earlier record", "startDate": "2015"},
                ],
            },
        ],
    }
    src = tmp_path / "cv.resume.json"
    src.write_text(json.dumps(profile, ensure_ascii=False), encoding="utf-8")
    tex = tmp_path / "cv.tex"
    pdf = tmp_path / "chromium.pdf"
    render_document(PdfOptions(src, tex, accent_color="#8054bc"))
    render_document(PdfOptions(src, pdf))
    tex_text = tex.read_text(encoding="utf-8")
    assert r"\begin{FolioResumeColumns}{3}" in tex_text
    assert r"\begin{FolioResumeTimeline}" in tex_text
    assert r"\definecolor{folioaccent}{HTML}{8054BC}" in tex_text
    for _ in range(2):
        run = subprocess.run(
            [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", tex.name],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            check=False,
            timeout=90,
        )
        assert run.returncode == 0, run.stdout[-1800:] + run.stderr
    assert ("resume fits one page" if fits else "resume needs more than one page") in run.stdout
    positions = re.findall(
        r"\\zref@newlabel\{folio-time-\d+\}\{\\posx\{\d+\}\\posy\{\d+\}\\abspage\{(\d+)\}",
        tex.with_suffix(".aux").read_text(),
    )
    assert len(positions) == 2
    assert (positions[0] == positions[1]) == fits
    for output in (pdf, tex.with_suffix(".pdf")):
        pages = PdfReader(output).pages
        assert (len(pages) == 1) == fits
        extracted = "\n".join(page.extract_text() for page in pages)
        assert re.findall(r"Technology[0-9]{3}", extracted) == skills
        assert re.findall(r"Record[0-9]{3}", extracted) == [f"Record{i:03d}" for i in range(lines)]
