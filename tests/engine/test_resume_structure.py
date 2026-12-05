"""Compatibility and validation of optional résumé composition properties."""

import json

import pytest

from mardas_folio.publishing.latex import build_latex
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import ResumeValidationError, ordered_entries, parse_resume, render_resume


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
    assert r"\textenglish{2020-08} – اکنون" in tex
    assert "\\begin{itemize}\n\\item\\relax \\textenglish{Python}" in tex
    assert "\\begin{english}\n\\begin{itemize}" not in tex
