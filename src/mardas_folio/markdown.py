from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Sequence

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
from .markup.bidi import apply_document_direction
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
from .markup.captions import (
    CAPTION_PREFIX_RE as CAPTION_PREFIX_RE,
)
from .markup.captions import (
    PERSIAN_CAPTION_PREFIX_RE as PERSIAN_CAPTION_PREFIX_RE,
)
from .markup.captions import (
    TABLE_CAPTION_RE as TABLE_CAPTION_RE,
)
from .markup.captions import (
    _append_caption_from_html as _append_caption_from_html,
)
from .markup.captions import (
    _apply_caption_profile as _apply_caption_profile,
)
from .markup.captions import (
    _caption_paragraph_html as _caption_paragraph_html,
)
from .markup.captions import (
    _caption_profile_classes as _caption_profile_classes,
)
from .markup.captions import (
    enhance_accessibility_semantics as enhance_accessibility_semantics,
)
from .markup.captions import (
    normalize_semantic_captions as normalize_semantic_captions,
)
from .markup.captions import (
    promote_image_caption_pairs as promote_image_caption_pairs,
)
from .markup.captions import (
    promote_table_caption_pairs as promote_table_caption_pairs,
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
from .markup.footnotes import (
    FOOTNOTE_DEF_RE as FOOTNOTE_DEF_RE,
)
from .markup.footnotes import (
    INLINE_FOOTNOTE_RE as INLINE_FOOTNOTE_RE,
)
from .markup.footnotes import (
    FootnoteEntry as FootnoteEntry,
)
from .markup.footnotes import (
    _normalize_footnotes as _normalize_footnotes,
)
from .markup.footnotes import (
    append_footnotes as append_footnotes,
)
from .markup.footnotes import (
    append_footnotes_soup as append_footnotes_soup,
)
from .markup.footnotes import (
    extract_footnotes as extract_footnotes,
)
from .markup.footnotes import (
    replace_footnote_refs as replace_footnote_refs,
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
from .markup.github import (
    _TASK_MARKER_RE as _TASK_MARKER_RE,
)
from .markup.github import (
    CALLOUT_KIND_ALIASES as CALLOUT_KIND_ALIASES,
)
from .markup.github import (
    CALLOUT_MARKER_RE as CALLOUT_MARKER_RE,
)
from .markup.github import (
    _first_rendered_line as _first_rendered_line,
)
from .markup.github import (
    normalize_github_callouts as normalize_github_callouts,
)
from .markup.github import (
    normalize_task_lists as normalize_task_lists,
)
from .markup.headings import (
    TocItem as TocItem,
)
from .markup.headings import (
    _heading_source_lines as _heading_source_lines,
)
from .markup.headings import (
    _mask_display_math as _mask_display_math,
)
from .markup.headings import (
    _render_toc_items as _render_toc_items,
)
from .markup.headings import (
    _toc_tree as _toc_tree,
)
from .markup.headings import (
    add_heading_ids as add_heading_ids,
)
from .markup.headings import (
    add_heading_ids_soup as add_heading_ids_soup,
)
from .markup.headings import (
    build_toc as build_toc,
)
from .markup.headings import (
    slugify as slugify,
)
from .markup.highlight import inline_highlight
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
    from bs4.element import AttributeValueList

    from .citations import BibliographyLibrary
    from .resume_assets import PublishedWatermark
    from .sheet import Sheet


from typing import cast

from bs4 import BeautifulSoup
from bs4.element import NavigableString
from markdown_it import MarkdownIt
from markdown_it.renderer import RendererHTML
from markdown_it.utils import OptionsDict

from .appearance import appearance_from_metadata, code_style_for_appearance, resolve_appearance
from .diagnostics import Diagnostic
from .markup.resources import (
    AUTOLINK_RE as AUTOLINK_RE,
)
from .markup.resources import (
    AUTOLINK_SKIP_PARENTS as AUTOLINK_SKIP_PARENTS,
)
from .markup.resources import (
    MAX_EMBED_IMAGE_BYTES as MAX_EMBED_IMAGE_BYTES,
)
from .markup.resources import (
    TRANSPARENT_IMAGE_DATA_URI as TRANSPARENT_IMAGE_DATA_URI,
)
from .markup.resources import _local_image_candidates
from .markup.resources import (
    apply_literal_autolinks as apply_literal_autolinks,
)
from .markup.resources import (
    block_local_file_links as block_local_file_links,
)
from .markup.resources import (
    block_local_file_links_soup as block_local_file_links_soup,
)
from .markup.resources import (
    block_remote_images as block_remote_images,
)
from .markup.resources import (
    block_remote_images_soup as block_remote_images_soup,
)
from .markup.resources import (
    embed_local_images as embed_local_images,
)
from .markup.resources import (
    embed_local_images_soup as embed_local_images_soup,
)
from .markup.sanitization import (
    BLOCKED_RAW_HTML_TAGS as BLOCKED_RAW_HTML_TAGS,
)
from .markup.sanitization import (
    GLOBAL_SAFE_ATTRS as GLOBAL_SAFE_ATTRS,
)
from .markup.sanitization import (
    SAFE_DATA_IMAGE_MIME_TYPES as SAFE_DATA_IMAGE_MIME_TYPES,
)
from .markup.sanitization import (
    SAFE_RAW_HTML_TAGS as SAFE_RAW_HTML_TAGS,
)
from .markup.sanitization import (
    SAFE_URL_SCHEMES as SAFE_URL_SCHEMES,
)
from .markup.sanitization import (
    TAG_SAFE_ATTRS as TAG_SAFE_ATTRS,
)
from .markup.sanitization import (
    _has_url_control_chars as _has_url_control_chars,
)
from .markup.sanitization import (
    _is_safe_data_image_url as _is_safe_data_image_url,
)
from .markup.sanitization import (
    _is_safe_url as _is_safe_url,
)
from .markup.sanitization import (
    sanitize_html as sanitize_html,
)
from .markup.sanitization import sanitize_soup
from .markup.tables import profile_tables
from .mermaid import render_mermaid_to_svg

HEADING_RE = re.compile(r"<h([1-6])([^>]*)>(.*?)</h\1>", re.DOTALL | re.IGNORECASE)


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
    publication_watermark: PublishedWatermark | None = None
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
    def referenced_files(self) -> tuple[tuple[str, Path], ...]:
        """Bibliographies and images used while composing the document."""
        bibliography = tuple(("bibliography source", path) for path in self.bibliography_sources)
        images = tuple(("document image", path) for path in self.source_assets)
        return bibliography + images

    @property
    def is_resume(self) -> bool:
        kind, _, profile = self.layout.partition(":")
        return kind == "resume" and bool(profile)

    @property
    def fixed_sheet_pages(self) -> int:
        return len(self.sheet.pages) if self.sheet is not None else 0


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
            rendered = cast(RendererHTML, parser.renderer).renderInline(
                inline.children or [], parser.options, {}
            )
            title = BeautifulSoup(rendered, "html.parser").get_text(" ", strip=True)
            if title:
                return title
    return "Document"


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
    # Only the author's title becomes a caption: a diagram carries no generic "Mermaid" label.
    caption_text = html.escape((caption or "").strip())
    label_attr = f' data-md2pdf-label="{html.escape(reference_label)}"' if reference_label else ""
    figcaption = (
        '<figcaption class="md2pdf-caption md2pdf-caption--diagram" dir="auto">'
        f"{caption_text}</figcaption>"
        if caption_text
        else ""
    )
    return (
        f'<figure class="mermaid-diagram mermaid-diagram--pending" dir="ltr"{label_attr}>'
        f"{figcaption}"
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
    for figure in soup.find_all(
        "figure", class_=lambda c: bool(c) and c is not None and "mermaid-diagram" in c
    ):
        code_tag = figure.find(
            "code", class_=lambda c: bool(c) and c is not None and "language-mermaid" in c
        )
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
            existing = {item for item in figure.get_attribute_list("class") if item}
            existing.add(layout_class)
            figure["class"] = cast("AttributeValueList", sorted(existing))
        svg_tag["preserveAspectRatio"] = "xMidYMid meet"
        pre = figure.find("pre")
        if pre is not None:
            pre.replace_with(svg_tag)
        else:
            figure.append(svg_tag)
        classes = {item for item in figure.get_attribute_list("class") if item}
        classes.discard("mermaid-diagram--pending")
        classes.add("mermaid-diagram--rendered")
        figure["class"] = cast("AttributeValueList", sorted(classes))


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
    # Before any direction work: the Latin `x` of `[x]` is a marker, not text, and
    # must neither be isolated nor turn a Persian item left to right.
    normalize_task_lists(soup)
    apply_document_direction(soup, lang=lang)

    profile_tables(soup, lang=lang)

    # Explicit page break marker: <div class="page-break"></div> or ---page---
    for div in soup.find_all(
        "div", class_=lambda c: bool(c) and c is not None and "page-break" in c
    ):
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
                attrs[key] = cast("AttributeValueList", value.split())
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


def _document_parser(
    *, code_style: str, heading_source_lines: tuple[int, ...], source_path: Path | None
) -> tuple[MarkdownIt, list[Diagnostic]]:
    """Own the per-render table, code listing and heading rules."""
    md = MarkdownIt(
        "gfm-like",
        {
            "html": True,
            "linkify": False,
            "typographer": True,
        },
    )
    md.enable(["table", "strikethrough"])
    md.use(inline_highlight)
    fence_reference_diagnostics: list[Diagnostic] = []

    def render_table_cell_open(
        renderer: RendererHTML,
        tokens: list[Any],
        idx: int,
        options: dict[str, Any],
        env: dict[str, Any],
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
        return renderer.renderToken(tokens, idx, cast(OptionsDict, options), env)

    md.add_render_rule("th_open", render_table_cell_open)
    md.add_render_rule("td_open", render_table_cell_open)

    def render_fence(
        renderer: RendererHTML,
        tokens: list[Any],
        idx: int,
        options: dict[str, Any],
        env: dict[str, Any],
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

    md.add_render_rule("fence", render_fence)
    heading_line_iter = iter(heading_source_lines)

    def render_heading_open(
        renderer: RendererHTML,
        tokens: list[Any],
        idx: int,
        options: dict[str, Any],
        env: dict[str, Any],
    ) -> str:
        source_line = next(heading_line_iter, None)
        if source_line is not None:
            tokens[idx].attrSet("data-source-line", str(max(1, int(source_line))))
        return renderer.renderToken(tokens, idx, cast(OptionsDict, options), env)

    md.add_render_rule("heading_open", render_heading_open)

    return md, fence_reference_diagnostics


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

    md, fence_reference_diagnostics = _document_parser(
        code_style=code_style, heading_source_lines=heading_source_lines, source_path=source_path
    )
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
