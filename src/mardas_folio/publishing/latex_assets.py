"""Companion files (images and diagrams) that a LaTeX publication references."""

from __future__ import annotations

import base64
import hashlib
import io
import re
from collections.abc import Callable
from importlib import import_module
from types import TracebackType
from urllib.parse import unquote_to_bytes

from bs4 import BeautifulSoup, Tag

from ..render_contracts import PdfOptions
from ..typeset.canvas import Page
from ..typeset.htmlflow import LayoutBuilder
from ..typeset.pdf import PdfWriter

MAX_ASSET_BYTES = 64 * 1024 * 1024
_DATA_URI = re.compile(
    r"data:(?P<mime>[a-z]+/[a-z0-9.+-]+)(?P<params>(?:;[^,;]*)*),(?P<data>.*)\Z",
    re.IGNORECASE | re.DOTALL,
)
_PNG = b"\x89PNG\r\n\x1a\n"
_JPEG = b"\xff\xd8\xff"
_PILLOW_FORMATS = {"image/gif", "image/webp", "image/bmp", "image/avif", "image/tiff"}
# The longest side of a diagram page; TeX scales the figure to the text block anyway.
_MAX_DIAGRAM_PT = 12000.0


def decode_data_uri(uri: str) -> tuple[str, bytes] | None:
    """Return the media type and bytes of a ``data:`` URI, or ``None`` if it is not one."""
    match = _DATA_URI.fullmatch(uri.strip())
    if not match:
        return None
    payload = match["data"]
    try:
        if ";base64" in match["params"].casefold():
            data = base64.b64decode(re.sub(r"\s+", "", payload) + "===", validate=False)
        else:
            data = unquote_to_bytes(payload)
    except ValueError:
        return None
    return match["mime"].casefold(), data


class AssetStore:
    """Collect content-addressed files that live in one directory beside the ``.tex`` file."""

    def __init__(self, directory: str) -> None:
        self.directory = directory
        self.files: dict[str, bytes] = {}
        self.warnings: set[str] = set()

    def add(self, data: bytes, suffix: str, *, prefix: str = "img") -> str:
        digest = hashlib.sha256(data).hexdigest()[:16]
        name = f"{prefix}-{digest}.{suffix}"
        self.files[name] = data
        return f"{self.directory}/{name}"

    def raster(self, mime: str, data: bytes) -> str | None:
        """Store an image TeX can include, converting formats it cannot read."""
        if len(data) > MAX_ASSET_BYTES:
            self.warnings.add("An image larger than 64 MiB was left out of the LaTeX export.")
            return None
        if mime == "image/png" and data.startswith(_PNG):
            return self.add(data, "png")
        if mime in {"image/jpeg", "image/jpg"} and data.startswith(_JPEG):
            return self.add(data, "jpg")
        if mime in _PILLOW_FORMATS or mime in {"image/png", "image/jpeg", "image/jpg"}:
            converted = _to_png(data)
            if converted is not None:
                return self.add(converted, "png")
        kind = mime.removeprefix("image/").upper() or "unknown"
        self.warnings.add(
            f"An image in {kind} format could not be converted for XeLaTeX (PNG, JPEG and SVG are "
            "supported everywhere) and was left out."
        )
        return None


def _to_png(data: bytes) -> bytes | None:
    try:
        # Optional for formats outside the native PNG and JPEG paths.
        image_module = import_module("PIL.Image")
        with image_module.open(io.BytesIO(data)) as image:
            image.seek(0)
            frame = image.convert("RGBA" if "A" in image.getbands() else "RGB")
            buffer = io.BytesIO()
            frame.save(buffer, "PNG", optimize=False)
            return buffer.getvalue()
    except Exception:
        return None


class DiagramRenderer:
    """Turn SVG into single-page vector PDFs with the native typesetter.

    The publication's own SVG renderer and theme draw each diagram, so a LaTeX figure
    looks like the PDF one. Nothing is executed and no resource is fetched: only shapes,
    text and embedded images are drawn.
    """

    def __init__(self, options: PdfOptions, builder: Callable[[], LayoutBuilder]) -> None:
        self._options = options
        self._factory = builder
        self._builder: LayoutBuilder | None = None
        self.failed = False

    def __enter__(self) -> "DiagramRenderer":
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        self.close()

    def close(self) -> None:
        self._builder = None

    def inline_svg(self, svg_markup: str) -> bytes | None:
        """Draw an SVG that relies on the document's theme, such as a Mermaid diagram.

        A diagram unit is a CSS pixel, as in the PDF, so its labels print at the PDF's size.
        """
        return self._print(svg_markup, unit=0.75)

    def svg_image(self, svg: bytes) -> bytes | None:
        """Draw a stand-alone SVG file as an image."""
        return self._print(svg.decode("utf-8", "replace"))

    def _print(self, markup: str, *, unit: float = 1.0) -> bytes | None:
        if self._options.cancelled and self._options.cancelled():
            return None
        try:
            svg = BeautifulSoup(markup, "html.parser").find("svg")
            if not isinstance(svg, Tag):
                return None
            if self._builder is None:
                self._builder = self._factory()
            drawing = self._builder.svg_drawing(svg)
            if drawing.width <= 0 or drawing.height <= 0:
                return None
            scale = min(unit, _MAX_DIAGRAM_PT / max(drawing.width, drawing.height))
            width, height = drawing.width * scale, drawing.height * scale
            page = Page(width, height)
            drawing.draw(page, 0.0, 0.0, width)
            return PdfWriter().render([page])
        except Exception:
            self.failed = True
            return None
