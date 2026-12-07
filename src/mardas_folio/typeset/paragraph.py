"""Paragraph composition: font fallback, shaping, line breaking and bidi reordering."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass, field
from typing import Protocol

from . import bidi
from .canvas import BLACK, Color, GlyphRun, Page
from .fonts import Face, FontLibrary, Glyph, library
from .linebreak import BOX, GLUE, INFINITY, PENALTY, Items, break_lines, greedy_breaks

OBJECT = "￼"
HARD_BREAK = " "
_SPACES = frozenset("             　\t")
_NO_BREAK_SPACES = frozenset("   ")
_BREAK_AFTER = frozenset("‐–—​/")
_FALLBACK_FAMILIES = (
    "Libertinus Serif",
    "Vazirmatn",
    "Noto Naskh Arabic",
    "Libertinus Math",
    "IBM Plex Sans",
    "IBM Plex Mono",
)
_SYNTHETIC_SLANT = 0.2


class InlineObject(Protocol):
    width: float
    ascent: float
    descent: float

    def draw(self, page: Page, x: float, baseline: float) -> None: ...


@dataclass(frozen=True, slots=True)
class TextStyle:
    """Character formatting; ``family`` serves Latin and other scripts, ``rtl_family`` Arabic and Hebrew."""

    family: str
    rtl_family: str
    size: float
    weight: int = 400
    italic: bool = False
    color: Color = BLACK
    underline: bool = False
    strike: bool = False
    link: str | None = None
    rise: float = 0.0
    background: Color | None = None
    language: str | None = None
    features: tuple[tuple[str, bool], ...] = ()
    border: Color | None = None

    def derive(self, **changes: object) -> TextStyle:
        values = {name: getattr(self, name) for name in self.__slots__}
        values.update(changes)
        return TextStyle(**values)  # type: ignore[arg-type]


@dataclass(slots=True)
class Anchor:
    """A zero-width inline destination."""

    name: str
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def draw(self, page: Page, x: float, baseline: float) -> None:
        page.dest(self.name, x, baseline)


@dataclass(slots=True)
class _Piece:
    start: int
    end: int
    style: TextStyle
    level: int
    face: Face | None
    synthetic: bool
    glyphs: tuple[Glyph, ...] = ()
    width: float = 0.0
    obj: InlineObject | None = None
    text: str = ""


@dataclass(slots=True)
class _Space:
    style: TextStyle
    index: int
    width: float
    face: Face | None = None


@dataclass(slots=True)
class Placed:
    """One element of a composed line, positioned from the line's left edge."""

    x: float
    width: float
    style: TextStyle
    run: GlyphRun | None = None
    obj: InlineObject | None = None
    is_space: bool = False


@dataclass(slots=True)
class Line:
    width: float
    ascent: float
    descent: float
    items: list[Placed] = field(default_factory=list)
    offset: float = 0.0

    @property
    def height(self) -> float:
        return self.ascent + self.descent

    def draw(self, page: Page, x: float, top: float) -> None:
        baseline = top + self.ascent
        left = x + self.offset
        items = self.items
        index = 0
        while index < len(items):
            style = items[index].style
            if style.background is not None or style.border is not None:
                end = index
                while (
                    end + 1 < len(items)
                    and items[end + 1].style.background == style.background
                    and items[end + 1].style.border == style.border
                ):
                    end += 1
                while end > index and items[end].is_space:
                    end -= 1
                start_x = left + items[index].x
                width = items[end].x + items[end].width - items[index].x
                pad = style.size * 0.06
                page.rect(
                    start_x - pad,
                    baseline - style.size * 0.82,
                    width + 2 * pad,
                    style.size * 1.08,
                    fill=style.background,
                    stroke=style.border,
                    line_width=0.4 if style.border else 0.0,
                    radius=style.size * 0.18,
                )
                index = end + 1
            else:
                index += 1
        for item in items:
            if item.run is not None:
                page.text(left + item.x, baseline - item.style.rise, item.run)
            elif item.obj is not None:
                item.obj.draw(page, left + item.x, baseline - item.style.rise)
        self._decorate(page, left, baseline)

    def _decorate(self, page: Page, left: float, baseline: float) -> None:
        items = self.items
        index = 0
        while index < len(items):
            style = items[index].style
            end = index
            while end + 1 < len(items) and items[end + 1].style is style:
                end += 1
            while end > index and items[end].is_space:
                end -= 1
            if items[index].is_space and end == index:
                index += 1
                continue
            x0 = left + items[index].x
            x1 = left + items[end].x + items[end].width
            y = baseline - style.rise
            if style.underline:
                page.line(
                    x0,
                    y + style.size * 0.12,
                    x1,
                    y + style.size * 0.12,
                    color=style.color,
                    width=max(0.4, style.size * 0.055),
                )
            if style.strike:
                page.line(
                    x0,
                    y - style.size * 0.28,
                    x1,
                    y - style.size * 0.28,
                    color=style.color,
                    width=max(0.4, style.size * 0.055),
                )
            if style.link:
                page.link(x0, y - style.size * 0.85, x1 - x0, style.size * 1.15, style.link)
            index = end + 1


@dataclass(slots=True)
class Paragraph:
    lines: list[Line]
    min_width: float
    max_width: float
    direction: str

    @property
    def height(self) -> float:
        return sum(line.height for line in self.lines)


def _script_class(char: str) -> str:
    code = ord(char)
    if (
        0x0590 <= code <= 0x08FF
        or 0xFB1D <= code <= 0xFDFF
        or 0xFE70 <= code <= 0xFEFF
        or 0x10E60 <= code <= 0x10E7F
        or 0x1EE00 <= code <= 0x1EEFF
    ):
        category = unicodedata.category(char)
        return "inherit" if category in ("Mn", "Me") else "rtl"
    category = unicodedata.category(char)
    if category in ("Mn", "Me", "Cf"):
        return "inherit"
    if category[0] in "PSZNC":
        return "common"
    return "letter"


class Composer:
    """Turns styled inline content into lines of positioned glyph runs."""

    def __init__(self, fonts: FontLibrary | None = None) -> None:
        self.fonts = fonts or library()
        self._face_cache: dict[tuple[str, int, bool], tuple[Face, bool]] = {}

    def face_for(self, family: str, weight: int, italic: bool) -> tuple[Face, bool]:
        key = (family, weight, italic)
        cached = self._face_cache.get(key)
        if cached is None:
            try:
                cached = self.fonts.face(family, weight, italic)
            except KeyError:
                cached = self.fonts.face("Libertinus Serif", weight, italic)
            self._face_cache[key] = cached
        return cached

    def _choose(self, char: str, style: TextStyle, prefer_rtl: bool) -> tuple[Face, bool]:
        families = (
            (style.rtl_family, style.family) if prefer_rtl else (style.family, style.rtl_family)
        )
        for family in (*families, *self.fonts.fallbacks, *_FALLBACK_FAMILIES):
            face, synthetic = self.face_for(family, style.weight, style.italic)
            if face.covers(char):
                if face.family in (style.rtl_family,) and _script_class(char) == "rtl":
                    synthetic = False
                return face, synthetic
        return self.face_for(families[0], style.weight, style.italic)

    def strut(
        self, style: TextStyle, line_height: float, *, rtl: bool = False
    ) -> tuple[float, float]:
        """A line's least extent: the paragraph's own font, the right-to-left one when it reads so."""
        face, _ = self.face_for(
            style.rtl_family if rtl else style.family, style.weight, style.italic
        )
        return _half_leading(face, style.size, line_height)

    def compose(
        self,
        content: list[tuple[str, TextStyle] | tuple[InlineObject, TextStyle]],
        width: float,
        *,
        base_style: TextStyle,
        align: str = "start",
        direction: str | None = None,
        line_height: float = 1.4,
        indent: float = 0.0,
        justify_last: bool = False,
    ) -> Paragraph:
        text_parts: list[str] = []
        styles: list[TextStyle] = []
        objects: dict[int, InlineObject] = {}
        position = 0
        for value, style in content:
            if isinstance(value, str):
                if not value:
                    continue
                text_parts.append(value)
                styles.extend([style] * len(value))
                position += len(value)
            else:
                text_parts.append(OBJECT)
                styles.append(style)
                objects[position] = value
                position += 1
        text = "".join(text_parts)
        paragraph = bidi.resolve(text, None if direction in (None, "auto") else direction)
        base_dir = "rtl" if paragraph.base else "ltr"
        if not text:
            ascent, descent = self.strut(base_style, line_height, rtl=bool(paragraph.base))
            return Paragraph([Line(0.0, ascent, descent)], 0.0, 0.0, base_dir)
        pieces = self._pieces(text, styles, objects, paragraph)
        justify = align == "justify"
        items, payload = self._items(text, pieces, justify)
        first_width = max(1.0, width - indent)

        def line_width(line: int) -> float:
            return first_width if line == 0 else width

        min_width, max_width = _content_widths(items)
        if max_width <= first_width and not any(
            kind == PENALTY and pen == -INFINITY
            for kind, pen in zip(items.kinds[:-1], items.penalties[:-1], strict=True)
        ):
            breaks: list[int] | None = [len(items) - 1]
        else:
            em = base_style.size
            breaks = break_lines(
                items,
                line_width,
                tolerance=2.0 if justify else 4.0,
                line_stretch=0.0 if justify else 2.5 * em,
            )
            if breaks is None:
                breaks = break_lines(
                    items,
                    line_width,
                    tolerance=20.0,
                    line_stretch=0.0 if justify else 4 * em,
                )
            if breaks is None:
                breaks = greedy_breaks(items, line_width)
        lines = self._lines(
            text,
            paragraph,
            items,
            payload,
            breaks,
            line_width,
            align=align,
            base_dir=base_dir,
            line_height=line_height,
            base_style=base_style,
            indent=indent,
            justify_last=justify_last,
        )
        return Paragraph(lines, min_width + indent, max_width + indent, base_dir)

    def _pieces(
        self,
        text: str,
        styles: list[TextStyle],
        objects: dict[int, InlineObject],
        paragraph: bidi.BidiParagraph,
    ) -> list[_Piece | _Space | int]:
        """Split the text into shaped pieces, spaces and break markers (ints are hard breaks)."""
        levels = paragraph.levels
        out: list[_Piece | _Space | int] = []
        current: _Piece | None = None
        previous_face: tuple[Face, bool] | None = None
        previous_style: TextStyle | None = None
        count = len(text)
        for index, char in enumerate(text):
            style = styles[index]
            if style is not previous_style:
                previous_face = None
                previous_style = style
            if index in objects:
                current = None
                out.append(
                    _Piece(index, index + 1, style, levels[index], None, False, obj=objects[index])
                )
                continue
            if char == HARD_BREAK or char == "\n":
                current = None
                out.append(index)
                continue
            if char in _SPACES and char not in _NO_BREAK_SPACES:
                current = None
                face = (previous_face or self.face_for(style.family, style.weight, False))[0]
                width = face.space_advance * style.size / face.upem
                if char == "\t":
                    width *= 4
                elif char == "　" or char == " ":
                    width = style.size
                out.append(_Space(style, index, width, face))
                continue
            kind = _script_class(char)
            if kind in ("common", "inherit") and previous_face is not None:
                if kind == "inherit" or previous_face[0].covers(char):
                    choice = previous_face
                else:
                    choice = self._choose(char, style, levels[index] & 1 == 1)
            elif kind in ("common", "inherit"):
                ahead = next(
                    (
                        text[j]
                        for j in range(index + 1, min(count, index + 24))
                        if _script_class(text[j]) in ("rtl", "letter")
                    ),
                    None,
                )
                prefer_rtl = _script_class(ahead) == "rtl" if ahead else bool(levels[index] & 1)
                choice = self._choose(char, style, prefer_rtl)
            else:
                choice = self._choose(char, style, kind == "rtl")
            previous_face = choice
            face, synthetic = choice
            level = levels[index]
            if (
                current is not None
                and current.style is style
                and current.face is face
                and current.level == level
                and current.synthetic == synthetic
            ):
                current.end = index + 1
            else:
                current = _Piece(index, index + 1, style, level, face, synthetic)
                out.append(current)
            if char in _BREAK_AFTER or (
                char in "-­" and 0 < index < count - 1 and text[index - 1].isalpha()
            ):
                current = None
                out.append(-1 - index)
        for item in out:
            if isinstance(item, _Piece) and item.obj is None and item.face is not None:
                item.text = text[item.start : item.end]
                rtl = bool(item.level & 1)
                item.glyphs = item.face.shape(
                    item.text,
                    rtl=rtl,
                    language=item.style.language,
                    features=item.style.features,
                )
                item.width = item.face.width(item.glyphs, item.style.size)
            elif isinstance(item, _Piece) and item.obj is not None:
                item.width = item.obj.width
        return out

    def _items(
        self, text: str, pieces: list[_Piece | _Space | int], justify: bool
    ) -> tuple[Items, list[object]]:
        items = Items.empty()
        payload: list[object] = []
        for position, piece in enumerate(pieces):
            if isinstance(piece, _Space):
                previous = pieces[position - 1] if position else None
                nonbreaking = text[piece.index] in _NO_BREAK_SPACES
                if nonbreaking or not isinstance(previous, _Piece):
                    items.add(PENALTY, 0.0, penalty=INFINITY)
                    payload.append(None)
                stretch = piece.width * 0.5 if justify else 0.0
                shrink = piece.width / 4 if justify else piece.width * 0.1
                items.add(GLUE, piece.width, stretch, shrink)
                payload.append(piece)
            elif isinstance(piece, int):
                if piece >= 0:
                    items.add(GLUE, 0.0, float(INFINITY) if not justify else float(INFINITY))
                    payload.append(None)
                    items.add(PENALTY, 0.0, penalty=-INFINITY)
                    payload.append("hard")
                else:
                    char = text[-1 - piece]
                    soft = char == "­"
                    width = 0.0
                    if soft:
                        prior = pieces[position - 1]
                        if isinstance(prior, _Piece) and prior.face is not None:
                            hyphen = prior.face.shape("-", rtl=False)
                            width = prior.face.width(hyphen, prior.style.size)
                    items.add(PENALTY, width, penalty=50.0, flagged=True)
                    payload.append("soft" if soft else None)
            else:
                items.add(BOX, piece.width)
                payload.append(piece)
        items.add(PENALTY, 0.0, penalty=INFINITY)
        payload.append(None)
        items.add(GLUE, 0.0, float(INFINITY))
        payload.append(None)
        items.add(PENALTY, 0.0, penalty=-INFINITY)
        payload.append("end")
        return items, payload

    def _lines(
        self,
        text: str,
        paragraph: bidi.BidiParagraph,
        items: Items,
        payload: list[object],
        breaks: list[int],
        line_width,
        *,
        align: str,
        base_dir: str,
        line_height: float,
        base_style: TextStyle,
        indent: float,
        justify_last: bool,
    ) -> list[Line]:
        lines: list[Line] = []
        start = 0
        strut = self.strut(base_style, line_height, rtl=base_dir == "rtl")
        for line_index, end in enumerate(breaks):
            while start < end and items.kinds[start] != BOX:
                start += 1
            members = [k for k in range(start, end) if items.kinds[k] != PENALTY]
            while members and items.kinds[members[-1]] == GLUE:
                members.pop()
            natural = sum(items.widths[k] for k in members)
            hyphen: _Piece | None = None
            if payload[end] == "soft":
                prior = next(
                    (payload[k] for k in reversed(members) if isinstance(payload[k], _Piece)),
                    None,
                )
                if isinstance(prior, _Piece) and prior.face is not None:
                    glyphs = prior.face.shape("-", rtl=False)
                    hyphen = _Piece(
                        prior.end,
                        prior.end,
                        prior.style,
                        prior.level,
                        prior.face,
                        prior.synthetic,
                        glyphs,
                        prior.face.width(glyphs, prior.style.size),
                        text="-",
                    )
                    natural += hyphen.width
            available = line_width(line_index)
            last = payload[end] in ("end", "hard")
            stretch = sum(items.stretch[k] for k in members if items.kinds[k] == GLUE)
            shrink = sum(items.shrink[k] for k in members if items.kinds[k] == GLUE)
            ratio = 0.0
            if natural > available and shrink > 0:
                ratio = max(-1.0, (available - natural) / shrink)
            elif align == "justify" and (not last or justify_last) and stretch > 0:
                ratio = (available - natural) / stretch
            elements: list[tuple[int, Placed]] = []
            line_levels: dict[int, int] = {}
            for k in members:
                value = payload[k]
                if isinstance(value, _Space):
                    width = items.widths[k] + (
                        ratio * items.stretch[k] if ratio > 0 else ratio * items.shrink[k]
                    )
                    level = paragraph.levels[value.index]
                    elements.append(
                        (
                            level,
                            Placed(
                                0.0, width, value.style, _space_run(value, level), is_space=True
                            ),
                        )
                    )
                elif isinstance(value, _Piece):
                    elements.append((value.level, self._placed(value)))
                    line_levels[k] = value.level
            if hyphen is not None:
                elements.append((hyphen.level, self._placed(hyphen)))
            levels = [level for level, _ in elements]
            if any(levels) or paragraph.base:
                order = bidi.visual_order(levels)
                ordered = [elements[i][1] for i in order]
            else:
                ordered = [placed for _, placed in elements]
            x = 0.0
            ascent, descent = strut
            for placed in ordered:
                placed.x = x
                x += placed.width
                if placed.run is not None and not placed.is_space:
                    a, d = _half_leading(placed.run.face, placed.style.size, line_height)
                    ascent = max(ascent, a + placed.style.rise)
                    descent = max(descent, d - placed.style.rise)
                elif placed.obj is not None:
                    ascent = max(ascent, placed.obj.ascent + placed.style.rise)
                    descent = max(descent, placed.obj.descent - placed.style.rise)
            content_width = x
            line_indent = indent if line_index == 0 else 0.0
            offset = _align_offset(
                align, base_dir, available, content_width, last and not justify_last
            )
            if base_dir == "ltr":
                offset += line_indent
            line = Line(content_width, ascent, descent, ordered, offset)
            lines.append(line)
            start = end + 1
        return lines

    def _placed(self, piece: _Piece) -> Placed:
        if piece.obj is not None:
            return Placed(0.0, piece.width, piece.style, obj=piece.obj)
        assert piece.face is not None
        run = GlyphRun(
            piece.face,
            piece.style.size,
            piece.glyphs,
            piece.style.color,
            piece.text,
            piece.synthetic,
            bool(piece.level & 1),
        )
        return Placed(0.0, piece.width, piece.style, run=run)


def _space_run(space: _Space, level: int) -> GlyphRun | None:
    """An invisible space glyph, so text extraction and search see word boundaries."""
    face = space.face
    gid = face.glyph(0x20) if face is not None else 0
    if face is None or not gid:
        return None
    glyph = Glyph(gid, 0, face.advance(gid), 0, 0)
    style = space.style
    return GlyphRun(face, style.size, (glyph,), style.color, " ", False, bool(level & 1))


def _align_offset(align: str, base_dir: str, available: float, width: float, last: bool) -> float:
    slack = available - width
    if align == "justify":
        align = "start"
    if align == "start":
        align = "right" if base_dir == "rtl" else "left"
    elif align == "end":
        align = "left" if base_dir == "rtl" else "right"
    if align == "right":
        return slack
    if align == "center":
        return slack / 2
    return 0.0


def _half_leading(face: Face, size: float, line_height: float) -> tuple[float, float]:
    ascent = face.ascender * size / face.upem
    descent = face.descender * size / face.upem
    leading = size * line_height - (ascent + descent)
    return ascent + leading / 2, descent + leading / 2


def _content_widths(items: Items) -> tuple[float, float]:
    """Return the widest unbreakable stretch and the widest unbroken line."""
    widest = 0.0
    current = 0.0
    longest = 0.0
    line = 0.0
    for index, kind in enumerate(items.kinds):
        if kind == BOX:
            current += items.widths[index]
            line += items.widths[index]
        elif kind == GLUE:
            if index > 0 and items.kinds[index - 1] == BOX:
                widest = max(widest, current)
                current = 0.0
            if items.stretch[index] < INFINITY:
                line += items.widths[index]
        elif items.penalties[index] < INFINITY:
            widest = max(widest, current)
            current = 0.0
            if items.penalties[index] == -INFINITY:
                longest = max(longest, line)
                line = 0.0
    return max(widest, current), max(longest, line)


def synthetic_slant() -> float:
    return _SYNTHETIC_SLANT
