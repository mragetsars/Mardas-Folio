from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest
from bs4 import BeautifulSoup

from mardas_folio.application import EngineService, render_document
from mardas_folio.engine_errors import EngineError
from mardas_folio.render_contracts import PdfOptions, RenderCancelledError


def test_note_preserves_literal_unicode_and_markup(tmp_path: Path) -> None:
    source = tmp_path / "یادداشت.txt"
    raw = "\n  **literal** <b>HTML</b> \\LaTeX\nسلام جهان\n\n  100% _ #\n"
    source.write_text(raw, encoding="utf-8-sig")
    out = tmp_path / "note.html"
    render_document(PdfOptions(source, out))
    document = BeautifulSoup(out.read_text(encoding="utf-8"), "html.parser")
    assert document.select_one("pre").get_text() == raw
    assert document.select_one("pre b") is None
    assert document.find("script") is None
    assert document.find("meta", attrs={"http-equiv": "Content-Security-Policy"})
    tex = tmp_path / "note.tex"
    render_document(PdfOptions(source, tex))
    content = tex.read_text(encoding="utf-8")
    assert r"**literal** <b>HTML</b> \textbackslash{}LaTeX" in content
    assert r"\textpersian{سلام جهان}" in content
    assert source.read_bytes().startswith(b"\xef\xbb\xbf")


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
    assert r"\section*{Title}" in document
    assert r"\textbf{statement}" in document
    assert r"\(x^2\)" in document
    assert r"\begin{tabularx}" in document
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
            assert content.index("Second") < content.index("First")
            if suffix == "tex":
                assert r"\chapter*{Second}" in content
    finally:
        service.close()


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
