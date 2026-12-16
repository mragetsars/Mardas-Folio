"""Source heading positions, stable anchors, and the localized table of contents."""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from typing import Sequence
from urllib.parse import quote

from bs4 import BeautifulSoup
from markdown_it import MarkdownIt

from .bidi import (
    _dir_for_profile,
    direction_profile,
    has_latin,
    has_persian,
    language_family,
    localize_digits,
    localized_number_class,
    numeral_profile,
    text_quality_classes,
    ui_label,
)
from .math import DISPLAY_MATH_FENCE_RE


@dataclass(slots=True)
class TocItem:
    level: int
    title: str
    heading_id: str
    number: str
    title_html: str = ""
    children: list["TocItem"] = field(default_factory=list)


def slugify(value: str, used: set[str]) -> str:
    value = re.sub(r"<.*?>", "", value)
    value = re.sub(r"\s+", "-", value.strip().lower())
    value = re.sub(r"[^\w\u0600-\u06FF\-]+", "", value, flags=re.UNICODE)
    value = value.strip("-") or "section"
    base = value
    index = 2
    while value in used:
        value = f"{base}-{index}"
        index += 1
    used.add(value)
    return value


def add_heading_ids(
    html_text: str,
    *,
    toc_depth: int = 6,
    source_lines: Sequence[int] | None = None,
) -> tuple[str, list[tuple[int, str, str, str]]]:
    soup = BeautifulSoup(html_text, "html.parser")
    toc = add_heading_ids_soup(soup, toc_depth=toc_depth, source_lines=source_lines)
    return str(soup), toc


def add_heading_ids_soup(
    soup: BeautifulSoup,
    *,
    toc_depth: int = 6,
    source_lines: Sequence[int] | None = None,
) -> list[tuple[int, str, str, str]]:
    """Assign unique heading IDs and permalinks in place; return the TOC entries."""
    headings = soup.find_all(re.compile(r"^h[1-6]$"))
    used = {
        str(element["id"])
        for element in soup.find_all(id=True)
        if element.name not in {"h1", "h2", "h3", "h4", "h5", "h6"} and str(element["id"])
    }
    reserved = {str(heading["id"]) for heading in headings if heading.get("id")}
    toc: list[tuple[int, str, str, str]] = []
    max_depth = max(1, min(int(toc_depth or 6), 6))
    line_iter = iter(source_lines or ())
    for heading in headings:
        level = int(heading.name[1])
        content = heading.decode_contents()
        requested_id = str(heading.get("id") or "")
        if requested_id and requested_id not in used:
            heading_id = requested_id
            used.add(heading_id)
        else:
            unavailable = used | reserved
            heading_id = slugify(requested_id or content, unavailable)
            used.add(heading_id)
        heading["id"] = heading_id
        source_line = next(line_iter, None)
        if source_line is not None:
            heading["data-source-line"] = str(max(1, int(source_line)))
        # The heading's own text, read before its permalink is appended; parsing
        # its serialized contents again yields the same text at a far higher cost.
        plain = heading.get_text(" ", strip=True)
        if level <= max_depth and plain:
            toc.append((level, plain, heading_id, content))
        anchor = soup.new_tag(
            "a",
            attrs={"href": f"#{quote(heading_id, safe='-._~')}", "class": "heading-anchor"},
        )
        anchor["aria-label"] = f"Permalink to {plain}"
        anchor.string = "#"
        heading.append(anchor)
    return toc


def _toc_tree(entries: Sequence[tuple[int, str, str] | tuple[int, str, str, str]]) -> list[TocItem]:
    """Build a proper nested TOC tree based on Markdown heading levels.

    The stack uses the original HTML heading level, so a skipped level such as
    h1 -> h3 is still treated as a child of the nearest previous parent. The
    displayed section number is based on the actual nesting depth in the tree,
    producing values such as 2, 2-1, 2-2 and 2-2-3.
    """
    roots: list[TocItem] = []
    stack: list[tuple[int, TocItem]] = []
    counters: list[int] = []

    for entry in entries:
        if len(entry) == 3:
            source_level, title, heading_id = entry
            title_html = html.escape(title)
        else:
            source_level, title, heading_id, title_html = entry
        while stack and stack[-1][0] >= source_level:
            stack.pop()
        depth = len(stack) + 1
        counters = counters[:depth]
        while len(counters) < depth:
            counters.append(0)
        counters[depth - 1] += 1
        number = "-".join(str(value) for value in counters)
        item = TocItem(source_level, title, heading_id, number, title_html)
        if stack:
            stack[-1][1].children.append(item)
        else:
            roots.append(item)
        stack.append((source_level, item))
    return roots


def _render_toc_items(
    items: list[TocItem],
    *,
    depth: int = 1,
    lang: str | None = None,
    text_hint: str = "",
) -> str:
    if not items:
        return ""
    nested_class = " toc-list--nested" if depth > 1 else ""
    parts = [f'<ol class="toc-list toc-depth-{depth}{nested_class}" data-depth="{depth}">']
    for item in items:
        display_number = localize_digits(item.number, lang=lang, text_hint=text_hint)
        number_class = localized_number_class(item.number, lang=lang, text_hint=text_hint)
        title_profile = direction_profile(item.title)
        title_dir = _dir_for_profile(title_profile)
        title_classes = ["toc-title", f"toc-title--{title_profile}"]
        title_classes.extend(text_quality_classes(item.title))
        item_classes = ["toc-item", f"toc-level-{item.level}", f"toc-item--{title_profile}"]
        if has_persian(item.title):
            item_classes.append("toc-item--persian")
        if has_latin(item.title):
            item_classes.append("toc-item--latin")
        title_number_profile = numeral_profile(item.title)
        if title_number_profile != "none":
            item_classes.append(f"toc-item--{title_number_profile}-number")
        if title_profile == "mixed":
            item_classes.append("toc-item--mixed-script")
        parts.append(
            f'<li class="{html.escape(" ".join(sorted(set(item_classes))))}" '
            f'data-level="{item.level}" '
            f'data-toc-depth="{depth}" '
            f'data-md2pdf-number="{html.escape(item.number)}" '
            f'data-md2pdf-number-display="{html.escape(display_number)}" '
            f'data-md2pdf-title-profile="{html.escape(title_profile)}" '
            f'data-md2pdf-title-number-profile="{html.escape(title_number_profile)}">'
            f'<a href="#{quote(item.heading_id, safe="-._~")}">'
            f'<span class="toc-number {number_class}">{html.escape(display_number)}</span>'
            f'<span class="{html.escape(" ".join(dict.fromkeys(title_classes)))}" dir="{html.escape(title_dir)}">'
            f"{item.title_html or html.escape(item.title)}</span>"
            f"</a>"
        )
        parts.append(
            _render_toc_items(item.children, depth=depth + 1, lang=lang, text_hint=text_hint)
        )
        parts.append("</li>")
    parts.append("</ol>")
    return "".join(parts)


def build_toc(
    toc: Sequence[tuple[int, str, str] | tuple[int, str, str, str]],
    enabled: bool,
    *,
    lang: str | None = None,
    text_hint: str = "",
) -> str:
    if not enabled or not toc:
        return ""
    tree = _toc_tree(toc)
    title = ui_label("toc_title", lang=lang, text_hint=text_hint)
    aria = ui_label("toc_aria", lang=lang, text_hint=text_hint)
    toc_family = language_family(lang, text_hint)
    toc_dir = "rtl" if toc_family == "fa" else "ltr"
    toc_classes = f"md2pdf-toc md2pdf-toc--{toc_dir} md2pdf-toc--profiled"
    title_profile = direction_profile(title)
    return (
        f'<nav class="{toc_classes}" dir="{toc_dir}" aria-label="{html.escape(aria)}" '
        f'data-md2pdf-direction-profile="{html.escape(toc_dir)}" '
        f'data-md2pdf-title-profile="{html.escape(title_profile)}" '
        f'data-md2pdf-number-locale="{language_family(lang, text_hint)}">'
        f"<h2>{html.escape(title)}</h2>"
        f"{_render_toc_items(tree, lang=lang, text_hint=text_hint)}"
        "</nav>"
    )


def _mask_display_math(markdown: str) -> str:
    """Hide display math from the Markdown block parser without changing line numbers."""
    parser = MarkdownIt("gfm-like", {"html": True, "linkify": False})
    literal_lines: set[int] = set()
    for token in parser.parse(markdown):
        if token.type in {"fence", "code_block", "html_block"} and token.map:
            literal_lines.update(range(token.map[0], token.map[1]))
    lines = markdown.splitlines(keepends=True)
    in_math = False
    for index, line in enumerate(lines):
        if index in literal_lines and not in_math:
            continue
        if DISPLAY_MATH_FENCE_RE.match(line):
            in_math = not in_math
        elif not in_math:
            continue
        lines[index] = "\n" if line.endswith("\n") else ""
    return "".join(lines)


def _heading_source_lines(markdown: str, *, line_offset: int = 0) -> tuple[int, ...]:
    """Return one-based source lines for Markdown headings in render order.

    The mapping is collected before preprocessing so editor navigation points to
    the user's original buffer. Raw HTML headings intentionally have no mapping,
    because they do not have a reliable Markdown token range.
    """

    parser = MarkdownIt(
        "gfm-like",
        {"html": True, "linkify": False, "typographer": True},
    )
    parser.enable(["table", "strikethrough"])
    lines: list[int] = []
    for token in parser.parse(_mask_display_math(markdown)):
        if token.type != "heading_open" or not token.map:
            continue
        lines.append(int(token.map[0]) + 1 + max(0, int(line_offset)))
    return tuple(lines)
