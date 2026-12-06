"""TeX-style math layout driven by the OpenType MATH table of the math font."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import uharfbuzz

from . import mathparse as mp
from .canvas import BLACK, Color, GlyphRun, Page
from .fonts import Face, Glyph

hb: Any = uharfbuzz

D, T, S, SS = 0, 1, 2, 3
# TeX's inter-atom spacing in mu; a negative value applies only in display and text styles.
_KINDS = ("ord", "op", "bin", "rel", "open", "close", "punct", "inner")
_TABLE = (
    (0, 3, -4, -5, 0, 0, 0, -3),
    (3, 3, 0, -5, 0, 0, 0, -3),
    (-4, -4, 0, 0, -4, 0, 0, -4),
    (-5, -5, 0, 0, -5, 0, 0, -5),
    (0, 0, 0, 0, 0, 0, 0, 0),
    (0, 3, -4, -5, 0, 0, 0, -3),
    (-3, -3, 0, -3, -3, -3, -3, -3),
    (-3, 3, -4, -5, -3, 0, -3, -3),
)
_NEGATED = {
    "=": "≠", "∈": "∉", "⊂": "⊄", "⊃": "⊅", "≤": "≰", "≥": "≱", "∼": "≁", "≡": "≢",
    "<": "≮", ">": "≯", "∃": "∄", "⊆": "⊈", "⊇": "⊉", "≈": "≉", "∣": "∤", "∥": "∦",
}  # fmt: skip
_SCRIPT_EXCEPTIONS = {"B": "ℬ", "E": "ℰ", "F": "ℱ", "H": "ℋ", "I": "ℐ", "L": "ℒ", "M": "ℳ",
                      "R": "ℛ", "e": "ℯ", "g": "ℊ", "o": "ℴ"}  # fmt: skip
_FRAKTUR_EXCEPTIONS = {"C": "ℭ", "H": "ℌ", "I": "ℑ", "R": "ℜ", "Z": "ℨ"}
_DOUBLE_EXCEPTIONS = {"C": "ℂ", "H": "ℍ", "N": "ℕ", "P": "ℙ", "Q": "ℚ", "R": "ℝ", "Z": "ℤ"}
_LATIN = {
    "bold": (0x1D400, 0x1D41A, 0x1D7CE),
    "italic": (0x1D434, 0x1D44E, None),
    "bolditalic": (0x1D468, 0x1D482, 0x1D7CE),
    "script": (0x1D49C, 0x1D4B6, None),
    "fraktur": (0x1D504, 0x1D51E, None),
    "double": (0x1D538, 0x1D552, 0x1D7D8),
    "sans": (0x1D5A0, 0x1D5BA, 0x1D7E2),
    "mono": (0x1D670, 0x1D68A, 0x1D7F6),
}
_GREEK = {
    "italic": (0x1D6E2, 0x1D6FC),
    "bold": (0x1D6A8, 0x1D6C2),
    "bolditalic": (0x1D71C, 0x1D736),
}
_GREEK_VARIANTS = {"ϵ": 0, "ϑ": 1, "ϰ": 2, "ϕ": 3, "ϱ": 4, "ϖ": 5}
_DELIMITER_SIZES = {1: 1.2, 2: 1.8, 3: 2.4, 4: 3.0}


def math_char(char: str, variant: str) -> str:
    """Map a letter or digit to its Mathematical Alphanumeric Symbols form."""
    if len(char) != 1 or variant in ("upright", ""):
        return char
    if char.isascii() and char.isalpha():
        if variant == "italic" and char == "h":
            return "ℎ"
        if variant == "script" and char in _SCRIPT_EXCEPTIONS:
            return _SCRIPT_EXCEPTIONS[char]
        if variant == "fraktur" and char in _FRAKTUR_EXCEPTIONS:
            return _FRAKTUR_EXCEPTIONS[char]
        if variant == "double" and char in _DOUBLE_EXCEPTIONS:
            return _DOUBLE_EXCEPTIONS[char]
        bases = _LATIN.get(variant)
        if bases is None:
            return char
        if char.isupper():
            return chr(bases[0] + ord(char) - 65)
        return chr(bases[1] + ord(char) - 97)
    if char.isascii() and char.isdigit():
        bases = _LATIN.get(variant)
        if bases is None or bases[2] is None:
            return char
        return chr(bases[2] + ord(char) - 48)
    greek = _GREEK.get(variant)
    if greek is not None:
        code = ord(char)
        if 0x391 <= code <= 0x3A9:
            return chr(greek[0] + code - 0x391)
        if 0x3B1 <= code <= 0x3C9:
            return chr(greek[1] + code - 0x3B1)
        if variant == "italic" and char in _GREEK_VARIANTS:
            return chr(0x1D716 + _GREEK_VARIANTS[char])
    return char


@dataclass(slots=True)
class MBox:
    """A math box in points; ``y`` of children grows upwards from the baseline."""

    width: float = 0.0
    height: float = 0.0
    depth: float = 0.0
    items: list = field(default_factory=list)
    italic: float = 0.0
    kind: str = "ord"
    accent: float | None = None
    glyph: bool = False

    def place(self, x: float, y: float, child: MBox) -> None:
        self.items.append(("box", x, y, child))


class MathFont:
    """The MATH table, glyph variants and metrics of one math font."""

    def __init__(self, face: Face) -> None:
        self.face = face
        self.font = face.hb_font
        self.upem = face.upem
        self.constants: dict[str, float] = {}
        for member in hb.OTMathConstant:
            self.constants[member.name] = float(self.font.get_math_constant(member))
        self._ssty: dict[tuple[str, int], int] = {}
        self._extents: dict[int, tuple[float, float, float, float]] = {}

    def c(self, name: str) -> float:
        return self.constants.get(name, 0.0)

    def gid(self, char: str, level: int = 0) -> int:
        if level <= 0:
            return self.face.glyph(ord(char))
        key = (char, level)
        cached = self._ssty.get(key)
        if cached is None:
            buffer = hb.Buffer()
            buffer.add_str(char)
            buffer.guess_segment_properties()
            hb.shape(self.font, buffer, {"ssty": level})
            infos = buffer.glyph_infos
            cached = infos[0].codepoint if len(infos) == 1 else self.face.glyph(ord(char))
            self._ssty[key] = cached
        return cached

    def extents(self, gid: int) -> tuple[float, float, float, float]:
        """Ink box as (x_min, x_max, height above baseline, depth below)."""
        cached = self._extents.get(gid)
        if cached is None:
            ext = self.font.get_glyph_extents(gid)
            if ext is None:
                cached = (0.0, float(self.face.advance(gid)), 0.0, 0.0)
            else:
                cached = (
                    float(ext.x_bearing),
                    float(ext.x_bearing + ext.width),
                    float(ext.y_bearing),
                    float(-(ext.y_bearing + ext.height)),
                )
            self._extents[gid] = cached
        return cached

    def italic(self, gid: int) -> float:
        return float(self.font.get_math_glyph_italics_correction(gid))

    def top_accent(self, gid: int) -> float:
        return float(self.font.get_math_glyph_top_accent_attachment(gid))

    def variants(self, gid: int, vertical: bool) -> list:
        return list(self.font.get_math_glyph_variants(gid, "btt" if vertical else "ltr"))

    def assembly(self, gid: int, vertical: bool) -> list:
        parts, _italic = self.font.get_math_glyph_assembly(gid, "btt" if vertical else "ltr")
        return list(parts)

    def min_overlap(self, vertical: bool) -> float:
        return float(self.font.get_math_min_connector_overlap("btt" if vertical else "ltr"))


TextBox = Callable[[str, float, bool, bool, Color], MBox]


class MathLayout:
    """Lays out a parsed formula at a base size."""

    def __init__(self, font: MathFont, size: float, color: Color, text_box: TextBox) -> None:
        self.font = font
        self.size = size
        self.color = color
        self.text_box = text_box
        self.unknown: set[str] = set()
        script = font.c("SCRIPT_PERCENT_SCALE_DOWN") or 70.0
        scriptscript = font.c("SCRIPT_SCRIPT_PERCENT_SCALE_DOWN") or 50.0
        self.scales = (1.0, 1.0, script / 100, scriptscript / 100)

    # Units ------------------------------------------------------------------
    def fs(self, style: int) -> float:
        return self.size * self.scales[style]

    def u(self, value: float, style: int) -> float:
        """Font units of the math font at ``style``'s size, in points."""
        return value * self.fs(style) / self.font.upem

    def k(self, name: str, style: int) -> float:
        return self.u(self.font.c(name), style)

    def axis(self, style: int) -> float:
        return self.k("AXIS_HEIGHT", style)

    @staticmethod
    def sup_style(style: int) -> int:
        return S if style <= T else SS

    @staticmethod
    def frac_style(style: int) -> int:
        return (T, S, SS, SS)[style]

    # Glyphs -----------------------------------------------------------------
    def glyph_box(self, gid: int, style: int, text: str, color: Color, kind: str = "ord") -> MBox:
        x_min, x_max, height, depth = self.font.extents(gid)
        scale = self.fs(style) / self.font.upem
        box = MBox(
            width=self.font.face.advance(gid) * scale,
            height=height * scale,
            depth=depth * scale,
            items=[("g", 0.0, 0.0, self.fs(style), gid, text, color)],
            italic=self.font.italic(gid) * scale,
            kind=kind,
            glyph=True,
        )
        accent = self.font.top_accent(gid)
        box.accent = accent * scale if accent else box.width / 2
        if box.width == 0 and x_max > x_min:
            box.width = 0.0
        return box

    def char_box(self, char: str, style: int, color: Color, kind: str = "ord") -> MBox:
        level = 0 if style <= T else (1 if style == S else 2)
        gid = self.font.gid(char, level)
        if gid == 0:
            return self.text_box(char, self.fs(style), False, False, color)
        return self.glyph_box(gid, style, char, color, kind)

    # Lists ------------------------------------------------------------------
    def hlist(self, nodes: list, style: int, cramped: bool, color: Color | None = None) -> MBox:
        color = color or self.color
        boxes: list[MBox] = []
        current_style = style
        for node in nodes:
            if isinstance(node, mp.StyleChange):
                current_style = node.style
                continue
            if isinstance(node, mp.Colored):
                child = self.hlist(node.body, current_style, cramped, node.color)
                boxes.append(child)
                continue
            box = self.node(node, current_style, cramped, color)
            if box is not None:
                boxes.append(box)
        _fix_binaries(boxes)
        out = MBox(kind="ord")
        x = 0.0
        previous: MBox | None = None
        for box in boxes:
            if previous is not None:
                x += self._space(previous.kind, box.kind, current_style)
            out.place(x, 0.0, box)
            x += box.width
            out.height = max(out.height, box.height)
            out.depth = max(out.depth, box.depth)
            previous = box
        out.width = x
        if len(boxes) == 1:
            only = boxes[0]
            out.italic, out.kind, out.accent, out.glyph = (
                only.italic,
                only.kind,
                only.accent,
                only.glyph,
            )
        elif boxes:
            out.italic = boxes[-1].italic
        return out

    def _space(self, left: str, right: str, style: int) -> float:
        if left not in _KINDS or right not in _KINDS:
            return 0.0
        value = _TABLE[_KINDS.index(left)][_KINDS.index(right)]
        if value < 0:
            if style >= S:
                return 0.0
            value = -value
        return value * self.fs(style) / 18

    # Nodes ------------------------------------------------------------------
    def node(self, node: object, style: int, cramped: bool, color: Color) -> MBox | None:
        if isinstance(node, mp.Sym):
            return self.char_box(
                math_char(node.char, node.variant), style, node.color or color, node.kind
            )
        if isinstance(node, mp.Group):
            box = self.hlist(node.items, style, cramped, color)
            if node.kind != "ord":
                box.kind = node.kind
            elif len(node.items) != 1:
                box.kind = "ord"
            return box
        if isinstance(node, mp.Scripts):
            return self.scripts(node, style, cramped, color)
        if isinstance(node, mp.Frac):
            return self.fraction(node, style, cramped, color)
        if isinstance(node, mp.Root):
            return self.root(node, style, cramped, color)
        if isinstance(node, mp.Fenced):
            return self.fenced(node, style, cramped, color)
        if isinstance(node, mp.BigOp):
            return self.big_op(node, style, color)
        if isinstance(node, mp.OpName):
            return self.op_name(node.text, style, color)
        if isinstance(node, mp.Accent):
            return self.accent(node, style, cramped, color)
        if isinstance(node, mp.Bar):
            return self.bar(node, style, cramped, color)
        if isinstance(node, mp.Brace):
            return self.brace(node, style, cramped, color)
        if isinstance(node, mp.Stack):
            return self.stack(node, style, cramped, color)
        if isinstance(node, mp.Text):
            return self.text(node, style, color)
        if isinstance(node, mp.Space):
            return MBox(width=node.mu * self.fs(style) / 18, kind="space")
        if isinstance(node, mp.Array):
            return self.array(node, style, color)
        if isinstance(node, mp.SizedDelim):
            box = self.delimiter(
                node.char, _DELIMITER_SIZES[node.size] * self.fs(style), style, color
            )
            box.kind = node.kind
            return box
        if isinstance(node, mp.Boxed):
            return self.boxed(node, style, cramped, color)
        if isinstance(node, mp.Phantom):
            inner = self.hlist(node.body, style, cramped, color)
            return MBox(
                width=inner.width if node.horizontal else 0.0,
                height=inner.height if node.vertical else 0.0,
                depth=inner.depth if node.vertical else 0.0,
            )
        if isinstance(node, mp.Negated):
            return self.negated(node, style, cramped, color)
        if isinstance(node, mp.Middle):
            return self.char_box(node.char, style, color, "rel") if node.char else None
        return None

    def text(self, node: mp.Text, style: int, color: Color) -> MBox:
        """Upright text; spaces at either end keep their width, as in TeX's \\text."""
        core = " ".join(node.text.split())
        space = 0.25 * self.fs(style)
        lead = space if node.text[:1].isspace() else 0.0
        trail = space if node.text[-1:].isspace() and core else 0.0
        box = self.text_box(core, self.fs(style), node.bold, node.italic, color) if core else MBox()
        out = MBox(width=lead + box.width + trail, height=box.height, depth=box.depth, kind="ord")
        out.place(lead, 0.0, box)
        return out

    def scripts(self, node: mp.Scripts, style: int, cramped: bool, color: Color) -> MBox:
        base_node = node.base
        limits = node.limits
        if isinstance(base_node, mp.BigOp):
            if limits is None:
                limits = style == D and not base_node.integral
            base = self.big_op(base_node, style, color)
        elif isinstance(base_node, mp.OpName):
            if limits is None:
                limits = base_node.limits and style == D
            base = self.op_name(base_node.text, style, color)
        else:
            base = self.node(base_node, style, cramped, color) or MBox()
            limits = bool(limits) and base.kind == "op"
        script_style = self.sup_style(style)
        sup = self.hlist(node.sup, script_style, cramped, color) if node.sup is not None else None
        sub = self.hlist(node.sub, script_style, True, color) if node.sub is not None else None
        if limits:
            return self._limits(base, sup, sub, style)
        out = MBox(kind=base.kind)
        out.place(0.0, 0.0, base)
        out.width = base.width
        out.height, out.depth = base.height, base.depth
        if base.glyph and base.kind != "op":
            sup_shift_min = sub_shift_min = 0.0
        else:
            sup_shift_min = base.height - self.k("SUPERSCRIPT_BASELINE_DROP_MAX", script_style)
            sub_shift_min = base.depth + self.k("SUBSCRIPT_BASELINE_DROP_MIN", script_style)
        integral = isinstance(base_node, mp.BigOp) and base_node.integral
        italic = base.italic
        sup_x = base.width + (0.0 if integral and sub is not None and False else italic)
        sub_x = base.width - (italic if integral else 0.0)
        if base.kind == "op" and not integral:
            sup_x = base.width
        shift_up = shift_down = 0.0
        if sup is not None:
            up_name = "SUPERSCRIPT_SHIFT_UP_CRAMPED" if cramped else "SUPERSCRIPT_SHIFT_UP"
            shift_up = max(
                sup_shift_min,
                self.k(up_name, style),
                sup.depth + self.k("SUPERSCRIPT_BOTTOM_MIN", style),
            )
        if sub is not None:
            shift_down = max(sub_shift_min, self.k("SUBSCRIPT_SHIFT_DOWN", style))
            if sup is None:
                shift_down = max(shift_down, sub.height - self.k("SUBSCRIPT_TOP_MAX", style))
        if sup is not None and sub is not None:
            gap = (shift_up - sup.depth) - (sub.height - shift_down)
            minimum = self.k("SUB_SUPERSCRIPT_GAP_MIN", style)
            if gap < minimum:
                shift_down += minimum - gap
                limit = self.k("SUPERSCRIPT_BOTTOM_MAX_WITH_SUBSCRIPT", style)
                delta = limit - (shift_up - sup.depth)
                if delta > 0:
                    shift_up += delta
                    shift_down -= delta
        extent = 0.0
        if sup is not None:
            out.place(sup_x, shift_up, sup)
            out.height = max(out.height, shift_up + sup.height)
            extent = max(extent, sup_x + sup.width)
        if sub is not None:
            out.place(sub_x, -shift_down, sub)
            out.depth = max(out.depth, shift_down + sub.depth)
            extent = max(extent, sub_x + sub.width)
        out.width = max(base.width, extent) + self.k("SPACE_AFTER_SCRIPT", style)
        return out

    def _limits(self, base: MBox, sup: MBox | None, sub: MBox | None, style: int) -> MBox:
        width = max(base.width, sup.width if sup else 0.0, sub.width if sub else 0.0)
        out = MBox(kind="op", width=width)
        out.place((width - base.width) / 2, 0.0, base)
        out.height, out.depth = base.height, base.depth
        italic = base.italic
        if sup is not None:
            rise = base.height + max(
                self.k("UPPER_LIMIT_BASELINE_RISE_MIN", style),
                self.k("UPPER_LIMIT_GAP_MIN", style) + sup.depth,
            )
            out.place((width - sup.width) / 2 + italic / 2, rise, sup)
            out.height = rise + sup.height
        if sub is not None:
            drop = base.depth + max(
                self.k("LOWER_LIMIT_BASELINE_DROP_MIN", style),
                self.k("LOWER_LIMIT_GAP_MIN", style) + sub.height,
            )
            out.place((width - sub.width) / 2 - italic / 2, -drop, sub)
            out.depth = drop + sub.depth
        return out

    def big_op(self, node: mp.BigOp, style: int, color: Color) -> MBox:
        gid = self.font.gid(node.char)
        if gid == 0:
            return self.text_box(node.char, self.fs(style), False, False, color)
        if style == D:
            minimum = self.font.c("DISPLAY_OPERATOR_MIN_HEIGHT")
            for variant in self.font.variants(gid, True):
                gid = variant.glyph
                if variant.advance >= minimum:
                    break
        box = self.glyph_box(gid, style, node.char, color, "op")
        shift = self.axis(style) - (box.height - box.depth) / 2
        out = MBox(width=box.width, height=box.height + shift, depth=box.depth - shift, kind="op")
        out.place(0.0, shift, box)
        out.italic = box.italic
        return out

    def op_name(self, text: str, style: int, color: Color) -> MBox:
        box = self.hlist(
            [mp.Sym(char, "ord", "upright") for char in text if char != " "], style, False, color
        )
        box.kind = "op"
        box.glyph = False
        box.italic = 0.0
        return box

    def fraction(self, node: mp.Frac, style: int, cramped: bool, color: Color) -> MBox:
        if node.style == "display":
            style = D
        elif node.style == "text" and style == D:
            style = T
        inner = self.frac_style(style)
        num = self.hlist(node.num, inner, cramped, color)
        den = self.hlist(node.den, inner, True, color)
        axis = self.axis(style)
        display = style == D
        if node.bar:
            thickness = self.k("FRACTION_RULE_THICKNESS", style)
            up = self.k(
                "FRACTION_NUMERATOR_DISPLAY_STYLE_SHIFT_UP"
                if display
                else "FRACTION_NUMERATOR_SHIFT_UP",
                style,
            )
            down = self.k(
                "FRACTION_DENOMINATOR_DISPLAY_STYLE_SHIFT_DOWN"
                if display
                else "FRACTION_DENOMINATOR_SHIFT_DOWN",
                style,
            )
            gap_num = self.k(
                "FRACTION_NUM_DISPLAY_STYLE_GAP_MIN" if display else "FRACTION_NUMERATOR_GAP_MIN",
                style,
            )
            gap_den = self.k(
                "FRACTION_DENOM_DISPLAY_STYLE_GAP_MIN"
                if display
                else "FRACTION_DENOMINATOR_GAP_MIN",
                style,
            )
            up = max(up, axis + thickness / 2 + gap_num + num.depth)
            down = max(down, den.height + gap_den - axis + thickness / 2)
        else:
            thickness = 0.0
            up = self.k(
                "STACK_TOP_DISPLAY_STYLE_SHIFT_UP" if display else "STACK_TOP_SHIFT_UP", style
            )
            down = self.k(
                "STACK_BOTTOM_DISPLAY_STYLE_SHIFT_DOWN" if display else "STACK_BOTTOM_SHIFT_DOWN",
                style,
            )
            minimum = self.k("STACK_DISPLAY_STYLE_GAP_MIN" if display else "STACK_GAP_MIN", style)
            gap = (up - num.depth) - (den.height - down)
            if gap < minimum:
                up += (minimum - gap) / 2
                down += (minimum - gap) / 2
        pad = 0.12 * self.fs(style)
        width = max(num.width, den.width) + 2 * pad
        out = MBox(width=width, kind="inner")
        out.place((width - num.width) / 2, up, num)
        out.place((width - den.width) / 2, -down, den)
        if node.bar:
            out.items.append(("r", pad * 0.5, axis - thickness / 2, width - pad, thickness, color))
        out.height = up + num.height
        out.depth = down + den.depth
        if node.left or node.right:
            return self._wrap_fence(node.left, out, node.right, style, color)
        return out

    def _wrap_fence(self, left: str, body: MBox, right: str, style: int, color: Color) -> MBox:
        size = self._fence_size(body, style)
        out = MBox(kind="inner")
        x = 0.0
        for char, place_body in ((left, False), ("", True), (right, False)):
            if place_body:
                out.place(x, 0.0, body)
                x += body.width
                out.height, out.depth = max(out.height, body.height), max(out.depth, body.depth)
                continue
            if not char:
                x += 0.12 * self.fs(style)
                continue
            delimiter = self.delimiter(char, size, style, color)
            out.place(x, 0.0, delimiter)
            x += delimiter.width
            out.height = max(out.height, delimiter.height)
            out.depth = max(out.depth, delimiter.depth)
        out.width = x
        return out

    def _fence_size(self, body: MBox, style: int) -> float:
        axis = self.axis(style)
        delta = max(body.height - axis, body.depth + axis)
        return max(
            self.k("DELIMITED_SUB_FORMULA_MIN_HEIGHT", style),
            2 * delta * 0.901,
            2 * delta - 0.5 * self.fs(style),
        )

    def fenced(self, node: mp.Fenced, style: int, cramped: bool, color: Color) -> MBox:
        segments: list[list] = [[]]
        middles: list[str] = []
        for item in node.body:
            if isinstance(item, mp.Middle):
                middles.append(item.char)
                segments.append([])
            else:
                segments[-1].append(item)
        bodies = [self.hlist(segment, style, cramped, color) for segment in segments]
        joined = MBox(height=max(b.height for b in bodies), depth=max(b.depth for b in bodies))
        size = self._fence_size(joined, style)
        out = MBox(kind="inner")
        x = 0.0
        pieces: list[MBox] = []
        if node.left:
            pieces.append(_kinded(self.delimiter(node.left, size, style, color), "open"))
        for index, body in enumerate(bodies):
            pieces.append(body)
            if index < len(middles) and middles[index]:
                pieces.append(_kinded(self.delimiter(middles[index], size, style, color), "rel"))
        if node.right:
            pieces.append(_kinded(self.delimiter(node.right, size, style, color), "close"))
        if not node.left:
            x += 0.12 * self.fs(style)
        for piece in pieces:
            out.place(x, 0.0, piece)
            x += piece.width
            out.height = max(out.height, piece.height)
            out.depth = max(out.depth, piece.depth)
        if not node.right:
            x += 0.12 * self.fs(style)
        out.width = x
        return out

    def delimiter(self, char: str, size: float, style: int, color: Color) -> MBox:
        """A delimiter at least ``size`` points tall, centred on the math axis."""
        if not char:
            return MBox(width=0.12 * self.fs(style))
        gid = self.font.gid(char)
        if gid == 0:
            return self.text_box(char, self.fs(style), False, False, color)
        target = size * self.font.upem / self.fs(style)
        chosen = None
        for variant in self.font.variants(gid, True):
            chosen = variant.glyph
            if variant.advance >= target:
                break
        else:
            parts = self.font.assembly(gid, True)
            if parts:
                box = self._assembly(parts, target, style, char, color, vertical=True)
                return self._center(box, style)
        box = self.glyph_box(chosen if chosen is not None else gid, style, char, color)
        return self._center(box, style)

    def _center(self, box: MBox, style: int) -> MBox:
        shift = self.axis(style) - (box.height - box.depth) / 2
        out = MBox(
            width=box.width, height=box.height + shift, depth=box.depth - shift, kind=box.kind
        )
        out.place(0.0, shift, box)
        return out

    def _assembly(
        self, parts: list, target: float, style: int, char: str, color: Color, *, vertical: bool
    ) -> MBox:
        overlap_min = self.font.min_overlap(vertical)
        repeats = 0
        while True:
            sequence = []
            for part in parts:
                count = repeats if int(part.flags) & 1 else 1
                sequence.extend([part] * count)
            joints = len(sequence) - 1
            total = sum(part.full_advance for part in sequence)
            if total - joints * overlap_min >= target or repeats > 60:
                break
            repeats += 1
        maxima = [
            max(
                overlap_min,
                min(sequence[i].end_connector_length, sequence[i + 1].start_connector_length),
            )
            for i in range(joints)
        ]
        needed = max(0.0, total - target)
        overlaps = [
            min(maxima[i], max(overlap_min, needed / joints if joints else 0.0))
            for i in range(joints)
        ]
        scale = self.fs(style) / self.font.upem
        out = MBox(kind="ord")
        position = 0.0
        for index, part in enumerate(sequence):
            if vertical:
                _x0, _x1, _height, depth = self.font.extents(part.glyph)
                out.items.append(("g", 0.0, (position + depth) * scale, self.fs(style), part.glyph,
                                  char if index == 0 else "", color))  # fmt: skip
                out.width = max(out.width, self.font.face.advance(part.glyph) * scale)
            else:
                out.items.append(("g", position * scale, 0.0, self.fs(style), part.glyph,
                                  char if index == 0 else "", color))  # fmt: skip
                _x0, _x1, height, depth = self.font.extents(part.glyph)
                out.height = max(out.height, height * scale)
                out.depth = max(out.depth, depth * scale)
            position += part.full_advance - (overlaps[index] if index < joints else 0.0)
        if vertical:
            out.height = position * scale
            out.depth = 0.0
        else:
            out.width = position * scale
        return out

    def stretch_horizontal(self, char: str, width: float, style: int, color: Color) -> MBox:
        gid = self.font.gid(char)
        if gid == 0:
            return self.text_box(char, self.fs(style), False, False, color)
        target = width * self.font.upem / self.fs(style)
        chosen = gid
        for variant in self.font.variants(gid, False):
            chosen = variant.glyph
            if variant.advance >= target:
                break
        else:
            parts = self.font.assembly(gid, False)
            if parts:
                return self._assembly(parts, target, style, char, color, vertical=False)
        return self.glyph_box(chosen, style, char, color)

    def root(self, node: mp.Root, style: int, cramped: bool, color: Color) -> MBox:
        body = self.hlist(node.body, style, True, color)
        gap = self.k(
            "RADICAL_DISPLAY_STYLE_VERTICAL_GAP" if style == D else "RADICAL_VERTICAL_GAP", style
        )
        thickness = self.k("RADICAL_RULE_THICKNESS", style)
        required = body.height + body.depth + gap + thickness
        gid = self.font.gid("√")
        target = required * self.font.upem / self.fs(style)
        surd: MBox | None = None
        for variant in self.font.variants(gid, True):
            if variant.advance >= target:
                surd = self.glyph_box(variant.glyph, style, "√", color)
                break
        if surd is None:
            parts = self.font.assembly(gid, True)
            surd = (
                self._assembly(parts, target, style, "√", color, vertical=True)
                if parts
                else self.glyph_box(gid, style, "√", color)
            )
        total = surd.height + surd.depth
        if total > required:
            gap += (total - required) / 2
        top = body.height + gap + thickness
        out = MBox(kind="ord")
        x = 0.0
        if node.index:
            index = self.hlist(node.index, SS, True, color)
            before = self.k("RADICAL_KERN_BEFORE_DEGREE", style)
            after = self.k("RADICAL_KERN_AFTER_DEGREE", style)
            raise_by = (self.font.c("RADICAL_DEGREE_BOTTOM_RAISE_PERCENT") / 100) * total
            index_x = max(0.0, before)
            out.place(index_x, top - total + raise_by + index.depth, index)
            out.height = max(out.height, top - total + raise_by + index.depth + index.height)
            x = max(0.0, index_x + index.width + after)
        surd_y = top - surd.height
        out.place(x, surd_y, surd)
        x += surd.width
        out.items.append(("r", x, top - thickness, body.width, thickness, color))
        out.place(x, 0.0, body)
        out.width = x + body.width
        out.height = max(out.height, top + self.k("RADICAL_EXTRA_ASCENDER", style))
        out.depth = max(body.depth, surd.depth - surd_y)
        return out

    def accent(self, node: mp.Accent, style: int, cramped: bool, color: Color) -> MBox:
        base = self.hlist(node.body, style, True, color)
        if node.char in ("→", "←", "↔"):
            arrow = self.stretch_horizontal(node.char, base.width, style, color)
            return self._over(base, arrow, self.k("UPPER_LIMIT_GAP_MIN", style) * 0.5, style)
        gid = self.font.gid(node.char)
        if gid == 0:
            return base
        if node.stretchy:
            target = base.width * self.font.upem / self.fs(style)
            for variant in self.font.variants(gid, False):
                gid = variant.glyph
                if variant.advance >= target:
                    break
        accent = self.glyph_box(gid, style, node.char, color)
        x_min, x_max, _height, _depth = self.font.extents(gid)
        scale = self.fs(style) / self.font.upem
        attach = self.font.top_accent(gid) * scale
        if not attach or accent.width == 0:
            attach = (x_min + x_max) / 2 * scale
        base_attach = base.accent if base.accent is not None and base.glyph else base.width / 2
        lift = max(0.0, base.height - self.k("ACCENT_BASE_HEIGHT", style))
        out = MBox(width=base.width, depth=base.depth, kind=base.kind, italic=base.italic)
        out.place(0.0, 0.0, base)
        out.place(base_attach - attach, lift, accent)
        out.height = max(base.height, lift + accent.height)
        return out

    def _over(self, base: MBox, over: MBox, gap: float, style: int) -> MBox:
        width = max(base.width, over.width)
        out = MBox(width=width, depth=base.depth, kind=base.kind)
        out.place((width - base.width) / 2, 0.0, base)
        rise = base.height + gap + over.depth
        out.place((width - over.width) / 2, rise, over)
        out.height = rise + over.height
        return out

    def bar(self, node: mp.Bar, style: int, cramped: bool, color: Color) -> MBox:
        body = self.hlist(node.body, style, cramped or node.over, color)
        out = MBox(width=body.width, height=body.height, depth=body.depth, kind="ord")
        out.place(0.0, 0.0, body)
        if node.over:
            gap = self.k("OVERBAR_VERTICAL_GAP", style)
            thickness = self.k("OVERBAR_RULE_THICKNESS", style)
            y = body.height + gap
            out.items.append(("r", 0.0, y, body.width, thickness, color))
            out.height = y + thickness + self.k("OVERBAR_EXTRA_ASCENDER", style)
        else:
            gap = self.k("UNDERBAR_VERTICAL_GAP", style)
            thickness = self.k("UNDERBAR_RULE_THICKNESS", style)
            y = -(body.depth + gap + thickness)
            out.items.append(("r", 0.0, y, body.width, thickness, color))
            out.depth = -y + self.k("UNDERBAR_EXTRA_DESCENDER", style)
        return out

    def brace(self, node: mp.Brace, style: int, cramped: bool, color: Color) -> MBox:
        body = self.hlist(node.body, style, cramped, color)
        brace = self.stretch_horizontal("⏞" if node.over else "⏟", body.width, style, color)
        gap = 0.15 * self.fs(style)
        width = max(body.width, brace.width)
        out = MBox(width=width, kind="op" if node.label else "ord")
        out.place((width - body.width) / 2, 0.0, body)
        out.height, out.depth = body.height, body.depth
        label = (
            self.hlist(node.label, self.sup_style(style), not node.over, color)
            if node.label
            else None
        )
        if node.over:
            y = body.height + gap + brace.depth
            out.place((width - brace.width) / 2, y, brace)
            out.height = y + brace.height
            if label is not None:
                ly = out.height + gap + label.depth
                out.place((width - label.width) / 2, ly, label)
                out.height = ly + label.height
                out.width = max(width, label.width)
        else:
            y = -(body.depth + gap + brace.height)
            out.place((width - brace.width) / 2, y, brace)
            out.depth = -y + brace.depth
            if label is not None:
                ly = -(out.depth + gap + label.height)
                out.place((width - label.width) / 2, ly, label)
                out.depth = -ly + label.depth
                out.width = max(width, label.width)
        return out

    def stack(self, node: mp.Stack, style: int, cramped: bool, color: Color) -> MBox:
        base = self.hlist(node.base, style, cramped, color)
        kind = base.kind
        script = self.sup_style(style)
        over = self.hlist(node.over, script, cramped, color) if node.over is not None else None
        under = self.hlist(node.under, script, True, color) if node.under is not None else None
        out = self._limits(MBox(width=base.width, height=base.height, depth=base.depth,
                                items=[("box", 0.0, 0.0, base)]), over, under, style)  # fmt: skip
        out.kind = kind
        return out

    def boxed(self, node: mp.Boxed, style: int, cramped: bool, color: Color) -> MBox:
        body = self.hlist(node.body, style, cramped, color)
        pad = 0.3 * self.fs(style)
        rule = 0.04 * self.fs(style)
        width = body.width + 2 * (pad + rule)
        out = MBox(width=width, height=body.height + pad + rule, depth=body.depth + pad + rule)
        out.place(pad + rule, 0.0, body)
        top, bottom = out.height, -out.depth
        out.items += [
            ("r", 0.0, top - rule, width, rule, color),
            ("r", 0.0, bottom, width, rule, color),
            ("r", 0.0, bottom, rule, top - bottom, color),
            ("r", width - rule, bottom, rule, top - bottom, color),
        ]
        return out

    def negated(self, node: mp.Negated, style: int, cramped: bool, color: Color) -> MBox:
        target = node.body
        if isinstance(target, mp.Sym) and target.char in _NEGATED:
            return self.char_box(_NEGATED[target.char], style, color, target.kind)
        inner = self.node(target, style, cramped, color) if target is not None else MBox()
        if inner is None:
            inner = MBox()
        slash = self.char_box("/", style, color)
        out = MBox(width=inner.width, height=max(inner.height, slash.height),
                   depth=max(inner.depth, slash.depth), kind=inner.kind)  # fmt: skip
        out.place(0.0, 0.0, inner)
        out.place((inner.width - slash.width) / 2, 0.0, slash)
        return out

    def array(self, node: mp.Array, style: int, color: Color) -> MBox:
        kind = node.kind
        aligned = kind in ("aligned", "align", "alignedat", "split", "flalign")
        cell_style = D if aligned or kind in ("gathered", "gather", "dcases") else T
        if kind == "smallmatrix":
            cell_style = S
        fs = self.fs(style)
        rows: list[list[MBox]] = []
        for row in node.rows:
            cells = []
            for index, cell in enumerate(row):
                items = list(cell)
                if aligned and index % 2 == 1:
                    items = [mp.Group([]), *items]
                cells.append(self.hlist(items, cell_style, False, color))
            rows.append(cells)
        columns = max((len(row) for row in rows), default=0)
        widths = [0.0] * columns
        for row in rows:
            for index, cell in enumerate(row):
                widths[index] = max(widths[index], cell.width)
        alignments = self._alignments(node, columns)
        gaps = self._column_gaps(kind, columns, fs)
        strut_h, strut_d = 0.7 * 1.2 * self.fs(cell_style), 0.3 * 1.2 * self.fs(cell_style)
        row_gap = (0.25 if aligned else 0.15) * fs
        out = MBox(kind="inner")
        y = 0.0
        positions: list[tuple[float, float, float]] = []
        for index, row in enumerate(rows):
            height = max([strut_h] + [cell.height for cell in row])
            depth = max([strut_d] + [cell.depth for cell in row])
            if index:
                y -= positions[-1][2] + row_gap + height
            positions.append((y, height, depth))
        total_width = sum(widths) + sum(gaps)
        for (y, _height, _depth), row in zip(positions, rows, strict=True):
            x = 0.0
            for index in range(columns):
                if index < len(row):
                    cell = row[index]
                    align = alignments[index]
                    offset = (
                        0.0
                        if align == "l"
                        else widths[index] - cell.width
                        if align == "r"
                        else (widths[index] - cell.width) / 2
                    )
                    out.place(x + offset, y, cell)
                x += widths[index] + (gaps[index] if index < len(gaps) else 0.0)
        top = positions[0][0] + positions[0][1] if positions else 0.0
        bottom = positions[-1][0] - positions[-1][2] if positions else 0.0
        shift = self.axis(style) - (top + bottom) / 2
        body = MBox(width=total_width, height=top + shift, depth=-(bottom + shift), kind="inner")
        body.place(0.0, shift, out)
        left, right = {
            "pmatrix": ("(", ")"), "bmatrix": ("[", "]"), "Bmatrix": ("{", "}"),
            "vmatrix": ("|", "|"), "Vmatrix": ("‖", "‖"), "cases": ("{", ""), "dcases": ("{", ""),
            "rcases": ("", "}"),
        }.get(kind, ("", ""))  # fmt: skip
        if left or right:
            return self._wrap_fence(left, body, right, style, color)
        return body

    @staticmethod
    def _alignments(node: mp.Array, columns: int) -> list[str]:
        kind = node.kind
        if kind == "array" and node.columns:
            spec = [char for char in node.columns if char in "lcr"]
            return (spec + ["c"] * columns)[:columns]
        if kind in ("aligned", "align", "alignedat", "split", "flalign"):
            return ["r" if index % 2 == 0 else "l" for index in range(columns)]
        if kind in ("cases", "dcases", "rcases"):
            return ["l"] * columns
        return ["c"] * columns

    @staticmethod
    def _column_gaps(kind: str, columns: int, fs: float) -> list[float]:
        if kind in ("aligned", "align", "alignedat", "split", "flalign"):
            return [0.0 if index % 2 == 0 else 2.0 * fs for index in range(columns - 1)]
        if kind in ("cases", "dcases", "rcases"):
            return [1.0 * fs] * (columns - 1)
        if kind == "smallmatrix":
            return [0.6 * fs] * (columns - 1)
        return [1.0 * fs] * (columns - 1)


def _kinded(box: MBox, kind: str) -> MBox:
    box.kind = kind
    return box


def _fix_binaries(boxes: list[MBox]) -> None:
    """TeX rules 5 and 6: a binary operator without operands becomes ordinary."""
    previous: str | None = None
    for index, box in enumerate(boxes):
        if box.kind == "space":
            continue
        if box.kind == "bin" and (previous in (None, "bin", "op", "rel", "open", "punct")):
            box.kind = "ord"
        if box.kind in ("rel", "close", "punct") and previous == "bin":
            for back in range(index - 1, -1, -1):
                if boxes[back].kind == "bin":
                    boxes[back].kind = "ord"
                    break
                if boxes[back].kind != "space":
                    break
        previous = box.kind
    for back in range(len(boxes) - 1, -1, -1):
        if boxes[back].kind == "space":
            continue
        if boxes[back].kind == "bin":
            boxes[back].kind = "ord"
        break


class MathFormula:
    """A laid-out formula usable as an inline object or a display block."""

    def __init__(self, box: MBox, face: Face, *, display: bool, tag: str | None = None) -> None:
        self.box = box
        self.face = face
        self.display = display
        self.tag = tag
        self.width = box.width
        self.ascent = box.height
        self.descent = box.depth

    def draw(self, page: Page, x: float, baseline: float) -> None:
        glyphs: list[tuple[float, float, float, int, str, Color]] = []
        _collect(self.box, x, baseline, page, glyphs)
        _emit(page, glyphs, self.face)


def _collect(box: MBox, x: float, baseline: float, page: Page, glyphs: list) -> None:
    for item in box.items:
        kind = item[0]
        if kind == "box":
            _, dx, dy, child = item
            _collect(child, x + dx, baseline - dy, page, glyphs)
        elif kind == "g":
            _, dx, dy, size, gid, text, color = item
            glyphs.append((x + dx, baseline - dy, size, gid, text, color))
        elif kind == "r":
            _, dx, dy, width, height, color = item
            page.rect(x + dx, baseline - dy - height, width, height, fill=color)
        elif kind == "text":
            _, dx, dy, draw = item
            draw(page, x + dx, baseline - dy)


def _emit(page: Page, glyphs: list, face: Face) -> None:
    index = 0
    count = len(glyphs)
    while index < count:
        x, baseline, size, gid, text, color = glyphs[index]
        run = [(x, gid, text)]
        end = index + 1
        while end < count:
            nx, nbase, nsize, ngid, ntext, ncolor = glyphs[end]
            if nbase != baseline or nsize != size or ncolor != color or nx < run[-1][0]:
                break
            run.append((nx, ngid, ntext))
            end += 1
        shaped = []
        for position, (gx, ggid, _gtext) in enumerate(run):
            if position + 1 < len(run):
                advance = round((run[position + 1][0] - gx) * face.upem / size)
            else:
                advance = face.advance(ggid)
            shaped.append(Glyph(ggid, position, advance, 0, 0))
        text_value = "".join(item[2] or "​" for item in run)
        page.text(x, baseline, GlyphRun(face, size, tuple(shaped), color, text_value))
        index = end


def typeset(
    source: str,
    *,
    face: Face,
    size: float,
    display: bool,
    color: Color = BLACK,
    text_box: TextBox,
) -> tuple[MathFormula, set[str]]:
    """Parse and lay out ``source``; raises ``MathSyntaxError`` for malformed input."""
    result = mp.parse(mp.strip_delimiters(source))
    layout = MathLayout(_math_font(face), size, color, text_box)
    box = layout.hlist(result.items, D if display else T, False, color)
    formula = MathFormula(box, face, display=display, tag=result.tag)
    return formula, result.unknown | layout.unknown


_FONTS: dict[str, MathFont] = {}


def _math_font(face: Face) -> MathFont:
    font = _FONTS.get(face.key)
    if font is None:
        font = MathFont(face)
        _FONTS[face.key] = font
    return font
