from __future__ import annotations

import base64
import html
import mimetypes
import re
import unicodedata
import warnings
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Sequence
from urllib.parse import quote, unquote, urlparse

from .markup.bidi import (
    ARABIC_DIGIT_RE as ARABIC_DIGIT_RE,
)
from .markup.bidi import (
    ARABIC_RANGES as ARABIC_RANGES,
)
from .markup.bidi import (
    ASCII_DIGIT_RE as ASCII_DIGIT_RE,
)
from .markup.bidi import (
    ASCII_RTL_PUNCTUATION_RE as ASCII_RTL_PUNCTUATION_RE,
)
from .markup.bidi import (
    LATIN_RANGES as LATIN_RANGES,
)
from .markup.bidi import (
    LTR_ISOLATE_CONTEXT_TAGS as LTR_ISOLATE_CONTEXT_TAGS,
)
from .markup.bidi import (
    LTR_ISOLATE_RUN_RE as LTR_ISOLATE_RUN_RE,
)
from .markup.bidi import (
    LTR_ISOLATE_SKIP_CLASSES as LTR_ISOLATE_SKIP_CLASSES,
)
from .markup.bidi import (
    LTR_ISOLATE_SKIP_TAGS as LTR_ISOLATE_SKIP_TAGS,
)
from .markup.bidi import (
    PERSIAN_DIGIT_TRANSLATION as PERSIAN_DIGIT_TRANSLATION,
)
from .markup.bidi import (
    PERSIAN_PUNCTUATION_RE as PERSIAN_PUNCTUATION_RE,
)
from .markup.bidi import (
    RTL_ISOLATE_RUN_RE as RTL_ISOLATE_RUN_RE,
)
from .markup.bidi import (
    RTL_LANG_PREFIXES as RTL_LANG_PREFIXES,
)
from .markup.bidi import (
    _add_classes as _add_classes,
)
from .markup.bidi import (
    _dir_for_profile as _dir_for_profile,
)
from .markup.bidi import (
    _group_ltr_isolate_footnote_refs as _group_ltr_isolate_footnote_refs,
)
from .markup.bidi import (
    _inside_class as _inside_class,
)
from .markup.bidi import (
    _inside_tag as _inside_tag,
)
from .markup.bidi import (
    _mixed_script_context as _mixed_script_context,
)
from .markup.bidi import (
    _new_ltr_isolate_span as _new_ltr_isolate_span,
)
from .markup.bidi import (
    _next_meaningful_sibling as _next_meaningful_sibling,
)
from .markup.bidi import (
    _parent_chain as _parent_chain,
)
from .markup.bidi import (
    direction_profile as direction_profile,
)
from .markup.bidi import (
    dominant_direction as dominant_direction,
)
from .markup.bidi import (
    has_ascii_rtl_punctuation as has_ascii_rtl_punctuation,
)
from .markup.bidi import (
    has_latin as has_latin,
)
from .markup.bidi import (
    has_mixed_numerals as has_mixed_numerals,
)
from .markup.bidi import (
    has_persian as has_persian,
)
from .markup.bidi import (
    has_persian_punctuation as has_persian_punctuation,
)
from .markup.bidi import (
    is_rtl_language as is_rtl_language,
)
from .markup.bidi import (
    isolate_ltr_runs_in_mixed_persian_text as isolate_ltr_runs_in_mixed_persian_text,
)
from .markup.bidi import (
    isolate_rtl_phrase_lists_in_ltr_prose as isolate_rtl_phrase_lists_in_ltr_prose,
)
from .markup.bidi import (
    language_family as language_family,
)
from .markup.bidi import (
    localize_digits as localize_digits,
)
from .markup.bidi import (
    localized_number_class as localized_number_class,
)
from .markup.bidi import (
    mixed_text_direction as mixed_text_direction,
)
from .markup.bidi import (
    normalize_language as normalize_language,
)
from .markup.bidi import (
    numeral_profile as numeral_profile,
)
from .markup.bidi import (
    strong_direction_counts as strong_direction_counts,
)
from .markup.bidi import (
    text_quality_classes as text_quality_classes,
)
from .markup.bidi import (
    ui_label as ui_label,
)
from .markup.code_blocks import (
    CODE_FENCE_ATTR_CLASS_RE as CODE_FENCE_ATTR_CLASS_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_BRACE_RE as CODE_FENCE_BRACE_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_HIGHLIGHT_KEYS as CODE_FENCE_HIGHLIGHT_KEYS,
)
from .markup.code_blocks import (
    CODE_FENCE_KV_RE as CODE_FENCE_KV_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_LABEL_CANDIDATE_RE as CODE_FENCE_LABEL_CANDIDATE_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_LABEL_RE as CODE_FENCE_LABEL_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_LABEL_VALUE_RE as CODE_FENCE_LABEL_VALUE_RE,
)
from .markup.code_blocks import (
    CODE_FENCE_LANGUAGE_ALIASES as CODE_FENCE_LANGUAGE_ALIASES,
)
from .markup.code_blocks import (
    CODE_FENCE_LINE_NUMBER_CLASSES as CODE_FENCE_LINE_NUMBER_CLASSES,
)
from .markup.code_blocks import (
    CODE_FENCE_LINE_NUMBER_KEY_SET as CODE_FENCE_LINE_NUMBER_KEY_SET,
)
from .markup.code_blocks import (
    CODE_FENCE_LINE_NUMBER_KEYS as CODE_FENCE_LINE_NUMBER_KEYS,
)
from .markup.code_blocks import (
    CODE_FENCE_LINE_START_KEY_SET as CODE_FENCE_LINE_START_KEY_SET,
)
from .markup.code_blocks import (
    CODE_FENCE_LINE_START_KEYS as CODE_FENCE_LINE_START_KEYS,
)
from .markup.code_blocks import (
    CODE_FENCE_TITLE_KEYS as CODE_FENCE_TITLE_KEYS,
)
from .markup.code_blocks import (
    HIGHLIGHT_TRAILING_NEWLINE_RE as HIGHLIGHT_TRAILING_NEWLINE_RE,
)
from .markup.code_blocks import (
    CodeHtmlFormatter as CodeHtmlFormatter,
)
from .markup.code_blocks import (
    _first_language_class as _first_language_class,
)
from .markup.code_blocks import (
    _normalize_code_language as _normalize_code_language,
)
from .markup.code_blocks import (
    _normalize_highlight_line_breaks as _normalize_highlight_line_breaks,
)
from .markup.code_blocks import (
    _parse_code_fence_key_values as _parse_code_fence_key_values,
)
from .markup.code_blocks import (
    _parse_line_highlights as _parse_line_highlights,
)
from .markup.code_blocks import (
    _positive_int_attr as _positive_int_attr,
)
from .markup.code_blocks import (
    _truthy_attr_value as _truthy_attr_value,
)
from .markup.code_blocks import (
    guess_code_language as guess_code_language,
)
from .markup.code_blocks import (
    highlight_code as highlight_code,
)
from .markup.code_blocks import (
    normalize_raw_code_blocks as normalize_raw_code_blocks,
)
from .markup.code_blocks import (
    parse_code_fence_info as parse_code_fence_info,
)
from .markup.frontmatter import (
    FRONTMATTER_RE as FRONTMATTER_RE,
)
from .markup.frontmatter import (
    MAX_FRONTMATTER_DEPTH as MAX_FRONTMATTER_DEPTH,
)
from .markup.frontmatter import (
    MAX_FRONTMATTER_NODES as MAX_FRONTMATTER_NODES,
)
from .markup.frontmatter import (
    MAX_FRONTMATTER_SCALAR_CHARS as MAX_FRONTMATTER_SCALAR_CHARS,
)
from .markup.frontmatter import (
    MarkdownInputError as MarkdownInputError,
)
from .markup.frontmatter import (
    _validate_frontmatter_graph as _validate_frontmatter_graph,
)
from .markup.frontmatter import (
    extract_frontmatter as extract_frontmatter,
)
from .markup.math import (
    DISPLAY_MATH_FENCE_RE as DISPLAY_MATH_FENCE_RE,
)
from .markup.math import (
    FENCE_RE as FENCE_RE,
)
from .markup.math import (
    INLINE_MATH_RE as INLINE_MATH_RE,
)
from .markup.math import (
    PROTECTED_CODE_TOKEN_PREFIX as PROTECTED_CODE_TOKEN_PREFIX,
)
from .markup.math import (
    PROTECTED_CODE_TOKEN_SUFFIX as PROTECTED_CODE_TOKEN_SUFFIX,
)
from .markup.math import (
    _fence_transition as _fence_transition,
)
from .markup.math import (
    _protect_code_regions as _protect_code_regions,
)
from .markup.math import (
    _protected_code_token as _protected_code_token,
)
from .markup.math import (
    _replace_outside_inline_code as _replace_outside_inline_code,
)
from .markup.math import (
    _restore_code_regions as _restore_code_regions,
)
from .markup.math import (
    protect_and_transform_math as protect_and_transform_math,
)

if TYPE_CHECKING:
    from .citations import BibliographyLibrary
    from .sheet import Sheet


from bs4 import BeautifulSoup, Comment, NavigableString, Tag
from markdown_it import MarkdownIt

from .appearance import appearance_from_metadata, code_style_for_appearance, resolve_appearance
from .diagnostics import Diagnostic
from .mermaid import render_mermaid_to_svg

FOOTNOTE_DEF_RE = re.compile(r"^\[\^([^\]]+)\]:\s*(.*)$")
INLINE_FOOTNOTE_RE = re.compile(r"\[\^([^\]]+)\]")
HEADING_RE = re.compile(r"<h([1-6])([^>]*)>(.*?)</h\1>", re.DOTALL | re.IGNORECASE)
BLOCKED_RAW_HTML_TAGS = {
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "form",
    "meta",
    "link",
    "base",
}
SAFE_RAW_HTML_TAGS = {
    "a",
    "abbr",
    "b",
    "blockquote",
    "br",
    "caption",
    "cite",
    "code",
    "col",
    "colgroup",
    "dd",
    "del",
    "details",
    "div",
    "dl",
    "dt",
    "em",
    "figcaption",
    "figure",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "i",
    "img",
    "ins",
    "kbd",
    "li",
    "mark",
    "ol",
    "p",
    "pre",
    "s",
    "section",
    "small",
    "span",
    "strong",
    "sub",
    "summary",
    "sup",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "u",
    "ul",
}
GLOBAL_SAFE_ATTRS = {
    "class",
    "id",
    "dir",
    "lang",
    "title",
    "role",
    "aria-label",
    "aria-describedby",
    "aria-labelledby",
    "aria-hidden",
    "data-lang",
    "data-line-start",
    "data-lines",
    "data-source-line",
    "data-md2pdf-columns",
    "data-md2pdf-direction-profile",
    "data-md2pdf-number-profile",
    "data-md2pdf-rows",
    "data-md2pdf-label",
    "data-md2pdf-reference",
    "data-md2pdf-reference-kind",
    "data-md2pdf-reference-number",
    "data-md2pdf-reference-lang",
    "data-md2pdf-citation-mode",
    "data-md2pdf-citation-items",
    "data-md2pdf-citation-original",
    "data-md2pdf-citation-key",
    "data-md2pdf-bibliography-key",
}
TAG_SAFE_ATTRS = {
    "a": {"href", "name", "target", "rel"},
    "img": {"src", "alt", "width", "height"},
    "th": {"align", "colspan", "rowspan", "scope", "width"},
    "td": {"align", "colspan", "rowspan"},
    "ol": {"start", "type"},
    "ul": {"type"},
    "code": {"class"},
}
SAFE_URL_SCHEMES = {"", "http", "https", "mailto", "data"}
SAFE_DATA_IMAGE_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
    "image/avif",
}
MAX_EMBED_IMAGE_BYTES = 20 * 1024 * 1024
TRANSPARENT_IMAGE_DATA_URI = (
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
)


@dataclass(slots=True)
class MarkdownRenderResult:
    body_html: str
    metadata: dict[str, Any] = field(default_factory=dict)
    title: str = "Document"
    pygments_css: str = ""
    toc_html: str = ""
    toc_entries: list[tuple[int, str, str, str]] = field(default_factory=list)
    reference_lists_html: str = ""
    reference_objects: tuple[dict[str, object], ...] = ()
    bibliography_html: str = ""
    bibliography_sources: tuple[Path, ...] = ()
    citation_entries: tuple[dict[str, object], ...] = ()
    cited_keys: tuple[str, ...] = ()
    diagnostics: tuple[Diagnostic, ...] = ()
    source_map: tuple[dict[str, object], ...] = ()
    source_assets: tuple[Path, ...] = ()
    publication_css: str = ""
    sheet: Sheet | None = None
    # Document-owned layout profile, "<kind>:<name>" such as "resume:modern"; the HTML class
    # names carry it for CSS and the LaTeX assembly reads it for its preamble.
    layout: str = ""
    # Document-owned print policy. ``fit_single_page`` asks the PDF renderer to scale the
    # content down (never below a readable size) until it fits on one page; ``page_numbers`` is
    # "" to follow the export options, otherwise "auto" (only when the output has several pages),
    # "always" or "never".
    fit_single_page: bool = False
    page_numbers: str = ""

    @property
    def fixed_sheet_pages(self) -> int:
        return len(self.sheet.pages) if self.sheet is not None else 0


@dataclass(slots=True)
class TocItem:
    level: int
    title: str
    heading_id: str
    number: str
    title_html: str = ""
    children: list["TocItem"] = field(default_factory=list)


# Private-use parser sentinels; these are not credentials.


def guess_title(markdown: str, metadata: dict[str, Any]) -> str:
    meta_title = metadata.get("title")
    if meta_title:
        return str(meta_title)
    parser = MarkdownIt("gfm-like", {"html": True, "linkify": False, "typographer": True})
    tokens = parser.parse(_mask_display_math(markdown))
    for index, token in enumerate(tokens):
        if token.type == "heading_open" and token.tag == "h1" and index + 1 < len(tokens):
            inline = tokens[index + 1]
            rendered = parser.renderer.renderInline(inline.children or [], parser.options, {})
            title = BeautifulSoup(rendered, "html.parser").get_text(" ", strip=True)
            if title:
                return title
    return "Document"


PERSIAN_CAPTION_PREFIX_RE = re.compile(r"^(?:شکل|تصویر|جدول|کد|نمودار)\b")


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


CODE_FENCE_TITLE_RE = re.compile(
    r"(?:^|\s)(?:title|filename|file)=(?P<quote>[\"\'])(?P<value>.*?)(?P=quote)"
)


def mermaid_placeholder(
    code: str,
    caption: str | None = None,
    reference_label: str | None = None,
) -> str:
    """Keep Mermaid source safe until post-processing renders it as SVG."""
    escaped = html.escape(code.rstrip("\n"))
    caption_text = html.escape((caption or "MERMAID").strip() or "MERMAID")
    label_attr = f' data-md2pdf-label="{html.escape(reference_label)}"' if reference_label else ""
    return (
        f'<figure class="mermaid-diagram mermaid-diagram--pending" dir="ltr"{label_attr}>'
        '<figcaption class="md2pdf-caption md2pdf-caption--diagram" dir="auto">'
        f"{caption_text}"
        "</figcaption>"
        '<pre><code class="language-mermaid">'
        f"{escaped}"
        "</code></pre>"
        "</figure>"
    )


def is_mermaid_language(value: str | None) -> bool:
    parts = (value or "").strip().split(maxsplit=1)
    language = parts[0].lower() if parts else ""
    return language in {"mermaid", "mmd"}


def _svg_viewbox_size(svg_tag) -> tuple[float, float] | None:
    """Return SVG viewBox dimensions when they are available."""
    viewbox = svg_tag.get("viewBox") or svg_tag.get("viewbox") or ""
    parts = str(viewbox).replace(",", " ").split()
    if len(parts) != 4:
        return None
    try:
        width = float(parts[2])
        height = float(parts[3])
    except ValueError:
        return None
    if width <= 0 or height <= 0:
        return None
    return width, height


def _classify_mermaid_svg(svg_tag) -> list[str]:
    """Classify generated Mermaid diagrams for print-friendly scaling."""
    size = _svg_viewbox_size(svg_tag)
    if size is None:
        return []
    width, height = size
    aspect = width / height
    classes: list[str] = []
    if aspect < 0.72 or height >= 900:
        classes.append("mermaid-diagram--tall")
    if aspect > 2.4 or width >= 1200:
        classes.append("mermaid-diagram--wide")
    return classes


def render_mermaid_placeholders(soup: BeautifulSoup) -> None:
    """Replace Mermaid placeholder code blocks with generated SVG diagrams."""
    for figure in soup.find_all("figure", class_=lambda c: c and "mermaid-diagram" in c):
        code_tag = figure.find("code", class_=lambda c: c and "language-mermaid" in c)
        if code_tag is None:
            continue
        source = code_tag.get_text()
        svg = render_mermaid_to_svg(source)
        if not svg:
            _add_classes(figure, "mermaid-diagram--fallback")
            continue
        # Parse the generated SVG with the built-in HTML parser instead of
        # BeautifulSoup's ``xml`` feature. The ``xml`` feature requires lxml,
        # but lxml is intentionally not a runtime dependency for Mardas Folio.
        # ``html.parser`` is enough here because the SVG is generated by our
        # own offline Mermaid renderer, and keeping this dependency-free path
        # prevents fresh editable installs from crashing on Mermaid blocks.
        fragment = BeautifulSoup(svg, "html.parser")
        svg_tag = fragment.find("svg")
        if svg_tag is None:
            continue
        for layout_class in _classify_mermaid_svg(svg_tag):
            existing = set(figure.get("class", []))
            existing.add(layout_class)
            figure["class"] = sorted(existing)
        svg_tag["preserveAspectRatio"] = "xMidYMid meet"
        pre = figure.find("pre")
        if pre is not None:
            pre.replace_with(svg_tag)
        else:
            figure.append(svg_tag)
        classes = set(figure.get("class", []))
        classes.discard("mermaid-diagram--pending")
        classes.add("mermaid-diagram--rendered")
        figure["class"] = sorted(classes)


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
            if "footnotes" in parent.get("class", []):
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

    Markdown libraries commonly render footnotes as a single end-of-document
    section. That is acceptable for web pages, but it is not the expected print
    behavior for a PDF guide. Chromium does not implement CSS ``float: footnote``,
    so Mardas Folio renders each footnote as a local print block immediately
    after the block that contains the reference. The block is kept with the
    reference when page flow allows it, which avoids the older endnote-only
    behavior and keeps repeated references on different pages readable.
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

    for ref in soup.find_all("sup", class_=lambda c: c and "footnote-ref" in c):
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
        anchor = soup.new_tag("a", href=f"#{quote(heading_id, safe='-._~')}")
        anchor["class"] = ["heading-anchor"]
        anchor["aria-label"] = f"Permalink to {plain}"
        anchor.string = "#"
        heading.append(anchor)
    return toc


def _toc_tree(entries: list[tuple[int, str, str, str]]) -> list[TocItem]:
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
    toc: list[tuple[int, str, str, str]],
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


def _is_path_inside(path: Path, root: Path) -> bool:
    """Return whether a possibly symlinked path stays under the document root."""
    try:
        path.resolve(strict=False).relative_to(root.resolve(strict=False))
    except ValueError:
        return False
    return True


def _local_image_candidates(
    src: str,
    base_dir: Path,
    *,
    document_root: Path | None = None,
) -> list[Path]:
    """Return safe local filesystem candidates for an image src.

    Markdown image paths are treated as document-local assets. Remote URLs and
    existing data URIs are intentionally left untouched, while absolute paths,
    ``file:`` URLs, and parent-directory escapes are ignored so a Markdown file
    cannot silently embed arbitrary files from the host machine.
    """
    parsed = urlparse(src.strip())
    if parsed.scheme in {"http", "https", "data", "mailto"}:
        return []
    if parsed.scheme:
        return []

    clean_src = unquote(src.split("#", 1)[0].split("?", 1)[0]).strip()
    if not clean_src:
        return []

    raw_path = Path(clean_src)
    if raw_path.is_absolute():
        return []

    base_dir = base_dir.resolve(strict=False)
    allowed_root = (document_root or base_dir).resolve(strict=False)
    if not _is_path_inside(base_dir, allowed_root):
        return []
    candidates = [base_dir / raw_path]

    # A common authoring mistake is to keep the Markdown reference as
    # images/foo.png while exporting or copying foo.png beside the Markdown file.
    # Falling back to the basename keeps the converter forgiving while still
    # limiting all lookups to the Markdown document directory.
    if len(raw_path.parts) > 1:
        candidates.append(base_dir / raw_path.name)

    unique: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        if not _is_path_inside(candidate, allowed_root):
            continue
        key = str(candidate.resolve(strict=False))
        if key not in seen:
            unique.append(candidate)
            seen.add(key)
    return unique


def _image_file_to_data_uri(path: Path) -> str | None:
    try:
        if not path.is_file():
            return None
        mime_type = mimetypes.guess_type(str(path))[0] or "image/png"
        if not mime_type.startswith("image/"):
            return None
        if path.stat().st_size > MAX_EMBED_IMAGE_BYTES:
            data = None
        else:
            with path.open("rb") as handle:
                data = handle.read(MAX_EMBED_IMAGE_BYTES + 1)
    except OSError as exc:
        warnings.warn(
            f"Skipping image that could not be read: {path}: {exc}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    if data is None or len(data) > MAX_EMBED_IMAGE_BYTES:
        warnings.warn(
            f"Skipping image larger than {MAX_EMBED_IMAGE_BYTES} bytes: {path}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    encoded = base64.b64encode(data).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def _has_url_control_chars(value: str) -> bool:
    return any(ord(ch) < 32 or ord(ch) == 127 for ch in value)


def _is_safe_data_image_url(value: str) -> bool:
    if not value.lower().startswith("data:") or "," not in value:
        return False
    header = value[5:].split(",", 1)[0].strip().lower()
    media_type = header.split(";", 1)[0].strip()
    return media_type in SAFE_DATA_IMAGE_MIME_TYPES


def _is_safe_url(value: str) -> bool:
    raw_value = str(value or "").strip()
    if _has_url_control_chars(raw_value):
        return False
    parsed = urlparse(raw_value)
    scheme = parsed.scheme.lower()
    if scheme not in SAFE_URL_SCHEMES:
        return False
    if scheme == "data":
        return _is_safe_data_image_url(raw_value)
    return True


def sanitize_html(body_html: str) -> str:
    """Keep a safe, document-oriented subset of raw HTML.

    Markdown authors can still use useful HTML such as ``<img>`` and explicit
    page-break ``<div>`` markers. Active content and event handlers are removed
    before the HTML is handed to Chromium.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    sanitize_soup(soup)
    return str(soup)


def sanitize_soup(soup: BeautifulSoup) -> None:
    """``sanitize_html`` against a tree the caller already parsed.

    Each HTML pass used to parse the whole document and serialise it again for
    the next one. On a 52,000-word document that round trip is most of the cost
    of a preview, so the passes that run back to back share one tree.
    """

    for tag in list(soup.find_all(True)):
        # The walk is over a list taken before anything is removed, and a
        # blocked tag is destroyed together with everything inside it. A
        # `<form>` holding an `<input>` therefore reaches this loop twice: once
        # to be decomposed, and once as a child that no longer belongs to any
        # tree, where unwrapping it raised and took the whole render down.
        if tag.decomposed or tag.parent is None:
            continue
        name = (tag.name or "").lower()
        if name in BLOCKED_RAW_HTML_TAGS:
            tag.decompose()
            continue
        if name not in SAFE_RAW_HTML_TAGS:
            tag.unwrap()
            continue

        allowed = GLOBAL_SAFE_ATTRS | TAG_SAFE_ATTRS.get(name, set())
        for attr in list(tag.attrs):
            lower_attr = attr.lower()
            if lower_attr.startswith("on") or lower_attr == "style" or lower_attr not in allowed:
                del tag.attrs[attr]
                continue
            value = tag.attrs.get(attr)
            if lower_attr in {"href", "src"}:
                values = value if isinstance(value, list) else [str(value)]
                if not values or any(not _is_safe_url(str(item)) for item in values):
                    del tag.attrs[attr]
            elif lower_attr in {"target", "rel"}:
                if name != "a":
                    del tag.attrs[attr]
            elif lower_attr == "width" and name == "th":
                if not re.fullmatch(r"(?:[1-9][0-9]?|100)%", str(value)):
                    del tag.attrs[attr]
            elif lower_attr == "align":
                alignment = str(value or "").strip().lower()
                if alignment in {"left", "center", "right"}:
                    tag.attrs[attr] = alignment
                else:
                    del tag.attrs[attr]
        if name == "a" and tag.get("target") == "_blank":
            rel = set(str(tag.get("rel") or "").split())
            rel.update({"noopener", "noreferrer"})
            tag["rel"] = " ".join(sorted(rel))


def block_local_file_links(body_html: str) -> str:
    """Remove local filesystem-style links while preserving anchors and web URLs.

    Chromium resolves relative links against the page URL. Historically the
    renderer supplied an absolute ``file://`` base URL, which leaked the build
    machine path into PDF annotations. Local links are now kept visible but made
    inert; fragment links, web links, and mail links remain functional.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    block_local_file_links_soup(soup)
    return str(soup)


def block_local_file_links_soup(soup: BeautifulSoup) -> None:
    """``block_local_file_links`` against a tree the caller already parsed."""

    for link in soup.find_all("a", href=True):
        href = str(link.get("href") or "").strip()
        if not href or href.startswith("#"):
            continue
        parsed = urlparse(href)
        if parsed.scheme.lower() in {"http", "https", "mailto"}:
            continue
        if parsed.scheme:
            continue
        del link["href"]
        classes = set(link.get("class", []))
        classes.add("md2pdf-local-link-blocked")
        link["class"] = sorted(classes)
        link["title"] = "Local file link omitted from portable PDF output"
        link["data-md2pdf-source"] = href


def _is_local_image_reference(src: str) -> bool:
    """Return whether an image source would ask Chromium to read local files."""
    parsed = urlparse(src.strip())
    if parsed.scheme.lower() in {"http", "https", "data", "mailto"}:
        return False
    return True


def _is_remote_image_reference(src: str) -> bool:
    return urlparse(src.strip()).scheme.lower() in {"http", "https"}


def _short_blocked_image_source(src: str, *, limit: int = 120) -> str:
    text = re.sub(r"\s+", " ", str(src or "").strip())
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _block_image_reference(soup: BeautifulSoup, img: Tag, src: str, *, reason: str) -> None:
    """Prevent Chromium from resolving an image source outside the asset boundary."""
    label = "Remote image blocked" if reason == "remote" else "Image blocked or missing"
    detail = _short_blocked_image_source(src)

    placeholder = soup.new_tag("span")
    placeholder["class"] = ["md2pdf-image-placeholder", "md2pdf-image--blocked"]
    placeholder["role"] = "note"
    placeholder["data-md2pdf-blocked-src"] = src
    placeholder["data-md2pdf-blocked-reason"] = reason

    title = soup.new_tag("strong")
    title.string = label
    placeholder.append(title)
    if detail:
        body = soup.new_tag("span")
        body.string = detail
        placeholder.append(body)

    img.replace_with(placeholder)


def block_remote_images(body_html: str) -> str:
    """Replace remote image sources with visible placeholders.

    ``render_markdown_file`` resolves local files later because it knows the
    Markdown file location.  ``render_markdown`` has no filesystem boundary, but
    it still exposes the same privacy boundary for network images by default.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    block_remote_images_soup(soup)
    return str(soup)


def block_remote_images_soup(soup: BeautifulSoup) -> None:
    """``block_remote_images`` against a tree the caller already parsed."""

    for img in soup.find_all("img"):
        src = str(img.get("src") or "").strip()
        if src and _is_remote_image_reference(src):
            _block_image_reference(soup, img, src, reason="remote")


def embed_local_images(
    body_html: str,
    base_dir: str | Path,
    *,
    document_root: str | Path | None = None,
    allow_remote_images: bool = False,
    max_embedded_image_chars: int | None = None,
) -> str:
    """Inline document-local images and block unsafe unresolved image reads.

    Chromium can render relative image paths when every asset is present beside
    the Markdown file. In practice, reports are often copied without their
    ``images/`` directory, or generated from a temporary working directory. This
    pass resolves local ``<img src=...>`` values against the Markdown location and
    embeds the image bytes directly into the HTML, so the PDF no longer depends
    on external files during the print step.

    If a local image source cannot be embedded safely, it is replaced with a
    transparent placeholder. This keeps the renderer from falling back to the
    document ``<base>`` URL and reading parent-directory or absolute paths during
    Chromium's print step. Remote URLs are blocked by default for privacy and can
    be allowed explicitly by trusted callers. Existing data URIs are left unchanged.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    embed_local_images_soup(
        soup,
        base_dir,
        document_root=document_root,
        allow_remote_images=allow_remote_images,
        max_embedded_image_chars=max_embedded_image_chars,
    )
    return str(soup)


def embed_local_images_soup(
    soup: BeautifulSoup,
    base_dir: str | Path,
    *,
    document_root: str | Path | None = None,
    allow_remote_images: bool = False,
    max_embedded_image_chars: int | None = None,
) -> None:
    """In-place form of :func:`embed_local_images` for a tree the caller serializes."""
    root = Path(base_dir)
    image_cache: dict[Path, str | None] = {}
    remaining = max_embedded_image_chars
    for img in soup.find_all("img"):
        src = str(img.get("src") or "").strip()
        if not src:
            continue
        embedded = False
        for candidate in _local_image_candidates(
            src,
            root,
            document_root=Path(document_root) if document_root is not None else None,
        ):
            if candidate not in image_cache:
                image_cache[candidate] = _image_file_to_data_uri(candidate)
            data_uri = image_cache[candidate]
            if not data_uri:
                continue
            if remaining is not None:
                remaining -= len(data_uri)
                if remaining < 0:
                    raise MarkdownInputError("Embedded images exceed the publication size limit.")
            img["src"] = data_uri
            img["data-md2pdf-source"] = src
            _add_classes(img, "md2pdf-image")
            embedded = True
            break
        if not embedded and _is_local_image_reference(src):
            _block_image_reference(soup, img, src, reason="local")
        elif not allow_remote_images and _is_remote_image_reference(src):
            _block_image_reference(soup, img, src, reason="remote")


AUTOLINK_RE = re.compile(
    r"(?P<url>https?://[^\s<]+|www\.[^\s<]+)|(?P<email>[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})"
)
AUTOLINK_SKIP_PARENTS = {"a", "code", "pre", "script", "style", "kbd"}


def apply_literal_autolinks(soup: BeautifulSoup) -> None:
    """Link bare URLs, www-prefixed domains, and email addresses outside code."""
    for node in list(soup.find_all(string=True)):
        text = str(node)
        if not text or not AUTOLINK_RE.search(text):
            continue
        if any(
            parent.name in AUTOLINK_SKIP_PARENTS
            for parent in node.parents
            if isinstance(parent, Tag)
        ):
            continue
        fragment = soup.new_tag("span")
        pos = 0
        for match in AUTOLINK_RE.finditer(text):
            if match.start() > pos:
                fragment.append(NavigableString(text[pos : match.start()]))
            label = match.group(0).rstrip(".,);:!?")
            trailing = match.group(0)[len(label) :]
            href = label
            if match.group("email"):
                href = f"mailto:{label}"
            elif label.startswith("www."):
                href = f"https://{label}"
            link = soup.new_tag("a", href=href)
            link.string = label
            fragment.append(link)
            if trailing:
                fragment.append(NavigableString(trailing))
            pos = match.end()
        if pos < len(text):
            fragment.append(NavigableString(text[pos:]))
        node.replace_with(fragment)
        fragment.unwrap()


CAPTION_PREFIX_RE = re.compile(
    r"^(?:"
    r"fig(?:ure)?\.?(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"image(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"table(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"listing(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"code(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"diagram(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"شکل(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"تصویر(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"جدول(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"کد(?:\s+[0-9۰-۹٠-٩]+)?|"
    r"نمودار(?:\s+[0-9۰-۹٠-٩]+)?"
    r")\b",
    re.I,
)
TABLE_CAPTION_RE = re.compile(
    r"^(?:table(?:\s+[0-9۰-۹٠-٩]+)?|جدول(?:\s+[0-9۰-۹٠-٩]+)?)[\s:：.\-–—]+", re.I
)


def _caption_paragraph_html(paragraph: Tag, *, expected: str | None = None) -> str:
    """Return paragraph HTML when it is an unambiguous print caption."""
    text = paragraph.get_text(" ", strip=True)
    if not text:
        return ""
    if expected == "table" and not TABLE_CAPTION_RE.match(text):
        return ""
    if expected is None and not CAPTION_PREFIX_RE.match(text):
        return ""
    return "".join(str(child) for child in paragraph.contents).strip()


def _append_caption_from_html(
    soup: BeautifulSoup, parent: Tag, caption_html: str, *, kind: str
) -> Tag:
    caption = soup.new_tag("figcaption" if parent.name == "figure" else "caption")
    caption["class"] = ["md2pdf-caption", f"md2pdf-caption--{kind}"]
    caption["dir"] = "auto"
    caption.append(BeautifulSoup(caption_html, "html.parser"))
    parent.append(caption)
    return caption


def _caption_profile_classes(caption: Tag) -> list[str]:
    text = caption.get_text(" ", strip=True)
    if not text:
        return []
    classes = text_quality_classes(text)
    profile = direction_profile(text)
    if profile == "rtl":
        classes.append("md2pdf-caption--rtl")
    elif profile == "ltr":
        classes.append("md2pdf-caption--ltr")
    elif profile == "mixed":
        classes.append("md2pdf-caption--mixed")
    if PERSIAN_CAPTION_PREFIX_RE.match(text) or has_persian(text):
        classes.append("md2pdf-caption--persian")
    number_profile = numeral_profile(text)
    if number_profile != "none":
        classes.append("md2pdf-caption--numbered")
        classes.append(f"md2pdf-caption--{number_profile}-number")
    classes.append("md2pdf-caption--profiled")
    return sorted(set(classes))


def _apply_caption_profile(caption: Tag) -> None:
    """Apply explicit direction and audit metadata to a semantic caption."""
    text = caption.get_text(" ", strip=True)
    caption_classes = set(caption.get("class", []))
    caption_classes.difference_update(
        {
            "md2pdf-caption--rtl",
            "md2pdf-caption--ltr",
            "md2pdf-caption--mixed",
            "md2pdf-caption--persian",
            "md2pdf-caption--numbered",
            "md2pdf-caption--persian-number",
            "md2pdf-caption--latin-number",
            "md2pdf-caption--mixed-number",
            "md2pdf-caption--profiled",
            "md2pdf-rtl-text",
            "md2pdf-ltr-text",
            "mixed-script",
            "persian-numeral",
            "latin-numeral",
            "mixed-numeral",
        }
    )
    caption_classes.update(_caption_profile_classes(caption))
    caption["class"] = sorted(caption_classes)
    profile = direction_profile(text)
    caption["dir"] = _dir_for_profile(profile)
    caption["data-md2pdf-direction-profile"] = profile
    caption["data-md2pdf-number-profile"] = numeral_profile(text)


def normalize_semantic_captions(soup: BeautifulSoup) -> None:
    """Apply consistent caption classes to figures, diagrams, code, and tables."""
    for figure in soup.find_all("figure"):
        classes = set(figure.get("class", []))
        kind = "figure"
        if "code-block" in classes:
            kind = "code"
        elif "mermaid-diagram" in classes:
            kind = "diagram"
        for caption in figure.find_all("figcaption", recursive=False):
            _add_classes(caption, "md2pdf-caption", f"md2pdf-caption--{kind}")
            _apply_caption_profile(caption)
    for table in soup.find_all("table"):
        for caption in table.find_all("caption", recursive=False):
            _add_classes(caption, "md2pdf-caption", "md2pdf-caption--table")
            _apply_caption_profile(caption)


def enhance_accessibility_semantics(soup: BeautifulSoup) -> None:
    """Add deterministic HTML associations used by browsers and source audits.

    Chromium does not currently emit a verified tagged PDF for this project, so
    these attributes are HTML-level improvements rather than a PDF/UA claim.
    """
    used_ids = {str(tag.get("id")) for tag in soup.find_all(id=True) if tag.get("id")}

    def allocate(prefix: str) -> str:
        index = 1
        while True:
            candidate = f"md2pdf-{prefix}-{index:03d}"
            if candidate not in used_ids:
                used_ids.add(candidate)
                return candidate
            index += 1

    for figure in soup.find_all("figure"):
        classes = set(figure.get("class", []))
        if classes.intersection({"code-block", "mermaid-diagram"}) or figure.find("img") is None:
            continue
        caption = figure.find("figcaption", recursive=False)
        if caption is not None:
            caption_id = str(caption.get("id") or allocate("figure-caption"))
            caption["id"] = caption_id
            figure["role"] = figure.get("role") or "group"
            figure["aria-labelledby"] = caption_id

    for table in soup.find_all("table"):
        caption = table.find("caption", recursive=False)
        if caption is not None:
            caption_id = str(caption.get("id") or allocate("table-caption"))
            caption["id"] = caption_id
            table["aria-describedby"] = caption_id

        thead = table.find("thead")
        if thead is not None:
            for header in thead.find_all("th"):
                header["scope"] = header.get("scope") or "col"

        for row in table.find_all("tr"):
            direct_cells = row.find_all(["th", "td"], recursive=False)
            if not direct_cells:
                continue
            for position, cell in enumerate(direct_cells):
                if cell.name != "th" or cell.get("scope"):
                    continue
                cell["scope"] = "row" if position == 0 and row.find_parent("tbody") else "col"


def promote_image_caption_pairs(soup: BeautifulSoup) -> None:
    """Turn common Markdown image-caption pairs into semantic figures.

    Markdown has no official caption syntax, but documentation often uses::

        ![Architecture](arch.png)
        *Figure 1. Architecture overview.*

    This pass preserves normal paragraphs while giving the PDF renderer a proper
    ``<figure>`` / ``<figcaption>`` structure when the pattern is unambiguous.
    """
    for paragraph in list(soup.find_all("p")):
        images = paragraph.find_all("img", recursive=False)
        if len(images) != 1:
            continue
        meaningful_text = paragraph.get_text("", strip=True)
        if meaningful_text:
            continue
        next_sibling = paragraph.find_next_sibling()
        caption_html = ""
        if isinstance(next_sibling, Tag) and next_sibling.name == "p":
            caption_html = _caption_paragraph_html(next_sibling)
            if caption_html:
                next_sibling.decompose()
        figure = soup.new_tag("figure")
        figure["class"] = ["md2pdf-figure"]
        figure["dir"] = "auto"
        paragraph.replace_with(figure)
        figure.append(images[0].extract())
        if caption_html:
            _append_caption_from_html(soup, figure, caption_html, kind="figure")


def promote_table_caption_pairs(soup: BeautifulSoup) -> None:
    """Attach adjacent table captions to tables before table wrapping."""
    for table in list(soup.find_all("table")):
        if table.find("caption", recursive=False):
            continue
        caption_source = table.find_next_sibling()
        placement = "append"
        caption_html = ""
        if isinstance(caption_source, Tag) and caption_source.name == "p":
            caption_html = _caption_paragraph_html(caption_source, expected="table")
        if not caption_html:
            caption_source = table.find_previous_sibling()
            placement = "insert"
            if isinstance(caption_source, Tag) and caption_source.name == "p":
                caption_html = _caption_paragraph_html(caption_source, expected="table")
        if not caption_html:
            continue
        caption = soup.new_tag("caption")
        caption["class"] = ["md2pdf-caption", "md2pdf-caption--table"]
        caption["dir"] = "auto"
        caption.append(BeautifulSoup(caption_html, "html.parser"))
        if placement == "insert":
            table.insert(0, caption)
        else:
            table.insert(0, caption)
        caption_source.decompose()


def _table_column_count(table: Tag) -> int:
    """Return the widest row width, honoring simple colspan values."""
    max_columns = 0
    for row in table.find_all("tr"):
        columns = 0
        for cell in row.find_all(["th", "td"], recursive=False):
            try:
                colspan = int(str(cell.get("colspan") or "1"))
            except ValueError:
                colspan = 1
            columns += max(1, colspan)
        max_columns = max(max_columns, columns)
    return max_columns


def _table_row_count(table: Tag) -> int:
    """Return the number of rendered rows for print-flow hints."""
    return len(table.find_all("tr"))


def postprocess_html(
    body_html: str,
    *,
    code_style: str = "github-dark",
    lang: str | None = None,
    references_enabled: bool = False,
    citations_enabled: bool = False,
    source_path: Path | None = None,
) -> tuple[str, tuple[Diagnostic, ...]]:
    soup = BeautifulSoup(body_html, "html.parser")
    diagnostics = postprocess_soup(
        soup,
        code_style=code_style,
        lang=lang,
        references_enabled=references_enabled,
        citations_enabled=citations_enabled,
        source_path=source_path,
    )
    return str(soup), diagnostics


def postprocess_soup(
    soup: BeautifulSoup,
    *,
    code_style: str = "github-dark",
    lang: str | None = None,
    references_enabled: bool = False,
    citations_enabled: bool = False,
    source_path: Path | None = None,
) -> tuple[Diagnostic, ...]:
    """``postprocess_html`` against a tree the caller already parsed."""

    reference_diagnostics: tuple[Diagnostic, ...] = ()
    citation_diagnostics: tuple[Diagnostic, ...] = ()

    promote_image_caption_pairs(soup)
    promote_table_caption_pairs(soup)
    render_mermaid_placeholders(soup)
    apply_literal_autolinks(soup)
    normalize_raw_code_blocks(soup, code_style=code_style)
    normalize_semantic_captions(soup)
    normalize_github_callouts(soup, lang=lang)
    if references_enabled:
        from .references import annotate_reference_markup_soup

        reference_diagnostics = annotate_reference_markup_soup(
            soup,
            path=source_path,
            lang=lang,
        )
        normalize_semantic_captions(soup)
    if citations_enabled:
        from .citations import annotate_citation_markup_soup

        citation_diagnostics = annotate_citation_markup_soup(soup, path=source_path)
    isolate_ltr_runs_in_mixed_persian_text(soup)

    # Direction-aware blocks and inline content.
    for tag in soup.find_all(
        ["p", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "figcaption", "caption"]
    ):
        if "footnote-item" in tag.get("class", []):
            continue
        text = tag.get_text(" ", strip=True)
        if not text:
            continue
        profile = direction_profile(text)
        if profile == "mixed" and tag.name not in {"td", "th"}:
            # The first Latin words may now be inside dir=ltr isolation spans.
            # HTML's dir=auto skips those descendants, so determine the base
            # direction from the visible text instead of the transformed DOM.
            _add_classes(tag, "md2pdf-mixed-prose")
            if not tag.get("dir") or str(tag.get("dir")).lower() == "auto":
                tag["dir"] = dominant_direction(text)
        elif not tag.get("dir"):
            tag["dir"] = _dir_for_profile(profile)
        _add_classes(tag, *text_quality_classes(text))

    isolate_rtl_phrase_lists_in_ltr_prose(soup)

    # Make code and pre blocks strictly LTR.
    for tag in soup.find_all(["pre", "code"]):
        tag["dir"] = "ltr"

    # Wrap tables for visual polish, safe overflow, and stable RTL/LTR behavior.
    for table in soup.find_all("table"):
        if (
            table.parent
            and getattr(table.parent, "name", None) == "div"
            and "table-wrap" in table.parent.get("class", [])
        ):
            continue
        columns = _table_column_count(table)
        rows = _table_row_count(table)
        table_text = table.get_text(" ", strip=True)
        table_profile = direction_profile(table_text)
        table_number_profile = numeral_profile(table_text)
        classes = ["table-wrap", "table-wrap--profiled", f"table-wrap--{table_profile}"]
        classes.extend(text_quality_classes(table_text))
        if columns >= 6 or rows >= 12:
            classes.append("table-wrap--compact")
        if rows >= 10:
            classes.append("table-wrap--medium")
        if columns >= 8:
            classes.append("table-wrap--wide")
        if columns >= 12:
            classes.append("table-wrap--very-wide")
        if rows >= 18:
            classes.append("table-wrap--long")
        if table.find("caption", recursive=False):
            classes.append("table-wrap--captioned")

        rtl_cells = 0
        ltr_cells = 0
        mixed_cells = 0
        neutral_cells = 0
        rtl_direction_votes = 0
        ltr_direction_votes = 0
        numeric_cells = 0
        persian_numeric_cells = 0
        latin_numeric_cells = 0
        mixed_numeric_cells = 0
        cell_rows = [
            row.find_all(["th", "td"], recursive=False)
            for row in table.find_all("tr")
            if row.find_parent("table") is table
        ]
        rendered_cells = {
            id(cell): "".join(
                "\n" if getattr(item, "name", None) == "br" else str(item)
                for item in cell.descendants
                if (isinstance(item, NavigableString) and not isinstance(item, Comment))
                or getattr(item, "name", None) == "br"
            )
            for row in cell_rows
            for cell in row
        }
        # Markdown tables have a cell at each grid position. Merged HTML cells
        # do not correspond to a single column, so keep their normal alignment.
        centered_cells = set()
        if all(
            not (cell.get("colspan") or cell.get("rowspan")) for row in cell_rows for cell in row
        ):
            for column in range(columns):
                if all(
                    column < len(row) and len(rendered_cells[id(row[column])].split()) == 1
                    for row in cell_rows
                ):
                    centered_cells.update(id(row[column]) for row in cell_rows)
        for cell in (cell for row in cell_rows for cell in row):
            cell_text = cell.get_text(" ", strip=True)
            rendered_text = rendered_cells[id(cell)]
            if not cell.get("align"):
                if id(cell) in centered_cells:
                    _add_classes(cell, "table-cell--auto-centered")
                else:
                    first_strong = next(
                        (
                            kind
                            for character in rendered_text
                            if (kind := unicodedata.bidirectional(character)) in {"L", "R", "AL"}
                        ),
                        "",
                    )
                    cell_direction = cell.get("dir")
                    if cell_direction in {"ltr", "rtl"} or first_strong:
                        align_right = (
                            cell_direction == "rtl"
                            if cell_direction in {"ltr", "rtl"}
                            else first_strong in {"R", "AL"}
                        )
                        _add_classes(
                            cell,
                            "table-cell--auto-right" if align_right else "table-cell--auto-left",
                        )
            cell_profile = direction_profile(cell_text)
            cell["data-md2pdf-direction-profile"] = cell_profile
            if cell_profile == "rtl":
                rtl_cells += 1
                rtl_direction_votes += 1
                _add_classes(cell, "table-cell--rtl")
                if not cell.get("dir"):
                    cell["dir"] = "rtl"
            elif cell_profile == "ltr":
                ltr_cells += 1
                ltr_direction_votes += 1
                _add_classes(cell, "table-cell--ltr")
                if not cell.get("dir"):
                    cell["dir"] = "ltr"
            elif cell_profile == "mixed":
                mixed_cells += 1
                concrete_direction = mixed_text_direction(cell_text, lang=lang)
                mixed_direction_class = (
                    f"table-cell--mixed-{concrete_direction}"
                    if concrete_direction in {"rtl", "ltr"}
                    else ""
                )
                _add_classes(cell, "table-cell--mixed", mixed_direction_class, "mixed-script")
                if concrete_direction == "rtl":
                    rtl_direction_votes += 1
                elif concrete_direction == "ltr":
                    ltr_direction_votes += 1
                if not cell.get("dir") or str(cell.get("dir")).lower() == "auto":
                    cell["dir"] = concrete_direction
            else:
                neutral_cells += 1
            cell_numeric_profile = numeral_profile(cell_text)
            cell["data-md2pdf-number-profile"] = cell_numeric_profile
            if cell_numeric_profile != "none":
                numeric_cells += 1
                if cell_numeric_profile == "mixed":
                    mixed_numeric_cells += 1
                    _add_classes(cell, "mixed-numeral")
                elif cell_numeric_profile == "persian":
                    persian_numeric_cells += 1
                    _add_classes(cell, "persian-numeral")
                elif cell_numeric_profile == "latin":
                    latin_numeric_cells += 1
                    _add_classes(cell, "latin-numeral")
            if has_persian_punctuation(cell_text):
                _add_classes(cell, "persian-punctuation")
            if has_ascii_rtl_punctuation(cell_text):
                _add_classes(cell, "rtl-ascii-punctuation")

        table_direction = "auto"
        if rtl_direction_votes > ltr_direction_votes:
            table_direction = "rtl"
        elif ltr_direction_votes > rtl_direction_votes:
            table_direction = "ltr"
        elif language_family(lang, table_text) == "fa" and has_persian(table_text):
            table_direction = "rtl"
        elif ltr_direction_votes or rtl_direction_votes:
            table_direction = "ltr"

        if table_direction == "rtl":
            classes.append("table-wrap--rtl")
            table["dir"] = table.get("dir") or "rtl"
        elif table_direction == "ltr":
            classes.append("table-wrap--ltr")
            table["dir"] = table.get("dir") or "ltr"
        else:
            table["dir"] = table.get("dir") or "auto"
        if mixed_cells or (rtl_cells and ltr_cells):
            classes.append("table-wrap--mixed-direction")
        if numeric_cells:
            classes.append("table-wrap--numeric")
        if table_number_profile == "mixed" or mixed_numeric_cells:
            classes.append("table-wrap--mixed-numerals")
            classes.append("table-wrap--mixed-number")
        elif table_number_profile == "persian" or persian_numeric_cells:
            classes.append("table-wrap--persian-numerals")
            classes.append("table-wrap--persian-number")
        elif table_number_profile == "latin" or latin_numeric_cells:
            classes.append("table-wrap--latin-numerals")
            classes.append("table-wrap--latin-number")

        caption = table.find("caption", recursive=False)
        if caption:
            caption_text = caption.get_text(" ", strip=True)
            caption_profile = direction_profile(caption_text)
            classes.append(f"table-wrap--caption-{caption_profile}")
            if has_persian(caption_text):
                classes.append("table-wrap--persian-caption")

        wrapper = soup.new_tag("div")
        wrapper["class"] = sorted(set(classes))
        wrapper["dir"] = table.get("dir") or "auto"
        wrapper["data-md2pdf-direction-profile"] = table_profile
        wrapper["data-md2pdf-number-profile"] = table_number_profile
        wrapper["data-md2pdf-rtl-cells"] = str(rtl_cells)
        wrapper["data-md2pdf-ltr-cells"] = str(ltr_cells)
        wrapper["data-md2pdf-mixed-cells"] = str(mixed_cells)
        wrapper["data-md2pdf-neutral-cells"] = str(neutral_cells)
        wrapper["data-md2pdf-rtl-direction-votes"] = str(rtl_direction_votes)
        wrapper["data-md2pdf-ltr-direction-votes"] = str(ltr_direction_votes)
        wrapper["data-md2pdf-numeric-cells"] = str(numeric_cells)
        if columns:
            wrapper["data-md2pdf-columns"] = str(columns)
        if rows:
            wrapper["data-md2pdf-rows"] = str(rows)
        table.wrap(wrapper)

    def _consume_task_list_marker(li: Tag) -> bool | None:
        children = list(li.contents)
        for idx, child in enumerate(children):
            if not isinstance(child, NavigableString):
                if str(child).strip():
                    return None
                continue
            text = str(child)
            if not text.strip():
                continue
            match = re.match(r"^(\s*)\[( |x|X)\]\s+", text)
            if match:
                child.replace_with(text[match.end() :])
                return match.group(2).lower() == "x"

            # Persian mixed-script isolation can wrap the `x` in `[x]` before task
            # list normalization runs, producing `[<span ...>x</span>] text`.
            # Consume that structured marker so RTL guide task lists render with
            # real disabled checkboxes instead of visible `[x]` text.
            if not re.match(r"^\s*\[\s*$", text):
                return None
            if idx + 2 >= len(children):
                return None
            marker = children[idx + 1]
            closer = children[idx + 2]
            marker_text = (
                marker.get_text(strip=True) if isinstance(marker, Tag) else str(marker).strip()
            )
            if marker_text not in {"x", "X", ""}:
                return None
            if not isinstance(closer, NavigableString):
                return None
            close_text = str(closer)
            close_match = re.match(r"^\]\s+", close_text)
            if not close_match:
                return None

            child.extract()
            marker.extract()
            closer.replace_with(close_text[close_match.end() :])
            return marker_text.lower() == "x"
        return None

    # GitHub-style task lists.
    for li in soup.find_all("li"):
        checked = _consume_task_list_marker(li)
        if checked is None:
            continue
        checkbox = soup.new_tag("input", type="checkbox")
        if checked:
            checkbox["checked"] = "checked"
        checkbox["disabled"] = "disabled"
        li.insert(0, checkbox)
        _add_classes(li, "task-list-item")
        if li.parent and li.parent.name in {"ul", "ol"}:
            _add_classes(li.parent, "task-list")

    # Explicit page break marker: <div class="page-break"></div> or ---page---
    for div in soup.find_all("div", class_=lambda c: c and "page-break" in c):
        _add_classes(div, "md2pdf-page-break")

    # Render HTML details/summary as expanded PDF-friendly disclosure blocks.
    for details in soup.find_all("details"):
        details["open"] = "open"
        _add_classes(details, "md2pdf-details")
        summary = details.find("summary")
        if summary is not None:
            _add_classes(summary, "md2pdf-summary")

    enhance_accessibility_semantics(soup)
    return reference_diagnostics + citation_diagnostics


PAGEBREAK_COMMENT_RE = re.compile(r"<!--\s*(?:pagebreak|page-break|newpage)\s*-->", re.I)
PAGEBREAK_CONTAINER_LINE_RE = re.compile(r"^:::\s*(?:pagebreak|page-break|newpage)\s*$", re.I)
PAGEBREAK_CONTAINER_CLOSE_RE = re.compile(r"^:::\s*$")
PAGEBREAK_MARKER_LINE_RE = re.compile(r"^---page---$", re.I)


def _line_ending(line: str) -> str:
    return "\n" if line.endswith("\n") else ""


def preprocess_pdf_directives(markdown: str) -> str:
    """Normalize lightweight PDF layout directives outside Markdown code fences.

    Documentation often needs to show the directive syntax inside fenced code
    blocks. A line-aware pass keeps those examples literal while still allowing
    authors to place page breaks in the real document body.
    """
    output: list[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0
    lines = markdown.splitlines(keepends=True)
    i = 0

    while i < len(lines):
        line = lines[i]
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
            i += 1
            continue

        if in_fence:
            output.append(line)
            i += 1
            continue

        stripped = line.strip()
        ending = _line_ending(line)

        if PAGEBREAK_MARKER_LINE_RE.match(stripped):
            output.append(f'<div class="md2pdf-page-break"></div>{ending}')
            i += 1
            continue

        if PAGEBREAK_COMMENT_RE.fullmatch(stripped):
            output.append(f'<div class="md2pdf-page-break"></div>{ending}')
            i += 1
            continue

        if PAGEBREAK_CONTAINER_LINE_RE.match(stripped):
            if i + 1 < len(lines) and PAGEBREAK_CONTAINER_CLOSE_RE.match(lines[i + 1].strip()):
                output.append(f'<div class="md2pdf-page-break"></div>{ending}')
                i += 2
                continue

        output.append(PAGEBREAK_COMMENT_RE.sub('<div class="md2pdf-page-break"></div>', line))
        i += 1

    return "".join(output)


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
            lines[index] = _line_ending(line)
        elif in_math:
            lines[index] = _line_ending(line)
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


_PARSER_SPACES = " \n\t\f\r"
_WHITESPACE_PRESERVING_TAGS = frozenset({"pre", "textarea"})


def _settle_tree(soup: BeautifulSoup) -> None:
    """Make a tree edited in place look as if its serialization were parsed again.

    Passes that remove, unwrap or insert nodes leave text nodes side by side and
    whitespace-only runs that a parse never produces: html.parser joins the
    former, and BeautifulSoup collapses the latter to one newline (or one space)
    outside ``<pre>`` and ``<textarea>``. A parse also lowercases tag and
    attribute names (a pass may set SVG's ``preserveAspectRatio``) and splits
    list-valued attributes such as ``class``. Later passes read text through
    ``.string`` and ``get_text`` and classes as lists, and the serialized body
    must stay byte for byte what it was when every pass parsed the document afresh.
    """
    soup.smooth()
    list_attributes = soup.builder.cdata_list_attributes or {}
    universal_list_attributes = tuple(list_attributes.get("*", ()))
    for tag in soup.find_all(True):
        lowered = tag.name.lower()
        if lowered != tag.name:
            tag.name = lowered
        attrs = tag.attrs
        if any(key != key.lower() or value is None for key, value in attrs.items()):
            items = [(key.lower(), "" if value is None else value) for key, value in attrs.items()]
            attrs.clear()
            attrs.update(items)
        for key in (*universal_list_attributes, *list_attributes.get(lowered, ())):
            value = attrs.get(key)
            if isinstance(value, str):
                attrs[key] = value.split()
    for text in soup.find_all(string=True):
        if type(text) is not NavigableString or text.strip(_PARSER_SPACES) or text in ("\n", " "):
            continue
        if any(parent.name in _WHITESPACE_PRESERVING_TAGS for parent in text.parents):
            continue
        if not text:
            text.extract()
        else:
            text.replace_with(NavigableString("\n" if "\n" in text else " "))


def _source_map_from_html(html_text: str) -> tuple[dict[str, object], ...]:
    return _source_map_from_soup(BeautifulSoup(html_text, "html.parser"))


def _source_map_from_soup(soup: BeautifulSoup) -> tuple[dict[str, object], ...]:
    items: list[dict[str, object]] = []
    for heading in soup.find_all(re.compile(r"^h[1-6]$")):
        raw_line = heading.get("data-source-line")
        heading_id = str(heading.get("id") or "")
        if not raw_line or not heading_id:
            continue
        try:
            source_line = int(str(raw_line))
        except ValueError:
            continue
        items.append(
            {
                "id": heading_id,
                "line": max(1, source_line),
                "level": int(heading.name[1]),
                "title": heading.get_text(" ", strip=True).removesuffix("#").strip(),
            }
        )
    return tuple(items)


def render_markdown(markdown: str, **options: Any) -> MarkdownRenderResult:
    """Render Markdown to sanitized body HTML plus its TOC, references and citations.

    Accepts the keyword options of :func:`render_markdown_tree`.
    """
    result, soup = render_markdown_tree(markdown, **options)
    result.body_html = str(soup)
    return result


def render_markdown_tree(
    markdown: str,
    *,
    toc: bool = False,
    toc_depth: int = 6,
    code_style: str | None = None,
    appearance_style: str | None = None,
    appearance_mode: str | None = None,
    language: str | None = None,
    unsafe_html: bool = False,
    allow_remote_images: bool = False,
    references_enabled: bool | None = None,
    numbering_scope: str | None = None,
    list_of_figures: bool | None = None,
    list_of_tables: bool | None = None,
    list_of_equations: bool | None = None,
    list_of_listings: bool | None = None,
    defer_reference_resolution: bool = False,
    citations_enabled: bool | None = None,
    citation_style: str | None = None,
    bibliography_title: str | None = None,
    bibliography_include_uncited: bool | None = None,
    bibliography_library: BibliographyLibrary | None = None,
    defer_citation_resolution: bool = False,
    source_path: Path | None = None,
) -> tuple[MarkdownRenderResult, BeautifulSoup]:
    """Render Markdown and return the result with its body still as a parsed tree.

    Every pass works on the one tree Markdown-it's output was parsed into; the
    returned result's ``body_html`` is empty until the caller serializes the tree
    once, after any further passes of its own. Parsing and serializing the whole
    document between passes used to be most of the cost of rendering a long one.
    """
    markdown = markdown.removeprefix("\ufeff")
    metadata, markdown_body = extract_frontmatter(markdown)
    source_prefix = markdown[: max(0, len(markdown) - len(markdown_body))]
    heading_source_lines = _heading_source_lines(
        markdown_body,
        line_offset=source_prefix.count("\n"),
    )
    if language is not None:
        metadata["lang"] = normalize_language(language, "auto")
    if code_style is None:
        metadata_appearance = appearance_from_metadata(metadata)
        appearance = resolve_appearance(
            style=appearance_style or metadata_appearance.style,
            mode=appearance_mode or metadata_appearance.mode,
        )
        code_style = code_style_for_appearance(appearance.style, appearance.mode)
    title = guess_title(markdown_body, metadata)
    lang = normalize_language(metadata.get("lang"), "auto")

    markdown_body = preprocess_pdf_directives(markdown_body)
    markdown_body, footnotes = extract_footnotes(markdown_body)
    footnote_entries = _normalize_footnotes(footnotes)
    markdown_body, protected_code = _protect_code_regions(markdown_body)
    markdown_body = replace_footnote_refs(
        markdown_body,
        footnotes=footnote_entries,
        lang=lang,
        text_hint=markdown_body,
    )
    markdown_body = protect_and_transform_math(markdown_body)
    markdown_body = _restore_code_regions(markdown_body, protected_code)

    md = MarkdownIt(
        "gfm-like",
        {
            "html": True,
            "linkify": False,
            "typographer": True,
        },
    )
    md.enable(["table", "strikethrough"])
    fence_reference_diagnostics: list[Diagnostic] = []

    def render_table_cell_open(
        tokens: list[Any], idx: int, options: dict[str, Any], env: dict[str, Any]
    ) -> str:
        token = tokens[idx]
        inline = tokens[idx + 1]
        alignment = None
        width = None
        if inline.type == "inline" and inline.children:
            while inline.children:
                marker = inline.children[0]
                if marker.type != "html_inline":
                    break
                match = re.fullmatch(
                    r"<!--folio-(?:align:(auto|left|center|right)|width:([1-9][0-9]?|100))-->",
                    marker.content,
                )
                if not match or (match[2] and token.type != "th_open"):
                    break
                alignment = alignment or match[1]
                width = width or match[2]
                inline.children.pop(0)
                first = inline.children[0] if inline.children else None
                if first is not None and first.type == "text":
                    first.content = first.content.lstrip()
                    if not first.content:
                        inline.children.pop(0)
        if width:
            token.attrSet("width", width + "%")
        # Markdown-it emits column alignment from the separator row as CSS.
        # Folio uses automatic cell alignment unless the cell carries an override.
        token.attrs.pop("style", None)
        if alignment in {"left", "center", "right"}:
            token.attrSet("align", alignment)
        return md.renderer.renderToken(tokens, idx, options, env)

    md.renderer.rules["th_open"] = render_table_cell_open
    md.renderer.rules["td_open"] = render_table_cell_open

    def render_fence(
        tokens: list[Any], idx: int, options: dict[str, Any], env: dict[str, Any]
    ) -> str:
        """Render fenced code blocks as complete figures, not nested inside <pre><code>.

        markdown-it wraps custom highlighter output unless it starts with <pre>. Our
        highlighter returns a semantic <figure> with a separate language caption, so
        using a renderer rule prevents invalid <pre><code><figure> nesting. That
        nesting used to be normalized later as raw text and could turn ```c into
        a literal leading "C" inside the code content.
        """
        token = tokens[idx]
        fence_info = parse_code_fence_info(token.info)
        reference_labels = list(fence_info.get("reference_labels") or [])
        if len(reference_labels) > 1:
            fence_reference_diagnostics.append(
                Diagnostic(
                    "MARDAS-E604",
                    "error",
                    f"Code listing has more than one reference label: {', '.join(reference_labels)}",
                    path=source_path,
                    hint="Keep exactly one semantic label on each fenced code block.",
                )
            )
        invalid_label = str(fence_info.get("invalid_reference_label") or "")
        if invalid_label:
            fence_reference_diagnostics.append(
                Diagnostic(
                    "MARDAS-E605",
                    "error",
                    f"Invalid reference label in code fence: {invalid_label}",
                    path=source_path,
                    hint=(
                        "Use a label such as {#lst:training-loop}; names may contain "
                        "letters, digits, dots, underscores, and hyphens and must end "
                        "with a letter or digit."
                    ),
                )
            )
        lang = fence_info["language"]
        if is_mermaid_language(lang):
            return (
                mermaid_placeholder(
                    token.content,
                    fence_info["title"] or None,
                    fence_info["reference_label"] or None,
                )
                + "\n"
            )
        return (
            highlight_code(
                token.content,
                lang,
                fence_info["attrs"],
                code_style=code_style,
                caption=fence_info["title"] or None,
                linenos=bool(fence_info["linenos"]),
                highlight_lines=fence_info["highlight_lines"],
                added_ranges=fence_info["added_ranges"],
                removed_ranges=fence_info["removed_ranges"],
                line_start=int(fence_info.get("line_start") or 1),
                reference_label=fence_info["reference_label"] or None,
            )
            + "\n"
        )

    md.renderer.rules["fence"] = render_fence
    heading_line_iter = iter(heading_source_lines)

    def render_heading_open(
        tokens: list[Any],
        idx: int,
        options: dict[str, Any],
        env: dict[str, Any],
    ) -> str:
        source_line = next(heading_line_iter, None)
        if source_line is not None:
            tokens[idx].attrSet("data-source-line", str(max(1, int(source_line))))
        return md.renderer.renderToken(tokens, idx, options, env)

    md.renderer.rules["heading_open"] = render_heading_open

    soup = BeautifulSoup(md.render(markdown_body), "html.parser")
    append_footnotes_soup(soup, footnote_entries, md, lang=lang, text_hint=markdown_body)
    if not unsafe_html:
        sanitize_soup(soup)
    block_local_file_links_soup(soup)
    # Each _settle_tree stands where the document used to be serialized and
    # parsed again between passes.
    _settle_tree(soup)
    toc_entries = add_heading_ids_soup(soup, toc_depth=toc_depth)
    text_hint = soup.get_text(" ", strip=True)
    toc_html = build_toc(toc_entries, toc, lang=lang, text_hint=text_hint)

    raw_reference_metadata = metadata.get("references")
    reference_metadata = raw_reference_metadata if isinstance(raw_reference_metadata, dict) else {}

    def metadata_bool(explicit: bool | None, key: str, fallback: bool = False) -> bool:
        if explicit is not None:
            return bool(explicit)
        value = reference_metadata.get(key, metadata.get(key, fallback))
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes", "on"}
        return bool(value)

    if references_enabled is None:
        if isinstance(raw_reference_metadata, bool):
            resolved_references_enabled = raw_reference_metadata
        else:
            resolved_references_enabled = metadata_bool(None, "enabled", False)
    else:
        resolved_references_enabled = bool(references_enabled)

    raw_citation_metadata = metadata.get("citations")
    citation_metadata = raw_citation_metadata if isinstance(raw_citation_metadata, dict) else {}
    if citations_enabled is None:
        if isinstance(raw_citation_metadata, bool):
            resolved_citations_enabled = raw_citation_metadata
        else:
            citation_enabled_value = citation_metadata.get(
                "enabled", metadata.get("citations_enabled")
            )
            if citation_enabled_value is None:
                resolved_citations_enabled = bool(
                    bibliography_library and bibliography_library.entries
                )
            elif isinstance(citation_enabled_value, str):
                resolved_citations_enabled = citation_enabled_value.strip().lower() in {
                    "1",
                    "true",
                    "yes",
                    "on",
                }
            else:
                resolved_citations_enabled = bool(citation_enabled_value)
    else:
        resolved_citations_enabled = bool(citations_enabled)

    _settle_tree(soup)
    reference_diagnostics = postprocess_soup(
        soup,
        code_style=code_style,
        lang=lang,
        references_enabled=resolved_references_enabled,
        citations_enabled=resolved_citations_enabled,
        source_path=source_path,
    )
    if resolved_references_enabled and fence_reference_diagnostics:
        reference_diagnostics = tuple(fence_reference_diagnostics) + reference_diagnostics
    if not allow_remote_images:
        block_remote_images_soup(soup)

    resolved_numbering_scope = str(
        numbering_scope
        or reference_metadata.get("numbering_scope")
        or reference_metadata.get("numbering")
        or metadata.get("numbering_scope")
        or "global"
    )
    reference_lists_html = ""
    reference_objects: tuple[dict[str, object], ...] = ()
    if resolved_references_enabled:
        from .references import ReferenceOptions, resolve_cross_references_soup

        if not defer_reference_resolution:
            _settle_tree(soup)
            reference_lists_html, resolved_objects, resolved_diagnostics = (
                resolve_cross_references_soup(
                    soup,
                    options=ReferenceOptions(
                        enabled=True,
                        numbering_scope=resolved_numbering_scope,
                        list_of_figures=metadata_bool(list_of_figures, "list_of_figures"),
                        list_of_tables=metadata_bool(list_of_tables, "list_of_tables"),
                        list_of_equations=metadata_bool(list_of_equations, "list_of_equations"),
                        list_of_listings=metadata_bool(list_of_listings, "list_of_listings"),
                    ),
                    lang=lang,
                    path=source_path,
                )
            )
            reference_objects = tuple(item.to_dict() for item in resolved_objects)
            reference_diagnostics = reference_diagnostics + resolved_diagnostics

    bibliography_html = ""
    citation_entries: tuple[dict[str, object], ...] = ()
    cited_keys: tuple[str, ...] = ()
    if resolved_citations_enabled:
        from .citations import BibliographyLibrary, CitationOptions, resolve_citations_soup

        # An empty bibliography is only a problem for a document that actually
        # cites something, and resolution says so per key and per location.
        # Failing up front instead meant every preset that switches citations on
        # — "Academic paper" does — refused to render an ordinary Markdown file
        # that cites nothing, for a bibliography it never needed.
        if bibliography_library is None:
            bibliography_library = BibliographyLibrary({})
        if not defer_citation_resolution:
            citation_metadata_style = citation_metadata.get(
                "style", metadata.get("citation_style", "author-date")
            )
            _settle_tree(soup)
            bibliography_html, cited_keys, selected_entries, citation_diagnostics = (
                resolve_citations_soup(
                    soup,
                    library=bibliography_library,
                    options=CitationOptions(
                        enabled=True,
                        style=str(citation_style or citation_metadata_style or "author-date"),
                        title=(
                            bibliography_title
                            if bibliography_title is not None
                            else citation_metadata.get(
                                "bibliography_title", metadata.get("bibliography_title")
                            )
                        ),
                        include_uncited=(
                            bool(bibliography_include_uncited)
                            if bibliography_include_uncited is not None
                            else bool(
                                citation_metadata.get(
                                    "include_uncited",
                                    metadata.get("bibliography_include_uncited", False),
                                )
                            )
                        ),
                    ),
                    lang=lang,
                    path=source_path,
                )
            )
            citation_entries = tuple(item.to_dict() for item in selected_entries)
            reference_diagnostics = reference_diagnostics + citation_diagnostics

    formatter = CodeHtmlFormatter(code_style)
    pygments_css = formatter.get_style_defs(".codehilite")
    # Joining adjacent text nodes leaves the serialization unchanged and lets the
    # source map read heading titles as a fresh parse would.
    soup.smooth()
    result = MarkdownRenderResult(
        body_html="",
        metadata=metadata,
        title=title,
        pygments_css=pygments_css,
        toc_html=toc_html,
        toc_entries=toc_entries,
        reference_lists_html=reference_lists_html,
        reference_objects=reference_objects,
        bibliography_html=bibliography_html,
        bibliography_sources=(
            bibliography_library.sources if bibliography_library is not None else ()
        ),
        citation_entries=citation_entries,
        cited_keys=cited_keys,
        diagnostics=reference_diagnostics,
        source_map=_source_map_from_soup(soup),
    )
    return result, soup


def render_markdown_text(
    text: str,
    *,
    source_path: str | Path,
    toc: bool = False,
    toc_depth: int = 6,
    code_style: str | None = None,
    appearance_style: str | None = None,
    appearance_mode: str | None = None,
    language: str | None = None,
    unsafe_html: bool = False,
    allow_remote_images: bool = False,
    max_embedded_image_chars: int | None = None,
    document_root: str | Path | None = None,
    references_enabled: bool | None = None,
    numbering_scope: str | None = None,
    list_of_figures: bool | None = None,
    list_of_tables: bool | None = None,
    list_of_equations: bool | None = None,
    list_of_listings: bool | None = None,
    defer_reference_resolution: bool = False,
    citations_enabled: bool | None = None,
    bibliography_sources: Sequence[Path] | None = None,
    bibliography_library: BibliographyLibrary | None = None,
    citation_style: str | None = None,
    bibliography_title: str | None = None,
    bibliography_include_uncited: bool | None = None,
    defer_citation_resolution: bool = False,
) -> MarkdownRenderResult:
    """Render unsaved Markdown while resolving assets relative to its intended path.

    Desktop editors must validate and preview dirty buffers without overwriting the
    user's file.  ``source_path`` supplies the same trust boundary and relative
    asset root used by :func:`render_markdown_file` while ``text`` remains purely
    in memory.
    """

    input_path = Path(source_path).expanduser().resolve(strict=False)
    source_diagnostics: tuple[Diagnostic, ...] = ()
    resolved_sources: list[Path] = []
    if bibliography_sources is not None:
        resolved_sources = [
            Path(item).expanduser().resolve(strict=False) for item in bibliography_sources
        ]
    else:
        try:
            source_metadata, _body = extract_frontmatter(text)
        except MarkdownInputError:
            source_metadata = {}
        raw_sources = source_metadata.get("bibliography")
        citation_meta = source_metadata.get("citations")
        if raw_sources is None and isinstance(citation_meta, dict):
            raw_sources = citation_meta.get("sources")
        if isinstance(raw_sources, (str, Path)):
            raw_sources = [raw_sources]
        if isinstance(raw_sources, list):
            root = Path(document_root).resolve() if document_root is not None else input_path.parent
            for item in raw_sources:
                candidate = Path(str(item)).expanduser()
                if candidate.is_absolute():
                    source_diagnostics += (
                        Diagnostic(
                            "MARDAS-E701",
                            "error",
                            "Front-matter bibliography paths must be relative to the document root.",
                            path=input_path,
                        ),
                    )
                    continue
                candidate = (input_path.parent / candidate).resolve(strict=False)
                try:
                    candidate.relative_to(root)
                except ValueError:
                    source_diagnostics += (
                        Diagnostic(
                            "MARDAS-E701",
                            "error",
                            "Front-matter bibliography path escapes the document root.",
                            path=candidate,
                        ),
                    )
                    continue
                resolved_sources.append(candidate)
    if bibliography_library is None and resolved_sources:
        from .citations import load_bibliography

        bibliography_library, bibliography_diagnostics = load_bibliography(resolved_sources)
        source_diagnostics += bibliography_diagnostics

    result, soup = render_markdown_tree(
        text,
        toc=toc,
        toc_depth=toc_depth,
        code_style=code_style,
        appearance_style=appearance_style,
        appearance_mode=appearance_mode,
        language=language,
        unsafe_html=unsafe_html,
        allow_remote_images=allow_remote_images,
        references_enabled=references_enabled,
        numbering_scope=numbering_scope,
        list_of_figures=list_of_figures,
        list_of_tables=list_of_tables,
        list_of_equations=list_of_equations,
        list_of_listings=list_of_listings,
        defer_reference_resolution=defer_reference_resolution,
        citations_enabled=citations_enabled,
        citation_style=citation_style,
        bibliography_title=bibliography_title,
        bibliography_include_uncited=bibliography_include_uncited,
        bibliography_library=bibliography_library,
        defer_citation_resolution=defer_citation_resolution,
        source_path=input_path,
    )
    result.diagnostics = source_diagnostics + result.diagnostics
    # Preserve filesystem identities before image embedding replaces the source
    # with a data URI. Output preflight must not overwrite an image it consumed.
    source_assets: set[Path] = set()
    _settle_tree(soup)
    for image in soup.find_all("img"):
        for candidate in _local_image_candidates(
            str(image.get("src") or ""),
            input_path.parent,
            document_root=Path(document_root) if document_root is not None else None,
        ):
            if candidate.is_file():
                source_assets.add(candidate)
                break
    result.source_assets = tuple(sorted(source_assets))
    embed_local_images_soup(
        soup,
        input_path.parent,
        document_root=document_root,
        allow_remote_images=allow_remote_images,
        max_embedded_image_chars=max_embedded_image_chars,
    )
    result.body_html = str(soup)
    return result


def render_markdown_file(
    path: str | Path,
    *,
    toc: bool = False,
    toc_depth: int = 6,
    code_style: str | None = None,
    appearance_style: str | None = None,
    appearance_mode: str | None = None,
    language: str | None = None,
    unsafe_html: bool = False,
    allow_remote_images: bool = False,
    document_root: str | Path | None = None,
    references_enabled: bool | None = None,
    numbering_scope: str | None = None,
    list_of_figures: bool | None = None,
    list_of_tables: bool | None = None,
    list_of_equations: bool | None = None,
    list_of_listings: bool | None = None,
    defer_reference_resolution: bool = False,
    citations_enabled: bool | None = None,
    bibliography_sources: Sequence[Path] | None = None,
    bibliography_library: BibliographyLibrary | None = None,
    citation_style: str | None = None,
    bibliography_title: str | None = None,
    bibliography_include_uncited: bool | None = None,
    defer_citation_resolution: bool = False,
) -> MarkdownRenderResult:
    input_path = Path(path)
    text = input_path.read_text(encoding="utf-8-sig")
    return render_markdown_text(
        text,
        source_path=input_path,
        toc=toc,
        toc_depth=toc_depth,
        code_style=code_style,
        appearance_style=appearance_style,
        appearance_mode=appearance_mode,
        language=language,
        unsafe_html=unsafe_html,
        allow_remote_images=allow_remote_images,
        document_root=document_root,
        references_enabled=references_enabled,
        numbering_scope=numbering_scope,
        list_of_figures=list_of_figures,
        list_of_tables=list_of_tables,
        list_of_equations=list_of_equations,
        list_of_listings=list_of_listings,
        defer_reference_resolution=defer_reference_resolution,
        citations_enabled=citations_enabled,
        bibliography_sources=bibliography_sources,
        bibliography_library=bibliography_library,
        citation_style=citation_style,
        bibliography_title=bibliography_title,
        bibliography_include_uncited=bibliography_include_uncited,
        defer_citation_resolution=defer_citation_resolution,
    )
