"""Resolve document-local résumé artwork and strip publishing-irrelevant image metadata."""

from __future__ import annotations

import base64
import os
import re
import stat
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .diagnostics import Diagnostic

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGE_PIXELS = 16_000_000
PHOTO_SIZES = {"small": 21, "medium": 27, "large": 33}
WATERMARK_SIZES = {"small": 55, "medium": 85, "large": 110}
_IMAGE_SUFFIXES = {".png", ".jpeg", ".jpg"}
_BAD_COMPONENT = re.compile(r'[\\:*?"<>|\x00-\x1f\ud800-\udfff]')
_RESERVED = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)", re.I)
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_PNG_CHUNKS = frozenset({b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"sRGB", b"gAMA", b"cHRM"})
_JPEG_FRAMES = frozenset({0xC0, 0xC1, 0xC2})
_JPEG_SCAN_ESCAPE = re.compile(rb"\xff+(?![\x00\xd0-\xd7\xff])")


@dataclass(frozen=True, slots=True)
class ResumePhoto:
    enabled: bool = False
    path: str = ""
    shape: str = "circle"
    size: str = "medium"
    position: str = "end"


@dataclass(frozen=True, slots=True)
class ResumeWatermark:
    enabled: bool = False
    path: str = ""
    text: str = ""
    opacity: float = 0.065
    size: str = "medium"


@dataclass(frozen=True, slots=True)
class ResumeImage:
    path: Path
    mime: str
    data: bytes
    width: int
    height: int

    def data_uri(self) -> str:
        return f"data:{self.mime};base64,{base64.b64encode(self.data).decode('ascii')}"


@dataclass(frozen=True, slots=True)
class PublishedWatermark:
    image: ResumeImage | None
    text: str
    opacity: float
    width_mm: int


def parse_artwork(
    publication: dict[str, Any], error: Callable[[str, str], ValueError]
) -> tuple[ResumePhoto, ResumeWatermark]:
    def settings(name: str) -> dict[str, Any]:
        raw = publication.get(name, {})
        if not isinstance(raw, dict):
            raise error(f"$.publication.{name}", "expected an object.")
        enabled = raw.get("enabled", False)
        if not isinstance(enabled, bool):
            raise error(f"$.publication.{name}.enabled", "expected true or false.")
        path = raw.get("path", "")
        if not isinstance(path, str) or (path and not _asset_path_parts(path)):
            raise error(f"$.publication.{name}.path", "use a document-relative PNG or JPEG path.")
        return raw

    def choice(
        raw: dict[str, Any], name: str, key: str, allowed: tuple[str, ...], default: str
    ) -> str:
        value = raw.get(key, default)
        if value not in allowed:
            raise error(f"$.publication.{name}.{key}", f"expected one of: {', '.join(allowed)}.")
        return value

    photo = settings("photo")
    watermark = settings("watermark")
    text = watermark.get("text", "")
    if not isinstance(text, str) or len(text) > 160 or re.search(r"[\x00-\x1f\ud800-\udfff]", text):
        raise error("$.publication.watermark.text", "expected one line of up to 160 characters.")
    opacity = watermark.get("opacity", 0.065)
    if type(opacity) not in (int, float) or not 0 <= opacity <= 0.25:
        raise error("$.publication.watermark.opacity", "expected a number from 0 to 0.25.")
    return (
        ResumePhoto(
            photo.get("enabled", False),
            photo.get("path", ""),
            choice(photo, "photo", "shape", ("circle", "rounded", "square"), "circle"),
            choice(photo, "photo", "size", tuple(PHOTO_SIZES), "medium"),
            choice(photo, "photo", "position", ("start", "end"), "end"),
        ),
        ResumeWatermark(
            watermark.get("enabled", False),
            watermark.get("path", ""),
            text,
            opacity,
            choice(watermark, "watermark", "size", tuple(WATERMARK_SIZES), "medium"),
        ),
    )


def _asset_path_parts(value: str) -> list[str]:
    parts = value.split("/")
    if (
        len(value) > 512
        or len(parts) > 12
        or any(
            not part
            or part.endswith((".", " "))
            or _BAD_COMPONENT.search(part)
            or _RESERVED.match(part)
            for part in parts
        )
        or Path(parts[-1]).suffix.casefold() not in _IMAGE_SUFFIXES
    ):
        return []
    return parts


def _read_local(root: Path, parts: list[str]) -> bytes:
    with ExitStack() as stack:
        if os.name == "nt":
            from ._windows_paths import locked_directory, read_regular_file

            parent = root
            stack.enter_context(locked_directory(parent))
            for part in parts[:-1]:
                parent /= part
                stack.enter_context(locked_directory(parent))
            return read_regular_file(parent / parts[-1], MAX_IMAGE_BYTES)

        dir_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        parent_fd = os.open(root, dir_flags)
        stack.callback(os.close, parent_fd)
        for part in parts[:-1]:
            parent_fd = os.open(part, dir_flags, dir_fd=parent_fd)
            stack.callback(os.close, parent_fd)
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent_fd)
        with os.fdopen(fd, "rb") as handle:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_IMAGE_BYTES:
                raise OSError("Expected a small regular file")
            data = handle.read(MAX_IMAGE_BYTES + 1)
            if len(data) > MAX_IMAGE_BYTES:
                raise OSError("Asset exceeds its size limit")
            return data


def _valid_dimensions(width: int, height: int) -> bool:
    return 0 < width <= 8192 and 0 < height <= 8192 and width * height <= MAX_IMAGE_PIXELS


def _clean_png(data: bytes) -> tuple[bytes, int, int] | None:
    if len(data) < 33 or data[8:16] != b"\x00\x00\x00\x0dIHDR":
        return None
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    if not _valid_dimensions(width, height):
        return None
    cleaned = bytearray(_PNG_MAGIC)
    offset = 8
    seen_pixels = False
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset : offset + 4], "big")
        tag = data[offset + 4 : offset + 8]
        end = offset + size + 12
        if end > len(data):
            return None
        if tag in _PNG_CHUNKS:
            cleaned.extend(data[offset:end])
        elif tag[0] & 0x20 == 0:
            return None
        if tag == b"IEND":
            return (bytes(cleaned), width, height) if seen_pixels and size == 0 else None
        seen_pixels |= tag == b"IDAT"
        offset = end
    return None


def _clean_jpeg(data: bytes) -> tuple[bytes, int, int] | None:
    cleaned = bytearray(b"\xff\xd8")
    offset = 2
    width = height = 0
    seen_pixels = False
    while offset + 1 < len(data) and data[offset] == 0xFF:
        marker = offset + 1
        while marker < len(data) and data[marker] == 0xFF:
            marker += 1
        if marker >= len(data):
            return None
        tag = data[marker]
        if tag == 0xD9:
            cleaned.extend(b"\xff\xd9")
            return (bytes(cleaned), width, height) if seen_pixels and width and height else None
        size = int.from_bytes(data[marker + 1 : marker + 3], "big")
        end = marker + 1 + size
        if size < 2 or end > len(data):
            return None
        if tag in _JPEG_FRAMES and size >= 8:
            height = int.from_bytes(data[marker + 4 : marker + 6], "big")
            width = int.from_bytes(data[marker + 6 : marker + 8], "big")
            if not _valid_dimensions(width, height):
                return None
        # APP segments carry thumbnails, EXIF (including GPS), and other private metadata.
        # Preserve Adobe's fixed colour-transform flag used by some CMYK images.
        adobe_color = tag == 0xEE and size == 14 and data[marker + 3 : marker + 8] == b"Adobe"
        if (not 0xE0 <= tag <= 0xEF and tag != 0xFE) or adobe_color:
            cleaned.extend(data[offset:end])
        if tag == 0xDA:
            match = _JPEG_SCAN_ESCAPE.search(data, end)
            if match is None:
                return None
            cleaned.extend(data[end : match.start()])
            end = match.start()
            seen_pixels = True
        offset = end
    return None


def _load_image(path: str, source_path: str | Path) -> ResumeImage | None:
    parts = _asset_path_parts(path)
    if not parts:
        return None
    try:
        root = Path(source_path).parent.resolve(strict=True)
        data = _read_local(root, parts)
    except (OSError, RuntimeError, ValueError):
        return None
    suffix = Path(parts[-1]).suffix.casefold()
    if suffix == ".png" and data.startswith(_PNG_MAGIC):
        image, mime = _clean_png(data), "image/png"
    elif suffix in {".jpg", ".jpeg"} and data.startswith(b"\xff\xd8"):
        image, mime = _clean_jpeg(data), "image/jpeg"
    else:
        return None
    if image is None:
        return None
    cleaned, width, height = image
    return ResumeImage(root.joinpath(*parts), mime, cleaned, width, height)


def resolve_artwork(
    photo: ResumePhoto, watermark: ResumeWatermark, source_path: str | Path, *, plain: bool
) -> tuple[ResumeImage | None, PublishedWatermark | None, tuple[Diagnostic, ...]]:
    if plain:
        return None, None, ()
    warnings = []
    portrait = _load_image(photo.path, source_path) if photo.enabled else None
    if photo.enabled and portrait is None:
        warnings.append(
            Diagnostic(
                "MARDAS-R201",
                "warning",
                "Choose an available local PNG or JPEG for the résumé photo.",
            )
        )
    background = None
    if watermark.enabled and watermark.opacity > 0:
        image = _load_image(watermark.path, source_path) if watermark.path else None
        text = watermark.text.strip()
        if (watermark.path and image is None) or (not watermark.path and not text):
            warnings.append(
                Diagnostic(
                    "MARDAS-R202",
                    "warning",
                    "Use watermark text or choose an available local PNG or JPEG.",
                )
            )
        if image or text:
            background = PublishedWatermark(
                image, text, watermark.opacity, WATERMARK_SIZES[watermark.size]
            )
    return portrait, background, tuple(warnings)
