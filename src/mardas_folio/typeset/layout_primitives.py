"""Shared block context, inline fragments and drawing primitives."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from bs4 import BeautifulSoup

from . import bidi
from .canvas import Color, Page
from .flow import Frame
from .images import Image
from .paragraph import Anchor, InlineObject, Line, TextStyle
from .svg import SvgDrawing

LRI, RLI, FSI, PDI = "⁦", "⁧", "⁨", "⁩"
PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
_WHITESPACE = re.compile(r"[ \t\n\r\f]+")
_SKIP = frozenset(
    {
        "script",
        "style",
        "template",
        "noscript",
        "head",
        "title",
        "meta",
        "link",
        "button",
        "select",
        "textarea",
        "iframe",
        "object",
        "embed",
        "audio",
        "video",
        "canvas",
    }
)
_BLOCKS = frozenset(
    {
        "p",
        "div",
        "section",
        "article",
        "main",
        "nav",
        "header",
        "footer",
        "aside",
        "address",
        "center",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "blockquote",
        "pre",
        "table",
        "figure",
        "figcaption",
        "hr",
        "details",
        "summary",
        "form",
        "fieldset",
        "hgroup",
    }
)
_BULLETS = ("•", "◦", "▪")
# A table cell's padding on either side, in body sizes, and the leading of its lines.
_CELL_PAD_X = 0.65
_CELL_LEADING = 1.45


def first_strong(text: str) -> str | None:
    for char in text:
        kind = bidi.bidi_class(char)
        if kind == "L":
            return "ltr"
        if kind in ("R", "AL"):
            return "rtl"
    return None


@dataclass(frozen=True, slots=True)
class Ctx:
    """Where and how a block is laid out."""

    x: float
    width: float
    direction: str
    style: TextStyle
    frames: tuple[Frame, ...] = ()
    align: str = "justify"
    leading: float = 1.6
    tight: bool = False


@dataclass(slots=True)
class LineObject:
    """A composed line used as an inline object (math fallbacks, SVG labels)."""

    line: Line
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.line.width
        self.ascent = self.line.ascent
        self.descent = self.line.descent

    def draw(self, page: Page, x: float, baseline: float) -> None:
        self.line.draw(page, x - self.line.offset, baseline - self.line.ascent)


@dataclass(slots=True)
class ImageObject:
    image: Image | SvgDrawing
    width: float
    height: float
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.ascent = self.height
        self.descent = 0.0

    def draw(self, page: Page, x: float, baseline: float) -> None:
        if isinstance(self.image, SvgDrawing):
            self.image.draw(page, x, baseline - self.height, self.width)
        else:
            page.image(self.image, x, baseline - self.height, self.width, self.height)


@dataclass(slots=True)
class Checkbox:
    size: float
    checked: bool
    stroke: Color
    fill: Color
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.size * 1.35
        self.ascent = self.size * 0.78
        self.descent = self.size * 0.08

    def draw(self, page: Page, x: float, baseline: float) -> None:
        side = self.size * 0.78
        top = baseline - side + self.size * 0.04
        if self.checked:
            page.rect(x, top, side, side, fill=self.fill, radius=side * 0.22)
            page.path(
                [
                    ("M", x + side * 0.24, top + side * 0.52),
                    ("L", x + side * 0.43, top + side * 0.72),
                    ("L", x + side * 0.78, top + side * 0.3),
                ],
                stroke=(1.0, 1.0, 1.0),
                line_width=side * 0.13,
                join=1,
                cap=1,
            )
        else:
            page.rect(x, top, side, side, stroke=self.stroke, line_width=0.7, radius=side * 0.22)


@dataclass(slots=True)
class Spacer:
    """Fixed horizontal space inside a styled run, such as the padding of inline code."""

    width: float
    ascent: float = 0.0
    descent: float = 0.0

    def draw(self, page: Page, x: float, baseline: float) -> None:
        return None


@dataclass(slots=True)
class Disclosure:
    """The open-state triangle in front of a summary."""

    size: float
    color: Color
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.size * 0.95
        self.ascent = self.size * 0.62

    def draw(self, page: Page, x: float, baseline: float) -> None:
        side = self.size * 0.52
        top = baseline - self.size * 0.5
        page.path(
            [("M", x, top), ("L", x + side, top), ("L", x + side / 2, top + side * 0.8), ("Z",)],
            fill=self.color,
        )


class Inline:
    """Collects styled inline content with HTML white-space collapsing."""

    def __init__(self, preserve: bool = False) -> None:
        self.parts: list[tuple[Any, TextStyle]] = []
        self.space = True
        self.preserve = preserve
        self.names: list[str] = []

    def text(self, value: str, style: TextStyle) -> None:
        if not value:
            return
        if not self.preserve:
            value = _WHITESPACE.sub(" ", value)
            if self.space and value.startswith(" "):
                value = value[1:]
            if not value:
                return
            self.space = value.endswith(" ")
        self.parts.append((value, style))

    def raw(self, value: str, style: TextStyle) -> None:
        self.parts.append((value, style))

    def obj(self, value: InlineObject, style: TextStyle) -> None:
        self.parts.append((value, style))
        if isinstance(value, Anchor):
            self.names.append(value.name)
        else:
            self.space = False

    def hard_break(self, style: TextStyle) -> None:
        self._trim()
        self.parts.append(("\n", style))
        self.space = True

    def _trim(self) -> None:
        for index in range(len(self.parts) - 1, -1, -1):
            value, style = self.parts[index]
            if isinstance(value, str):
                if value in (LRI, RLI, FSI, PDI):
                    continue
                if value.endswith(" "):
                    self.parts[index] = (value.rstrip(" "), style)
                return
            if not isinstance(value, Anchor):
                return

    def finish(self) -> list[tuple[Any, TextStyle]]:
        if not self.preserve:
            self._trim()
        return [
            (value, style)
            for value, style in self.parts
            if not (isinstance(value, str) and not value)
        ]

    def visible(self) -> bool:
        for value, _ in self.parts:
            if isinstance(value, str):
                if value.strip(" \n" + LRI + RLI + FSI + PDI):
                    return True
            elif not isinstance(value, Anchor):
                return True
        return False

    def plain(self) -> str:
        return "".join(value for value, _ in self.parts if isinstance(value, str))


def _line_drawer(line: Line, dx: float) -> Callable[[Page, float, float], None]:
    def draw(page: Page, x: float, y: float) -> None:
        line.draw(page, x + dx, y)

    return draw


def _ordinal(number: int, kind: str) -> str:
    if kind in ("a", "A") and number > 0:
        letters = ""
        value = number
        while value > 0:
            value, remainder = divmod(value - 1, 26)
            letters = chr(97 + remainder) + letters
        return letters.upper() if kind == "A" else letters
    if kind in ("i", "I") and 0 < number < 4000:
        numerals = (
            (1000, "m"),
            (900, "cm"),
            (500, "d"),
            (400, "cd"),
            (100, "c"),
            (90, "xc"),
            (50, "l"),
            (40, "xl"),
            (10, "x"),
            (9, "ix"),
            (5, "v"),
            (4, "iv"),
            (1, "i"),
        )
        out = ""
        value = number
        for amount, symbol in numerals:
            while value >= amount:
                out += symbol
                value -= amount
        return out.upper() if kind == "I" else out
    return str(number)


def _int(value: Any, default: int) -> int:
    try:
        return int(str(value))
    except (TypeError, ValueError):
        return default


def _float(value: Any, default: float) -> float:
    match = re.match(r"\s*([-+]?[0-9.]+)", str(value or ""))
    return float(match.group(1)) if match else default


def _hex(color: Color) -> str:
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02x}" for c in color)


def _plain(text: str) -> str:
    if "<" in text:
        return BeautifulSoup(text, "html.parser").get_text(" ", strip=True)
    return text
