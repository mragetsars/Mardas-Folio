"""Keep local HTML and SVG references intact when combining rendered fragments."""

from __future__ import annotations

import re
from urllib.parse import quote, unquote

from bs4 import BeautifulSoup

_ID_REFERENCE_ATTRIBUTES = (
    "aria-controls",
    "aria-describedby",
    "aria-labelledby",
    "for",
    "headers",
)
_SVG_URL_ATTRIBUTES = (
    "clip-path",
    "fill",
    "filter",
    "marker-end",
    "marker-mid",
    "marker-start",
    "mask",
    "stroke",
)
_SVG_LOCAL_URL = re.compile(r"url\(\s*['\"]?#([^\s'\")]+)['\"]?\s*\)")


def namespace_fragment_ids(body_html: str, prefix: str) -> tuple[BeautifulSoup, dict[str, str]]:
    soup = BeautifulSoup(body_html, "html.parser")
    mapping: dict[str, str] = {}
    for tag in soup.find_all(id=True):
        old_id = str(tag.get("id") or "").strip()
        if old_id:
            new_id = f"{prefix}{old_id}"
            mapping[old_id] = new_id
            tag["id"] = new_id

    def svg_url(match: re.Match[str]) -> str:
        if target := mapping.get(unquote(match[1])):
            return f"url(#{quote(target, safe='-._~')})"
        return match[0]

    for tag in soup.find_all(True):
        for attribute in ("href", "xlink:href"):
            href = tag.get(attribute)
            if isinstance(href, str) and href.startswith("#"):
                if target := mapping.get(unquote(href[1:])):
                    tag[attribute] = f"#{quote(target, safe='-._~')}"
        for attribute in _ID_REFERENCE_ATTRIBUTES:
            value = tag.get(attribute)
            if isinstance(value, list):
                tag[attribute] = [mapping.get(item, item) for item in value]
            elif isinstance(value, str):
                tag[attribute] = " ".join(mapping.get(item, item) for item in value.split())
        for attribute in _SVG_URL_ATTRIBUTES:
            value = tag.get(attribute)
            if isinstance(value, str) and "url(" in value:
                tag[attribute] = _SVG_LOCAL_URL.sub(svg_url, value)

    return soup, mapping
