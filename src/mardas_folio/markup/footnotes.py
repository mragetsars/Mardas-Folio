"""Source footnotes, localized reference markers, and inline print blocks."""

from __future__ import annotations

import html
import re
import unicodedata
from dataclasses import dataclass

from bs4 import BeautifulSoup, Tag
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
from .math import _fence_transition, _replace_outside_inline_code

FOOTNOTE_DEF_RE = re.compile(r"^\[\^([^\]]+)\]:\s*(.*)$")
INLINE_FOOTNOTE_RE = re.compile(r"\[\^([^\]]+)\]")


def _dedent_footnote_line(line: str) -> str:
    if line.startswith("    "):
        return line[4:]
    if line.startswith("\t"):
        return line[1:]
    return line


def extract_footnotes(markdown: str) -> tuple[str, list[tuple[str, str]]]:
    """Extract Markdown footnotes, including indented multi-line bodies.

    The previous implementation only supported single-line definitions such as
    ``[^id]: text``. Standard Markdown footnotes often continue with four-space
    indented paragraphs, lists, or code. This parser keeps those continuation
    blocks together and removes them from the main document body before normal
    rendering.
    """
    lines = markdown.splitlines()
    parser = MarkdownIt("gfm-like", {"html": True, "linkify": False})
    literal_lines: set[int] = set()
    for token in parser.parse(markdown):
        if token.type in {"fence", "code_block", "html_block"} and token.map:
            literal_lines.update(range(token.map[0], token.map[1]))
    body_lines: list[str] = []
    footnotes: list[tuple[str, str]] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        match = None if index in literal_lines else FOOTNOTE_DEF_RE.match(line)
        if not match:
            body_lines.append(line)
            index += 1
            continue

        fid = match.group(1).strip()
        raw_lines = [match.group(2).strip()]
        index += 1
        while index < len(lines):
            current = lines[index]
            next_line = lines[index + 1] if index + 1 < len(lines) else ""
            if FOOTNOTE_DEF_RE.match(current):
                break
            if current.startswith(("    ", "\t")):
                raw_lines.append(_dedent_footnote_line(current))
                index += 1
                continue
            if not current.strip() and (
                next_line.startswith(("    ", "\t")) or not next_line.strip()
            ):
                raw_lines.append("")
                index += 1
                continue
            break
        footnote_text = "\n".join(raw_lines).strip()
        if footnote_text:
            footnotes.append((fid, footnote_text))
    return "\n".join(body_lines), footnotes


@dataclass(slots=True)
class FootnoteEntry:
    fid: str
    raw: str
    index: int
    anchor: str
    ref_count: int = 0


def _safe_footnote_anchor(value: str, used: set[str]) -> str:
    """Return a deterministic, HTML-safe anchor for a footnote identifier."""
    text = unicodedata.normalize("NFKC", str(value or "").strip())
    text = re.sub(r"\s+", "-", text)
    text = re.sub(r"[^\w\u0600-\u06FF:.\-]+", "-", text, flags=re.UNICODE).strip("-._:")
    base = text or "note"
    anchor = base
    suffix = 2
    while anchor in used:
        anchor = f"{base}-{suffix}"
        suffix += 1
    used.add(anchor)
    return anchor


def _normalize_footnotes(
    footnotes: list[tuple[str, str]] | list[FootnoteEntry],
) -> list[FootnoteEntry]:
    if not footnotes:
        return []
    first = footnotes[0]
    if isinstance(first, FootnoteEntry):
        return list(footnotes)  # type: ignore[arg-type]

    entries: list[FootnoteEntry] = []
    seen_ids: set[str] = set()
    used_anchors: set[str] = set()
    for fid, raw in footnotes:  # type: ignore[assignment]
        clean_id = str(fid or "").strip()
        if not clean_id or clean_id in seen_ids:
            continue
        seen_ids.add(clean_id)
        entries.append(
            FootnoteEntry(
                fid=clean_id,
                raw=str(raw or "").strip(),
                index=len(entries) + 1,
                anchor=_safe_footnote_anchor(clean_id, used_anchors),
            )
        )
    return entries


def replace_footnote_refs(
    markdown: str,
    *,
    footnotes: list[tuple[str, str]] | list[FootnoteEntry] | None = None,
    lang: str | None = None,
    text_hint: str = "",
) -> str:
    label = ui_label("footnote", lang=lang, text_hint=text_hint)
    entries = _normalize_footnotes(footnotes or [])
    entry_by_id = {entry.fid: entry for entry in entries}

    def repl(match: re.Match[str]) -> str:
        raw_id = match.group(1).strip()
        entry = entry_by_id.get(raw_id)
        if entry is None:
            # Keep unresolved references visible instead of generating a broken link.
            return html.escape(match.group(0))

        entry.ref_count += 1
        ref_suffix = "" if entry.ref_count == 1 else f"-{entry.ref_count}"
        ref_id = f"fnref-{entry.anchor}{ref_suffix}"
        note_id = f"fn-{entry.anchor}{ref_suffix}"
        display_index = localize_digits(entry.index, lang=lang, text_hint=text_hint)
        number_class = localized_number_class(entry.index, lang=lang, text_hint=text_hint)
        ref_classes = f"footnote-ref {number_class}"
        if language_family(lang, text_hint) == "fa":
            ref_classes += " footnote-ref--rtl"
        safe_label = html.escape(f"{label} {display_index}")
        return (
            f'<sup class="{html.escape(ref_classes)}" id="{html.escape(ref_id)}" '
            f'data-md2pdf-footnote-anchor="{html.escape(entry.anchor)}" '
            f'data-md2pdf-footnote-note-id="{html.escape(note_id)}" '
            f'data-md2pdf-footnote-ref-id="{html.escape(ref_id)}">'
            f'<a href="#{html.escape(note_id)}" aria-describedby="{html.escape(note_id)}" '
            f'aria-label="{safe_label}">{html.escape(display_index)}</a></sup>'
        )

    output: list[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0
    for line in markdown.splitlines(keepends=True):
        next_in_fence, next_fence_char, next_fence_len = _fence_transition(
            line, in_fence, fence_char, fence_len
        )
        fence_changed = (next_in_fence, next_fence_char, next_fence_len) != (
            in_fence,
            fence_char,
            fence_len,
        )
        if fence_changed:
            in_fence, fence_char, fence_len = next_in_fence, next_fence_char, next_fence_len
            output.append(line)
            continue
        if in_fence:
            output.append(line)
            continue
        output.append(_replace_outside_inline_code(line, INLINE_FOOTNOTE_RE, repl))
    return "".join(output)


def _render_footnote_item(
    entry: FootnoteEntry,
    md: MarkdownIt,
    *,
    note_id: str,
    ref_ids: list[str],
    lang: str | None = None,
    text_hint: str = "",
) -> str:
    rendered = md.render(entry.raw).strip()
    footnote_text = BeautifulSoup(rendered, "html.parser").get_text(" ", strip=True) or entry.raw
    body_profile = direction_profile(footnote_text)
    body_dir = _dir_for_profile(body_profile)
    body_classes = ["footnote-body", f"footnote-body--{body_profile}"]
    body_classes.extend(text_quality_classes(footnote_text))
    item_classes = ["footnote-item", f"footnote-item--{body_profile}"]
    if has_persian(footnote_text):
        item_classes.append("footnote-item--persian")
    if has_latin(footnote_text):
        item_classes.append("footnote-item--latin")
    note_number_profile = numeral_profile(footnote_text)
    if note_number_profile != "none":
        item_classes.append(f"footnote-item--{note_number_profile}-number")
    display_index = localize_digits(entry.index, lang=lang, text_hint=text_hint)
    number_class = localized_number_class(entry.index, lang=lang, text_hint=text_hint)
    backref_label = ui_label("footnote_backref", lang=lang, text_hint=text_hint)
    backrefs = []
    for ref_id in ref_ids:
        ref_label = html.escape(f"{backref_label} {display_index}")
        backrefs.append(
            f'<a class="footnote-backref" href="#{html.escape(ref_id)}" aria-label="{ref_label}">↩</a>'
        )
    return (
        f'<li class="{html.escape(" ".join(sorted(set(item_classes))))}" id="{html.escape(note_id)}">'
        f'<span class="footnote-marker {number_class}">{html.escape(display_index)}.</span>'
        f'<div class="{html.escape(" ".join(sorted(set(body_classes))))}" dir="{body_dir}" '
        f'data-md2pdf-direction-profile="{body_profile}" data-md2pdf-number-profile="{note_number_profile}">{rendered}</div> '
        f'<span class="footnote-backrefs">{"".join(backrefs)}</span></li>'
    )


def _footnote_container(tag: Tag) -> Tag:
    for parent in tag.parents:
        if not isinstance(parent, Tag):
            continue
        if parent.name in {"p", "li", "td", "th", "blockquote", "figure", "section", "div"}:
            if "footnotes" in (parent.get("class") or ()):
                continue
            return parent
    return tag


def append_footnotes(
    body_html: str,
    footnotes: list[tuple[str, str]] | list[FootnoteEntry],
    md: MarkdownIt,
    *,
    lang: str | None = None,
    text_hint: str = "",
) -> str:
    """Insert footnotes near their references instead of collecting endnotes.

    The native typesetter keeps each local block with its reference when page
    flow allows it. Repeated references on different pages each have readable
    note text and a link back to the corresponding marker.
    """
    entries = _normalize_footnotes(footnotes)
    if not entries:
        return body_html

    soup = BeautifulSoup(body_html, "html.parser")
    append_footnotes_soup(soup, footnotes, md, lang=lang, text_hint=text_hint)
    return str(soup)


def append_footnotes_soup(
    soup: BeautifulSoup,
    footnotes: list[tuple[str, str]] | list[FootnoteEntry],
    md: MarkdownIt,
    *,
    lang: str | None = None,
    text_hint: str = "",
) -> None:
    """``append_footnotes`` against a tree the caller already parsed."""

    entries = _normalize_footnotes(footnotes)
    if not entries:
        return

    entry_by_anchor = {entry.anchor: entry for entry in entries}
    label = ui_label("footnotes", lang=lang, text_hint=text_hint)
    footnote_family = language_family(lang, text_hint)
    footnote_dir = "rtl" if footnote_family == "fa" else "ltr"
    grouped: dict[int, tuple[Tag, list[tuple[FootnoteEntry, str, str]]]] = {}

    for ref in soup.find_all("sup", class_=lambda classes: "footnote-ref" in (classes or "")):
        if not isinstance(ref, Tag):
            continue
        anchor = str(ref.get("data-md2pdf-footnote-anchor") or "")
        note_id = str(ref.get("data-md2pdf-footnote-note-id") or "")
        ref_id = str(ref.get("data-md2pdf-footnote-ref-id") or ref.get("id") or "")
        entry = entry_by_anchor.get(anchor)
        if entry is None or not note_id or not ref_id:
            continue
        container = _footnote_container(ref)
        key = id(container)
        if key not in grouped:
            grouped[key] = (container, [])
        grouped[key][1].append((entry, note_id, ref_id))

    for container, items in list(grouped.values()):
        rendered_items = []
        seen_note_ids: set[str] = set()
        for entry, note_id, ref_id in items:
            if note_id in seen_note_ids:
                continue
            seen_note_ids.add(note_id)
            rendered_items.append(
                _render_footnote_item(
                    entry, md, note_id=note_id, ref_ids=[ref_id], lang=lang, text_hint=text_hint
                )
            )
        if not rendered_items:
            continue
        section_html = (
            f'<section class="footnotes footnotes--local footnotes--{footnote_dir}" dir="{footnote_dir}" '
            f'aria-label="{html.escape(label)}"><ol>{"".join(rendered_items)}</ol></section>'
        )
        section = BeautifulSoup(section_html, "html.parser").find("section")
        if section is None:
            continue
        if container.name in {"td", "th", "li"}:
            container.append(section)
        else:
            container.insert_after(section)
