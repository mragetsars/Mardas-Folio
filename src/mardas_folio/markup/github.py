"""GitHub-style task items and GitHub/Obsidian callouts in a rendered tree."""

from __future__ import annotations

import re

from bs4 import BeautifulSoup, Comment, NavigableString

from .bidi import _add_classes, ui_label

CALLOUT_KIND_ALIASES = {
    "NOTE": "note",
    "INFO": "info",
    "TODO": "info",
    "TIP": "tip",
    "HINT": "tip",
    "IMPORTANT": "important",
    "WARNING": "warning",
    "WARN": "warning",
    "CAUTION": "caution",
    "ATTENTION": "caution",
    "SUCCESS": "success",
    "CHECK": "success",
    "DONE": "success",
    "QUESTION": "question",
    "HELP": "question",
    "FAQ": "question",
    "FAILURE": "failure",
    "FAIL": "failure",
    "MISSING": "failure",
    "DANGER": "danger",
    "ERROR": "danger",
    "BUG": "bug",
    "EXAMPLE": "example",
    "QUOTE": "quote",
    "CITE": "quote",
    "ABSTRACT": "abstract",
    "SUMMARY": "abstract",
    "TLDR": "abstract",
}

CALLOUT_MARKER_RE = re.compile(
    r"^\[!(?P<kind>[A-Z][A-Z0-9_-]*)\](?P<fold>[+-])?\s*(?P<title>.*)$",
    re.I,
)


def _first_rendered_line(paragraph) -> tuple[str, list, tuple | None]:
    """Return a paragraph's first line, the nodes it consumes, and the split text node.

    Inline elements stay untouched unless they belong to the first line itself,
    so callout markers can be replaced without flattening the formatting that follows.
    """
    text: list[str] = []
    consumed: list = []
    for child in list(paragraph.contents):
        if isinstance(child, NavigableString) and not isinstance(child, Comment):
            before, newline, after = str(child).partition("\n")
            text.append(before)
            if newline:
                return "".join(text), consumed, (child, after)
            consumed.append(child)
        elif getattr(child, "name", None) == "br":
            consumed.append(child)
            return "".join(text), consumed, None
        else:
            text.append(child.get_text())
            consumed.append(child)
    return "".join(text), consumed, None


def normalize_github_callouts(soup: BeautifulSoup, *, lang: str | None = None) -> None:
    """Convert GitHub/Obsidian blockquote callouts before bidi isolation.

    The Persian mixed-script isolation pass wraps Latin tokens in inline spans.
    When that pass runs before callout normalization, markers such as
    ``[!NOTE]`` become ``[!<span>NOTE</span>]`` and no longer match the raw
    marker regex.  Normalizing callouts first keeps the marker structural and
    prevents raw ``[!NOTE]`` / ``[!IMPORTANT]`` text from leaking into PDFs.
    """
    text_hint = soup.get_text(" ", strip=True)
    callout_titles = {
        canonical: ui_label(f"callout_{canonical}", lang=lang, text_hint=text_hint)
        for canonical in sorted(set(CALLOUT_KIND_ALIASES.values()))
    }

    for blockquote in soup.find_all("blockquote"):
        first_p = blockquote.find("p")
        if not first_p:
            continue
        first_line, consumed, tail = _first_rendered_line(first_p)
        match = CALLOUT_MARKER_RE.match(first_line.strip())
        if not match:
            continue
        raw_kind = match.group("kind").upper().replace("-", "_")
        canonical = CALLOUT_KIND_ALIASES.get(raw_kind)
        if not canonical:
            continue
        custom_title = match.group("title").strip()
        classes = set(blockquote.get("class", []))
        classes.update({"callout", f"callout-{canonical}"})
        if match.group("fold"):
            classes.add("callout-foldable")
        blockquote["class"] = sorted(classes)
        title_tag = soup.new_tag("strong")
        title_tag["class"] = ["callout-title"]
        title_tag.string = custom_title or callout_titles.get(canonical, canonical.title())
        # Keep the paragraph's inline markup: only the marker line is replaced by the title.
        for node in consumed:
            node.extract()
        if tail is not None:
            node, remainder = tail
            if remainder.strip():
                node.replace_with(remainder.lstrip())
            else:
                node.extract()
        first_p.insert(0, title_tag)
        if first_p.contents[1:]:
            first_p.insert(1, "\n")


_TASK_MARKER_RE = re.compile(r"^\s*\[( |x|X)\]\s+")


def normalize_task_lists(soup: BeautifulSoup) -> None:
    """Turn GitHub-style ``[ ]`` and ``[x]`` list items into disabled checkboxes."""
    for li in soup.find_all("li"):
        first = next(
            (
                child
                for child in li.contents
                if not (isinstance(child, NavigableString) and not str(child).strip())
            ),
            None,
        )
        if not isinstance(first, NavigableString):
            continue
        match = _TASK_MARKER_RE.match(str(first))
        if not match:
            continue
        first.replace_with(str(first)[match.end() :])
        checkbox = soup.new_tag("input", type="checkbox")
        if match.group(1).lower() == "x":
            checkbox["checked"] = "checked"
        checkbox["disabled"] = "disabled"
        li.insert(0, checkbox)
        _add_classes(li, "task-list-item")
        if li.parent and li.parent.name in {"ul", "ol"}:
            _add_classes(li.parent, "task-list")
