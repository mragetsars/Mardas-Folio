from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import EngineService, render_document
from mardas_folio.engine_errors import EngineError
from mardas_folio.publishing import latex_text as text
from mardas_folio.publishing import publication
from mardas_folio.publishing.latex import asset_directory
from mardas_folio.publishing.latex_assets import AssetStore
from mardas_folio.publishing.latex_math import extract_formula
from mardas_folio.render_contracts import PdfOptions, RenderCancelledError
from tests._images import solid_png

from .test_sheet import _crowded


@pytest.mark.parametrize("allow_remote", [False, True])
def test_note_preserves_literal_unicode_and_markup(tmp_path: Path, allow_remote: bool) -> None:
    source = tmp_path / "یادداشت.txt"
    _png(tmp_path / "picture.png")
    raw = (
        "\n  **literal** <b>HTML</b> \\LaTeX\nسلام جهان\n\n  100% _ #\n"
        "![Local](picture.png) ![Remote](https://example.invalid/figure.png)\n"
    )
    source.write_text(raw, encoding="utf-8-sig")
    out = tmp_path / "note.html"
    render_document(PdfOptions(source, out, allow_remote_assets=allow_remote))
    document = BeautifulSoup(out.read_text(encoding="utf-8"), "html.parser")
    assert document.select_one("pre").get_text() == raw
    assert document.select_one("pre b") is None
    assert document.select_one("img") is None
    assert document.find("script") is None
    assert document.find("meta", attrs={"http-equiv": "Content-Security-Policy"})
    tex = tmp_path / "note.tex"
    render_document(PdfOptions(source, tex, allow_remote_assets=allow_remote))
    content = tex.read_text(encoding="utf-8")
    assert r"**literal** <b>HTML</b> \textbackslash{}LaTeX" in content
    assert "\\begin{persian}\n\\noindent سلام جهان\\par" in content
    assert "picture.png" in content and "https://example.invalid/figure.png" in content
    assert r"\includegraphics" not in content
    assert source.read_bytes().startswith(b"\xef\xbb\xbf")


def test_note_title_and_direction_are_publication_settings(tmp_path: Path) -> None:
    source = tmp_path / "note.txt"
    source.write_text("Body\n", encoding="utf-8")
    output = tmp_path / "note.html"
    render_document(PdfOptions(source, output, title="Selected <title>", document_direction="rtl"))
    document = BeautifulSoup(output.read_text(encoding="utf-8"), "html.parser")
    assert document.select_one("h1.folio-note-title").get_text() == "Selected <title>"
    assert document.select_one("pre")["dir"] == "rtl"
    tex = output.with_suffix(".tex")
    render_document(PdfOptions(source, tex, title="Selected title"))
    rendered = tex.read_text(encoding="utf-8")
    assert rendered.count(r"\texorpdfstring{Selected title}{Selected title}") == 1
    assert r"\maketitle" not in rendered
    assert source.read_text(encoding="utf-8") == "Body\n"


def test_article_writes_semantic_html_and_tex(tmp_path: Path) -> None:
    source = tmp_path / "simple.md"
    source.write_text(
        "# Title\n\nA **statement** with $x^2$ and [a link](#title).\n\n"
        "| A | B |\n|---|---|\n| one | two |\n",
        encoding="utf-8",
    )
    html_output = tmp_path / "article.html"
    render_document(PdfOptions(source, html_output, cover=False))
    html = BeautifulSoup(html_output.read_text(encoding="utf-8"), "html.parser")
    assert html.select_one("h1[id=title]")
    assert html.select_one("table tbody td").get_text(strip=True) == "one"
    assert html.select_one('a[href="#title"]')
    assert len(html.find_all("script")) == 2
    tex = tmp_path / "article.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    assert r"\section{\texorpdfstring{Title}{Title}}" in document
    assert r"\textbf{statement}" in document
    assert r"\(x^2\)" in document
    assert r"\begin{longtable}" in document and r"\folioheadrule" in document
    assert r"\hyperlink" in document


def test_book_text_exports_preserve_chapter_order(tmp_path: Path) -> None:
    for name in ("second", "first"):
        (tmp_path / f"{name}.md").write_text(
            f"# {name.title()}\n\nChapter body.\n", encoding="utf-8"
        )
    config = tmp_path / "mardas.toml"
    config.write_text(
        'schema_version = 1\n[project]\ntitle = "Order"\n[output]\ncover = false\n'
        '[book]\nchapters = ["second.md", "first.md"]\n',
        encoding="utf-8",
    )
    service = EngineService()
    try:
        for suffix in ("html", "tex"):
            target = tmp_path / f"book.{suffix}"
            result = service.dispatch(
                "render.book", {"config_path": str(config), "output_path": str(target)}
            )
            content = Path(result["output_path"]).read_text(encoding="utf-8")
            if suffix == "tex":
                content = content.split(r"\begin{document}", 1)[1]
            assert content.index("Second") < content.index("First")
            if suffix == "tex":
                assert r"\chapter{\texorpdfstring{Second}{Second}}" in content
    finally:
        service.close()


@pytest.mark.parametrize("name", ["simple.md", "یادداشت.md"])
def test_publication_preview_is_what_the_text_export_writes(tmp_path: Path, name: str) -> None:
    source = tmp_path / name
    text_ = (
        "# Title\n\nA **statement** with $x^2$ and سلام.\n\n```python\nprint(1)\n```\n\n"
        "| A | B |\n|---|---|\n| one | two |\n"
    )
    source.write_text(text_, encoding="utf-8")
    service = EngineService()

    def preview(output_format: str) -> dict:
        return service.dispatch(
            "preview.publication",
            {
                "input_path": str(source),
                "content": text_,
                "discover_config": False,
                "options": {"cover": False},
                "format": output_format,
            },
        )

    try:
        html_payload = preview("html")
        latex_payload = preview("latex")
        with pytest.raises(EngineError) as caught:
            preview("pdf")
        assert caught.value.code == "MARDAS-INVALID-PARAMS"
        assert "preview.publication" in service.capabilities()["methods"]
    finally:
        service.close()
    assert not list(tmp_path.glob("*.html")) and not list(tmp_path.glob("*.tex"))

    html_output = tmp_path / "out.html"
    render_document(PdfOptions(source, html_output, cover=False))
    exported = html_output.read_text(encoding="utf-8")
    assert html_payload["format"] == "html"
    assert html_payload["content_html"] in exported
    for part in ("style", "palette", "layout", "pygments", "web"):
        assert html_payload["css"][part] in exported
    assert "@media screen" in html_payload["css"]["web"]
    assert html_payload["math"] == {"typeset_at_export": True, "expressions": 1}
    assert "<script" not in html_payload["content_html"]

    tex_output = tmp_path / f"{source.stem}.tex"
    render_document(PdfOptions(source, tex_output, cover=False))
    exported_tex = tex_output.read_text(encoding="utf-8")
    companions = tmp_path / asset_directory(source.stem)
    preview_assets = set()
    for path in companions.iterdir():
        # Only transaction-specific filename suffixes differ from the preview.
        prefix = path.name.split("-", 1)[0]
        digest = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
        logical = f"{prefix}-{digest}{path.suffix}"
        assert path.name in exported_tex
        exported_tex = exported_tex.replace(path.name, logical)
        preview_assets.add(f"{companions.name}/{logical}")
    assert preview_assets and set(latex_payload["assets"]) == preview_assets
    assert latex_payload["source"] == exported_tex
    assert latex_payload["compiler"] == "xelatex"
    assert latex_payload["lines"] == latex_payload["source"].count("\n") + 1
    assert latex_payload["packages"] and latex_payload["fonts"]
    for payload in (html_payload, latex_payload):
        assert str(tmp_path) not in json.dumps(payload, ensure_ascii=False)


@pytest.mark.parametrize(
    ("markup", "no_mathjax", "expressions", "scripts"),
    [
        (r'<div class="display math">\[x^2\]</div>', False, 1, True),
        (r'<div class="display math">\[x^2\]</div>', True, 1, False),
        ('<div class="math-note">This is a note about math.</div>', False, 0, False),
    ],
)
def test_html_preview_and_export_agree_on_math_elements(
    tmp_path: Path, markup: str, no_mathjax: bool, expressions: int, scripts: bool
) -> None:
    source = tmp_path / "معادله.md"
    content = f"# Math\n\n{markup}\n"
    source.write_text(content, encoding="utf-8")
    target = tmp_path / "معادله.html"
    options = {"cover": False, "no_mathjax": no_mathjax}
    engine = EngineService()
    try:
        preview = engine.dispatch(
            "preview.publication",
            {
                "input_path": str(source),
                "content": content,
                "options": options,
                "format": "html",
            },
        )
        assert not target.exists()
        engine.dispatch(
            "render.document",
            {"input_path": str(source), "output_path": str(target), "options": options},
        )
    finally:
        engine.close()
    html = target.read_text(encoding="utf-8")
    exported = BeautifulSoup(html, "html.parser")
    assert bool(exported.find("script")) is scripts
    assert preview["math"] == {"typeset_at_export": not no_mathjax, "expressions": expressions}
    assert preview["content_html"] in html
    assert "<script" not in preview["content_html"]


@pytest.mark.parametrize("suffix", ["html", "tex"])
def test_safe_text_publication_replaces_only_a_complete_artifact(
    tmp_path: Path, suffix: str
) -> None:
    source = tmp_path / "note.txt"
    source.write_text("New note", encoding="utf-8")
    output = tmp_path / f"note.{suffix}"
    output.write_text("already published", encoding="utf-8")
    with pytest.raises(EngineError) as caught:
        render_document(PdfOptions(source, output, output_create_only=True))
    assert caught.value.code == "MARDAS-OUTPUT-EXISTS"
    checks = iter((False, True))
    with pytest.raises(RenderCancelledError):
        render_document(PdfOptions(source, output, cancelled=lambda: next(checks)))
    assert output.read_text(encoding="utf-8") == "already published"
    assert not list(tmp_path.glob(".*.tmp"))
    render_document(PdfOptions(source, output))
    assert "New note" in output.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("width", "graphics_width"),
    [("20%", r"0.2\pdfpagewidth"), ("42mm", "42mm"), ("broken%", "105mm")],
)
def test_latex_watermark_preserves_supported_widths_and_uses_pdf_fallback(
    tmp_path: Path, width: str, graphics_width: str
) -> None:
    source = tmp_path / "source.md"
    source.write_text("# Document\n", encoding="utf-8")
    watermark = tmp_path / "mark.png"
    _png(watermark)
    output = tmp_path / "output.tex"
    render_document(
        PdfOptions(source, output, watermark_image=watermark, watermark_width=width, cover=False)
    )
    tex = output.read_text(encoding="utf-8")
    assert rf"\includegraphics[width={graphics_width}]" in tex


def test_text_watermark_ignores_image_width_in_latex(tmp_path: Path) -> None:
    source = tmp_path / "source.md"
    source.write_text("# Document\n", encoding="utf-8")
    output = tmp_path / "output.tex"
    render_document(
        PdfOptions(source, output, watermark_text="DRAFT", watermark_width="broken%", cover=False)
    )
    tex = output.read_text(encoding="utf-8")
    assert "DRAFT" in tex and r"\AddToShipoutPictureBG" in tex


@pytest.mark.parametrize("kind", ["text", "image"])
@pytest.mark.parametrize("suffix", ["html", "tex"])
def test_a_zero_opacity_watermark_does_not_embed_artwork(
    tmp_path: Path, suffix: str, kind: str
) -> None:
    source = tmp_path / "source.md"
    source.write_text("# Document\n", encoding="utf-8")
    option = PdfOptions(source, tmp_path / f"output.{suffix}", cover=False)
    option.watermark_text = "Disabled watermark"
    if kind == "image":
        option.watermark_image = _png(tmp_path / "mark.png")
    option.watermark_opacity = 0

    render_document(option)

    output = option.output_path.read_text(encoding="utf-8")
    assert "Disabled watermark" not in output
    if suffix == "html":
        assert not BeautifulSoup(output, "html.parser").select(".md2pdf-watermark")
    else:
        assert r"\AddToShipoutPictureBG" not in output
        assert not list((tmp_path / asset_directory(option.output_path.name)).glob("*.png"))


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
@pytest.mark.parametrize("kind", ["text", "image"])
def test_xelatex_watermark_uses_opacity_only_on_content_pages(tmp_path: Path, kind: str) -> None:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    source = tmp_path / "source.md"
    source.write_text(
        "---\nlang: fa\n---\n\n# نمونهٔ فارسی\n\nمتن نخست.\n\n"
        "<!-- pagebreak -->\n\n## صفحهٔ بعد\n\nمتن دوم.\n",
        encoding="utf-8",
    )
    output = tmp_path / "output.tex"
    kwargs = (
        {"watermark_image": _png(tmp_path / "mark.png")}
        if kind == "image"
        else {"watermark_text": "DRAFT"}
    )
    render_document(PdfOptions(source, output, watermark_opacity=0.37, **kwargs))
    run = subprocess.run(
        [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", output.name],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=90,
    )
    assert run.returncode == 0, run.stdout[-2400:]
    reader = PdfReader(output.with_suffix(".pdf"))
    assert len(reader.pages) == 3
    for i, page in enumerate(reader.pages):
        content = page.get_contents()
        assert content is not None
        states = {operands[0] for operands, operator in content.operations if operator == b"gs"}
        watermark_states = {"/pgf@CA0.37": "/CA", "/pgf@ca0.37": "/ca"}
        if i == 0:
            assert not states.intersection(watermark_states)
        else:
            assert states.issuperset(watermark_states)
            ext_states = page["/Resources"]["/ExtGState"]
            for name, field in watermark_states.items():
                assert float(ext_states[name][field]) == pytest.approx(0.37)


@pytest.mark.parametrize("suffix", ["pdf", "html", "tex"])
@pytest.mark.parametrize("option", ["cover_logo", "brand_logo", "watermark_image"])
def test_publication_protects_resources_reached_through_path_aliases(
    tmp_path: Path, suffix: str, option: str
) -> None:
    source = tmp_path / "source.md"
    source.write_text("# Document\n", encoding="utf-8")
    resource = tmp_path / "figure.png"
    _png(resource)
    original = resource.read_bytes()
    output = tmp_path / f"output.{suffix}"
    try:
        output.hardlink_to(resource)
    except OSError as exc:
        pytest.skip(f"Hard links are unavailable: {exc}")

    with pytest.raises(EngineError) as caught:
        render_document(PdfOptions(source, output, cover_logo_enabled=False, **{option: resource}))
    assert caught.value.code == "MARDAS-OUTPUT-PATH-COLLISION"
    assert output.read_bytes() == resource.read_bytes() == original


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_generated_multilingual_latex_compiles(tmp_path: Path) -> None:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    source = tmp_path / "article.md"
    source.write_text(
        "# Exported article\n\nاین یک نمونه است. $\\frac{1}{2}$\n\n- One\n- Two\n", encoding="utf-8"
    )
    tex = tmp_path / "result.tex"
    render_document(PdfOptions(source, tex, cover=False, page_size="A5"))
    run = subprocess.run(
        [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", tex.name],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    assert run.returncode == 0, run.stdout[-2400:]
    assert tex.with_suffix(".pdf").read_bytes().startswith(b"%PDF-")


def test_latex_without_optional_image_converter(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setitem(sys.modules, "PIL.Image", None)
    assets = AssetStore("figures")
    original = _png(tmp_path / "figure.png").read_bytes()
    assert assets.raster("image/png", original)
    assert list(assets.files.values()) == [original]
    assert not assets.warnings
    assert assets.raster("image/gif", b"GIF89a") is None
    assert any("GIF" in warning and "left out" in warning for warning in assets.warnings)
    assert len(assets.files) == 1


def _png(path: Path, color: str = "#2563eb") -> Path:
    return solid_png(path, 24, 16, color)


def test_latex_text_escapes_markup_and_isolates_scripts() -> None:
    assert text.escape(r"50% of $x_1$ & #tag {a}\b ~^") == (
        r"50\% of \$x\_1\$ \& \#tag \{a\}\textbackslash{}b "
        r"\textasciitilde{}\textasciicircum{}"
    )
    assert text.inline("Hello سلام world", "ltr") == r"Hello \textpersian{سلام} world"
    assert text.inline("سلام Hello دنیا", "rtl") == r"سلام \textenglish{Hello} دنیا"
    assert text.dominant_direction("123 سلام") == "rtl"
    assert text.dominant_direction("... hello سلام") == "ltr"


def test_latex_math_allowlist_rejects_command_injection() -> None:
    assert extract_formula("$$E = mc^2$$") == "E = mc^2"
    assert extract_formula(r"\(\frac{a}{b}\)") == r"\frac{a}{b}"
    assert extract_formula(r"$$\begin{aligned}a&=b\\c&=d\end{aligned}$$") is not None
    assert extract_formula(r"$$A=\begin{bmatrix}1&2\\3&4\end{bmatrix},\det(A)=-2$$") is not None
    for hostile in (
        r"$$\input{/etc/passwd}$$",
        r"$$\write18{id}$$",
        r"$$\csname x\endcsname$$",
        r"$$\begin{verbatim}x\end{verbatim}$$",
        r"$$a^^41$$",
    ):
        assert extract_formula(hostile) is None


def test_companion_directory_names_never_collide_or_contain_spaces() -> None:
    assert asset_directory("report") == "report-assets"
    spaced, dashed = asset_directory("my report"), asset_directory("my-report")
    assert spaced != dashed and " " not in spaced
    assert asset_directory("گزارش").endswith("-assets") and asset_directory("گزارش").isascii()


def test_latex_maps_blocks_to_real_environments(tmp_path: Path) -> None:
    source = tmp_path / "blocks.md"
    source.write_text(
        "# Title\n\nSee note.[^1] Done: `x_1`.\n\n"
        "| Name | Value |\n|:--|--:|\n| a | 1 |\n| b | 2 |\n\n"
        "```python\ndef add(a, b):\n    return a + b\n```\n\n"
        "> [!NOTE]\n> A **callout**.\n\n"
        "- [x] done\n- [ ] todo\n\n"
        "[^1]: The footnote body.\n",
        encoding="utf-8",
    )
    tex = tmp_path / "blocks.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    for expected in (
        r"\begin{longtable}",
        r"\hline",
        r"\folioheadrule",
        r"\end{longtable}",
        r"\begin{foliocodetitled}",
        r"\begin{Verbatim}",
        r"\PY{k}{def}",
        r"\begin{foliocallout}{foliocalloutnote}{Note}",
        r"\footnote{",
        r"\foliotask{\foliochecked}",
        r"\foliotask{\foliounchecked}",
        r"\foliocodechip{x\_1}",
    ):
        assert expected in document, expected
    assert "tabularx" not in document


def test_dark_latex_callouts_use_document_ink_and_coloured_labels(tmp_path: Path) -> None:
    source = tmp_path / "callouts.md"
    source.write_text("> [!INFO]\n> First\n\n> [!DANGER]\n> Second\n", encoding="utf-8")
    tex = source.with_suffix(".tex")
    render_document(PdfOptions(source, tex, palette="neutral", mode="dark", cover=False))
    document = tex.read_text(encoding="utf-8")
    assert "coltext=folioink" in document
    assert r"\definecolor{foliocalloutnote}{HTML}{58A6FF}" in document
    assert r"\definecolor{foliocalloutcaution}{HTML}{F85149}" in document
    assert r"\begin{foliocallout}{foliocalloutnote}" in document
    assert r"\begin{foliocallout}{foliocalloutcaution}" in document


def test_latex_switches_paragraph_direction_for_the_opposite_script(tmp_path: Path) -> None:
    source = tmp_path / "mixed.md"
    source.write_text("English paragraph first.\n\nاین یک بند فارسی است.\n", encoding="utf-8")
    tex = tmp_path / "mixed.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    assert r"\setmainlanguage{english}" in document
    assert r"\setotherlanguage[numerals=western]{persian}" in document
    assert "\\begin{persian}\nاین یک بند فارسی است.\n\\end{persian}" in document


# Two Persian sentences that open with a Latin name. The engine marks both dir=ltr, from their
# first letter, but in a right-to-left document the stylesheet sets the one with Persian
# punctuation right to left: the publication has to read the way the preview does.
_LATIN_FIRST = (
    "---\nlang: fa\ndir: rtl\n---\n\n"
    "Folio Lint، ابزار بررسی متن‌های دوجهته است.\n\n"
    "Folio Lint ابزار بررسی متن‌های دوجهته است\n"
)
_LATIN_FIRST_DIRECTIONS = ["rtl", "ltr"]


def test_latex_sets_sentences_that_open_with_a_latin_name_as_the_preview_does(
    tmp_path: Path,
) -> None:
    source = tmp_path / "names.md"
    source.write_text(_LATIN_FIRST, encoding="utf-8")
    tex = tmp_path / "names.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    # In the document's own right-to-left direction, then in an English environment.
    punctuated = "\\textenglish{Folio Lint}، ابزار بررسی متن‌های دوجهته است."
    plain = (
        "\\begin{english}\nFolio Lint \\textpersian{ابزار بررسی متن‌های دوجهته است}\n\\end{english}"
    )
    assert punctuated in document
    assert "\\begin{english}\n" + punctuated not in document
    assert plain in document


@pytest.mark.skipif(os.environ.get("MARDAS_BROWSER_TESTS") != "1", reason="Requires Chromium")
def test_preview_sets_sentences_that_open_with_a_latin_name_as_the_latex_expects(
    tmp_path: Path,
) -> None:
    from playwright.sync_api import sync_playwright

    from mardas_folio.markdown import render_markdown
    from mardas_folio.renderer import build_html

    result = render_markdown(_LATIN_FIRST)
    options = PdfOptions(input_path=tmp_path / "names.md", output_path=tmp_path / "names.pdf")
    document = build_html(result, options, include_cover=False, include_mathjax=False)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            page = browser.new_page()
            page.set_content(document)
            directions = page.locator(".md2pdf-article p").evaluate_all(
                "ps => ps.map(p => getComputedStyle(p).direction)"
            )
        finally:
            browser.close()
    assert directions == _LATIN_FIRST_DIRECTIONS


def test_latex_reuses_published_images_and_preserves_prior_artifacts(
    tmp_path: Path,
) -> None:
    _png(tmp_path / "figure.png")
    source = tmp_path / "gallery.md"
    source.write_text("# Gallery\n\n![A blue block](figure.png)\n", encoding="utf-8")
    tex = tmp_path / "gallery.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    assets = tmp_path / "gallery-assets"
    files = sorted(path.name for path in assets.iterdir())
    (image,) = [name for name in files if name.startswith("img-")]
    assert image.endswith(".png")
    assert (assets / image).read_bytes().startswith(b"\x89PNG")
    assert rf"\includegraphics{{gallery-assets/{image}}}" in document
    assert "data:image" not in document

    render_document(PdfOptions(source, tex, cover=False))
    assert sorted(path.name for path in assets.iterdir()) == files

    (assets / "mine.txt").write_text("a user's own file", encoding="utf-8")
    source.write_text("# Gallery\n\nNo picture any more.\n", encoding="utf-8")
    render_document(PdfOptions(source, tex, cover=False))
    assert sorted(path.name for path in assets.iterdir()) == sorted([*files, "mine.txt"])
    assert "includegraphics" not in tex.read_text(encoding="utf-8")


def test_cancelling_after_staging_latex_assets_preserves_previous_files(tmp_path: Path) -> None:
    image = _png(tmp_path / "figure.png")
    source = tmp_path / "note.md"
    source.write_text("![Figure](figure.png)", encoding="utf-8")
    tex = tmp_path / "note.tex"
    render_document(PdfOptions(source, tex, cover=False))
    original = tex.read_bytes()
    folder = tmp_path / "note-assets"
    prior = list(folder.iterdir())
    assert len([path for path in prior if path.suffix == ".png"]) == 1
    _png(image, "#ff3d00")

    def cancelled() -> bool:
        return any(path.suffix == ".png" and path not in prior for path in folder.iterdir())

    with pytest.raises(RenderCancelledError):
        render_document(PdfOptions(source, tex, cover=False, cancelled=cancelled))
    assert tex.read_bytes() == original
    assert list(folder.iterdir()) == prior
    assert not list(tmp_path.glob(".*.tmp"))


def test_failed_latex_source_write_removes_new_companion_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "article.md"
    _png(tmp_path / "figure.png")
    source.write_text("![Figure](figure.png)", encoding="utf-8")
    tex = tmp_path / "output.tex"
    assets = tmp_path / "output-assets"
    atomic_write = publication.atomic_write_bytes

    def write(path: Path, payload: bytes, **flags):
        if path == tex:
            assert list(assets.glob("*.png"))
            raise PermissionError("Destination write refused")
        return atomic_write(path, payload, **flags)

    monkeypatch.setattr(publication, "atomic_write_bytes", write)
    with pytest.raises(EngineError) as failed:
        render_document(PdfOptions(source, tex, cover=False))
    assert failed.value.code == "MARDAS-OUTPUT-WRITE"
    assert not tex.exists()
    assert not assets.exists()


def test_concurrent_latex_create_only_failure_cannot_remove_the_winners_asset(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    tex = tmp_path / "report.tex"
    for stem, color in [("one", "#2563eb"), ("two", "#ff3d00")]:
        _png(tmp_path / f"{stem}.png", color)
        (tmp_path / f"{stem}.md").write_text(f"![Figure]({stem}.png)", encoding="utf-8")

    atomic_write = publication.atomic_write_bytes
    ready = Barrier(2)

    def write(path: Path, payload: bytes, **flags):
        if path == tex:
            ready.wait(timeout=10)
        return atomic_write(path, payload, **flags)

    monkeypatch.setattr(publication, "atomic_write_bytes", write)

    def export(stem: str) -> str:
        try:
            render_document(
                PdfOptions(tmp_path / f"{stem}.md", tex, cover=False, output_create_only=True)
            )
        except EngineError as exc:
            return exc.code
        return stem

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(export, ["one", "two"]))
    assert results.count("MARDAS-OUTPUT-EXISTS") == 1
    winner = next(stem for stem in results if stem != "MARDAS-OUTPUT-EXISTS")
    assets = list((tmp_path / "report-assets").iterdir())
    assert all(path.name in tex.read_text(encoding="utf-8") for path in assets)
    assets = [path for path in assets if path.suffix == ".png"]
    assert len(assets) == 1
    assert assets[0].read_bytes() == (tmp_path / f"{winner}.png").read_bytes()
    assert rf"\includegraphics{{report-assets/{assets[0].name}}}" in tex.read_text(encoding="utf-8")


def test_latex_refuses_a_companion_path_that_is_not_a_directory(tmp_path: Path) -> None:
    _png(tmp_path / "figure.png")
    source = tmp_path / "clash.md"
    source.write_text("![x](figure.png)\n", encoding="utf-8")
    (tmp_path / "clash-assets").write_text("not a folder", encoding="utf-8")
    with pytest.raises(EngineError) as raised:
        render_document(PdfOptions(source, tmp_path / "clash.tex", cover=False))
    assert raised.value.code == "MARDAS-OUTPUT-PATH-COLLISION"
    assert not (tmp_path / "clash.tex").exists()


def test_latex_diagrams_are_vector_pdf_companions(tmp_path: Path) -> None:
    source = tmp_path / "flow.md"
    source.write_text("```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```\n", encoding="utf-8")
    tex = tmp_path / "flow.tex"
    render_document(PdfOptions(source, tex, cover=False))
    produced = sorted((tmp_path / "flow-assets").glob("*.pdf"))
    assert len(produced) == 1 and produced[0].name.startswith("dgm-")
    page = PdfReader(produced[0]).pages[0]
    text = page.extract_text()
    assert "Start" in text and "Finish" in text
    assert page.get("/Resources", {}).get("/XObject") is None  # drawn as vectors, not a picture
    assert r"\includegraphics{flow-assets/" in tex.read_text(encoding="utf-8")


def test_latex_svg_images_become_vector_pdf_companions(tmp_path: Path) -> None:
    (tmp_path / "mark.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="80" height="40">'
        '<rect width="40" height="20" fill="#2a7b88"/><script>alert(1)</script></svg>',
        encoding="utf-8",
    )
    source = tmp_path / "mark.md"
    source.write_text("![A mark](mark.svg)\n", encoding="utf-8")
    tex = tmp_path / "mark.tex"
    render_document(PdfOptions(source, tex, cover=False))
    (produced,) = (tmp_path / "mark-assets").glob("*.pdf")
    box = PdfReader(produced).pages[0].mediabox
    assert (float(box.width), float(box.height)) == pytest.approx((60.0, 30.0))
    assert b"alert" not in produced.read_bytes()


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_rich_latex_document_compiles_with_companion_files(tmp_path: Path) -> None:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    _png(tmp_path / "figure.png")
    source = tmp_path / "rich.md"
    source.write_text(
        "# Rich export\n\nمتن فارسی و English together.[^n] $\\frac{1}{2}$\n\n"
        "![A figure](figure.png)\n\n"
        "4. Fourth item\n5. مورد بعد\n\n"
        "- Outer item\n\n  7. Nested ordered item\n\n"
        "جدول ۱۲. عنوان فارسی جدول.\n\n"
        "| نام | Value |\n|:--|--:|\n| الف | 1 |\n\n"
        "| Feature | Status | Notes |\n|:--|:--:|:--|\n"
        "| Pinned resource | Yes | Good defaults keep the document portable even "
        "when long labels and descriptive text must share a small table and the active "
        "page has ordinary margins. |\n\n"
        "Negative overrides include `--no-toc`, `--cover`, `--header-footer`, `--mathjax`, "
        "`--safe-html`, and `--block-remote-assets` in the same paragraph.\n\n"
        "نخستین شیء فصل دوم شماره‌ای مثل `۲.۱` می‌گیرد.\n\n"
        "```python\nprint('hi')  # سلام\n```\n\n> [!TIP]\n> A tip.\n\n[^n]: A note.\n",
        encoding="utf-8",
    )
    tex = tmp_path / "rich.tex"
    render_document(PdfOptions(source, tex, cover=False, toc=True))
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
    assert tex.with_suffix(".pdf").read_bytes().startswith(b"%PDF-")
    log = tex.with_suffix(".log").read_text(encoding="utf-8")
    assert "Missing character:" not in log
    assert "Overfull" not in log
    extracted = " ".join(page.extract_text() for page in PdfReader(tex.with_suffix(".pdf")).pages)
    assert "Pinned resource" in " ".join(extracted.split())
    assert "--block-remote-assets" in re.sub(r"\s+", "", extracted)
    assert r"\begin{enumerate}[start=7]" in tex.read_text(encoding="utf-8")


def test_latex_never_lets_document_text_become_commands(tmp_path: Path) -> None:
    source = tmp_path / "hostile.md"
    source.write_text(
        "# Heading \\input{/etc/passwd} } {\n\n"
        "Plain \\write18{id} and $\\input{/etc/hosts}$ and `\\end{document}`.\n\n"
        "[bad](https://example.org/%0A\\input{x}) ![alt }\\input{y}](missing.png)\n\n"
        "| a \\\\ b | c |\n|--|--|\n| \\href{x}{y} | \\verb|z| |\n\n"
        "```text\n\\end{Verbatim}\\input{/etc/passwd}\n```\n\n<script>alert(1)</script>\n",
        encoding="utf-8",
    )
    tex = tmp_path / "hostile.tex"
    render_document(PdfOptions(source, tex, cover=False))
    document = tex.read_text(encoding="utf-8")
    body = document[document.index(r"\begin{document}") :]
    assert "\\input" not in body
    assert "\\write18" not in body
    assert "alert(1)" not in body
    assert body.count(r"\end{document}") == 1
    assert body.count(r"\end{Verbatim}") == body.count(r"\begin{Verbatim}")


def _mixed_sheet(tmp_path: Path) -> Path:
    path = tmp_path / "grid.sheet.json"
    path.write_text(
        json.dumps(
            {
                "type": "mardas-folio-sheet",
                "version": 1,
                "id": "grid",
                "title": "Grid",
                "language": "en",
                "layout": {"page_size": "A4 landscape", "rows": [1, 2], "columns": [1, 2]},
                "appearance": {"border": True},
                "pages": [
                    {
                        "id": "one",
                        "title": "First",
                        "cells": [
                            {
                                "id": "a",
                                "column_span": 2,
                                "markdown": "## Constants\n\n$$\nE=mc^2\n$$",
                            },
                            {"id": "b", "row": 1, "markdown": "یادداشت فارسی"},
                            {
                                "id": "c",
                                "row": 1,
                                "column": 1,
                                "markdown": "```python\nprint(7)\n```",
                            },
                        ],
                    },
                    {
                        "id": "two",
                        "layout": {"page_size": "120mm 200mm", "columns": [1]},
                        "cells": [{"id": "d", "markdown": "Summary on the next page."}],
                    },
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return path


def test_sheet_latex_declares_a_page_box_and_text_area_for_every_sheet_page(tmp_path: Path) -> None:
    tex = tmp_path / "grid.tex"
    render_document(PdfOptions(_mixed_sheet(tmp_path), tex, cover=False))
    content = tex.read_text(encoding="utf-8")
    # geometry cannot resize the paper after loading, so the preamble holds the largest page and
    # every Sheet page restates its own text area and physical box.
    assert "paperwidth=297.0mm,paperheight=210.0mm" in content
    assert content.count(r"\newgeometry{") == 2
    assert (
        r"\newgeometry{textwidth=297mm,textheight=210mm,left=0mm,top=0mm,nohead,nofoot}" in content
    )
    for width, height in (("297", "210"), ("120", "200")):
        assert rf"\setlength{{\pdfpagewidth}}{{{width}mm}}" in content
        assert rf"\setlength{{\pdfpageheight}}{{{height}mm}}" in content
    assert r"\pagestyle{empty}" in content


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_sheet_latex_compiles_to_the_declared_mixed_page_sizes(tmp_path: Path) -> None:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    tex = tmp_path / "grid.tex"
    render_document(PdfOptions(_mixed_sheet(tmp_path), tex, cover=False))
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
    assert "exceeds its grid" not in run.stdout
    assert "Overfull" not in run.stdout
    rendered = PdfReader(tex.with_suffix(".pdf"))
    assert len(rendered.pages) == 2
    for page, size in zip(rendered.pages, [(297, 210), (120, 200)], strict=True):
        geometry = (float(page.mediabox.width), float(page.mediabox.height))
        assert geometry == pytest.approx(tuple(mm * 72 / 25.4 for mm in size), abs=1)
    first, second = [page.extract_text() for page in rendered.pages]
    assert "Constants" in first and "print" in first
    assert "Summary on the next page." in second


def test_latex_drops_text_free_permalinks_and_labels_code_in_place(tmp_path: Path) -> None:
    source = tmp_path / "labels.md"
    source.write_text(
        "# Title\n\n## Section\n\nBody.\n\n```python\nprint(1)\n```\n\n"
        '```python title="app.py"\nprint(2)\n```\n',
        encoding="utf-8",
    )
    tex = tmp_path / "labels.tex"
    render_document(PdfOptions(source, tex, cover=False))
    content = tex.read_text(encoding="utf-8")
    body = content[content.index(r"\begin{document}") :]
    assert not re.search(r"\\hyperlink\{[^}]*\}\{\}", body)
    assert r"\begin{foliocodetitled}{\MakeUppercase{PYTHON}}" in body
    assert r"\MakeUppercase{app.py}" in body
    assert r"\foliocaption{}{PYTHON}" not in body


def _compile(tmp_path: Path, tex: Path) -> tuple[str, str]:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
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
    return run.stdout, tex.with_suffix(".log").read_text(encoding="utf-8", errors="replace")


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_persian_latex_balances_direction_in_cover_brand_and_footer(tmp_path: Path) -> None:
    source = tmp_path / "report.md"
    source.write_text(
        "---\nlang: fa\ndir: rtl\ntitle: راهنمای Folio\ncourse: انتشار Markdown\n---\n\n"
        "# گزارش\n\nبخش یک.\n\n<!-- pagebreak -->\n\n## Second\n\nبخش دو.\n",
        encoding="utf-8",
    )
    tex = tmp_path / "report.tex"
    render_document(PdfOptions(source, tex, cover=True, branding="full"))
    _, log = _compile(tmp_path, tex)
    assert r"\endL or \endR problem" not in log
    pages = PdfReader(tex.with_suffix(".pdf")).pages
    assert len(pages) == 3
    assert "Markdown to PDF Engine" in pages[0].extract_text()
    assert "Folio" in pages[1].extract_text()
    assert "Second" in pages[2].extract_text()


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_persian_latex_contents_keeps_page_digits_after_english_title(tmp_path: Path) -> None:
    source = tmp_path / "report.md"
    source.write_text(
        "---\nlang: fa\ndir: rtl\n---\n\n"
        "# گزارش\n\n"
        + "متن آزمایشی.\n\n<!-- pagebreak -->\n\n" * 5
        + "## Runtime مستقل برای بسته‌بندی دسکتاپ\n\nمتن نمونه.\n",
        encoding="utf-8",
    )
    tex = tmp_path / "report.tex"
    render_document(PdfOptions(source, tex, toc=True, cover=False))
    _, log = _compile(tmp_path, tex)
    assert "Missing character" not in log
    contents = PdfReader(tex.with_suffix(".pdf")).pages[0].extract_text(extraction_mode="layout")
    mixed_entry = next(line for line in contents.splitlines() if "Runtime" in line)
    assert mixed_entry.strip().startswith("۷")


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
@pytest.mark.parametrize("language", ["fa", "en"])
def test_sheet_latex_sets_code_left_to_right_with_its_persian_words_shaped(
    tmp_path: Path, language: str
) -> None:
    # A Persian Sheet set its listings right to left, in the Persian language, where Persian in
    # italic code stopped XeLaTeX: the italic monospace face has no Arabic script.
    prose = {"fa": "یادداشت فارسی دربارهٔ این نمونه.", "en": "An English note on this sample."}
    sheet = {
        "type": "mardas-folio-sheet",
        "version": 1,
        "id": "code",
        "title": {"fa": "کد", "en": "Code"}[language],
        "language": language,
        "layout": {"page_size": "A5", "rows": [1], "columns": [1]},
        "pages": [
            {
                "id": "page",
                "cells": [
                    {
                        "id": "cell",
                        "markdown": prose[language]
                        + "\n\n```md\n# عنوان\n~~خط‌خورده~~ *مورب* `کد`\n```",
                    }
                ],
            }
        ],
    }
    path = tmp_path / "code.sheet.json"
    path.write_text(json.dumps(sheet, ensure_ascii=False), encoding="utf-8")
    tex = tmp_path / "code.tex"
    render_document(PdfOptions(path, tex, cover=False))
    listing = re.search(
        r"\\begin\{english\}\n(\\foliocodelabel\{.*\}\n)?\\begin\{foliolisting\}",
        tex.read_text("utf-8"),
    )
    assert listing if language == "fa" else not listing
    _stdout, log = _compile(tmp_path, tex)
    assert "Missing character" not in log
    printed = unicodedata.normalize(
        "NFKC", "".join(page.extract_text() for page in PdfReader(tex.with_suffix(".pdf")).pages)
    )
    assert "عنوان" in printed and "مورب" in printed


def test_numbers_set_right_to_left_stay_whole_where_the_unicode_algorithm_keeps_them():
    rtl = text.inline("عدد 3.14، ساعت 10:30 و تاریخ 2016-02-15 در v1.2", "rtl")
    assert r"\textenglish{3.14}" in rtl and r"\textenglish{10:30}" in rtl
    # After Persian letters a hyphenated date is three numbers in a right-to-left row, as in HTML.
    assert "2016-02-15" in rtl and r"\textenglish{2016-02-15}" not in rtl
    assert r"\textenglish{v1.2}" in rtl
    assert r"\textpersian{عدد \textenglish{3.14} است}" in text.inline("عدد 3.14 است", "ltr")
    assert text.inline("2016-02-15 – 2020-07-31", "rtl", european=True) == (
        r"\textenglish{2016-02-15} – \textenglish{2020-07-31}"
    )
    assert text.inline("Version 3.14", "ltr") == "Version 3.14"
    # Persian digits too, kept in the Persian face: an English run's Latin font has none.
    persian = text.inline("نسخه ۱.۹.۹، عدد ۲٫۵ و سال ۱۴۰۵", "rtl")
    assert r"\foliopersiannumber{۱.۹.۹}" in persian and r"\foliopersiannumber{۲٫۵}" in persian
    assert r"\textenglish{۱" not in persian and "سال ۱۴۰۵" in persian


def _visual_digits(pdf_path: Path) -> list[str]:
    """Each printed line's digits and plus signs, left to right as they stand on the page."""
    from ctypes import byref, c_double

    pypdfium2 = pytest.importorskip("pypdfium2")

    lines = []
    with pypdfium2.PdfDocument(pdf_path) as pdf:
        for page in pdf:
            rows: dict[float, list[tuple[float, str]]] = {}
            textpage = page.get_textpage()
            for index in range(textpage.count_chars()):
                char = textpage.get_text_range(index, 1)
                if (char.isascii() and (char.isdigit() or char == "+")) or "۰" <= char <= "۹":
                    # The baseline is shared even by a plus and a digit with different ink heights.
                    x, y = c_double(), c_double()
                    assert pypdfium2.raw.FPDFText_GetCharOrigin(textpage, index, byref(x), byref(y))
                    rows.setdefault(round(y.value, 1), []).append((x.value, char))
            lines.extend("".join(char for _, char in sorted(row)) for row in rows.values())
    return lines


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_persian_latex_prints_decimals_telephones_and_date_ranges_as_the_html_does(
    tmp_path: Path,
) -> None:
    resume = {
        "kind": "mardas-resume",
        "version": 1,
        "lang": "fa",
        "basics": {"name": "آوا رضایی", "phone": "+98 21 0000 0142"},
        "sections": [
            {
                "id": "work",
                "kind": "work",
                "entries": [
                    {
                        "title": "مهندس",
                        "organization": "شرکت نمونه",
                        "startDate": "2016-02-15",
                        "endDate": "2020-07-31",
                        "summary": "دقت اندازه‌گیری 3.14 درصد بهتر شد.",
                        # Left to right from its first letter, with Persian words inside.
                        "keywords": ["HTML و CSS برای چاپ"],
                    }
                ],
            }
        ],
    }
    path = tmp_path / "resume.json"
    path.write_text(json.dumps(resume, ensure_ascii=False), encoding="utf-8")
    tex = tmp_path / "resume.tex"
    render_document(PdfOptions(path, tex, cover=False))
    _stdout, log = _compile(tmp_path, tex)
    assert "Missing character" not in log
    lines = _visual_digits(tex.with_suffix(".pdf"))
    # Reversed, these read 0142 0000 21 98+, 31-07-2020 – 15-02-2016 and 14.3.
    assert "+982100000142" in lines, lines
    # A right-to-left range: the start date stands at the right, each date whole.
    assert "۲۰۲۰۳۱۲۰۱۶۱۵" in lines, lines
    assert "314" in lines, lines


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_persian_digit_numbers_print_in_latex_as_in_the_preview(tmp_path: Path) -> None:
    source = tmp_path / "digits.md"
    source.write_text(
        "---\nlang: fa\ndir: rtl\n---\n\nنسخه ۱.۹.۹ و عدد ۳.۱۴ است.\n\n**عدد ۲٫۵ بود.**\n",
        encoding="utf-8",
    )
    preview = tmp_path / "digits.pdf"
    render_document(PdfOptions(source, preview, cover=False))
    latex = tmp_path / "latex"
    latex.mkdir()
    tex = latex / "digits.tex"
    render_document(PdfOptions(source, tex, cover=False))
    _stdout, log = _compile(latex, tex)
    assert "Missing character" not in log
    # XeLaTeX split each at its point (۱۴۳۹۹۱); Chromium keeps them whole, right to left.
    for lines in (_visual_digits(preview), _visual_digits(tex.with_suffix(".pdf"))):
        assert "۳۱۴۱۹۹" in lines and "۲۵" in lines, lines


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
def test_latex_breaks_a_long_printed_address_instead_of_running_off_the_page(
    tmp_path: Path,
) -> None:
    # A full address used as the visible link label must wrap inside the entry heading.
    entries = [
        {
            "title": "Mirrorline, a bidirectional proofing toolkit",
            "url": "https://example.org/projects/mirrorline/bidirectional-proofing-toolkit-for-print",
        },
        {
            "title": "Breaking lines both ways: measuring bidi-aware line breaking in print pipelines",
            "url": "https://example.org/jdep/2020/11/"
            "breaking-lines-both-ways-measuring-bidi-aware-line-breaking",
        },
    ]
    entries[1]["title"] = entries[1]["url"]
    resume = {
        "kind": "mardas-resume",
        "version": 1,
        "basics": {"name": "Ava Flow"},
        "sections": [{"id": "projects", "kind": "projects", "entries": entries}],
    }
    path = tmp_path / "resume.json"
    path.write_text(json.dumps(resume), encoding="utf-8")
    tex = tmp_path / "resume.tex"
    render_document(PdfOptions(path, tex, cover=False))
    _stdout, log = _compile(tmp_path, tex)
    assert "Overfull \\hbox" not in log
    printed = "".join(page.extract_text() for page in PdfReader(tex.with_suffix(".pdf")).pages)
    assert "measuring-bidi-aware" in re.sub(r"\s+", "", printed)


def _x_of(pdf_path: Path, word: str) -> float:
    pypdfium2 = pytest.importorskip("pypdfium2")

    with pypdfium2.PdfDocument(pdf_path) as pdf:
        page = pdf[0].get_textpage()
        index = page.get_text_range().index(word)
        return page.get_charbox(index)[0]


def test_english_prose_prints_what_follows_a_persian_phrase_after_it(tmp_path: Path) -> None:
    # Isolating the Latin words of English prose hid their direction from the paragraph, so
    # the phrase pulled "with", the formula and the footnote mark into its right-to-left run,
    # and they printed to its left.
    pypdfium2 = pytest.importorskip("pypdfium2")

    source = tmp_path / "mixed.md"
    source.write_text(
        "Body in English و متن فارسی with $x^2 + y$.[^n]\n\n[^n]: A note.\n", encoding="utf-8"
    )
    target = tmp_path / "mixed.pdf"
    render_document(PdfOptions(source, target, cover=False))
    with pypdfium2.PdfDocument(target) as pdf:
        page = pdf[0].get_textpage()
        chars = [
            (page.get_text_range(index, 1), page.get_charbox(index))
            for index in range(page.count_chars())
        ]
    text = "".join(char for char, _box in chars)
    english = chars[text.index("English")][1]
    after = chars[text.index("with")][1]
    persian = [box[0] for char, box in chars if "؀" <= char <= "ۿ"]
    marks = [box[0] for char, box in chars if char == "1" and abs(box[1] - after[1]) < 12]
    assert english[0] < min(persian) and max(persian) < after[0]
    assert marks and min(marks) > after[0]


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
@pytest.mark.parametrize("language", ["fa", "en"])
def test_sheet_latex_keeps_column_zero_at_the_left_edge_in_every_language(
    tmp_path: Path, language: str
) -> None:
    # The grid is physical, as in the HTML and Chromium PDF. Under a Persian main language the
    # bidi package mirrored the picture that places the cells, swapping every column.
    words = {"fa": "ستون", "en": "Column"}[language]
    sheet = {
        "type": "mardas-folio-sheet",
        "version": 1,
        "id": "columns",
        "title": {"fa": "ستون‌ها", "en": "Columns"}[language],
        "language": language,
        "layout": {"page_size": "A5", "rows": [1], "columns": [1, 1]},
        "pages": [
            {
                "id": "page",
                "cells": [
                    {"id": "zero", "markdown": f"{words} ZERO"},
                    {"id": "one", "column": 1, "markdown": f"{words} ONE"},
                ],
            }
        ],
    }
    path = tmp_path / "columns.sheet.json"
    path.write_text(json.dumps(sheet, ensure_ascii=False), encoding="utf-8")
    tex = tmp_path / "columns.tex"
    render_document(PdfOptions(path, tex, cover=False))
    _compile(tmp_path, tex)
    chromium = tmp_path / "columns.pdf"
    xelatex = tmp_path / "columns-xelatex.pdf"
    tex.with_suffix(".pdf").rename(xelatex)
    render_document(PdfOptions(path, chromium, cover=False))
    for output in (chromium, xelatex):
        assert _x_of(output, "ZERO") < 0.5 * 148 * 72 / 25.4 < _x_of(output, "ONE"), output.name


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Requires the XeLaTeX environment"
)
@pytest.mark.parametrize("fit", ["shrink", "none"])
def test_sheet_latex_shrinks_to_fit_or_flows_without_dropping_content(
    tmp_path: Path, fit: str
) -> None:
    path = tmp_path / "crowded.sheet.json"
    path.write_text(json.dumps(_crowded(fit)), encoding="utf-8")
    tex = tmp_path / "crowded.tex"
    render_document(PdfOptions(path, tex, cover=False))
    stdout, log = _compile(tmp_path, tex)
    reader = PdfReader(tex.with_suffix(".pdf"))
    text = "".join(page.extract_text() for page in reader.pages)
    assert "word0" in text and "word259" in text
    if fit == "shrink":
        assert len(reader.pages) == 1
        assert re.search(r"Sheet cell 1 shrunk to (7|8|9|10|11)\.\d+pt", log)
        assert "exceeds its grid" not in stdout
    else:
        # An opted-out cell never shrinks and never clips: the page falls back to reading order.
        assert len(reader.pages) > 1
        assert "exceeds its grid" in stdout


def test_generic_json_sheet_uses_native_sheet_publication_rules(tmp_path: Path) -> None:
    source = _mixed_sheet(tmp_path)
    generic = tmp_path / "generic.json"
    generic.write_bytes(bytes.fromhex("efbbbf") + source.read_bytes())
    # The file and text paths share the same source-type defaults.
    engine = EngineService()
    try:

        def preview(path):
            return engine.dispatch(
                "preview.document_page",
                {
                    "input_path": str(path),
                    "content": path.read_text(encoding="utf-8"),
                    "options": {"cover": True},
                    "discover_config": False,
                },
            )

        expected = preview(source)
        actual = preview(generic)
        assert actual["cover"] == expected["cover"]
        assert actual["footer"] == expected["footer"]
        assert not actual["cover"]
        assert not actual["footer"]["enabled"]
    finally:
        engine.close()


@pytest.mark.parametrize("inline", [True, False], ids=["unsaved-buffer", "saved-file"])
def test_generic_sheet_uses_its_own_geometry(tmp_path: Path, inline: bool) -> None:
    content = _mixed_sheet(tmp_path).read_text(encoding="utf-8")
    generic = tmp_path / "generic.json"
    generic.write_text('{"value": "unrelated"}' if inline else content, encoding="utf-8")
    destination = tmp_path / "sheet.html"
    request = {
        "input_path": str(generic),
        "discover_config": False,
        # These margins leave no room on A5. A Sheet gets its geometry from its own pages.
        "options": {"page_size": "A5", "margin_x": "90mm"},
    }
    engine = EngineService()
    try:
        if inline:
            result = engine.dispatch(
                "preview.publication", {**request, "format": "html", "content": content}
            )
            rendered = result["content_html"]
        else:
            engine.dispatch("render.document", {**request, "output_path": str(destination)})
            rendered = destination.read_text(encoding="utf-8")
        assert "data-sheet-cell" in rendered
    finally:
        engine.close()
