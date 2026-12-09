"""Raster images for PDF embedding: JPEG passes through, PNG is embedded natively."""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_ADAM7 = (
    (0, 0, 8, 8),
    (4, 0, 8, 8),
    (0, 4, 4, 8),
    (2, 0, 4, 4),
    (0, 2, 2, 4),
    (1, 0, 2, 2),
    (0, 1, 1, 2),
)


class ImageError(ValueError):
    """The image data is not a supported JPEG or PNG."""


@dataclass(slots=True, eq=False)
class Image:
    width: int
    height: int
    data: bytes
    filter: str | None
    color_space: str
    bits: int = 8
    decode_parms: str | None = None
    alpha: bytes | None = None

    @property
    def aspect(self) -> float:
        return self.height / self.width if self.width else 1.0


def load_image(data: bytes) -> Image:
    """``data`` ready to embed; :class:`ImageError` for anything that is not a whole JPEG or PNG."""
    try:
        if data.startswith(b"\xff\xd8"):
            return _jpeg(data)
        if data.startswith(_PNG_SIGNATURE):
            return _png(data)
    except (struct.error, zlib.error, IndexError) as exc:
        raise ImageError("The image data is damaged.") from exc
    raise ImageError("Only PNG, JPEG and SVG images are supported.")


@lru_cache(maxsize=64)
def _cached(path_text: str, mtime_ns: int, size: int) -> Image:
    return load_image(Path(path_text).read_bytes())


def load_image_file(path: Path) -> Image:
    stat = path.stat()
    return _cached(str(path), stat.st_mtime_ns, stat.st_size)


def _jpeg(data: bytes) -> Image:
    index = 2
    adobe = False
    while index + 4 <= len(data):
        if data[index] != 0xFF:
            index += 1
            continue
        marker = data[index + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            index += 2
            continue
        length = struct.unpack(">H", data[index + 2 : index + 4])[0]
        if marker == 0xEE and data[index + 4 : index + 9] == b"Adobe":
            adobe = True
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            bits, height, width, components = struct.unpack(">BHHB", data[index + 4 : index + 10])
            space = {1: "/DeviceGray", 3: "/DeviceRGB", 4: "/DeviceCMYK"}.get(components)
            if space is None or not width or not height:
                break
            image = Image(width, height, data, "DCTDecode", space, bits)
            if components == 4 and adobe:
                image.decode_parms = None
                image.color_space = "/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]"
            return image
        index += 2 + length
    raise ImageError("The JPEG image has no readable frame header.")


def _png(data: bytes) -> Image:
    index = 8
    header = None
    palette = b""
    transparency = b""
    idat = bytearray()
    complete = False
    while index + 12 <= len(data):
        length, kind = struct.unpack(">I4s", data[index : index + 8])
        end = index + 12 + length
        if end > len(data):
            break
        chunk = data[index + 8 : end - 4]
        index = end
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", chunk)
        elif kind == b"PLTE":
            palette = chunk
        elif kind == b"tRNS":
            transparency = chunk
        elif kind == b"IDAT":
            idat += chunk
        elif kind == b"IEND":
            complete = True
            break
    if header is None:
        raise ImageError("The PNG image has no header.")
    if not complete:
        # A file that stops before IEND lost its end (a dropped download, a partial copy); its
        # pixel stream cannot be trusted even where it would still pass straight through.
        raise ImageError("The PNG image is incomplete.")
    width, height, depth, color, _compression, _filter, interlace = header
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color)
    if channels is None or depth not in (1, 2, 4, 8, 16):
        raise ImageError("The PNG colour type is not supported.")
    space = "/DeviceGray" if color in (0, 4) else "/DeviceRGB"
    if color == 3:
        entries = len(palette) // 3
        space = f"[/Indexed /DeviceRGB {entries - 1} <{palette[: entries * 3].hex()}>]"
    simple = not interlace and color in (0, 2, 3) and not transparency
    if simple:
        parms = (
            f"<< /Predictor 15 /Colors {1 if color in (0, 3) else 3} "
            f"/BitsPerComponent {depth} /Columns {width} >>"
        )
        return Image(width, height, bytes(idat), "FlateDecode", space, depth, parms)
    raw = zlib.decompress(bytes(idat))
    pixels = _decode(raw, width, height, depth, channels, interlace)
    return _split(pixels, width, height, depth, color, channels, palette, transparency)


def _unfilter(
    raw: bytes, offset: int, width: int, height: int, bpp: int, row_bytes: int
) -> tuple[bytearray, int]:
    out = bytearray(row_bytes * height)
    previous = bytearray(row_bytes)
    position = offset
    for row in range(height):
        kind = raw[position]
        line = bytearray(raw[position + 1 : position + 1 + row_bytes])
        position += 1 + row_bytes
        if kind == 1:
            for i in range(bpp, row_bytes):
                line[i] = (line[i] + line[i - bpp]) & 0xFF
        elif kind == 2:
            for i in range(row_bytes):
                line[i] = (line[i] + previous[i]) & 0xFF
        elif kind == 3:
            for i in range(row_bytes):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + previous[i]) >> 1)) & 0xFF
        elif kind == 4:
            for i in range(row_bytes):
                a = line[i - bpp] if i >= bpp else 0
                b = previous[i]
                c = previous[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                predictor = a if pa <= pb and pa <= pc else b if pb <= pc else c
                line[i] = (line[i] + predictor) & 0xFF
        out[row * row_bytes : (row + 1) * row_bytes] = line
        previous = line
    return out, position


def _decode(
    raw: bytes, width: int, height: int, depth: int, channels: int, interlace: int
) -> list[list[int]]:
    """Return rows of samples (one int per channel sample)."""
    bits_per_pixel = depth * channels
    bpp = max(1, bits_per_pixel // 8)
    rows: list[list[int]] = [[0] * (width * channels) for _ in range(height)]
    passes = _ADAM7 if interlace else ((0, 0, 1, 1),)
    offset = 0
    for x0, y0, dx, dy in passes:
        pass_width = (width - x0 + dx - 1) // dx
        pass_height = (height - y0 + dy - 1) // dy
        if pass_width <= 0 or pass_height <= 0:
            continue
        row_bytes = (pass_width * bits_per_pixel + 7) // 8
        data, offset = _unfilter(raw, offset, pass_width, pass_height, bpp, row_bytes)
        for row in range(pass_height):
            samples = _samples(
                data[row * row_bytes : (row + 1) * row_bytes], depth, pass_width * channels
            )
            target = rows[y0 + row * dy]
            for column in range(pass_width):
                x = x0 + column * dx
                target[x * channels : (x + 1) * channels] = samples[
                    column * channels : (column + 1) * channels
                ]
    return rows


def _samples(line: bytes | bytearray, depth: int, count: int) -> list[int]:
    if depth == 8:
        return list(line[:count])
    if depth == 16:
        return [line[i] for i in range(0, count * 2, 2)]
    values: list[int] = []
    mask = (1 << depth) - 1
    for byte in line:
        for shift in range(8 - depth, -1, -depth):
            values.append((byte >> shift) & mask)
            if len(values) == count:
                return values
    return values[:count]


def _split(
    rows: list[list[int]],
    width: int,
    height: int,
    depth: int,
    color: int,
    channels: int,
    palette: bytes,
    transparency: bytes,
) -> Image:
    scale = 255 // ((1 << depth) - 1) if depth < 8 else 1
    colour = bytearray()
    alpha = bytearray()
    has_alpha = color in (4, 6) or bool(transparency)
    if color == 3:
        alphas = list(transparency) + [255] * (256 - len(transparency))
        for row in rows:
            for index in row:
                colour += palette[index * 3 : index * 3 + 3]
                alpha.append(alphas[index])
        space = "/DeviceRGB"
    elif color in (0, 4):
        key = (
            struct.unpack(">H", transparency[:2])[0]
            if color == 0 and len(transparency) >= 2
            else None
        )
        for row in rows:
            for x in range(width):
                value = row[x * channels]
                colour.append(value * scale)
                if color == 4:
                    alpha.append(row[x * channels + 1] * scale)
                else:
                    alpha.append(0 if key is not None and value == key else 255)
        space = "/DeviceGray"
    else:
        key = (
            struct.unpack(">HHH", transparency[:6])
            if color == 2 and len(transparency) >= 6
            else None
        )
        for row in rows:
            for x in range(width):
                base = x * channels
                rgb = row[base : base + 3]
                colour += bytes(rgb)
                if color == 6:
                    alpha.append(row[base + 3])
                else:
                    alpha.append(0 if key is not None and tuple(rgb) == key else 255)
        space = "/DeviceRGB"
    image = Image(width, height, zlib.compress(bytes(colour), 6), "FlateDecode", space, 8)
    if has_alpha and any(value != 255 for value in alpha):
        image.alpha = bytes(alpha)
    return image
