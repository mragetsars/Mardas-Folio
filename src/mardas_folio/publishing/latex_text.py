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
    "\u2063": r"\allowbreak{}",
    "\u2192": r"\ensuremath{\rightarrow}",
    "\u2190": r"\ensuremath{\leftarrow}",
    "\u2194": r"\ensuremath{\leftrightarrow}",
    "\u21d2": r"\ensuremath{\Rightarrow}",
    "\u21d0": r"\ensuremath{\Leftarrow}",
    "\u21d4": r"\ensuremath{\Leftrightarrow}",
    "\u2191": r"\ensuremath{\uparrow}",
    "\u2193": r"\ensuremath{\downarrow}",
    "\u2713": r"\ensuremath{\checkmark}",
    "\u2717": r"\ensuremath{\times}",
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
_CONTROL = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff\ufffe\uffff"
    r"\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]"
)
_ARABIC_SCRIPT = re.compile(r"[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
_PERSIAN_DIGITS = "\u06f0-\u06f9"
_NEUTRAL_BREAK = re.compile(r"\s+")
_JOIN_CONTROLS = "\u200c\u200d"


def _strong(char: str) -> str:
    """Classify a character as strong right-to-left, strong left-to-right, or neutral.

    Arabic-script punctuation the Unicode algorithm calls neutral (the comma ، is a separator)
    stays neutral, so "Markdown، PDF" is one left-to-right phrase, as the PDF and the browser
    set it.
    """
    if char in _JOIN_CONTROLS:
        return "N"
    kind = unicodedata.bidirectional(char)
    if kind in _NEUTRAL_CLASSES:
        return "N"
    if kind in {"R", "AL", "AN"} or char in _PERSIAN_DIGITS_SET or _ARABIC_SCRIPT.match(char):
        return "R"
    if kind == "L":
        return "L"
    return "N"


_NEUTRAL_CLASSES = frozenset({"CS", "ES", "ET", "ON", "WS", "B", "S"})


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
    """Split text into strong-direction runs; neutrals between equal runs join them.

    Western digits after a left-to-right letter belong to its run, as in the Unicode algorithm
    (rule W7), so "v1.2" or "Python 3.12" inside Persian text stays one left-to-right phrase.
    """
    pieces: list[list[str]] = []
    last_strong = ""
    for index, char in enumerate(text):
        kind = _strong(char)
        if kind != "N":
            last_strong = kind
        elif last_strong == "L" and unicodedata.bidirectional(char) == "EN":
            kind = "L"
        if char in _JOIN_CONTROLS:
            left = text[index - 1] if index else ""
            right = text[index + 1] if index + 1 < len(text) else ""
            if (left and _strong(left) == "R") or (right and _strong(right) == "R"):
                kind = "R"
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
    """Whether the text needs the right-to-left languages and their typefaces."""
    return any(_strong(char) == "R" or _ARABIC_SCRIPT.match(char) for char in text)


def script_marks(encoded: str) -> str:
    """Arabic-script punctuation inside a left-to-right run keeps the Persian typeface."""
    return _ARABIC_SCRIPT.sub(lambda match: r"\textpersian{" + match.group() + "}", encoded)


def dominant_direction(text: str) -> Direction:
    """Choose a block direction from its first strong character, like HTML ``dir=auto``."""
    for char in text:
        kind = _strong(char)
        if kind != "N":
            return "rtl" if kind == "R" else "ltr"
    return "ltr"


def majority_direction(text: str, *, limit: int = 20000) -> Direction:
    """Choose the direction most of a document's letters belong to."""
    right = left = 0
    for char in text[:limit]:
        kind = _strong(char)
        right += kind == "R"
        left += kind == "L"
    return "rtl" if right > left else "ltr"


# A number set right to left. The Unicode algorithm keeps one whole across a point, comma, colon
# or slash (rule W4), and across a hyphen or plus sign as well where no Arabic-script letter comes
# before it (rules W2 and W4), as in a date isolated on its own. Under polyglossia's Persian,
# XeLaTeX split 3.14 at the point and printed 14.3, and bidi's \LR does not prevent it; only
# leaving the Persian language does, so such a number is set as English, like a Latin word.
# Persian digits split the same way (۳.۱۴ printed ۱۴.۳); the Latin font of an English run has
# none, so \foliopersiannumber sets them left to right in the Persian face.
_PERSIAN_NUMBER = r"[۰-۹]+(?:[.,:/٫٬][۰-۹]+)+"
_RTL_NUMBER = re.compile(rf"(?<![A-Za-z])[0-9]+(?:[.,:/][0-9]+)+|(?P<persian>{_PERSIAN_NUMBER})")
_EUROPEAN_NUMBER = re.compile(
    r"(?<![A-Za-z])[0-9]+(?:[-+.,:/][0-9]+)+|(?P<persian>[۰-۹]+(?:[-+.,:/٫٬][۰-۹]+)+)"
)


def _escape_numbers(value: str, pattern: re.Pattern[str]) -> str:
    parts, start = [], 0
    for match in pattern.finditer(value):
        parts.append(escape(value[start : match.start()]))
        command = r"\foliopersiannumber{" if match["persian"] else r"\textenglish{"
        parts.append(command + escape(match.group()) + "}")
        start = match.end()
    parts.append(escape(value[start:]))
    return "".join(parts)


_RTL_LETTER = re.compile(r"[֐-ࣿיִ-﷿ﹰ-ﻼ]")


def _first_rtl_letter(value: str) -> int:
    """Where the first right-to-left letter is: after it, numbers are Arabic numbers (rule W2)."""
    for index, char in enumerate(value):
        if unicodedata.bidirectional(char) in {"R", "AL"} and _RTL_LETTER.match(char):
            return index
    return len(value)


def inline(
    text: str,
    context: Direction,
    *,
    literal: bool = False,
    explicit: bool = False,
    european: bool = False,
) -> str:
    """Escape text and switch language for runs that differ from the surrounding direction.

    ``explicit`` marks every strong run, for text TeX copies into another context (contents,
    bookmarks, footnotes) where the surrounding language cannot be assumed. ``european`` says no
    Arabic-script letter precedes the text, so a hyphenated date also stays whole until one
    does (rule W2); a left-to-right word restores that.
    """
    result: list[str] = []
    for kind, value in runs(clean(text)):
        set_rtl = kind == "R" or (kind == "N" and context == "rtl")
        if set_rtl and not literal:
            split = _first_rtl_letter(value) if european else 0
            encoded = _escape_numbers(value[:split], _EUROPEAN_NUMBER) + _escape_numbers(
                value[split:], _RTL_NUMBER
            )
            european = european and split == len(value)
        else:
            encoded = escape(value, literal=literal)
            european = european or kind == "L"
        if not set_rtl:
            encoded = script_marks(encoded)
        if kind == "R" and (explicit or context == "ltr"):
            result.append(r"\textpersian{" + encoded + "}")
        elif kind == "L" and (explicit or context == "rtl"):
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
            token = "\u2063".join(token[i : i + every] for i in range(0, len(token), every))
        parts.append(token)
    return "".join(parts)
