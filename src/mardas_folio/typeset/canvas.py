"""Page display lists: what the layout draws and the PDF writer serializes."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .fonts import Face, Glyph
    from .images import Image

Color = tuple[float, float, float]
BLACK: Color = (0.0, 0.0, 0.0)


def hex_color(value: str, fallback: Color = BLACK) -> Color:
    """Parse ``#rgb`` or ``#rrggbb`` into a 0-1 RGB triple."""
    text = (value or "").strip().lstrip("#")
    if len(text) == 3:
        text = "".join(char * 2 for char in text)
    if len(text) != 6:
        return fallback
    try:
        return tuple(int(text[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]
    except ValueError:
        return fallback


def mix(color: Color, other: Color, amount: float) -> Color:
    """Blend ``amount`` of ``other`` into ``color``."""
    return tuple(a + (b - a) * amount for a, b in zip(color, other, strict=True))  # type: ignore[return-value]


@dataclass(slots=True)
class GlyphRun:
    """Shaped glyphs of one face at one size, in visual order."""

    face: Face
    size: float
    glyphs: tuple[Glyph, ...]
    color: Color
    text: str
    synthetic_italic: bool = False
    rtl: bool = False

    @property
    def width(self) -> float:
        return sum(glyph.advance for glyph in self.glyphs) * self.size / self.face.upem


@dataclass(slots=True)
class Page:
    """One page in points, origin at the top-left corner, y growing downwards."""

    width: float
    height: float
    ops: list[tuple] = field(default_factory=list)
    links: list[tuple[float, float, float, float, str]] = field(default_factory=list)
    dests: list[tuple[str, float, float]] = field(default_factory=list)
    label: str | None = None

    def mark(self) -> int:
        return len(self.ops)

    def insert(self, index: int, operations: list[tuple]) -> None:
        self.ops[index:index] = operations

    def text(self, x: float, baseline: float, run: GlyphRun) -> None:
        self.ops.append(("text", x, baseline, run))

    def rect(
        self,
        x: float,
        y: float,
        width: float,
        height: float,
        *,
        fill: Color | None = None,
        stroke: Color | None = None,
        line_width: float = 0.0,
        radius: float = 0.0,
        opacity: float = 1.0,
    ) -> None:
        if width <= 0 or height <= 0:
            return
        self.ops.append(("rect", x, y, width, height, fill, stroke, line_width, radius, opacity))

    def line(
        self,
        x1: float,
        y1: float,
        x2: float,
        y2: float,
        *,
        color: Color = BLACK,
        width: float = 0.5,
        dash: tuple[float, ...] | None = None,
        opacity: float = 1.0,
        cap: int = 0,
    ) -> None:
        self.ops.append(("line", x1, y1, x2, y2, color, width, dash, opacity, cap))

    def path(
        self,
        commands: list[tuple],
        *,
        fill: Color | None = None,
        stroke: Color | None = None,
        line_width: float = 1.0,
        opacity: float = 1.0,
        even_odd: bool = False,
        dash: tuple[float, ...] | None = None,
        join: int = 0,
        cap: int = 0,
    ) -> None:
        """``commands`` are ``("M", x, y)``, ``("L", x, y)``, ``("C", x1, y1, x2, y2, x, y)``, ``("Z",)``."""
        self.ops.append(
            ("path", commands, fill, stroke, line_width, opacity, even_odd, dash, join, cap)
        )

    def image(self, image: Image, x: float, y: float, width: float, height: float) -> None:
        self.ops.append(("image", image, x, y, width, height))

    def save(self) -> None:
        self.ops.append(("save",))

    def restore(self) -> None:
        self.ops.append(("restore",))

    def clip(self, x: float, y: float, width: float, height: float) -> None:
        self.ops.append(("clip", x, y, width, height))

    def clip_path(self, commands: list[tuple]) -> None:
        """Clip what follows to a closed path (see :meth:`path`), until the enclosing ``restore``."""
        self.ops.append(("clip_path", commands))

    def opacity(self, value: float) -> None:
        """Set the constant alpha for what follows, until the enclosing ``restore``."""
        self.ops.append(("alpha", max(0.0, min(1.0, value))))

    def transform(self, a: float, b: float, c: float, d: float, e: float, f: float) -> None:
        """Concatenate a matrix in page coordinates (y down)."""
        self.ops.append(("cm", a, b, c, d, e, f))

    def link(self, x: float, y: float, width: float, height: float, target: str) -> None:
        if width > 0 and height > 0 and target:
            self.links.append((x, y, width, height, target))

    def dest(self, name: str, x: float, y: float) -> None:
        if name:
            self.dests.append((name, x, y))
