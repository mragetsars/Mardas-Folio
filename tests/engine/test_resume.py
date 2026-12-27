import json
import os
import re
import shutil
import subprocess
import unicodedata

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader
from pypdf.generic import Destination

from mardas_folio.application import EngineService, render_document
from mardas_folio.cli import main
from mardas_folio.publishing.latex import build_latex
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import TEMPLATES, ResumeValidationError, parse_resume, render_resume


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
    assert soup.select_one(".folio-resume-minimal")
    # One canonical design in every format: the web stylesheet transcribes the PDF's layout.
    assert ".folio-resume-entry.folio-resume-timeline {" in result.publication_css
    assert "--rs-indent2: calc(28.2 * var(--rs-k));" in result.publication_css
    assert soup.select_one("a")["href"] == "https://example.org/works?a=1&b=2"
    assert "**literal** <script>" in soup.get_text()
    assert not soup.find("script")
    # Dates read as words in the résumé's language.
    assert "مارس ۲۰۲۲ – اکنون" in soup.get_text()
    assert "۲۰۲۰ – ۲۰۲۲" in soup.get_text()
    # A range of digits alone reads from the right in a Persian résumé, start date first.
    assert [tag["dir"] for tag in soup.select(".folio-resume-dates")] == ["rtl", "rtl"]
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
        (source(publication={"template": 4}), "$.publication.template"),
        (source(publication={"fit": "two-pages"}), "$.publication.fit"),
        (source(publication={"pageNumbers": "sometimes"}), "$.publication.pageNumbers"),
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


def _compose(**changes):
    return render_resume(source(**changes), source_path="resume.json")


@pytest.mark.parametrize("template", TEMPLATES)
def test_every_template_reaches_html_and_latex(template, tmp_path):
    profile = source(
        basics={"name": "Ava Pro", "label": "Engineer"},
        sections=[{"id": "work", "kind": "work", "entries": [{"title": "Staff Engineer"}]}],
        publication={"template": template},
    )
    result = render_resume(profile, source_path=tmp_path / "resume.json")
    assert f'class="folio-resume folio-resume-{template}"' in result.body_html
    assert result.layout == f"resume:{template}"
    # Every template is published in the one canonical design.
    assert "folio-resume-masthead" in result.body_html
    assert ".folio-resume-masthead {" in result.publication_css
    tex = build_latex(result, PdfOptions(tmp_path / "resume.json", tmp_path / "resume.tex")).source
    assert f'% Résumé layout "{template}"' in tex
    assert r"\folioresumerole{Engineer}" in tex
    assert r"\subsubsection{\texorpdfstring{Staff Engineer}" in tex


def test_structured_lines_take_the_language_direction_and_free_text_its_own():
    persian = BeautifulSoup(
        _compose(
            lang="fa",
            basics={
                "name": "Ava",
                "label": "Engineer",
                "email": "ava@example.org",
                "summary": "Summary in English",
            },
            sections=[
                {
                    "id": "work",
                    "kind": "work",
                    "entries": [
                        {
                            "title": "Staff Engineer",
                            "organization": "Acme",
                            "highlights": ["Led platform"],
                            "keywords": ["Rust", "Python"],
                        }
                    ],
                }
            ],
        ).body_html,
        "html.parser",
    )
    structured = persian.select("h1, h2, h3, .folio-resume-role, .folio-resume-contacts")
    structured += persian.select(".folio-resume-detail, .folio-resume-keywords")
    assert structured and {tag["dir"] for tag in structured} == {"rtl"}
    assert persian.select_one(".folio-resume")["dir"] == "rtl"
    assert persian.select_one(".folio-resume-keywords").get_text() == "Rust، Python"
    # Free text decides its own direction, so an English summary stays left-to-right.
    assert [tag["dir"] for tag in persian.select("section p:not([class]), li")] == ["auto"] * 2
    english = BeautifulSoup(_compose(lang="en").body_html, "html.parser")
    assert english.select_one(".folio-resume")["dir"] == "ltr"
    assert english.h1["dir"] == "ltr"


def test_old_template_names_have_no_effect_on_links_or_page_numbering():
    profile = {
        "basics": {
            "name": "Ava",
            "profiles": [{"label": "GitHub", "url": "https://github.com/ava"}],
        },
        "sections": [
            {
                "id": "work",
                "kind": "work",
                "entries": [{"title": "Maintainer", "url": "https://example.org/oss"}],
            }
        ],
    }
    plain = _compose(**profile, publication={"template": "ats"})
    default = _compose(**profile)
    assert plain.body_html == default.body_html
    assert plain.page_numbers == default.page_numbers == "auto"
    assert (
        _compose(**profile, publication={"template": "professional"}).body_html == default.body_html
    )
    assert 'href="https://github.com/ava"' in default.body_html
    explicit = _compose(**profile, publication={"template": "ats", "pageNumbers": "always"})
    assert explicit.page_numbers == "always"
    fitted = _compose(**profile, publication={"fit": "one-page"})
    assert fitted.fit_single_page


def test_latex_follows_the_page_number_policy(tmp_path):
    def build(**publication):
        result = render_resume(source(publication=publication), source_path="resume.json")
        options = PdfOptions(tmp_path / "resume.json", tmp_path / "resume.tex")
        return build_latex(result, options)

    automatic = build()
    assert r"\ifnum\getpagerefnumber{foliolast}>1" in automatic.source
    assert r"\AtEndDocument{\label{foliolast}}" in automatic.source
    never = build(pageNumbers="never")
    assert r"\pagestyle{empty}" in never.source and "foliolast" not in never.source
    always = build(pageNumbers="always")
    assert (
        r"\ifnum\getpagerefnumber{foliolast}>1" not in always.source
        and r"\fancyfoot[C]" in always.source
    )
    fitted = build(fit="one-page")
    # The compiler fits the page; the export says so instead of claiming a fit it cannot see.
    assert "\\FolioFitOnePage{%\n" in fitted.source and fitted.source.rstrip().endswith(
        "}\n\n\\end{document}"
    )
    assert any("decided by the compiler" in warning for warning in fitted.warnings)
    assert "\\FolioFitOnePage" not in automatic.source
    assert not any("compiler" in warning for warning in automatic.warnings)


def test_latex_fit_floor_keeps_the_smallest_line_readable():
    from mardas_folio.publishing.latex_resume import can_fit, fit_floor

    # \small is 9, 10 and 10.95 pt in the 10, 11 and 12 pt classes; it may shrink to 8 pt.
    assert [fit_floor(size) for size in (10, 11, 12)] == [889, 800, 731]
    assert can_fit(r"\section{A}\folioresumedetail{x}")
    assert not can_fit("\\begin{Verbatim}\nx\n\\end{Verbatim}")


def _entries(count):
    return [
        {
            "title": f"Role {i}",
            "organization": f"Company {i}",
            "startDate": "2015",
            "endDate": "2016",
            "highlights": [
                f"Delivered result number {i}.1 across several teams",
                f"Reduced cost by {i}0% through careful redesign",
                f"Mentored engineers on topic {i}",
            ],
        }
        for i in range(count)
    ]


def _publish_pdf(tmp_path, entries, fit):
    path = tmp_path / f"resume-{entries}-{fit}.json"
    path.write_text(
        source(
            basics={"name": "Ava Fit", "label": "Engineer", "email": "ava@example.org"},
            sections=[{"id": "work", "kind": "work", "entries": _entries(entries)}],
            publication={"template": "professional", "fit": fit},
        ),
        encoding="utf-8",
    )
    options = PdfOptions(path, tmp_path / f"{path.stem}.pdf")
    render_document(options)
    reader = PdfReader(options.output_path)
    events = [e for e in options.quality_log.events if e["category"] == "resume-fit"]
    return reader, events


def test_one_page_fit_shrinks_to_a_readable_size_and_drops_the_footer(tmp_path):
    # Eleven records overflow the canonical template's page; one-page fitting takes them back.
    flowing, events = _publish_pdf(tmp_path, 11, "none")
    assert len(flowing.pages) == 2 and not events
    assert "Page 2/2" in flowing.pages[1].extract_text()

    fitted, events = _publish_pdf(tmp_path, 11, "one-page")
    assert len(fitted.pages) == 1
    (event,) = events
    assert event["status"] == "passed" and event["details"]["pages"] == 1
    assert 0.79 <= event["details"]["scale"] < 1
    assert event["details"]["smallest_text_pt"] >= 8
    text = fitted.pages[0].extract_text()
    assert "Page 1/1" not in text and "Mentored engineers on topic 10" in text


def test_one_page_fit_never_hides_content_it_cannot_fit(tmp_path):
    reader, events = _publish_pdf(tmp_path, 30, "one-page")
    assert len(reader.pages) > 1
    (event,) = events
    assert event["status"] == "warning" and "smallest readable text size" in event["message"]
    assert event["details"]["smallest_text_pt"] >= 8
    text = "\n".join(page.extract_text() for page in reader.pages)
    assert "Mentored engineers on topic 29" in text


def test_short_sections_without_summaries_fill_the_page_before_breaking(tmp_path):
    # Each of these sections ends in a detail line. Kept with whatever follows, they made one
    # unbreakable run that moved to page 2 as a whole and left half of page 1 empty.
    short = [
        {
            "id": kind,
            "kind": kind,
            "entries": [
                {"title": f"{kind} {i}", "organization": f"Body {i}", "startDate": "2020"}
                for i in range(2)
            ],
        }
        for kind in ("memberships", "courses", "certificates", "awards")
    ]
    path = tmp_path / "short-sections.json"
    path.write_text(
        source(
            basics={"name": "Ava Flow"},
            sections=[{"id": "work", "kind": "work", "entries": _entries(7)}, *short],
            publication={"template": "professional"},
        ),
        encoding="utf-8",
    )
    options = PdfOptions(path, tmp_path / "short-sections.pdf")
    render_document(options)
    pages = [page.extract_text() for page in PdfReader(options.output_path).pages]
    assert len(pages) == 2
    assert "Memberships" in pages[0] and "memberships 1" in pages[0]


@pytest.mark.parametrize("lang", ["en", "fa"])
def test_legacy_resume_preserves_reading_order_and_clickable_links(tmp_path, lang):
    """What an applicant-tracking parser extracts from the PDF, not what the page looks like."""
    fa = lang == "fa"
    path = tmp_path / "ats.json"
    path.write_text(
        source(
            lang=lang,
            basics={
                "name": "آوا ماتریس" if fa else "Ava Matrix",
                "label": "مهندس ارشد" if fa else "Staff Engineer",
                "email": "ava@example.com",
                "profiles": [{"label": "GitHub", "url": "https://github.com/ava-example"}],
            },
            sections=[
                {
                    "id": "work",
                    "kind": "work",
                    "entries": [
                        {
                            "title": "مهندس نرم‌افزار" if fa else "Software Engineer",
                            "organization": "Example Labs",
                            "url": "https://example.com/labs",
                            "startDate": "2021",
                        }
                    ],
                },
                {"id": "skills", "kind": "skills", "entries": [{"title": "Python"}]},
            ],
            publication={"template": "ats"},
        ),
        encoding="utf-8",
    )
    pdf = tmp_path / "ats.pdf"
    render_document(PdfOptions(path, pdf))
    reader = PdfReader(pdf)
    assert len(reader.pages) == 1
    text = unicodedata.normalize("NFKC", reader.pages[0].extract_text())
    links = {
        str(ref.get_object().get("/A", {}).get("/URI"))
        for ref in reader.pages[0].get("/Annots", [])
    }
    assert {"https://github.com/ava-example", "https://example.com/labs"} <= links
    assert "GitHub" in text
    # Line by line; within one right-to-left line, extractors differ on the order of its parts.
    order = ["ava@example.com", "Example Labs", "Python"]
    assert [text.index(item) for item in order] == sorted(text.index(item) for item in order)
    assert not re.search(r"Page \d|صفحه \d", text)
    assert str(tmp_path) not in text and path.name not in text


def _compile_latex(compiler, tex):
    for _ in range(2):
        run = subprocess.run(
            [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", tex.name],
            cwd=tex.parent,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert run.returncode == 0, run.stdout[-2400:]
    log = tex.with_suffix(".log").read_text(encoding="utf-8", errors="replace")
    return PdfReader(tex.with_suffix(".pdf")), log


@pytest.mark.skipif(os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires XeLaTeX")
@pytest.mark.parametrize(("entries", "fits"), [(2, True), (7, True), (30, False)])
def test_latex_one_page_fit_agrees_with_the_pdf(tmp_path, entries, fits):
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    pdf, _events = _publish_pdf(tmp_path, entries, "one-page")
    path = tmp_path / f"resume-{entries}-one-page.json"
    tex = tmp_path / "latex" / "resume.tex"
    tex.parent.mkdir()
    render_document(PdfOptions(path, tex))
    reader, log = _compile_latex(compiler, tex)
    # Both fit on one page, or both say they cannot; the two engines need not overflow alike.
    assert (
        (len(reader.pages) == len(pdf.pages) == 1)
        if fits
        else min(len(reader.pages), len(pdf.pages)) > 1
    )
    chosen = re.search(r"Mardas Folio: the resume fits one page at scale (\d+)/1000", log)
    if fits:
        assert chosen, log[-2000:]
        assert (int(chosen.group(1)) == 1000) == (entries == 2)
        assert "printed on more than one page" not in log
    else:
        assert not chosen and "needs more than one page" in log
        assert len(reader.pages) > 1
    text = "\n".join(page.extract_text() for page in reader.pages)
    assert f"Mentored engineers on topic {entries - 1}" in text


def _measure(entries, fit):
    service = EngineService()
    try:
        return service.dispatch(
            "resume.measure",
            {
                "input_path": "untitled.json",
                "content": source(
                    basics={"name": "Ava Fit", "label": "Engineer", "email": "ava@example.org"},
                    sections=[{"id": "work", "kind": "work", "entries": _entries(entries)}],
                    publication={"template": "professional", "fit": fit},
                ),
                "discover_config": False,
            },
        )
    finally:
        service.close()


def test_measure_reports_the_pages_and_scale_the_pdf_prints(tmp_path):
    flowing = _measure(11, "none")
    assert flowing["fit"] == "none" and flowing["pages"] == 2 and flowing["scale"] == 1
    assert not flowing["fits"]

    fitted = _measure(11, "one-page")
    reader, (event,) = _publish_pdf(tmp_path, 11, "one-page")
    # The editor's answer is the export's: same pages, same scale, same type size.
    assert fitted["fits"] and fitted["pages"] == len(reader.pages) == 1
    assert fitted["scale"] == event["details"]["scale"]
    assert fitted["font_pt"] == event["details"]["font_pt"]

    crowded = _measure(30, "one-page")
    assert not crowded["fits"] and crowded["pages"] > 1
    assert crowded["smallest_text_pt"] >= crowded["minimum_text_pt"] == 8


def test_hidden_entries_stay_in_the_source_and_out_of_the_output(tmp_path):
    text = source(
        sections=[
            {
                "id": "work",
                "kind": "work",
                "entries": [
                    {"title": "Shown role"},
                    {"title": "Draft role", "summary": "Private draft", "hidden": True},
                ],
            }
        ]
    )
    result = render_resume(text, source_path=tmp_path / "r.json")
    assert "Shown role" in result.body_html
    assert "Draft role" not in result.body_html and "Private draft" not in result.body_html
    assert parse_resume(text).sections[0].entries[1].hidden
    latex = build_latex(result, PdfOptions(tmp_path / "r.json", tmp_path / "r.tex")).source
    assert "Draft role" not in latex
    with pytest.raises(ResumeValidationError, match=r"entries\[0\]\.hidden"):
        parse_resume(source(sections=[{"id": "w", "kind": "work", "entries": [{"hidden": 1}]}]))


@pytest.mark.skipif(os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires XeLaTeX")
@pytest.mark.parametrize("template", ["professional", "classic", "ats"])
def test_persian_resume_keeps_reading_order_in_pdf_and_latex(template, tmp_path):
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    path = tmp_path / "resume.json"
    path.write_text(
        source(
            lang="fa",
            basics={"name": "آوا رضایی", "label": "مهندس نرم‌افزار", "location": "تهران"},
            sections=[{"id": "work", "kind": "work", "entries": [{"title": "مهندس ارشد"}]}],
            publication={"template": template},
        ),
        encoding="utf-8",
    )
    pdf, tex = tmp_path / "resume.pdf", tmp_path / "resume.tex"
    render_document(PdfOptions(path, pdf))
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
    # Chromium and XeLaTeX both embed shaped forms; compatibility normalisation restores letters.
    for output in (pdf, tex.with_suffix(".pdf")):
        text = "".join(page.extract_text() for page in PdfReader(output).pages)
        flat = re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))
        assert flat.index("آوارضایی") < flat.index("تهران") < flat.index("مهندسارشد")


def test_template_list_is_one_contract_across_engine_schema_and_form():
    from tests._paths import ROOT

    schema = json.loads((ROOT / "schemas/resume/v1/source.schema.json").read_text("utf-8"))
    declared = schema["properties"]["publication"]["properties"]["template"]["enum"]
    assert [name for name in declared if name] == list(TEMPLATES)
    documents = ROOT / "apps/desktop/frontend/js/features/documents"
    assert TEMPLATES == ("minimal",)
    for module in ("resume-definitions", "resume-native-view", "resume-view"):
        form = (documents / f"{module}.mjs").read_text("utf-8")
        assert "RESUME_TEMPLATES" not in form


@pytest.mark.parametrize("character", ["a", "ش", "🧪"], ids=["ascii", "persian", "supplementary"])
def test_resume_source_limits_count_utf8_bytes(character):
    limit = 4 * 1024 * 1024
    overhead = len(source(auditText="").encode())
    padding = character * ((limit - overhead - 1) // len(character.encode()))
    text = source(auditText=padding)
    text += " " * (limit - len(text.encode()))
    assert len(text.encode()) == limit
    assert parse_resume(text[:-1]).basics["name"] == "Ava"
    assert parse_resume(text).basics["name"] == "Ava"
    with pytest.raises(ResumeValidationError, match="source exceeds"):
        parse_resume(text + " ")
