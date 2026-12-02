import json
import os
import shutil
import subprocess

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader
from pypdf.generic import Destination

from mardas_folio.application import EngineService, render_document
from mardas_folio.cli import main
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import ResumeValidationError, parse_resume, render_resume


def source(**changes):
    return json.dumps(
        {"kind": "mardas-resume", "version": 1, "basics": {"name": "Ava"}, **changes},
        ensure_ascii=False,
    )


def test_v1_composition_is_semantic_ordered_and_keeps_private_fields_in_source(tmp_path):
    text = source(
        lang="fa",
        basics={
            "name": "آوا & Ava",
            "summary": "**literal** <script>\nسطر دوم",
            "profiles": [{"label": "Portfolio", "url": "https://example.org/works?a=1&b=2"}],
            "internal": "private draft note",
        },
        sections=[
            {
                "id": "work",
                "kind": "work",
                "entries": [
                    {
                        "title": "Engineer",
                        "startDate": "2022-03",
                        "current": True,
                        "highlights": ["First outcome", "Second outcome"],
                    },
                    {"title": "Researcher", "startDate": "2020", "endDate": "2022"},
                ],
            },
            {
                "id": "order",
                "kind": "custom",
                "title": "Selected work",
                "entries": [{"title": "Paper"}],
            },
            {"id": "private", "kind": "references", "entries": [{"title": "Private reference"}]},
        ],
        publication={"template": "professional", "hiddenSections": ["private"]},
    )
    result = render_resume(text, source_path=tmp_path / "private-path.json")
    soup = BeautifulSoup(result.body_html, "html.parser")

    assert soup.h1.get_text() == "آوا & Ava"
    assert [tag.get_text() for tag in soup.select("h2")] == [
        "خلاصه حرفه‌ای",
        "سوابق کاری",
        "Selected work",
    ]
    assert [tag.get_text() for tag in soup.select("h3")] == ["Engineer", "Researcher", "Paper"]
    assert [tag.get_text() for tag in soup.select("li")] == ["First outcome", "Second outcome"]
    assert soup.select_one(".folio-resume-professional")
    assert ".folio-resume-professional h2" in result.publication_css
    assert soup.select_one("a")["href"] == "https://example.org/works?a=1&b=2"
    assert "**literal** <script>" in soup.get_text()
    assert not soup.find("script")
    assert "2022-03 – اکنون" in soup.get_text()
    assert "2020 – 2022" in soup.get_text()
    assert "private" not in result.body_html
    assert result.metadata == {"lang": "fa"}
    assert parse_resume(text).source == json.loads(text)


def test_legacy_basics_and_json_resume_entries_remain_publishable():
    profile = {
        "basics": {"name": "Ava", "location": {"city": "Tehran", "region": "Tehran"}},
        "work": [{"name": "Workshop", "position": "Designer", "startDate": "2020"}],
        "education": [{"institution": "Academy", "studyType": "BSc", "area": "Design"}],
        "skills": ["Documentation", {"name": "Typesetting"}],
    }
    text = json.dumps(profile)
    parsed = parse_resume(text)
    assert parsed.legacy
    assert parsed.basics["location"] == "Tehran, Tehran"
    assert parsed.sections[0].entries[0].organization == "Workshop"
    assert parsed.sections[1].entries[0].subtitle == "Design"
    result = render_resume(text, source_path="legacy.json")
    assert "Documentation" in result.body_html
    assert "folio-resume-minimal" in result.body_html


@pytest.mark.parametrize(
    ("text", "path"),
    [
        ('{"any": "JSON"}', "$.basics"),
        ('{"kind": "other", "version":1, "basics":{"name":"Example"}}', "$.kind"),
        (source(version=2), "$.version"),
        ('{"basics":{"name":"a","name":"b"}}', "$"),
        (source(sections=[{"id": "x", "kind": "custom"}]), "$.sections[0].title"),
        (source(publication={"hiddenSections": ["missing"]}), "$.publication.hiddenSections"),
        (source(basics={"url": "file:///C:/Users/private"}), "$.basics.url"),
        (
            source(
                sections=[{"id": "work", "kind": "work", "entries": [{"startDate": "2025-02-29"}]}]
            ),
            "$.sections[0].entries[0].startDate",
        ),
        (
            source(
                sections=[
                    {
                        "id": "work",
                        "kind": "work",
                        "entries": [{"startDate": "2025", "endDate": "2024"}],
                    }
                ]
            ),
            "$.sections[0].entries[0].endDate",
        ),
    ],
)
def test_malformed_profiles_report_field_path(text, path):
    with pytest.raises(ResumeValidationError) as error:
        parse_resume(text)
    assert error.value.path == path


@pytest.mark.browser
@pytest.mark.skipif(os.environ.get("MARDAS_BROWSER_TESTS") != "1", reason="Requires Chromium")
def test_long_resume_publishes_all_entries_and_keeps_source(tmp_path):
    profile = source(
        basics={"name": "Ava Morgan", "summary": "طراحی و توسعه", "private": "INTERNAL"},
        sections=[
            {
                "id": "publications",
                "kind": "publications",
                "entries": [
                    {
                        "title": f"Publication {i:03d}",
                        "summary": "Reviewed technical publication about document processing.",
                        "startDate": "2023",
                    }
                    for i in range(50)
                ],
            }
        ],
        publication={"template": "professional"},
    )
    source_path = tmp_path / "رزومه آوا.json"
    source_path.write_text(profile, encoding="utf-8")
    for extension in ("pdf", "html", "tex"):
        output_path = tmp_path / f"print.{extension}"
        render_document(
            PdfOptions(
                input_path=source_path,
                output_path=output_path,
                page_size="A4",
                cover=True,
                no_header_footer=True,
                no_mathjax=True,
                navigation_error_policy="error",
            )
        )
        if extension == "pdf":
            reader = PdfReader(output_path)
            assert 2 <= len(reader.pages) <= 8
            assert float(reader.pages[0].mediabox.width) == pytest.approx(595, abs=1)
            assert float(reader.pages[0].mediabox.height) == pytest.approx(842, abs=1)
            titles = [item.title for item in reader.outline if isinstance(item, Destination)]
            assert titles == ["Professional Summary", "Publications"]
            text = "\n".join(page.extract_text() for page in reader.pages)
        else:
            text = output_path.read_text(encoding="utf-8")
        for i in range(50):
            assert f"Publication {i:03d}" in text
        assert text.index("Publication 000") < text.index("Publication 049")
        assert "INTERNAL" not in text
        assert source_path.name not in text
    assert source_path.read_text(encoding="utf-8") == profile


def test_resume_exports_via_cli_and_sidecar(tmp_path):
    profile = source(basics={"name": "آوا & Ava", "summary": "Résumé summary"})
    path = tmp_path / "آوا resume.json"
    path.write_text(profile, encoding="utf-8")
    tex = tmp_path / "resume.tex"
    assert main([str(path), "--no-config", "-o", str(tex)]) == 0
    assert r"\textpersian{آوا} \& \textenglish{Ava}" in tex.read_text(encoding="utf-8")

    html = tmp_path / "resume.html"
    service = EngineService()
    try:
        response = service.dispatch(
            "render.document",
            {"input_path": str(path), "output_path": str(html), "discover_config": False},
        )
    finally:
        service.close()
    assert response["output_path"] == str(html)
    soup = BeautifulSoup(html.read_text(encoding="utf-8"), "html.parser")
    assert soup.h1.get_text() == "آوا & Ava"
    assert path.read_text(encoding="utf-8") == profile


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_resume_latex_compiles_and_prints_every_heading_once(tmp_path):
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    profile = source(
        basics={"name": "Ava Pro", "label": "Engineer", "summary": "Ten years."},
        sections=[
            {
                "id": "work",
                "kind": "work",
                "entries": [
                    {"title": "Staff Engineer", "organization": "Acme", "startDate": "2020"}
                ],
            },
            {
                "id": "skills",
                "kind": "skills",
                "entries": [{"title": "Tools", "keywords": ["Rust"]}],
            },
        ],
    )
    path = tmp_path / "resume.json"
    path.write_text(profile, encoding="utf-8")
    tex = tmp_path / "resume.tex"
    render_document(PdfOptions(path, tex))
    for _ in range(2):
        run = subprocess.run(
            [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", tex.name],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
        )
        assert run.returncode == 0, run.stdout[-2400:]
    text = "\n".join(page.extract_text() for page in PdfReader(tex.with_suffix(".pdf")).pages)
    for heading in ("Professional Summary", "Experience", "Skills"):
        assert text.count(heading) == 1, text
