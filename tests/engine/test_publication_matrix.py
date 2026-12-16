"""The five document types in every publication format.

HTML and PDF are always checked: HTML must be self-contained, script-pinned and semantic, and the
PDF comes from the bundled typesetter. Compiling the LaTeX needs XeLaTeX, so those rows run with
``MARDAS_RENDER_SMOKE=1`` like the other output smoke tests. Every row proves the document's own
words reach the file, not just that a file appears.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import EngineService, render_document
from mardas_folio.cli import main
from mardas_folio.render_contracts import PdfOptions

from .test_publication_formats import _mixed_sheet, _png

SMOKE = os.environ.get("MARDAS_RENDER_SMOKE") == "1"
needs_smoke = pytest.mark.skipif(not SMOKE, reason="Requires XeLaTeX")
_RESOURCE_TAGS = ("img", "script", "link", "source", "iframe", "object", "embed", "video", "audio")


def _note(tmp_path: Path) -> Path:
    path = tmp_path / "note.txt"
    path.write_text(
        "Meeting notes\nسلام دنیا\n**literal** <b>markup</b> \\LaTeX 100%\n", encoding="utf-8"
    )
    return path


def _sheet(tmp_path: Path) -> Path:
    return _mixed_sheet(tmp_path)


def _article(tmp_path: Path) -> Path:
    _png(tmp_path / "figure.png")
    path = tmp_path / "article.md"
    path.write_text(
        "# Matrix article\n\nBody in English و متن فارسی with $x^2$.[^n]\n\n"
        "![A figure](figure.png)\n\n## Data\n\n| Name | Value |\n|:--|--:|\n| alpha | 1 |\n\n"
        '```python\nprint("code")\n```\n\n[^n]: A footnote.\n',
        encoding="utf-8",
    )
    return path


def _resume(tmp_path: Path) -> Path:
    path = tmp_path / "resume.json"
    path.write_text(
        json.dumps(
            {
                "kind": "mardas-resume",
                "version": 1,
                "basics": {"name": "Ava Matrix", "label": "Engineer", "summary": "Ten years."},
                "sections": [
                    {
                        "id": "work",
                        "kind": "work",
                        "entries": [{"title": "Staff Engineer", "organization": "Acme"}],
                    },
                    {"id": "skills", "kind": "skills", "entries": [{"title": "Tools"}]},
                ],
            }
        ),
        encoding="utf-8",
    )
    return path


def _book(tmp_path: Path) -> Path:
    for name, title in (("one", "First chapter"), ("two", "Second chapter")):
        (tmp_path / f"{name}.md").write_text(f"# {title}\n\nBody of {name}.\n", encoding="utf-8")
    config = tmp_path / "mardas.toml"
    config.write_text(
        'schema_version = 1\n[project]\ntitle = "Matrix book"\n[output]\ncover = false\n'
        '[book]\nchapters = ["one.md", "two.md"]\n',
        encoding="utf-8",
    )
    return config


# Latin words that must survive in every format of that document type.
CASES: dict[str, tuple[Callable[[Path], Path], tuple[str, ...]]] = {
    "note": (_note, ("Meeting notes", "literal")),
    "sheet": (_sheet, ("Constants", "Summary on the next page.")),
    "article": (_article, ("Matrix article", "alpha")),
    "resume": (_resume, ("Ava Matrix", "Staff Engineer")),
    "book": (_book, ("First chapter", "Second chapter")),
}


def _publish(kind: str, tmp_path: Path, suffix: str) -> Path:
    source = CASES[kind][0](tmp_path)
    target = tmp_path / f"out-{kind}.{suffix}"
    if kind == "book":
        service = EngineService()
        try:
            service.dispatch(
                "render.book", {"config_path": str(source), "output_path": str(target)}
            )
        finally:
            service.close()
    else:
        render_document(PdfOptions(source, target, cover=False))
    return target


def _pdf_text(path: Path) -> str:
    return "\n".join(page.extract_text() for page in PdfReader(path).pages)


def _assert_cli_matches_sidecar(
    source: Path, target: Path, flags: list[str], options: dict[str, object]
) -> Path:
    def evidence(path: Path):
        if path.suffix == ".html":
            return path.read_bytes()
        if path.suffix == ".tex":
            source = path.read_text(encoding="utf-8")
            # Each publication stages a fresh generation of companion files.
            asset = re.compile(r"\b([a-z]+-[0-9a-f]{16})-[0-9a-f]{16}(\.[a-z]+)\b")
            companions = path.with_name(f"{path.stem}-assets")
            contents = {
                asset.sub(r"\1\2", name): hashlib.sha256((companions / name).read_bytes()).digest()
                for name in {match.group() for match in asset.finditer(source)}
            }
            return asset.sub(r"\1\2", source), contents
        return [
            (tuple(page.mediabox), page.extract_text(), page.get_contents().get_data())
            for page in PdfReader(path).pages
        ]

    assert main([str(source), "-o", str(target), "--progress", "off", *flags]) == 0
    cli_result = evidence(target)
    target.unlink()
    service = EngineService()
    try:
        service.dispatch(
            "render.document",
            {"input_path": str(source), "output_path": str(target), "options": options},
        )
    finally:
        service.close()
    assert evidence(target) == cli_result
    return target


@pytest.mark.parametrize("kind", ["note", "sheet", "article", "resume"])
@pytest.mark.parametrize("suffix", ["html", "tex", "pdf"])
def test_cli_and_sidecar_publish_equivalent_design(kind: str, suffix: str, tmp_path: Path) -> None:
    source = CASES[kind][0](tmp_path)
    (tmp_path / "mardas.toml").write_text(
        'schema_version = 1\n[appearance]\naccent_color = "#ab3322"\n'
        'body_font = "serif"\nbody_leading = 1.75\n[output]\ncover = true\n'
        "[security]\nallow_remote_assets = true\n",
        encoding="utf-8",
    )
    _assert_cli_matches_sidecar(
        source,
        tmp_path / f"result.{suffix}",
        ["--pal=emerald", "--no-cover", "--block-remote-assets", "--watermark-opacity", "0"],
        {
            "palette": "emerald",
            "cover": False,
            "allow_remote_assets": False,
            "watermark_opacity": 0,
        },
    )


@pytest.mark.parametrize(
    ("flags", "requested", "align", "leading"),
    [
        ([], {}, "center", "1.25"),
        (
            ["--paragraph-align", "end", "--body-leading", "1.5"],
            {"paragraph_align": "end", "body_leading": 1.5},
            "end",
            "1.5",
        ),
        (
            ["--paragraph-align", "justify", "--body-leading", "1.6"],
            {"paragraph_align": "justify", "body_leading": 1.6},
            "justify",
            "1.6",
        ),
    ],
    ids=["inherit-cell", "override-cell", "override-with-built-in-defaults"],
)
def test_cli_and_sidecar_agree_on_sheet_cell_typography(
    tmp_path: Path, flags: list[str], requested: dict[str, object], align: str, leading: str
) -> None:
    source = _mixed_sheet(tmp_path)
    data = json.loads(source.read_text(encoding="utf-8"))
    data["pages"][0]["cells"][0]["appearance"] = {"align": "center", "line_height": 1.25}
    source.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    target = _assert_cli_matches_sidecar(source, tmp_path / "result.html", flags, requested)
    cell = BeautifulSoup(target.read_text(encoding="utf-8"), "html.parser").select_one(
        ".folio-sheet-cell"
    )
    assert f"--sheet-align:{align}" in cell["style"]
    assert f"--sheet-line-height:{leading}" in cell["style"]


def _has_words(text: str, words: str) -> bool:
    """Extraction may split a kerned pair ("A va"); compare without layout whitespace."""
    return re.sub(r"\s+", "", words) in re.sub(r"\s+", "", text)


@pytest.mark.parametrize("kind", CASES)
def test_html_is_self_contained_pinned_and_semantic(kind: str, tmp_path: Path) -> None:
    target = _publish(kind, tmp_path, "html")
    soup = BeautifulSoup(target.read_text(encoding="utf-8"), "html.parser")
    assert soup.html and soup.html.get("lang") and soup.html.get("dir") in {"ltr", "rtl"}
    assert soup.title and soup.title.get_text(strip=True)
    policy = soup.find("meta", attrs={"http-equiv": "Content-Security-Policy"})
    assert policy is not None
    content = str(policy["content"])
    assert "default-src 'none'" in content and "connect-src" not in content
    # Nothing is fetched: every resource is inline, and each script is pinned by hash.
    for tag in soup.find_all(_RESOURCE_TAGS):
        for attribute in ("src", "href", "data", "poster", "srcset"):
            value = str(tag.get(attribute) or "")
            assert not value or value.startswith(("data:", "#")), (tag.name, value[:80])
    for script in soup.find_all("script"):
        digest = base64.b64encode(hashlib.sha256(script.get_text().encode()).digest()).decode()
        assert f"'sha256-{digest}'" in content
    assert not [a for tag in soup.find_all(True) for a in tag.attrs if a.lower().startswith("on")]
    body = soup.get_text(" ")
    for token in CASES[kind][1]:
        assert token in body


@pytest.mark.parametrize("kind", CASES)
def test_pdf_carries_the_document_words(kind: str, tmp_path: Path) -> None:
    target = _publish(kind, tmp_path, "pdf")
    reader = PdfReader(target)
    assert len(reader.pages) >= (2 if kind in {"sheet", "book"} else 1)
    text = _pdf_text(target)
    for token in CASES[kind][1]:
        assert _has_words(text, token), (token, text[:400])


@needs_smoke
@pytest.mark.parametrize("kind", CASES)
def test_latex_compiles_and_carries_the_document_words(kind: str, tmp_path: Path) -> None:
    compiler = shutil.which("xelatex")
    if not compiler:
        pytest.skip("XeLaTeX is unavailable")
    tex = _publish(kind, tmp_path, "tex")
    for _ in range(2):
        run = subprocess.run(
            [compiler, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", tex.name],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert run.returncode == 0, run.stdout[-2400:]
    log = tex.with_suffix(".log").read_text(encoding="utf-8", errors="replace")
    # A glyph the chosen fonts cannot draw would silently vanish from the page.
    assert not re.search(r"Missing character: There is no [^\n]*(?:in font)", log), log[-1500:]
    assert "Undefined control sequence" not in log
    assert "undefined" not in re.sub(
        r"\s+", " ", " ".join(re.findall(r"LaTeX Warning: [^\n]*", log))
    )
    text = _pdf_text(tex.with_suffix(".pdf"))
    for token in CASES[kind][1]:
        assert _has_words(text, token), (token, text[:400])
