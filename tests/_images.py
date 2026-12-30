"""Small RGB fixtures and pixel checks for tests without an image editor."""

from contextlib import closing
from pathlib import Path

from mardas_folio.pdf_preview import _rgb_png


def solid_png(path: Path, width: int, height: int, color: str) -> Path:
    pixel = bytes.fromhex(color.removeprefix("#"))
    assert len(pixel) == 3
    data = memoryview(pixel * width * height)
    path.write_bytes(_rgb_png(width, height, width * 3, data))
    return path


def page_rgb(page) -> tuple[int, int, bytes]:
    import pypdfium2

    with closing(
        page.render(scale=1, rev_byteorder=True, force_bitmap_format=pypdfium2.raw.FPDFBitmap_BGR)
    ) as bitmap:
        # Ignore row padding when comparing pixels between platforms.
        width, height = bitmap.width, bitmap.height
        data = memoryview(bitmap.buffer).cast("B")
        pixels = b"".join(
            data[offset : offset + width * 3]
            for offset in range(0, height * bitmap.stride, bitmap.stride)
        )
    return width, height, pixels
