"""Cache one printed preview and rasterize only the pages the UI asks for."""

from __future__ import annotations

import base64
import struct
import zlib
from contextlib import closing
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


class PdfPreview:
    def __init__(self) -> None:
        self._directory: TemporaryDirectory[str] | None = None
        self._id: str | None = None

    def close(self) -> None:
        if self._directory is not None:
            self._directory.cleanup()
            self._directory = None
        self._id = None

    def release(self, preview_id: str) -> bool:
        if self._id != preview_id:
            return False
        self.close()
        return True

    def render(self, options: PdfOptions, *, session: RenderSession) -> dict[str, Any]:
        import pypdfium2

        options = document_options(options)
        directory = TemporaryDirectory(prefix="folio-pdf-preview-")
        path = Path(directory.name) / "preview.pdf"
        options.output_path = path
        # Preview writes only to its own temporary directory.
        options.debug_html = None
        options.quality_report = None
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
        return {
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

    def page_image(self, preview_id: str, page_number: int) -> dict[str, str]:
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
                scale = min(2.5, 2100 / max(page.get_size()))
                with closing(
                    page.render(
                        scale=scale,
                        rev_byteorder=True,
                        force_bitmap_format=pypdfium2.raw.FPDFBitmap_BGR,
                        draw_annots=True,
                    )
                ) as bitmap:
                    png = _rgb_png(
                        bitmap.width,
                        bitmap.height,
                        bitmap.stride,
                        memoryview(bitmap.buffer).cast("B"),
                    )
        return {"png_base64": base64.b64encode(png).decode("ascii")}
