"""Compose figure blocks into the current document flow."""

from __future__ import annotations

import base64
import hashlib
import re
import urllib.parse
from dataclasses import dataclass
from typing import TYPE_CHECKING

from bs4 import BeautifulSoup
from bs4.element import Tag

from .canvas import Page
from .flow import Box, Frame
from .images import Image, ImageError, load_image
from .layout_primitives import (
    Ctx,
    _float,
)
from .paragraph import TextStyle
from .svg import SvgDrawing, parse_color
from .theme import diagram_colors

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder
from .formula_blocks import FormulaLayout


@dataclass(slots=True)
class FigureLayout:
    builder: LayoutBuilder

    def figure(self, node: Tag, ctx: Ctx, classes: list[str]) -> None:
        theme = self.builder.theme
        children = [child for child in node.children if isinstance(child, Tag)]
        captions = [child for child in children if child.name == "figcaption"]
        content = [child for child in children if child.name != "figcaption"]
        leading_caption = (
            captions[0] if captions and children and children[0] is captions[0] else None
        )
        trailing = [caption for caption in captions if caption is not leading_caption]
        if "code-block" in classes:
            label = leading_caption.get_text(" ", strip=True) if leading_caption is not None else ""
            target = next(
                (child for child in content if child.name in ("div", "pre", "table")), None
            )
            if target is not None:
                self.builder.code(target, ctx, label=label)
            for caption in trailing:
                self.builder.caption(caption, ctx, before=False)
            return
        if "md2pdf-equation" in classes:
            math = node.find(class_="math")
            number = node.find(class_="md2pdf-equation-number")
            if math is not None:
                FormulaLayout(self.builder).display_math(
                    math.get_text(), ctx, number=number.get_text(strip=True) if number else ""
                )
            return
        if "mermaid-diagram" in classes:
            svg = node.find("svg")
            if svg is None:
                self.builder.blocks(node, ctx)
                return
            limit = (
                108
                if "mermaid-diagram--wide" in classes
                else 165
                if "mermaid-diagram--tall" in classes
                else 185
            )
            # A diagram stands on the page like a figure: no panel around it, drawn at one
            # scale (a diagram unit is a CSS pixel) so every diagram's labels share a size, and
            # its caption, when the author gave one, under it.
            self.builder.gap(theme.paragraph_space * 1.2, ctx)
            self.svg_block(svg, ctx, max_height=limit * 72 / 25.4, gap=False, unit=0.75)
            for caption in [*([leading_caption] if leading_caption is not None else []), *trailing]:
                self.builder.caption(caption, ctx, before=False)
            self.builder.gap(theme.paragraph_space * 1.2, ctx)
            return
        self.builder.gap(theme.paragraph_space * 1.2, ctx)
        if leading_caption is not None:
            self.builder.caption(leading_caption, ctx, before=True)
        for child in content:
            lone_image = (
                child.find("img")
                if child.name == "p"
                and len([c for c in child.children if isinstance(c, Tag)]) == 1
                and not child.get_text(strip=True)
                else None
            )
            if child.name == "img":
                self.image_block(child, ctx, gap=False, keep=bool(trailing))
            elif child.name == "svg":
                self.svg_block(child, ctx, gap=False)
            elif isinstance(lone_image, Tag):
                self.image_block(lone_image, ctx, gap=False, keep=bool(trailing))
            else:
                self.builder.block(child, ctx)
        for caption in trailing:
            self.builder.caption(caption, ctx, before=False)
        self.builder.gap(theme.paragraph_space * 1.2, ctx)

    def load(self, src: str) -> Image | SvgDrawing | None:
        key = hashlib.sha1(src.encode("utf-8", "replace")).hexdigest()
        return self.builder.cached_image(key, lambda: self.decode(src))

    def decode(self, src: str) -> Image | SvgDrawing | None:
        result: Image | SvgDrawing | None = None
        if src.startswith("data:") and "," in src:
            header, payload = src.split(",", 1)
            try:
                data = (
                    base64.b64decode(payload)
                    if ";base64" in header
                    else urllib.parse.unquote_to_bytes(payload)
                )
            except ValueError:
                data = b""
            if "svg" in header:
                soup = BeautifulSoup(data.decode("utf-8", "replace"), "html.parser")
                svg = soup.find("svg")
                if svg is not None:
                    result = self.svg_drawing(svg)
            elif data:
                try:
                    result = load_image(data)
                except ImageError as exc:
                    mime = header[5:].split(";", 1)[0]
                    self.builder.warn("image", f"An embedded {mime or 'image'} was left out: {exc}")
        else:
            self.builder.warn(
                "image", "An image that is not embedded in the document was left out."
            )
        return result

    def image_size(
        self, node: Tag, image: Image | SvgDrawing, ctx: Ctx, max_height: float | None = None
    ) -> tuple[float, float]:
        if isinstance(image, SvgDrawing):
            natural_w, natural_h = image.width, image.height
        else:
            natural_w, natural_h = image.width * 0.75, image.height * 0.75
        ratio = natural_h / natural_w if natural_w else 1.0
        width = natural_w
        style = str(node.get("style") or "")
        requested = node.get("width")
        found = re.search(r"(?:^|;)\s*width\s*:\s*([0-9.]+)\s*(px|%|pt|mm|em)?", style)
        if found:
            requested = found.group(1) + (found.group(2) or "px")
        if requested:
            text = str(requested).strip()
            number = re.match(r"([0-9.]+)\s*(px|%|pt|mm|em)?", text)
            if number:
                value = float(number.group(1))
                unit = number.group(2) or "px"
                width = {
                    "%": ctx.width * value / 100,
                    "pt": value,
                    "mm": value * 72 / 25.4,
                    "em": value * ctx.style.size,
                }.get(unit, value * 0.75)
        width = min(width, ctx.width)
        height = width * ratio
        limit = max_height or self.builder.image_limit or self.builder.theme.content_height * 0.82
        if height > limit:
            height = limit
            width = height / ratio if ratio else width
        return width, height

    def image_block(self, node: Tag, ctx: Ctx, *, gap: bool = True, keep: bool = False) -> None:
        theme = self.builder.theme
        src = str(node.get("src") or "")
        image = self.load(src) if src else None
        if gap:
            self.builder.gap(theme.paragraph_space * 1.2, ctx)
        if image is None:
            alt = str(node.get("alt") or "").strip()
            self.placeholder(alt or "Image", ctx)
            return
        width, height = self.image_size(node, image, ctx)
        x0 = ctx.x + (ctx.width - width) / 2

        def draw(page: Page, x: float, y: float) -> None:
            if isinstance(image, SvgDrawing):
                image.draw(page, x + x0, y, width)
            else:
                page.image(image, x + x0, y, width, height)

        self.builder.push(Box(height, draw=draw, frames=ctx.frames, keep=keep))
        if gap:
            self.builder.gap(theme.paragraph_space * 1.2, ctx)

    def placeholder(self, text: str, ctx: Ctx) -> None:
        theme = self.builder.theme
        style = ctx.style.derive(size=theme.small_size, color=theme.muted, italic=True)
        frame = Frame(
            ctx.x, ctx.width, fill=theme.soft, stroke=theme.line, radius=4, pad=theme.size * 0.6
        )

        def build(inner: Ctx) -> None:
            self.builder.lines([(text, style)], inner, align="center")

        self.builder.framed(ctx, frame, build, inset=theme.size)

    def svg_drawing(self, svg: Tag) -> SvgDrawing:
        theme = self.builder.theme
        colors = diagram_colors(theme)
        classes = {
            "md2pdf-mermaid-bg": {"fill": "none", "stroke": "none"},
            "md2pdf-mermaid-node-shape": {
                "fill": colors["node"],
                "stroke": colors["node_line"],
                "stroke-width": "1.2",
            },
            "md2pdf-mermaid-node-detail": {"fill": "none", "opacity": "0.66"},
            "md2pdf-mermaid-node-label": {
                "fill": colors["ink"],
                "font-size": "12",
                "font-weight": "400",
                "dominant-baseline": "middle",
                "stroke": "none",
            },
            "md2pdf-mermaid-edge": {
                "stroke": colors["edge"],
                "stroke-width": "1.3",
                "fill": "none",
                "stroke-linejoin": "round",
            },
            "md2pdf-mermaid-edge-dotted": {"stroke-dasharray": "4 3"},
            "md2pdf-mermaid-edge-thick": {"stroke-width": "2.4"},
            "md2pdf-mermaid-arrow-head": {"fill": colors["edge"], "stroke": "none"},
            "md2pdf-mermaid-edge-label-bg": {"fill": colors["label_fill"], "stroke": "none"},
            "md2pdf-mermaid-edge-label": {
                "fill": colors["muted"],
                "font-size": "11",
                "font-weight": "400",
                "stroke": "none",
            },
        }
        ink = colors["ink"]
        return SvgDrawing.from_element(
            svg,
            class_styles=classes,
            defaults={"fill": ink},
            text=self._svg_text,
        )

    def _svg_text(
        self, page: Page, text: str, x: float, y: float, style: dict[str, str], opacity: float
    ) -> float:
        theme = self.builder.theme
        size = _float(style.get("font-size"), 16.0)
        weight_text = (style.get("font-weight") or "400").strip().lower()
        weight = (
            700
            if weight_text in ("bold", "bolder")
            or (weight_text.isdigit() and int(weight_text) >= 600)
            else 400
        )
        color, _ = parse_color(style.get("fill") or "#000000", theme.ink)
        if color is None:
            return 0.0
        text_style = TextStyle(
            theme.family,
            theme.rtl_family,
            size,
            weight=weight,
            italic=(style.get("font-style") or "") == "italic",
            color=color,
        )
        direction = (style.get("direction") or "").strip()
        line = self.builder.composer.compose(
            [(text, text_style)],
            1e6,
            base_style=text_style,
            align="left",
            direction=direction if direction in ("ltr", "rtl") else None,
            line_height=1.0,
        ).lines[0]
        anchor = (style.get("text-anchor") or "start").strip()
        rtl = direction == "rtl"
        if anchor == "middle":
            left = x - line.width / 2
        elif (anchor == "end") != rtl:
            left = x - line.width
        else:
            left = x
        baseline = y
        dominant = (style.get("dominant-baseline") or "").strip()
        if dominant in ("middle", "central"):
            baseline = y + size * 0.35
        elif dominant in ("hanging", "text-before-edge"):
            baseline = y + size * 0.8
        line.draw(page, left - line.offset, baseline - line.ascent)
        return line.width

    def svg_block(
        self,
        node: Tag,
        ctx: Ctx,
        *,
        max_height: float | None = None,
        gap: bool = True,
        fill: bool = False,
        unit: float | None = None,
    ) -> None:
        theme = self.builder.theme
        drawing = self.svg_drawing(node)
        width, height = self.image_size(node, drawing, ctx, max_height)
        if unit is not None and drawing.width > 0 and drawing.height > 0:
            # ``unit`` points per drawing unit, within the column and the height limit.
            width = min(drawing.width * unit, ctx.width)
            height = width * drawing.height / drawing.width
            limit = max_height or self.builder.image_limit or theme.content_height * 0.82
            if height > limit:
                height = limit
                width = height * drawing.width / drawing.height
        elif fill and drawing.width > 0 and drawing.height > 0:
            width = ctx.width
            height = width * drawing.height / drawing.width
            limit = max_height or self.builder.image_limit or theme.content_height * 0.82
            if height > limit:
                height = limit
                width = height * drawing.width / drawing.height
        if gap:
            self.builder.gap(theme.paragraph_space * 1.2, ctx)
        x0 = ctx.x + (ctx.width - width) / 2

        def draw(page: Page, x: float, y: float) -> None:
            drawing.draw(page, x + x0, y, width)

        self.builder.push(Box(height, draw=draw, frames=ctx.frames))
        if drawing.unsupported:
            self.builder.warn(
                "svg",
                "A drawing uses SVG features the native renderer skips: "
                + ", ".join(sorted(drawing.unsupported)),
            )
        if gap:
            self.builder.gap(theme.paragraph_space * 1.2, ctx)
