"""Companion files (images and diagrams) that a LaTeX publication references."""

from __future__ import annotations

import base64
import hashlib
import io
import re
from collections.abc import Callable
from types import TracebackType
from typing import Any
from urllib.parse import unquote_to_bytes

from ..render_contracts import PdfOptions
from .browser_session import RenderSession

MAX_ASSET_BYTES = 64 * 1024 * 1024
_DATA_URI = re.compile(
    r"data:(?P<mime>[a-z]+/[a-z0-9.+-]+)(?P<params>(?:;[^,;]*)*),(?P<data>.*)\Z",
    re.IGNORECASE | re.DOTALL,
)
_PNG = b"\x89PNG\r\n\x1a\n"
_JPEG = b"\xff\xd8\xff"
_PILLOW_FORMATS = {"image/gif", "image/webp", "image/bmp", "image/avif", "image/tiff"}
_SVG_PAGE = (
    "<!doctype html><meta charset=utf-8><style>"
    "html,body{margin:0;padding:0;background:transparent}"
    "img,svg{display:block}</style>{body}"
)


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
        from PIL import Image

        with Image.open(io.BytesIO(data)) as image:
            image.seek(0)
            frame = image.convert("RGBA" if "A" in image.getbands() else "RGB")
            buffer = io.BytesIO()
            frame.save(buffer, "PNG", optimize=False)
            return buffer.getvalue()
    except Exception:
        return None


class DiagramRenderer:
    """Turn SVG into single-page vector PDFs through Chromium, launched only when needed."""

    def __init__(self, options: PdfOptions, fragment_page: Callable[[str], str]) -> None:
        self._options = options
        self._fragment_page = fragment_page
        self._session: RenderSession | None = None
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
        session, self._session = self._session, None
        if session is not None:
            session.close()

    def inline_svg(self, svg_markup: str) -> bytes | None:
        """Print an SVG that relies on the document's theme variables."""
        return self._print(
            self._fragment_page(svg_markup),
            """() => {
              const svg = document.querySelector('svg');
              if (!svg) return null;
              document.body.replaceChildren(svg);
              const box = svg.viewBox && svg.viewBox.baseVal;
              const rect = svg.getBoundingClientRect();
              const width = box && box.width ? box.width : rect.width;
              const height = box && box.height ? box.height : rect.height;
              svg.style.cssText = `display:block;max-width:none;max-height:none;width:${width}px;height:${height}px`;
              return [width, height];
            }""",
        )

    def svg_image(self, svg: bytes) -> bytes | None:
        """Print a stand-alone SVG file as an image, so scripts and resources never load."""
        encoded = base64.b64encode(svg).decode("ascii")
        page = _SVG_PAGE.replace("{body}", f'<img src="data:image/svg+xml;base64,{encoded}">')
        return self._print(
            page,
            """async () => {
              const image = document.querySelector('img');
              await image.decode().catch(() => {});
              const width = image.naturalWidth || 640;
              const height = image.naturalHeight || 480;
              image.style.cssText = `width:${width}px;height:${height}px`;
              return [width, height];
            }""",
        )

    def _print(self, html: str, measure: str) -> bytes | None:
        if self._options.cancelled and self._options.cancelled():
            return None
        try:
            if self._session is None:
                self._session = RenderSession()
            with self._session.page(self._options) as page:
                page.set_content(html, wait_until="load")
                size: Any = page.evaluate(measure)
                if not size or size[0] <= 0 or size[1] <= 0:
                    return None
                width, height = min(float(size[0]), 16000.0), min(float(size[1]), 16000.0)
                page.add_style_tag(
                    content=f"@page{{size:{width:.2f}px {height:.2f}px;margin:0}}"
                    "html,body{margin:0;padding:0;background:transparent}"
                )
                return page.pdf(prefer_css_page_size=True, print_background=True, page_ranges="1")
        except Exception:
            self.failed = True
            return None
