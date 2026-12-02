"""Escape untrusted text and isolate script runs for XeLaTeX source."""

from __future__ import annotations

import re
import unicodedata
from typing import Literal

Direction = Literal["ltr", "rtl"]

_ESCAPES = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "#": r"\#",
    "$": r"\$",
    "%": r"\%",
    "&": r"\&",
    "_": r"\_",
    "^": r"\textasciicircum{}",
    "~": r"\textasciitilde{}",
    "\u00a0": "~",
    "\u2028": "\n",
    "\u2029": "\n\n",
}
# Characters that TeX would otherwise merge into ligatures or replace with typographic marks.
_LITERAL_ESCAPES = {
    '"': r"\textquotedbl{}",
    "'": r"\textquotesingle{}",
    "`": r"\textasciigrave{}",
    "<": r"\textless{}",
    ">": r"\textgreater{}",
    "|": r"\textbar{}",
}
_URL_ESCAPES = {"%": r"\%", "#": r"\#", "\\": r"\\", "{": r"\{", "}": r"\}"}
_HIGHLIGHT_ESCAPES = {
    "\\": r"\PYZbs{}",
    "{": r"\PYZob{}",
    "}": r"\PYZcb{}",
}
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff\ufffe\uffff]")
_PERSIAN_DIGITS = "\u06f0-\u06f9"
_NEUTRAL_BREAK = re.compile(r"\s+")


def _strong(char: str) -> str:
    """Classify a character as strong right-to-left, strong left-to-right, or neutral."""
    if char in "\u200c\u200d":
        return "N"
    kind = unicodedata.bidirectional(char)
    if kind in {"R", "AL", "AN"} or char in _PERSIAN_DIGITS_SET:
        return "R"
    if kind == "L":
        return "L"
    return "N"


_PERSIAN_DIGITS_SET = frozenset(chr(code) for code in range(0x06F0, 0x06FA))


def clean(text: str) -> str:
    """Drop characters TeX and Unicode cannot carry in a text file."""
    return _CONTROL.sub("", text)


def escape(text: str, *, literal: bool = False) -> str:
    """Escape TeX's active characters; ``literal`` also preserves ligature-prone punctuation."""
    table = {**_ESCAPES, **_LITERAL_ESCAPES} if literal else _ESCAPES
    return "".join(table.get(char, char) for char in clean(text))


def escape_url(url: str) -> str:
    """Escape a URL for the first argument of ``\\href``."""
    return "".join(_URL_ESCAPES.get(char, char) for char in clean(url))


def escape_highlight(text: str) -> str:
    """Escape text inside a Pygments-compatible ``Verbatim`` environment."""
    return "".join(_HIGHLIGHT_ESCAPES.get(char, char) for char in clean(text))


def runs(text: str) -> list[tuple[str, str]]:
    """Split text into strong-direction runs; neutrals between equal runs join them."""
    pieces: list[list[str]] = []
    for char in text:
        kind = _strong(char)
        if pieces and pieces[-1][0] == kind:
            pieces[-1][1] += char
        else:
            pieces.append([kind, char])
    merged: list[list[str]] = []
    for index, (kind, value) in enumerate(pieces):
        if (
            kind == "N"
            and merged
            and index + 1 < len(pieces)
            and merged[-1][0] != "N"
            and merged[-1][0] == pieces[index + 1][0]
        ):
            merged[-1][1] += value
            continue
        if merged and merged[-1][0] == kind:
            merged[-1][1] += value
        else:
            merged.append([kind, value])
    return [(kind, value) for kind, value in merged]


def has_rtl(text: str) -> bool:
    return any(_strong(char) == "R" for char in text)


def dominant_direction(text: str) -> Direction:
    """Choose a block direction from its first strong character, like HTML ``dir=auto``."""
    for char in text:
        kind = _strong(char)
        if kind != "N":
            return "rtl" if kind == "R" else "ltr"
    return "ltr"


def inline(text: str, context: Direction, *, literal: bool = False) -> str:
    """Escape text and switch language for runs against the surrounding direction."""
    result: list[str] = []
    for kind, value in runs(clean(text)):
        encoded = escape(value, literal=literal)
        if kind == "R" and context == "ltr":
            result.append(r"\textpersian{" + encoded + "}")
        elif kind == "L" and context == "rtl":
            result.append(r"\textenglish{" + encoded + "}")
        else:
            result.append(encoded)
    return "".join(result)


_PLAIN_COMMAND = re.compile(r"\\[A-Za-z]+\*?|\\.|[{}$^_~#&%]")


def plain(text: str) -> str:
    """Whitespace-normalized text suitable for PDF bookmark strings."""
    return _NEUTRAL_BREAK.sub(" ", clean(text)).strip()


def breakable(text: str, *, every: int = 24) -> str:
    """Allow a break inside long unspaced tokens so literal text cannot overflow a line."""
    parts = []
    for token in re.split(r"(\s+)", text):
        if len(token) > every and not token.isspace():
            token = r"\allowbreak{}".join(token[i : i + every] for i in range(0, len(token), every))
        parts.append(token)
    return "".join(parts)
