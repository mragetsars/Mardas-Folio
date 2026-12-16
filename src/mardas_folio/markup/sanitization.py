"""Restrict user-authored raw HTML before document transformations."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from bs4 import BeautifulSoup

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
    before publication.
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
