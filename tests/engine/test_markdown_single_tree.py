"""Every pass of a render shares one parsed tree, and the result is what reparsing would give."""

from __future__ import annotations

from pathlib import Path

import bs4
import pytest
from bs4 import BeautifulSoup

from mardas_folio.markdown import render_markdown, render_markdown_text


@pytest.fixture
def parse_counter(monkeypatch: pytest.MonkeyPatch) -> dict[str, int]:
    counter = {"parses": 0}
    original = bs4.BeautifulSoup.__init__

    def counting(self, *args, **kwargs):
        counter["parses"] += 1
        return original(self, *args, **kwargs)

    monkeypatch.setattr(bs4.BeautifulSoup, "__init__", counting)
    return counter


def _document(headings: int) -> str:
    sections = "\n\n".join(
        f"## Section {index}\n\nText with a [link](#section-{index}) and `code`.\n\n"
        f"| A | B |\n|---|---|\n| {index} | b |\n"
        for index in range(headings)
    )
    return f"---\nreferences: true\n---\n\n# Title\n\n{sections}\n"


def test_whole_document_parses_do_not_grow_with_its_length(
    tmp_path: Path, parse_counter: dict[str, int]
) -> None:
    source = tmp_path / "doc.md"
    counts = []
    for headings in (3, 60):
        parse_counter["parses"] = 0
        render_markdown_text(_document(headings), source_path=source, toc=True)
        counts.append(parse_counter["parses"])
    # A parse per heading (or per pass) used to make long documents slow.
    assert counts[0] == counts[1]


def test_rendered_body_is_already_what_a_fresh_parse_serializes(tmp_path: Path) -> None:
    markdown = (
        "---\nreferences: true\ncitations: true\n---\n\n"
        "# Heading <script>x</script>with removed markup\n\n"
        "> [!NOTE]\n> A callout with <custom>unwrapped</custom> markup.\n\n"
        "| A | B |\n|---|---|\n| 1 | 2 |\n\nTable: A captioned table {#tbl:one}\n\n"
        "See @tbl:one.\n\n```python\nprint('x')\n```\n"
    )
    body = render_markdown_text(markdown, source_path=tmp_path / "doc.md", toc=True).body_html
    assert str(BeautifulSoup(body, "html.parser")) == body


def test_heading_titles_read_text_joined_across_removed_markup() -> None:
    result = render_markdown("# Foo<script>x</script>bar\n", toc=True)
    # Removing the script leaves two text nodes; the title joins them as a
    # fresh parse of the sanitized heading would, without an inserted space.
    assert [entry[1] for entry in result.toc_entries] == ["Foobar"]
    assert [item["title"] for item in result.source_map] == ["Foobar"]
