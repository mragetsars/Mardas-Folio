"""Semantic figure and table captions and their accessibility associations."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, cast

from bs4 import BeautifulSoup, Tag

from .bidi import (
    _add_classes,
    _dir_for_profile,
    direction_profile,
    has_persian,
    numeral_profile,
    text_quality_classes,
)

if TYPE_CHECKING:
    from bs4.element import AttributeValueList


PERSIAN_CAPTION_PREFIX_RE = re.compile(r"^(?:شکل|تصویر|جدول|کد|نمودار)\b")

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
    caption = soup.new_tag(
        "figcaption" if parent.name == "figure" else "caption",
        attrs={"class": f"md2pdf-caption md2pdf-caption--{kind}", "dir": "auto"},
    )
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
    caption_classes = set(caption.get("class") or ())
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
    caption["class"] = cast("AttributeValueList", sorted(caption_classes))
    profile = direction_profile(text)
    caption["dir"] = _dir_for_profile(profile)
    caption["data-md2pdf-direction-profile"] = profile
    caption["data-md2pdf-number-profile"] = numeral_profile(text)


def normalize_semantic_captions(soup: BeautifulSoup) -> None:
    """Apply consistent caption classes to figures, diagrams, code, and tables."""
    for figure in soup.find_all("figure"):
        classes = set(figure.get("class") or ())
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
    """Associate HTML captions with their figures and tables and scope table headers."""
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
        classes = set(figure.get("class") or ())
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
        figure = soup.new_tag("figure", attrs={"class": "md2pdf-figure", "dir": "auto"})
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
        caption_html = ""
        if isinstance(caption_source, Tag) and caption_source.name == "p":
            caption_html = _caption_paragraph_html(caption_source, expected="table")
        if not caption_html:
            caption_source = table.find_previous_sibling()
            if isinstance(caption_source, Tag) and caption_source.name == "p":
                caption_html = _caption_paragraph_html(caption_source, expected="table")
        if not caption_html or caption_source is None:
            continue
        caption = soup.new_tag(
            "caption", attrs={"class": "md2pdf-caption md2pdf-caption--table", "dir": "auto"}
        )
        caption.append(BeautifulSoup(caption_html, "html.parser"))
        table.insert(0, caption)
        caption_source.decompose()
