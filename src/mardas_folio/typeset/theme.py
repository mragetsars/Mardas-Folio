"""The canonical document template's design tokens, resolved from the export options.

Every Markdown, Note and Book document is set with one template. What users change
is semantic: the accent colour, light or dark paper, the body typeface, the body
size, the leading and the heading scale. Everything else (heading sizes, spacing,
code and table colours) is derived from those choices here, so each setting has a
visible effect and no combination produces an inconsistent page.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .canvas import Color, hex_color, mix

MM = 72 / 25.4
WHITE: Color = (1.0, 1.0, 1.0)

# Body typefaces: (Latin and other scripts, Arabic script).
FONT_SETS: dict[str, tuple[str, str]] = {
    "sans": ("IBM Plex Sans", "Vazirmatn"),
    "serif": ("Libertinus Serif", "Noto Naskh Arabic"),
    "vazirmatn": ("Vazirmatn", "Vazirmatn"),
    "caladea": ("Caladea", "Vazirmatn"),
}
FONT_ALIASES = {"theme": "sans", "": "sans", "default": "sans", "naskh": "serif"}
MONO_FAMILY = "IBM Plex Mono"
MATH_FAMILY = "Libertinus Math"

# Heading ratio presets; a number is accepted as well.
TYPE_SCALES = {"compact": 1.125, "balanced": 1.2, "expressive": 1.25, "dramatic": 1.333}

# The former publication styles are presets of the one template now: a file that still names
# one gets its typeface and heading scale unless it chooses those itself.
STYLE_DEFAULTS: dict[str, tuple[str, str]] = {
    "modern": ("sans", "balanced"),
    "github": ("sans", "compact"),
    "academic": ("serif", "compact"),
    "textbook": ("serif", "expressive"),
}

_LIGHT = {
    "page": None,
    "ink": "#1c2433",
    "heading": "#0f172a",
    "muted": "#5f6b7d",
    "line": "#dde3ec",
    "line_strong": "#c4cfdd",
    "soft": "#f5f7fa",
    "panel": "#fafbfc",
    "code": "#f6f8fa",
    "zebra": "#f9fafb",
    "mark": "#fef08a",
}
_DARK = {
    "page": "#0b1020",
    "ink": "#e5e7eb",
    "heading": "#f8fafc",
    "muted": "#a1a1aa",
    "line": "#2c3a50",
    "line_strong": "#475569",
    "soft": "#111827",
    "panel": "#0f172a",
    "code": "#050a1a",
    "zebra": "#0e1526",
    "mark": "#854d0e",
}

# Syntax colours after GitHub's light and dark themes, keyed by Pygments' short
# token classes. Prefixes match whole token families (``s`` covers ``s1``, ``s2``...).
_SYNTAX_LIGHT = {
    "c": ("#6e7781", False, True),
    "cp": ("#cf222e", False, False),
    "k": ("#cf222e", False, False),
    "kc": ("#0550ae", False, False),
    "kt": ("#cf222e", False, False),
    "s": ("#0a3069", False, False),
    "se": ("#0550ae", False, False),
    "m": ("#0550ae", False, False),
    "nf": ("#8250df", False, False),
    "fm": ("#8250df", False, False),
    "nc": ("#953800", False, False),
    "nn": ("#953800", False, False),
    "nd": ("#8250df", False, False),
    "ne": ("#953800", False, False),
    "nb": ("#0550ae", False, False),
    "bp": ("#0550ae", False, False),
    "nt": ("#116329", False, False),
    "na": ("#0550ae", False, False),
    "nv": ("#953800", False, False),
    "vc": ("#953800", False, False),
    "ow": ("#cf222e", False, False),
    "o": ("#cf222e", False, False),
    "gd": ("#82071e", False, False),
    "gi": ("#116329", False, False),
    "gh": ("#0550ae", True, False),
    "gu": ("#0550ae", True, False),
    "gs": ("", True, False),
    "ge": ("", False, True),
    "err": ("#cf222e", False, False),
}
_SYNTAX_DARK = {
    "c": ("#8b949e", False, True),
    "cp": ("#ff7b72", False, False),
    "k": ("#ff7b72", False, False),
    "kc": ("#79c0ff", False, False),
    "kt": ("#ff7b72", False, False),
    "s": ("#a5d6ff", False, False),
    "se": ("#79c0ff", False, False),
    "m": ("#79c0ff", False, False),
    "nf": ("#d2a8ff", False, False),
    "fm": ("#d2a8ff", False, False),
    "nc": ("#ffa657", False, False),
    "nn": ("#ffa657", False, False),
    "nd": ("#d2a8ff", False, False),
    "ne": ("#ffa657", False, False),
    "nb": ("#79c0ff", False, False),
    "bp": ("#79c0ff", False, False),
    "nt": ("#7ee787", False, False),
    "na": ("#79c0ff", False, False),
    "nv": ("#ffa657", False, False),
    "vc": ("#ffa657", False, False),
    "ow": ("#ff7b72", False, False),
    "o": ("#ff7b72", False, False),
    "gd": ("#ffa198", False, False),
    "gi": ("#7ee787", False, False),
    "gh": ("#79c0ff", True, False),
    "gu": ("#79c0ff", True, False),
    "gs": ("", True, False),
    "ge": ("", False, True),
    "err": ("#ff7b72", False, False),
}

_LENGTH_RE = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*(mm|cm|in|pt|px|pc)?\s*$", re.IGNORECASE)
_UNITS = {"mm": MM, "cm": 10 * MM, "in": 72.0, "pt": 1.0, "px": 0.75, "pc": 12.0, None: 1.0}


def length_pt(value: Any, fallback: float) -> float:
    """A CSS absolute length such as ``18mm`` in points."""
    match = _LENGTH_RE.match(str(value or ""))
    if not match:
        return fallback
    unit = match.group(2).lower() if match.group(2) else None
    return float(match.group(1)) * _UNITS[unit]


@dataclass(frozen=True, slots=True)
class Theme:
    page_width: float
    page_height: float
    margin_top: float
    margin_bottom: float
    margin_x: float
    family: str
    rtl_family: str
    heading_family: str
    heading_rtl_family: str
    mono_family: str
    math_family: str
    size: float
    leading: float
    scale: float
    align: str
    direction: str
    lang: str
    dark: bool
    page: Color | None
    ink: Color
    heading: Color
    muted: Color
    line: Color
    line_strong: Color
    soft: Color
    panel: Color
    code: Color
    zebra: Color
    mark: Color
    accent: Color
    accent_2: Color
    accent_soft: Color
    accent_line: Color
    syntax: dict[str, tuple[Color | None, bool, bool]]
    # Off (``--no-mathjax``): formulas print as the TeX their author wrote.
    typeset_math: bool = True

    @property
    def content_width(self) -> float:
        return self.page_width - 2 * self.margin_x

    @property
    def content_height(self) -> float:
        return self.page_height - self.margin_top - self.margin_bottom

    @property
    def background(self) -> Color:
        return self.page or WHITE

    @property
    def rtl(self) -> bool:
        return self.direction == "rtl"

    def heading_size(self, level: int) -> float:
        return (
            self.size * self.scale ** max(0, 5 - max(1, min(level, 6))) if level < 5 else self.size
        )

    @property
    def code_size(self) -> float:
        return round(self.size * 0.84, 2)

    @property
    def small_size(self) -> float:
        return round(self.size * 0.86, 2)

    @property
    def paragraph_space(self) -> float:
        return self.size * self.leading * 0.5

    def token_style(self, token_class: str) -> tuple[Color | None, bool, bool]:
        """Colour, bold and italic for a Pygments short token class."""
        for length in range(len(token_class), 0, -1):
            found = self.syntax.get(token_class[:length])
            if found is not None:
                return found
        return (None, False, False)


def css_hex(color: Color) -> str:
    return "#" + "".join(f"{round(max(0.0, min(1.0, part)) * 255):02x}" for part in color)


def diagram_colors(theme: Theme) -> dict[str, str]:
    """Diagram colours, one set for the PDF, the LaTeX source's drawings and the web page.

    Nodes carry the accent; edges are a quiet ink so arrows read as connections rather than
    compete with the boxes they join.
    """
    return {
        "ink": css_hex(theme.ink),
        "muted": css_hex(theme.muted),
        "node": css_hex(mix(theme.background, theme.accent, 0.12 if theme.dark else 0.07)),
        "node_line": css_hex(mix(theme.background, theme.accent, 0.75)),
        "edge": css_hex(mix(theme.background, theme.ink, 0.62)),
        "label_fill": css_hex(theme.background),
    }


def palette_colors(palette: str, dark: bool) -> dict[str, str]:
    from ..appearance import DARK_PALETTES, PALETTES

    table = DARK_PALETTES if dark else PALETTES
    return table.get(palette) or table["blue"]


def build_theme(
    options: Any,
    *,
    palette: str = "blue",
    mode: str = "light",
    style: str = "modern",
    direction: str = "ltr",
    lang: str = "en",
    page_width_mm: float = 210.0,
    page_height_mm: float = 297.0,
) -> Theme:
    dark = mode == "dark"
    surface = _DARK if dark else _LIGHT
    colors = palette_colors(palette, dark)
    page = hex_color(surface["page"]) if surface["page"] else None
    background = page or WHITE
    accent = hex_color(colors["accent"])
    accent_2 = hex_color(colors["accent_2"])
    accent_soft = hex_color(colors["accent_soft"])
    accent_line = hex_color(colors["accent_line"])
    custom = str(getattr(options, "accent_color", "") or "").strip()
    if re.fullmatch(r"#?[0-9a-fA-F]{6}|#?[0-9a-fA-F]{3}", custom):
        accent = hex_color(custom)
        accent_2 = mix(accent, hex_color(surface["heading"]), 0.25)
        accent_soft = mix(background, accent, 0.18 if dark else 0.08)
        accent_line = mix(background, accent, 0.55)

    default_font, default_scale = STYLE_DEFAULTS.get(str(style or "").lower(), ("sans", "balanced"))
    font_key = str(getattr(options, "body_font", "theme") or "theme").strip().lower()
    font_key = default_font if font_key == "theme" else FONT_ALIASES.get(font_key, font_key)
    family, rtl_family = FONT_SETS.get(font_key, FONT_SETS["sans"])
    heading_key = str(getattr(options, "heading_font", "") or "").strip().lower()
    heading_key = (
        FONT_ALIASES.get(heading_key, heading_key) if heading_key not in ("", "body") else font_key
    )
    heading_family, heading_rtl_family = FONT_SETS.get(heading_key, (family, rtl_family))

    raw_scale = getattr(options, "type_scale", None) or default_scale
    if isinstance(raw_scale, str):
        scale = TYPE_SCALES.get(raw_scale.strip().lower(), 0.0)
        if not scale:
            try:
                scale = float(raw_scale)
            except ValueError:
                scale = TYPE_SCALES["balanced"]
    elif isinstance(raw_scale, (int, float)) and raw_scale:
        scale = float(raw_scale)
    else:
        scale = TYPE_SCALES["balanced"]
    scale = min(1.5, max(1.0, scale))

    size = min(18.0, max(7.0, float(getattr(options, "body_size_pt", 11.0) or 11.0)))
    leading = min(2.4, max(1.1, float(getattr(options, "body_leading", 1.6) or 1.6)))
    align = str(getattr(options, "paragraph_align", "justify") or "justify").strip().lower()
    if align not in ("justify", "start", "left", "right", "center"):
        align = "justify"

    width = page_width_mm * MM
    height = page_height_mm * MM
    margin_top = length_pt(getattr(options, "margin_top", "18mm"), 18 * MM)
    margin_bottom = length_pt(getattr(options, "margin_bottom", "20mm"), 20 * MM)
    margin_x = length_pt(getattr(options, "margin_x", "16mm"), 16 * MM)
    margin_x = min(margin_x, width / 2 - 36)
    margin_top = min(margin_top, height / 3)
    margin_bottom = min(margin_bottom, height / 3)

    syntax_source = _SYNTAX_DARK if dark else _SYNTAX_LIGHT
    syntax = {
        key: (hex_color(color) if color else None, bold, italic)
        for key, (color, bold, italic) in syntax_source.items()
    }
    return Theme(
        page_width=width,
        page_height=height,
        margin_top=margin_top,
        margin_bottom=margin_bottom,
        margin_x=margin_x,
        family=family,
        rtl_family=rtl_family,
        heading_family=heading_family,
        heading_rtl_family=heading_rtl_family,
        mono_family=MONO_FAMILY,
        math_family=MATH_FAMILY,
        size=size,
        leading=leading,
        scale=scale,
        align=align,
        direction="rtl" if direction == "rtl" else "ltr",
        lang=lang or ("fa" if direction == "rtl" else "en"),
        dark=dark,
        page=page,
        ink=hex_color(surface["ink"]),
        heading=hex_color(surface["heading"]),
        muted=hex_color(surface["muted"]),
        line=hex_color(surface["line"]),
        line_strong=hex_color(surface["line_strong"]),
        soft=hex_color(surface["soft"]),
        panel=hex_color(surface["panel"]),
        code=hex_color(surface["code"]),
        zebra=hex_color(surface["zebra"]),
        mark=hex_color(surface["mark"]),
        accent=accent,
        accent_2=accent_2,
        accent_soft=accent_soft,
        accent_line=accent_line,
        syntax=syntax,
        typeset_math=not getattr(options, "no_mathjax", False),
    )
