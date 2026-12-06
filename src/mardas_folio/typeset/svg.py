"""A small SVG renderer for diagrams: shapes, paths, markers, transforms and shaped text.

It covers the vocabulary Folio's own diagram generator and typical hand-written
figures use. Unsupported features (gradients, filters, masks, ``use``) degrade to
a plain fill rather than failing the document; ``unsupported`` lists what was seen.
"""

from __future__ import annotations

import base64
import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from .canvas import BLACK, Color, Page, hex_color
from .images import ImageError, load_image
from .pdf import ellipse_commands

Matrix = tuple[float, float, float, float, float, float]
IDENTITY: Matrix = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
TextDrawer = Callable[[Page, str, float, float, dict[str, str], float], float]

_INHERITED = (
    "fill",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-dasharray",
    "stroke-linecap",
    "stroke-linejoin",
    "fill-opacity",
    "stroke-opacity",
    "font-size",
    "font-weight",
    "font-style",
    "font-family",
    "text-anchor",
    "dominant-baseline",
    "direction",
    "visibility",
    "marker-start",
    "marker-end",
    "marker-mid",
)
_NAMED = {
    "black": "#000000",
    "white": "#ffffff",
    "red": "#ff0000",
    "green": "#008000",
    "blue": "#0000ff",
    "gray": "#808080",
    "grey": "#808080",
    "silver": "#c0c0c0",
    "orange": "#ffa500",
    "yellow": "#ffff00",
    "purple": "#800080",
    "navy": "#000080",
    "teal": "#008080",
    "maroon": "#800000",
    "olive": "#808000",
    "lime": "#00ff00",
    "aqua": "#00ffff",
    "cyan": "#00ffff",
    "fuchsia": "#ff00ff",
    "magenta": "#ff00ff",
    "pink": "#ffc0cb",
    "brown": "#a52a2a",
    "gold": "#ffd700",
    "indigo": "#4b0082",
    "violet": "#ee82ee",
    "darkgray": "#a9a9a9",
    "lightgray": "#d3d3d3",
    "lightgrey": "#d3d3d3",
    "darkblue": "#00008b",
    "darkgreen": "#006400",
    "darkred": "#8b0000",
    "steelblue": "#4682b4",
    "slategray": "#708090",
    "whitesmoke": "#f5f5f5",
}
_NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
_PATH_TOKEN = re.compile(r"[MmZzLlHhVvCcSsQqTtAa]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
_TRANSFORM = re.compile(r"(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)", re.IGNORECASE)


def parse_color(value: str | None, current: Color = BLACK) -> tuple[Color | None, float]:
    """A paint value as a colour (or None for ``none``) and its alpha."""
    text = (value or "").strip().lower()
    if not text or text in ("none", "transparent"):
        return None, 1.0
    if text == "currentcolor":
        return current, 1.0
    if text.startswith("url("):
        fallback = text.split(")", 1)[1].strip() if ")" in text else ""
        return parse_color(fallback, current) if fallback else (current, 0.25)
    if text.startswith("rgb"):
        numbers = [float(n) for n in _NUMBER.findall(text)]
        if len(numbers) >= 3:
            percent = "%" in text
            rgb = tuple(max(0.0, min(1.0, n / (100 if percent else 255))) for n in numbers[:3])
            alpha = numbers[3] if len(numbers) > 3 else 1.0
            return rgb, max(0.0, min(1.0, alpha))  # type: ignore[return-value]
        return current, 1.0
    if text.startswith("#"):
        if len(text) == 9:
            return hex_color(text[:7], current), int(text[7:9], 16) / 255
        if len(text) == 5:
            return hex_color(text[:4], current), int(text[4] * 2, 16) / 255
        return hex_color(text, current), 1.0
    named = _NAMED.get(text)
    return (hex_color(named), 1.0) if named else (current, 1.0)


def _number(value: Any, default: float = 0.0, font_size: float = 16.0) -> float:
    text = str(value or "").strip()
    if not text:
        return default
    match = _NUMBER.match(text)
    if not match:
        return default
    number = float(match.group(0))
    unit = text[match.end() :].strip().lower()
    if unit == "em":
        return number * font_size
    if unit == "pt":
        return number / 0.75
    if unit == "mm":
        return number * 96 / 25.4
    if unit == "%":
        return default
    return number


def multiply(m: Matrix, n: Matrix) -> Matrix:
    """``m`` applied after ``n``: points go through ``n`` first."""
    a, b, c, d, e, f = n
    A, B, C, D, E, F = m
    return (
        A * a + C * b,
        B * a + D * b,
        A * c + C * d,
        B * c + D * d,
        A * e + C * f + E,
        B * e + D * f + F,
    )


def parse_transform(text: str | None) -> Matrix:
    matrix = IDENTITY
    for name, args in _TRANSFORM.findall(text or ""):
        values = [float(v) for v in _NUMBER.findall(args)]
        name = name.lower()
        step: Matrix = IDENTITY
        if name == "matrix" and len(values) == 6:
            a, b, c, d, e, f = values
            step = (a, b, c, d, e, f)
        elif name == "translate" and values:
            step = (1.0, 0.0, 0.0, 1.0, values[0], values[1] if len(values) > 1 else 0.0)
        elif name == "scale" and values:
            step = (values[0], 0.0, 0.0, values[1] if len(values) > 1 else values[0], 0.0, 0.0)
        elif name == "rotate" and values:
            angle = math.radians(values[0])
            cos, sin = math.cos(angle), math.sin(angle)
            step = (cos, sin, -sin, cos, 0.0, 0.0)
            if len(values) == 3:
                cx, cy = values[1], values[2]
                step = multiply(
                    (1.0, 0.0, 0.0, 1.0, cx, cy), multiply(step, (1.0, 0.0, 0.0, 1.0, -cx, -cy))
                )
        elif name == "skewx" and values:
            step = (1.0, 0.0, math.tan(math.radians(values[0])), 1.0, 0.0, 0.0)
        elif name == "skewy" and values:
            step = (1.0, math.tan(math.radians(values[0])), 0.0, 1.0, 0.0, 0.0)
        matrix = multiply(matrix, step)
    return matrix


def parse_path(d: str) -> list[tuple]:
    """SVG path data as absolute M, L, C and Z commands."""
    tokens = _PATH_TOKEN.findall(d or "")
    out: list[tuple] = []
    index = 0
    command = ""
    x = y = 0.0
    start = (0.0, 0.0)
    last_control: tuple[float, float] | None = None
    last_quad: tuple[float, float] | None = None

    def take(count: int) -> list[float] | None:
        nonlocal index
        if index + count > len(tokens):
            return None
        values = tokens[index : index + count]
        if any(v.isalpha() for v in values):
            return None
        index += count
        return [float(v) for v in values]

    while index < len(tokens):
        token = tokens[index]
        if token.isalpha():
            command = token
            index += 1
            if command in "Zz":
                out.append(("Z",))
                x, y = start
                last_control = last_quad = None
                continue
        elif not command:
            index += 1
            continue
        relative = command.islower()
        upper = command.upper()
        if upper == "M":
            values = take(2)
            if values is None:
                break
            x, y = (x + values[0], y + values[1]) if relative else (values[0], values[1])
            out.append(("M", x, y))
            start = (x, y)
            command = "l" if relative else "L"
            last_control = last_quad = None
        elif upper == "L":
            values = take(2)
            if values is None:
                break
            x, y = (x + values[0], y + values[1]) if relative else (values[0], values[1])
            out.append(("L", x, y))
            last_control = last_quad = None
        elif upper == "H":
            values = take(1)
            if values is None:
                break
            x = x + values[0] if relative else values[0]
            out.append(("L", x, y))
            last_control = last_quad = None
        elif upper == "V":
            values = take(1)
            if values is None:
                break
            y = y + values[0] if relative else values[0]
            out.append(("L", x, y))
            last_control = last_quad = None
        elif upper in "CS":
            values = take(6 if upper == "C" else 4)
            if values is None:
                break
            if relative:
                values = [v + (x if i % 2 == 0 else y) for i, v in enumerate(values)]
            if upper == "S":
                cx1, cy1 = (
                    (2 * x - last_control[0], 2 * y - last_control[1]) if last_control else (x, y)
                )
                values = [cx1, cy1, *values]
            out.append(("C", *values))
            last_control = (values[2], values[3])
            x, y = values[4], values[5]
            last_quad = None
        elif upper in "QT":
            values = take(4 if upper == "Q" else 2)
            if values is None:
                break
            if relative:
                values = [v + (x if i % 2 == 0 else y) for i, v in enumerate(values)]
            if upper == "T":
                qx, qy = (2 * x - last_quad[0], 2 * y - last_quad[1]) if last_quad else (x, y)
                values = [qx, qy, *values]
            qx, qy, ex, ey = values
            out.append(
                (
                    "C",
                    x + 2 / 3 * (qx - x),
                    y + 2 / 3 * (qy - y),
                    ex + 2 / 3 * (qx - ex),
                    ey + 2 / 3 * (qy - ey),
                    ex,
                    ey,
                )
            )
            last_quad = (qx, qy)
            last_control = None
            x, y = ex, ey
        elif upper == "A":
            values = take(7)
            if values is None:
                break
            rx, ry, rotation, large, sweep, ex, ey = values
            if relative:
                ex, ey = x + ex, y + ey
            out.extend(_arc(x, y, rx, ry, rotation, bool(large), bool(sweep), ex, ey))
            x, y = ex, ey
            last_control = last_quad = None
        else:
            index += 1
    return out


def _arc(
    x1: float,
    y1: float,
    rx: float,
    ry: float,
    angle: float,
    large: bool,
    sweep: bool,
    x2: float,
    y2: float,
) -> list[tuple]:
    """An elliptical arc as cubic Béziers (SVG implementation notes, F.6)."""
    if rx == 0 or ry == 0 or (x1 == x2 and y1 == y2):
        return [("L", x2, y2)]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(angle)
    cos, sin = math.cos(phi), math.sin(phi)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    px = cos * dx + sin * dy
    py = -sin * dx + cos * dy
    scale = (px * px) / (rx * rx) + (py * py) / (ry * ry)
    if scale > 1:
        rx *= math.sqrt(scale)
        ry *= math.sqrt(scale)
    numerator = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px
    denominator = rx * rx * py * py + ry * ry * px * px
    factor = math.sqrt(max(0.0, numerator / denominator)) if denominator else 0.0
    if large == sweep:
        factor = -factor
    cxp = factor * rx * py / ry
    cyp = -factor * ry * px / rx
    cx = cos * cxp - sin * cyp + (x1 + x2) / 2
    cy = sin * cxp + cos * cyp + (y1 + y2) / 2

    def angle_of(ux: float, uy: float, vx: float, vy: float) -> float:
        dot = ux * vx + uy * vy
        length = math.hypot(ux, uy) * math.hypot(vx, vy)
        value = math.acos(max(-1.0, min(1.0, dot / length))) if length else 0.0
        return -value if ux * vy - uy * vx < 0 else value

    theta = angle_of(1, 0, (px - cxp) / rx, (py - cyp) / ry)
    delta = angle_of((px - cxp) / rx, (py - cyp) / ry, (-px - cxp) / rx, (-py - cyp) / ry)
    if not sweep and delta > 0:
        delta -= 2 * math.pi
    elif sweep and delta < 0:
        delta += 2 * math.pi
    segments = max(1, math.ceil(abs(delta) / (math.pi / 2)))
    step = delta / segments
    k = 4 / 3 * math.tan(step / 4)
    out: list[tuple] = []

    def point(t: float) -> tuple[float, float]:
        ex = rx * math.cos(t)
        ey = ry * math.sin(t)
        return cos * ex - sin * ey + cx, sin * ex + cos * ey + cy

    def derivative(t: float) -> tuple[float, float]:
        ex = -rx * math.sin(t)
        ey = ry * math.cos(t)
        return cos * ex - sin * ey, sin * ex + cos * ey

    t = theta
    for _ in range(segments):
        p0 = point(t)
        d0 = derivative(t)
        p1 = point(t + step)
        d1 = derivative(t + step)
        out.append(
            (
                "C",
                p0[0] + k * d0[0],
                p0[1] + k * d0[1],
                p1[0] - k * d1[0],
                p1[1] - k * d1[1],
                p1[0],
                p1[1],
            )
        )
        t += step
    return out


@dataclass(slots=True)
class SvgDrawing:
    """A parsed SVG element tree ready to draw at any scale."""

    root: Any
    width: float
    height: float
    view: tuple[float, float, float, float]
    class_styles: dict[str, dict[str, str]] = field(default_factory=dict)
    defaults: dict[str, str] = field(default_factory=dict)
    text: TextDrawer | None = None
    unsupported: set[str] = field(default_factory=set)
    _ids: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_element(
        cls,
        root: Any,
        *,
        class_styles: dict[str, dict[str, str]] | None = None,
        defaults: dict[str, str] | None = None,
        text: TextDrawer | None = None,
    ) -> SvgDrawing:
        view_box = [float(v) for v in _NUMBER.findall(_attr(root, "viewBox") or "")]
        width = _number(_attr(root, "width"), 0.0)
        height = _number(_attr(root, "height"), 0.0)
        if len(view_box) == 4 and view_box[2] > 0 and view_box[3] > 0:
            view = (view_box[0], view_box[1], view_box[2], view_box[3])
            if not width and not height:
                width, height = view[2], view[3]
            elif not height:
                height = width * view[3] / view[2]
            elif not width:
                width = height * view[2] / view[3]
        else:
            width = width or 300.0
            height = height or 150.0
            view = (0.0, 0.0, width, height)
        drawing = cls(
            root,
            width * 0.75,
            height * 0.75,
            view,
            class_styles or {},
            defaults or {},
            text,
        )
        for node in root.find_all(True) if hasattr(root, "find_all") else ():
            identifier = node.get("id")
            if identifier:
                drawing._ids[str(identifier)] = node
        return drawing

    def draw(self, page: Page, x: float, y: float, width: float) -> None:
        """Draw the picture with its top-left corner at ``(x, y)``, ``width`` points wide."""
        vx, vy, vw, vh = self.view
        height = width * self.height / self.width if self.width else width
        uniform = min(width / vw, height / vh) if vw and vh else 1.0
        offset_x = x + (width - vw * uniform) / 2
        offset_y = y + (height - vh * uniform) / 2
        page.save()
        page.clip(x, y, width, height)
        page.transform(uniform, 0.0, 0.0, uniform, offset_x - vx * uniform, offset_y - vy * uniform)
        style = {
            "fill": "#000000",
            "stroke": "none",
            "stroke-width": "1",
            "font-size": "16",
            "font-weight": "400",
            "text-anchor": "start",
            **self.defaults,
        }
        self._children(page, self.root, style, 1.0)
        page.restore()

    # Elements ---------------------------------------------------------------
    def _style(self, node: Any, parent: dict[str, str]) -> dict[str, str]:
        style = {key: parent[key] for key in _INHERITED if key in parent}
        for key in (*_INHERITED, "opacity", "display", "transform"):
            value = _attr(node, key)
            if value is not None:
                style[key] = str(value)
        for name in node.get("class") or ():
            style.update(self.class_styles.get(str(name), {}))
        inline = node.get("style")
        if inline:
            for declaration in str(inline).split(";"):
                if ":" in declaration:
                    key, value = declaration.split(":", 1)
                    style[key.strip().lower()] = value.strip()
        return style

    def _children(self, page: Page, node: Any, style: dict[str, str], opacity: float) -> None:
        for child in getattr(node, "children", ()):
            name = getattr(child, "name", None)
            if not name:
                continue
            self._element(page, child, style, opacity)

    def _element(self, page: Page, node: Any, parent: dict[str, str], opacity: float) -> None:
        name = node.name.lower()
        if name in (
            "defs",
            "title",
            "desc",
            "metadata",
            "style",
            "script",
            "marker",
            "clippath",
            "lineargradient",
            "radialgradient",
            "pattern",
            "mask",
            "filter",
            "symbol",
        ):
            return
        style = self._style(node, parent)
        if style.get("display") == "none" or style.get("visibility") == "hidden":
            return
        opacity *= _number(style.get("opacity"), 1.0)
        transform = style.pop("transform", None) or _attr(node, "transform")
        if transform:
            page.save()
            page.transform(*parse_transform(str(transform)))
        try:
            if name in ("g", "svg", "a", "switch"):
                self._children(page, node, style, opacity)
            elif name == "rect":
                self._rect(page, node, style, opacity)
            elif name in ("circle", "ellipse"):
                cx = _number(_attr(node, "cx"))
                cy = _number(_attr(node, "cy"))
                if name == "circle":
                    rx = ry = _number(_attr(node, "r"))
                else:
                    rx = _number(_attr(node, "rx"))
                    ry = _number(_attr(node, "ry"))
                if rx > 0 and ry > 0:
                    self._paint(page, ellipse_commands(cx, cy, rx, ry), style, opacity, closed=True)
            elif name == "line":
                commands = [
                    ("M", _number(_attr(node, "x1")), _number(_attr(node, "y1"))),
                    ("L", _number(_attr(node, "x2")), _number(_attr(node, "y2"))),
                ]
                self._paint(page, commands, {**style, "fill": "none"}, opacity, closed=False)
            elif name in ("polyline", "polygon"):
                values = [float(v) for v in _NUMBER.findall(_attr(node, "points") or "")]
                points = list(zip(values[0::2], values[1::2], strict=False))
                if len(points) >= 2:
                    commands: list[tuple] = [("M", *points[0])] + [("L", *p) for p in points[1:]]
                    if name == "polygon":
                        commands.append(("Z",))
                    self._paint(page, commands, style, opacity, closed=name == "polygon")
            elif name == "path":
                commands = parse_path(_attr(node, "d") or "")
                if commands:
                    self._paint(page, commands, style, opacity, closed=False)
            elif name == "text":
                self._text(page, node, style, opacity)
            elif name == "image":
                self._image(page, node)
            else:
                self.unsupported.add(name)
        finally:
            if transform:
                page.restore()

    def _rect(self, page: Page, node: Any, style: dict[str, str], opacity: float) -> None:
        width = _number(_attr(node, "width"))
        height = _number(_attr(node, "height"))
        if width <= 0 or height <= 0:
            return
        fill, fill_alpha = parse_color(style.get("fill"))
        stroke, stroke_alpha = parse_color(style.get("stroke"))
        fill_alpha *= _number(style.get("fill-opacity"), 1.0)
        stroke_alpha *= _number(style.get("stroke-opacity"), 1.0)
        radius = _number(_attr(node, "rx"), _number(_attr(node, "ry"), 0.0))
        page.rect(
            _number(_attr(node, "x")),
            _number(_attr(node, "y")),
            width,
            height,
            fill=fill,
            stroke=stroke,
            line_width=_number(style.get("stroke-width"), 1.0) if stroke else 0.0,
            radius=min(radius, width / 2, height / 2),
            opacity=opacity * min(fill_alpha if fill else 1.0, stroke_alpha if stroke else 1.0),
        )

    def _paint(
        self,
        page: Page,
        commands: list[tuple],
        style: dict[str, str],
        opacity: float,
        *,
        closed: bool,
    ) -> None:
        fill, fill_alpha = parse_color(style.get("fill"))
        stroke, stroke_alpha = parse_color(style.get("stroke"))
        fill_alpha *= _number(style.get("fill-opacity"), 1.0)
        stroke_alpha *= _number(style.get("stroke-opacity"), 1.0)
        width = _number(style.get("stroke-width"), 1.0)
        dash_values = [float(v) for v in _NUMBER.findall(style.get("stroke-dasharray") or "")]
        dash = tuple(dash_values) if dash_values and any(dash_values) else None
        cap = {"butt": 0, "round": 1, "square": 2}.get(
            (style.get("stroke-linecap") or "").strip(), 0
        )
        join = {"miter": 0, "round": 1, "bevel": 2}.get(
            (style.get("stroke-linejoin") or "").strip(), 0
        )
        if fill is not None and fill_alpha > 0:
            page.path(
                commands,
                fill=fill,
                opacity=opacity * fill_alpha,
                even_odd=style.get("fill-rule") == "evenodd",
            )
        if stroke is not None and stroke_alpha > 0 and width > 0:
            page.path(
                commands,
                stroke=stroke,
                line_width=width,
                opacity=opacity * stroke_alpha,
                dash=dash,
                join=join,
                cap=cap,
            )
        for key, at_end in (("marker-end", True), ("marker-start", False)):
            reference = style.get(key)
            if reference and reference.startswith("url(#"):
                marker = self._ids.get(reference[5:].rstrip(")").strip())
                if marker is not None:
                    self._marker(page, marker, commands, at_end, width, style, opacity)

    def _marker(
        self,
        page: Page,
        marker: Any,
        commands: list[tuple],
        at_end: bool,
        stroke_width: float,
        style: dict[str, str],
        opacity: float,
    ) -> None:
        points = _endpoints(commands, at_end)
        if points is None:
            return
        (px, py), (qx, qy) = points
        angle = math.atan2(qy - py, qx - px)
        if not at_end:
            angle += math.pi
        orient = str(_attr(marker, "orient") or "0")
        if orient not in ("auto", "auto-start-reverse"):
            angle = math.radians(_number(orient))
        elif orient == "auto-start-reverse" and not at_end:
            angle += math.pi
        units = str(_attr(marker, "markerUnits") or "strokeWidth")
        scale = stroke_width if units == "strokeWidth" else 1.0
        ref_x = _number(_attr(marker, "refX"))
        ref_y = _number(_attr(marker, "refY"))
        cos, sin = math.cos(angle), math.sin(angle)
        matrix = multiply(
            (cos * scale, sin * scale, -sin * scale, cos * scale, qx, qy),
            (1.0, 0.0, 0.0, 1.0, -ref_x, -ref_y),
        )
        page.save()
        page.transform(*matrix)
        inherited = {
            key: value
            for key, value in style.items()
            if key not in ("marker-start", "marker-end", "marker-mid")
        }
        inherited["stroke-dasharray"] = "none"
        self._children(page, marker, self._style(marker, inherited), opacity)
        page.restore()

    def _text(self, page: Page, node: Any, style: dict[str, str], opacity: float) -> None:
        if self.text is None:
            return
        size = _number(style.get("font-size"), 16.0)
        cursor_x = _number(_attr(node, "x"), 0.0, size)
        cursor_y = _number(_attr(node, "y"), 0.0, size)
        cursor_x += _number(_attr(node, "dx"), 0.0, size)
        cursor_y += _number(_attr(node, "dy"), 0.0, size)
        for child in node.children:
            name = getattr(child, "name", None)
            if name is None:
                content = " ".join(str(child).split())
                if content:
                    cursor_x += self._text_chunk(page, content, cursor_x, cursor_y, style, opacity)
                continue
            if name.lower() != "tspan":
                continue
            span = self._style(child, style)
            span_size = _number(span.get("font-size"), size)
            if _attr(child, "x") is not None:
                cursor_x = _number(_attr(child, "x"), cursor_x, span_size)
            if _attr(child, "y") is not None:
                cursor_y = _number(_attr(child, "y"), cursor_y, span_size)
            cursor_x += _number(_attr(child, "dx"), 0.0, span_size)
            cursor_y += _number(_attr(child, "dy"), 0.0, span_size)
            content = " ".join(child.get_text().split())
            if content:
                cursor_x += self._text_chunk(page, content, cursor_x, cursor_y, span, opacity)

    def _text_chunk(
        self, page: Page, content: str, x: float, y: float, style: dict[str, str], opacity: float
    ) -> float:
        assert self.text is not None
        return self.text(page, content, x, y, style, opacity)

    def _image(self, page: Page, node: Any) -> None:
        href = str(node.get("href") or node.get("xlink:href") or "")
        if not href.startswith("data:image/") or ";base64," not in href:
            self.unsupported.add("image")
            return
        try:
            image = load_image(base64.b64decode(href.split(",", 1)[1]))
        except (ImageError, ValueError):
            self.unsupported.add("image")
            return
        width = _number(_attr(node, "width"), image.width)
        height = _number(_attr(node, "height"), image.height)
        page.image(image, _number(_attr(node, "x")), _number(_attr(node, "y")), width, height)


def _attr(node: Any, name: str) -> Any:
    """Attributes in either case: the HTML parser lowercases ``viewBox`` and friends."""
    getter = getattr(node, "get", None)
    if getter is None:
        return None
    value = getter(name)
    if value is None and name.lower() != name:
        value = getter(name.lower())
    return value


def _endpoints(
    commands: list[tuple], at_end: bool
) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """Two points giving the path's direction at its end (or start): (from, to)."""
    points: list[tuple[float, float]] = []
    for command in commands:
        if command[0] in ("M", "L"):
            points.append((command[1], command[2]))
        elif command[0] == "C":
            points.extend(
                [(command[1], command[2]), (command[3], command[4]), (command[5], command[6])]
            )
    if len(points) < 2:
        return None
    if at_end:
        end = points[-1]
        for previous in reversed(points[:-1]):
            if previous != end:
                return previous, end
        return None
    start = points[0]
    for following in points[1:]:
        if following != start:
            return following, start
    return None
