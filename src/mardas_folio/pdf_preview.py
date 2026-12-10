"""Cache one printed preview and rasterize only the pages the UI asks for."""

from __future__ import annotations

import base64
import dataclasses
import hashlib
import os
import re
import struct
import time
import zlib
from contextlib import closing
from ctypes import byref, c_float, c_int
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import Any
from uuid import uuid4

from .engine_errors import EngineError
from .page_geometry import page_geometry
from .publishing.quality import _check_cancel
from .render_contracts import BODY_TYPOGRAPHY_FIELDS, PdfOptions
from .renderer import RenderSession, convert
from .source_documents import document_options

# PDFium calls across independent EngineService instances must also serialize.
_PDFIUM_LOCK = Lock()

# Bounds of a requested page image width. The scale cap keeps a small page at a
# high zoom from asking for a bitmap larger than the page could ever show.
PAGE_IMAGE_MIN_WIDTH = 64
PAGE_IMAGE_MAX_WIDTH = 4000
PAGE_IMAGE_MAX_SCALE = 4.0


# A printed preview is reused only while it is provably identical to what a new
# conversion would produce. The limits keep that proof cheap and conservative.
_REUSE_SECONDS = 600
_TREE_ENTRY_LIMIT = 4000
_TREE_DEPTH_LIMIT = 4
_SKIPPED_DIRECTORIES = frozenset({".git", "node_modules", "__pycache__", ".venv"})
# Local files the renderer reads on behalf of the source: image destinations, HTML
# asset attributes, CSS url() and path-valued metadata. Prose that merely mentions a
# path does not count. A target outside the source tree cannot be fingerprinted
# from the tree, so such a document is never reused.
_OUTSIDE = r"(?:\.\.[\\/]|[\\/]|file:|[A-Za-z]:[\\/])"
_ESCAPING_REFERENCE = re.compile(
    rf"!\[[^\]]*\]\(\s*<?{_OUTSIDE}"
    rf"|\b(?:src|srcset|poster|data|href)\s*=\s*[\"']\s*{_OUTSIDE}"
    rf"|url\(\s*[\"']?{_OUTSIDE}"
    rf"|^[ \t]*[\w.-]+:[ \t]*[\"']?{_OUTSIDE}"
    rf"|^[ \t]*\[[^\]]+\]:[ \t]*<?{_OUTSIDE}",
    re.MULTILINE,
)
_VOLATILE_FIELDS = frozenset(
    {
        "output_path",
        "debug_html",
        "quality_report",
        "quality_log",
        "progress",
        "cancelled",
        "protected_inputs",
    }
)


def _tree_signature(root: Path, digest: Any) -> bool:
    """Hash names, sizes and mtimes below ``root``; False when it is too large."""

    entries = 0
    stack = [(root, 0)]
    while stack:
        directory, depth = stack.pop()
        try:
            children = sorted(os.scandir(directory), key=lambda entry: entry.name)
        except OSError:
            return False
        for entry in children:
            try:
                info = entry.stat()
                is_directory = entry.is_dir(follow_symlinks=False)
            except OSError:
                return False
            entries += 1
            if entries > _TREE_ENTRY_LIMIT:
                return False
            digest.update(f"{entry.path}\0{info.st_size}\0{info.st_mtime_ns}\n".encode())
            if (
                is_directory
                and entry.name not in _SKIPPED_DIRECTORIES
                and depth < _TREE_DEPTH_LIMIT
            ):
                stack.append((Path(entry.path), depth + 1))
    return True


def preview_fingerprint(options: PdfOptions) -> str | None:
    """Identify every input of a preview, or None when that cannot be proven."""

    if options.allow_remote_assets or options.unsafe_html:
        return None
    try:
        source = options.input_path.read_bytes()
    except OSError:
        return None
    if _ESCAPING_REFERENCE.search(source.decode("utf-8", "replace")):
        return None
    digest = hashlib.sha256()
    digest.update(source)
    for field in dataclasses.fields(options):
        if field.name in _VOLATILE_FIELDS:
            continue
        digest.update(f"{field.name}={getattr(options, field.name)!r}\n".encode())
    external: list[Path] = [
        value
        for value in (
            options.cover_logo,
            options.brand_logo,
            options.watermark_image,
            options.font_dir,
            *options.bibliography_sources,
        )
        if isinstance(value, Path)
    ]
    for path in external:
        if path.is_dir():
            if not _tree_signature(path, digest):
                return None
        else:
            try:
                info = path.stat()
            except OSError:
                return None
            digest.update(f"{path}\0{info.st_size}\0{info.st_mtime_ns}\n".encode())
    if not _tree_signature(options.input_path.parent, digest):
        return None
    return digest.hexdigest()


def pdf_preview_available() -> bool:
    return find_spec("pypdfium2") is not None


def _png_chunk(kind: bytes, contents: bytes) -> bytes:
    data = kind + contents
    return struct.pack(">I", len(contents)) + data + struct.pack(">I", zlib.crc32(data))


def _rgb_png(width: int, height: int, stride: int, pixels: memoryview) -> bytes:
    # PNG filter 0, with any PDFium row padding omitted.
    rows = b"".join(
        b"\0" + pixels[row : row + width * 3].tobytes() for row in range(0, stride * height, stride)
    )
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + _png_chunk(b"IDAT", zlib.compress(rows, level=3))
        + _png_chunk(b"IEND", b"")
    )


def _page_links(pdf: Any, page: Any) -> list[dict[str, Any]]:
    """Internal destinations in the coordinate system of the printed preview image."""
    from pypdfium2 import raw

    links = []
    index, link = c_int(), raw.FPDF_LINK()
    width, height = page.get_size()
    while raw.FPDFLink_Enumerate(page, byref(index), byref(link)):
        dest = raw.FPDFLink_GetDest(pdf, link)
        if not dest:
            action = raw.FPDFLink_GetAction(link)
            if not action or raw.FPDFAction_GetType(action) != raw.PDFACTION_GOTO:
                continue
            dest = raw.FPDFAction_GetDest(pdf, action)
        if not dest:
            continue
        target = raw.FPDFDest_GetDestPageIndex(pdf, dest)
        rect = raw.FS_RECTF()
        if not 0 <= target < len(pdf) or not raw.FPDFLink_GetAnnotRect(link, byref(rect)):
            continue
        has_x, has_y, has_zoom = c_int(), c_int(), c_int()
        x, y, zoom = c_float(), c_float(), c_float()
        raw.FPDFDest_GetLocationInPage(
            dest, byref(has_x), byref(has_y), byref(has_zoom), byref(x), byref(y), byref(zoom)
        )
        top = 1 - y.value / pdf.get_page_size(target)[1] if has_y.value else 0
        links.append(
            {
                "rect": [
                    rect.left / width,
                    1 - rect.top / height,
                    (rect.right - rect.left) / width,
                    (rect.top - rect.bottom) / height,
                ],
                "page": target + 1,
                "top": max(0, min(1, top)),
            }
        )
    return links


class PdfPreview:
    def __init__(self) -> None:
        self._directory: TemporaryDirectory[str] | None = None
        self._id: str | None = None
        self._fingerprint: str | None = None
        self._payload: dict[str, Any] | None = None
        self._rendered_at = 0.0
        self.reuse_count = 0

    def close(self) -> None:
        if self._directory is not None:
            self._directory.cleanup()
            self._directory = None
        self._id = None
        self._fingerprint = None
        self._payload = None

    def release(self, preview_id: str) -> bool:
        if self._id != preview_id:
            return False
        self.close()
        return True

    def render(self, options: PdfOptions, *, session: RenderSession) -> dict[str, Any]:
        import pypdfium2

        options = document_options(options)
        # Preview writes only to its own temporary directory.
        options.debug_html = None
        options.quality_report = None
        fingerprint = preview_fingerprint(options)
        if (
            fingerprint is not None
            and fingerprint == self._fingerprint
            and self._payload is not None
            and self._directory is not None
            and time.monotonic() - self._rendered_at < _REUSE_SECONDS
            and (Path(self._directory.name) / "preview.pdf").is_file()
        ):
            self.reuse_count += 1
            return {**self._payload, "reused": True}
        directory = TemporaryDirectory(prefix="folio-pdf-preview-")
        path = Path(directory.name) / "preview.pdf"
        options.output_path = path
        try:
            convert(options, session=session)
            _check_cancel(options)
            with _PDFIUM_LOCK, pypdfium2.PdfDocument(path) as pdf:
                count = len(pdf)
                width, height = pdf.get_page_size(0)
            _check_cancel(options)
        except BaseException:
            directory.cleanup()
            raise

        self.close()
        self._directory = directory
        self._id = uuid4().hex
        self._fingerprint = fingerprint
        self._rendered_at = time.monotonic()
        payload = {
            "pdf_id": self._id,
            "page_count": count,
            "has_cover": bool(options.cover),
            "page": {
                **page_geometry(options),
                "width_mm": width * 25.4 / 72,
                "height_mm": height * 25.4 / 72,
                "orientation": "landscape" if width > height else "portrait",
            },
            "typography": {
                key: {
                    "value": getattr(options, key),
                    "from_project": key in options.project_typography,
                }
                for key in BODY_TYPOGRAPHY_FIELDS
            },
        }
        self._payload = payload
        return payload

    def page_image(
        self, preview_id: str, page_number: int, width_px: int | None = None
    ) -> dict[str, Any]:
        """Return one page as a PNG, ``width_px`` wide when the viewer asks for a size.

        Without a width the page is drawn 2100 px on its long side. Drawing time
        grows with the pixel count, and a cover with soft masks and blend modes
        took 3.3 s at that size against 0.4 s at the 700 px a preview pane
        shows, so the viewer asks for what it displays and upgrades on zoom.
        """
        import pypdfium2

        if self._directory is None or preview_id != self._id:
            raise EngineError(
                "This PDF preview has expired. Refresh it to see its pages.",
                code="MARDAS-PREVIEW-EXPIRED",
            )

        path = Path(self._directory.name) / "preview.pdf"
        with _PDFIUM_LOCK, pypdfium2.PdfDocument(path) as pdf:
            if not 1 <= page_number <= len(pdf):
                raise EngineError("PDF page is out of range.", code="MARDAS-INVALID-PARAMS")
            with closing(pdf[page_number - 1]) as page:
                links = _page_links(pdf, page)
                if width_px is None:
                    scale = min(2.5, 2100 / max(page.get_size()))
                else:
                    scale = min(PAGE_IMAGE_MAX_SCALE, width_px / page.get_width())
                with closing(
                    page.render(
                        scale=scale,
                        rev_byteorder=True,
                        force_bitmap_format=pypdfium2.raw.FPDFBitmap_BGR,
                        draw_annots=True,
                    )
                ) as bitmap:
                    width, height = bitmap.width, bitmap.height
                    png = _rgb_png(
                        width,
                        height,
                        bitmap.stride,
                        memoryview(bitmap.buffer).cast("B"),
                    )
        return {
            "links": links,
            "png_base64": base64.b64encode(png).decode("ascii"),
            "width_px": width,
            "height_px": height,
        }
