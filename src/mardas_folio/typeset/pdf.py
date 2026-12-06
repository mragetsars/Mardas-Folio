"""PDF serialization of page display lists: fonts, text, vectors, images and links."""

from __future__ import annotations

import hashlib
import math
import zlib
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

import uharfbuzz

from .canvas import Color, GlyphRun, Page
from .paragraph import synthetic_slant

if TYPE_CHECKING:
    from .fonts import Face
    from .images import Image

# The extension module ships no type information.
hb: Any = uharfbuzz
PRODUCER = "Mardas Folio Typesetter"
_SHY = chr(0xAD)
# Format controls that shape text but are not text: bidi marks and isolates, joiners,
# the soft hyphen. They never reach a page, so extraction should not see them either.
_INVISIBLE = frozenset("­؜​‌‍‎‏‪‫‬‭‮⁠⁦⁧⁨⁩﻿")
_KAPPA = 0.5522847498
_DROP_TABLES = (
    "GSUB", "GPOS", "GDEF", "BASE", "JSTF", "MATH", "kern", "DSIG", "STAT", "meta",
    "morx", "feat", "vhea", "vmtx", "VORG", "hdmx", "LTSH", "PCLT", "VDMX", "fpgm", "prep", "cvt ",
)  # fmt: skip


def _num(value: float) -> str:
    if value == int(value):
        return str(int(value))
    text = f"{value:.3f}".rstrip("0").rstrip(".")
    return text if text not in ("-0", "") else "0"


def pdf_string(value: str) -> bytes:
    """A PDF text string: literal for ASCII, UTF-16BE hex otherwise."""
    if all(32 <= ord(char) < 127 for char in value):
        escaped = value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        return f"({escaped})".encode("ascii")
    return b"<FEFF" + value.encode("utf-16-be").hex().upper().encode("ascii") + b">"


def pdf_name(value: str) -> str:
    out = []
    for byte in value.encode("utf-8"):
        char = chr(byte)
        if 33 <= byte <= 126 and char not in "#()<>[]{}/%":
            out.append(char)
        else:
            out.append(f"#{byte:02X}")
    return "/" + "".join(out)


def _color(color: Color, stroke: bool = False) -> str:
    op = "RG" if stroke else "rg"
    return f"{_num(round(color[0], 4))} {_num(round(color[1], 4))} {_num(round(color[2], 4))} {op}"


@dataclass(slots=True)
class _FontResource:
    face: Face
    name: str
    used: dict[int, str] = field(default_factory=dict)


class PdfWriter:
    """Builds one PDF file from pages; fonts are subset unless ``subset`` is false."""

    def __init__(
        self,
        *,
        title: str = "",
        lang: str | None = None,
        subset: bool = True,
        compress: bool = True,
        author: str = "",
    ) -> None:
        self.title = title
        self.author = author
        self.lang = lang
        self.subset = subset
        self.compress = compress
        self._objects: list[bytes | None] = [None]
        self._fonts: dict[str, _FontResource] = {}
        self._images: dict[int, tuple[int, str]] = {}
        self._states: dict[tuple[float, float], str] = {}

    # Object table --------------------------------------------------------
    def _reserve(self) -> int:
        self._objects.append(None)
        return len(self._objects) - 1

    def _set(self, number: int, body: bytes) -> None:
        self._objects[number] = body

    def _add(self, body: bytes) -> int:
        number = self._reserve()
        self._set(number, body)
        return number

    def _stream(self, dictionary: str, data: bytes, *, compress: bool | None = None) -> bytes:
        if compress if compress is not None else self.compress:
            data = zlib.compress(data, 6)
            dictionary += " /Filter /FlateDecode"
        return (
            f"<< {dictionary} /Length {len(data)} >>\nstream\n".encode("latin-1")
            + data
            + b"\nendstream"
        )

    # Resources -----------------------------------------------------------
    def _font(self, face: Face) -> _FontResource:
        resource = self._fonts.get(face.key)
        if resource is None:
            resource = _FontResource(face, f"F{len(self._fonts) + 1}")
            self._fonts[face.key] = resource
        return resource

    def _state(self, fill: float, stroke: float) -> str:
        key = (round(fill, 3), round(stroke, 3))
        name = self._states.get(key)
        if name is None:
            name = f"GS{len(self._states) + 1}"
            self._states[key] = name
        return name

    def _image(self, image: Image) -> str:
        cached = self._images.get(id(image))
        if cached is not None:
            return cached[1]
        smask = ""
        if image.alpha is not None:
            alpha = self._add(
                self._stream(
                    f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} "
                    "/ColorSpace /DeviceGray /BitsPerComponent 8",
                    image.alpha,
                )
            )
            smask = f" /SMask {alpha} 0 R"
        extra = f" /DecodeParms {image.decode_parms}" if image.decode_parms else ""
        if image.filter == "DCTDecode":
            body = self._stream(
                f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} "
                f"/ColorSpace {image.color_space} /BitsPerComponent {image.bits} "
                f"/Filter /DCTDecode{extra}{smask}",
                image.data,
                compress=False,
            )
        elif image.filter == "FlateDecode":
            body = self._stream(
                f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} "
                f"/ColorSpace {image.color_space} /BitsPerComponent {image.bits} "
                f"/Filter /FlateDecode{extra}{smask}",
                image.data,
                compress=False,
            )
        else:
            body = self._stream(
                f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} "
                f"/ColorSpace {image.color_space} /BitsPerComponent {image.bits}{smask}",
                image.data,
            )
        number = self._add(body)
        name = f"Im{len(self._images) + 1}"
        self._images[id(image)] = (number, name)
        return name

    # Content -------------------------------------------------------------
    def _text(
        self, out: list[str], height: float, group: list[tuple[float, float, GlyphRun]]
    ) -> None:
        """One text object for runs that share a font, size, colour and baseline.

        Consecutive runs (the words and spaces of a line) become a single TJ array
        whose numbers carry the gaps between them, which keeps content streams small.
        """
        x, baseline, first = group[0]
        face = first.face
        size = first.size
        resource = self._font(face)
        scale = 1000 / face.upem
        slant = synthetic_slant() if first.synthetic_italic else 0.0
        parts: list[str] = [
            "BT",
            f"/{resource.name} {_num(round(size, 3))} Tf",
            f"1 0 {_num(slant)} 1 {_num(round(x, 3))} {_num(round(height - baseline, 3))} Tm",
            _color(first.color),
        ]
        array: list[str] = []
        pending = 0.0
        rise = 0
        pen = x
        for run_x, _, run in group:
            _record_text(resource.used, run)
            pending -= (run_x - pen) * 1000 / size
            pen = run_x
            for glyph in run.glyphs:
                if glyph.dy != rise:
                    if array:
                        parts.append("[" + "".join(array) + "] TJ")
                        array = []
                    rise = glyph.dy
                    parts.append(f"{_num(round(rise * size / face.upem, 3))} Ts")
                if glyph.dx:
                    pending -= glyph.dx * scale
                if abs(pending) >= 0.005:
                    array.append(f" {_num(round(pending, 2))} ")
                pending = 0.0
                array.append(f"<{glyph.gid:04X}>")
                default = face.advance(glyph.gid)
                pending += (default + glyph.dx - glyph.advance) * scale
                pen += glyph.advance * size / face.upem
        if array:
            parts.append("[" + "".join(array) + "] TJ")
        if rise:
            parts.append("0 Ts")
        parts.append("ET")
        out.append("\n".join(parts))

    def _content(self, page: Page) -> tuple[bytes, set[str], set[str], set[str]]:
        height = page.height
        out: list[str] = []
        fonts: set[str] = set()
        images: set[str] = set()
        states: set[str] = set()
        ops = page.ops
        index = 0
        while index < len(ops):
            op = ops[index]
            index += 1
            kind = op[0]
            if kind == "text":
                _, x, baseline, run = op
                if not run.glyphs:
                    continue
                group = [(x, baseline, run)]
                while index < len(ops) and _joins(ops[index], baseline, run):
                    _, next_x, next_baseline, next_run = ops[index]
                    if next_run.glyphs:
                        group.append((next_x, next_baseline, next_run))
                    index += 1
                self._text(out, height, group)
                fonts.add(self._fonts[run.face.key].name)
            elif kind == "rect":
                _, x, y, w, h, fill, stroke, line_width, radius, opacity = op
                if fill is None and stroke is None:
                    continue
                out.append("q")
                if opacity < 1:
                    state = self._state(opacity, opacity)
                    states.add(state)
                    out.append(f"/{state} gs")
                if fill is not None:
                    out.append(_color(fill))
                if stroke is not None:
                    out.append(_color(stroke, stroke=True))
                    out.append(f"{_num(round(line_width, 3))} w")
                out.append(_rect_path(x, height - y - h, w, h, radius))
                out.append(
                    "B"
                    if fill is not None and stroke is not None
                    else "f"
                    if fill is not None
                    else "S"
                )
                out.append("Q")
            elif kind == "line":
                _, x1, y1, x2, y2, color, width, dash, opacity, cap = op
                out.append("q")
                if opacity < 1:
                    state = self._state(opacity, opacity)
                    states.add(state)
                    out.append(f"/{state} gs")
                out.append(_color(color, stroke=True))
                out.append(f"{_num(round(width, 3))} w {cap} J")
                if dash:
                    out.append("[" + " ".join(_num(round(d, 2)) for d in dash) + "] 0 d")
                out.append(
                    f"{_num(round(x1, 3))} {_num(round(height - y1, 3))} m "
                    f"{_num(round(x2, 3))} {_num(round(height - y2, 3))} l S"
                )
                out.append("Q")
            elif kind == "path":
                _, commands, fill, stroke, line_width, opacity, even_odd, dash, join, cap = op
                if fill is None and stroke is None:
                    continue
                out.append("q")
                if opacity < 1:
                    state = self._state(opacity, opacity)
                    states.add(state)
                    out.append(f"/{state} gs")
                if fill is not None:
                    out.append(_color(fill))
                if stroke is not None:
                    out.append(_color(stroke, stroke=True))
                    out.append(f"{_num(round(line_width, 3))} w {join} j {cap} J")
                    if dash:
                        out.append("[" + " ".join(_num(round(d, 2)) for d in dash) + "] 0 d")
                out.append(_path(commands, height))
                if fill is not None and stroke is not None:
                    out.append("B*" if even_odd else "B")
                elif fill is not None:
                    out.append("f*" if even_odd else "f")
                else:
                    out.append("S")
                out.append("Q")
            elif kind == "image":
                _, image, x, y, w, h = op
                name = self._image(image)
                images.add(name)
                out.append(
                    f"q {_num(round(w, 3))} 0 0 {_num(round(h, 3))} "
                    f"{_num(round(x, 3))} {_num(round(height - y - h, 3))} cm /{name} Do Q"
                )
            elif kind == "alpha":
                state = self._state(op[1], op[1])
                states.add(state)
                out.append(f"/{state} gs")
            elif kind == "save":
                out.append("q")
            elif kind == "restore":
                out.append("Q")
            elif kind == "clip":
                _, x, y, w, h = op
                out.append(
                    f"{_num(round(x, 3))} {_num(round(height - y - h, 3))} "
                    f"{_num(round(w, 3))} {_num(round(h, 3))} re W n"
                )
            elif kind == "clip_path":
                out.append(_path(op[1], height) + " W n")
            elif kind == "cm":
                _, a, b, c, d, e, f = op
                values = (a, -b, -c, d, c * height + e, height - d * height - f)
                out.append(" ".join(_num(round(v, 5)) for v in values) + " cm")
        return "\n".join(out).encode("latin-1"), fonts, images, states

    # Fonts ---------------------------------------------------------------
    def _write_font(self, resource: _FontResource, number: int) -> None:
        face = resource.face
        gids = sorted(set(resource.used) | {0})
        program = _font_program(face, gids) if self.subset else face.data
        tag = "".join(
            chr(65 + byte % 26) for byte in hashlib.sha1(repr(gids).encode()).digest()[:6]
        )
        base_font = f"{tag}+{face.postscript_name}" if self.subset else face.postscript_name
        scale = 1000 / face.upem
        if face.is_cff:
            file_body = self._stream("/Subtype /OpenType", program)
        else:
            file_body = self._stream(f"/Length1 {len(program)}", program)
        font_file = self._add(file_body)
        x0, y0, x1, y1 = face.bbox
        flags = 4 | (64 if face.italic else 0)
        descriptor = self._add(
            (
                f"<< /Type /FontDescriptor /FontName {pdf_name(base_font)} /Flags {flags} "
                f"/FontBBox [{_num(round(x0 * scale))} {_num(round(y0 * scale))} "
                f"{_num(round(x1 * scale))} {_num(round(y1 * scale))}] "
                f"/ItalicAngle {_num(round(face.italic_angle, 2))} "
                f"/Ascent {_num(round(face.ascender * scale))} "
                f"/Descent {_num(round(-face.descender * scale))} "
                f"/CapHeight {_num(round(face.cap_height * scale))} /StemV 80 "
                f"/{'FontFile3' if face.is_cff else 'FontFile2'} {font_file} 0 R >>"
            ).encode("latin-1")
        )
        widths = _width_array(face, gids, scale)
        subtype = "CIDFontType0" if face.is_cff else "CIDFontType2"
        gid_map = "" if face.is_cff else " /CIDToGIDMap /Identity"
        descendant = self._add(
            (
                f"<< /Type /Font /Subtype /{subtype} /BaseFont {pdf_name(base_font)} "
                "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
                f"/FontDescriptor {descriptor} 0 R /DW 0 /W {widths}{gid_map} >>"
            ).encode("latin-1")
        )
        to_unicode = self._add(self._stream("", _to_unicode(resource.used)))
        self._set(
            number,
            (
                f"<< /Type /Font /Subtype /Type0 /BaseFont {pdf_name(base_font)} "
                f"/Encoding /Identity-H /DescendantFonts [{descendant} 0 R] "
                f"/ToUnicode {to_unicode} 0 R >>"
            ).encode("latin-1"),
        )

    # Document ------------------------------------------------------------
    def render(self, pages: list[Page]) -> bytes:
        catalog = self._reserve()
        pages_root = self._reserve()
        page_numbers: list[int] = []
        contents: list[tuple[int, bytes, set[str], set[str], set[str]]] = []
        for page in pages:
            number = self._reserve()
            page_numbers.append(number)
            data, fonts, images, states = self._content(page)
            contents.append((number, data, fonts, images, states))
        font_numbers = {key: self._reserve() for key in self._fonts}
        state_numbers = {
            name: self._add(f"<< /Type /ExtGState /ca {fill} /CA {stroke} >>".encode("latin-1"))
            for (fill, stroke), name in self._states.items()
        }
        dests: list[tuple[str, str]] = []
        for page, (number, data, fonts, images, states), page_number in zip(
            pages, contents, page_numbers, strict=True
        ):
            stream = self._add(self._stream("", data))
            resources = []
            if fonts:
                font_refs = " ".join(
                    f"/{self._fonts[key].name} {font_numbers[key]} 0 R"
                    for key in self._fonts
                    if self._fonts[key].name in fonts
                )
                resources.append(f"/Font << {font_refs} >>")
            if images:
                image_refs = " ".join(
                    f"/{name} {obj} 0 R" for obj, name in self._images.values() if name in images
                )
                resources.append(f"/XObject << {image_refs} >>")
            if states:
                state_refs = " ".join(f"/{name} {state_numbers[name]} 0 R" for name in states)
                resources.append(f"/ExtGState << {state_refs} >>")
            annotations = []
            for x, y, w, h, target in page.links:
                rect = (
                    f"[{_num(round(x, 2))} {_num(round(page.height - y - h, 2))} "
                    f"{_num(round(x + w, 2))} {_num(round(page.height - y, 2))}]"
                )
                if target.startswith("#"):
                    action = "/Dest " + pdf_string(target[1:]).decode("latin-1")
                else:
                    action = f"/A << /S /URI /URI {pdf_string(target).decode('latin-1')} >>"
                annotations.append(
                    self._add(
                        f"<< /Type /Annot /Subtype /Link /Rect {rect} /Border [0 0 0] {action} >>".encode(
                            "latin-1"
                        )
                    )
                )
            annots = (
                " /Annots [" + " ".join(f"{a} 0 R" for a in annotations) + "]"
                if annotations
                else ""
            )
            self._set(
                number,
                (
                    f"<< /Type /Page /Parent {pages_root} 0 R "
                    f"/MediaBox [0 0 {_num(round(page.width, 3))} {_num(round(page.height, 3))}] "
                    f"/Resources << {' '.join(resources)} >> /Contents {stream} 0 R{annots} >>"
                ).encode("latin-1"),
            )
            for name, x, y in page.dests:
                dests.append(
                    (
                        name,
                        f"[{number} 0 R /XYZ {_num(round(x, 2))} {_num(round(page.height - y, 2))} null]",
                    )
                )
        for key, number in font_numbers.items():
            self._write_font(self._fonts[key], number)
        kids = " ".join(f"{n} 0 R" for n in page_numbers)
        self._set(
            pages_root,
            f"<< /Type /Pages /Kids [{kids}] /Count {len(page_numbers)} >>".encode("latin-1"),
        )
        names = ""
        if dests:
            unique: dict[bytes, str] = {}
            for name, destination in dests:
                unique.setdefault(pdf_string(name), destination)
            entries = " ".join(
                f"{key.decode('latin-1')} {value}" for key, value in sorted(unique.items())
            )
            tree = self._add(f"<< /Names [{entries}] >>".encode("latin-1"))
            names = f" /Names << /Dests {tree} 0 R >>"
        lang = f" /Lang {pdf_string(self.lang).decode('latin-1')}" if self.lang else ""
        self._set(
            catalog,
            f"<< /Type /Catalog /Pages {pages_root} 0 R{names}{lang} >>".encode("latin-1"),
        )
        info_items = [f"/Producer {pdf_string(PRODUCER).decode('latin-1')}"]
        if self.title:
            info_items.append(f"/Title {pdf_string(self.title).decode('latin-1')}")
        if self.author:
            info_items.append(f"/Author {pdf_string(self.author).decode('latin-1')}")
        info = self._add(("<< " + " ".join(info_items) + " >>").encode("latin-1"))
        return self._serialize(catalog, info)

    def _serialize(self, catalog: int, info: int) -> bytes:
        out = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0] * len(self._objects)
        for number in range(1, len(self._objects)):
            body = self._objects[number]
            if body is None:
                body = b"null"
            offsets[number] = len(out)
            out += f"{number} 0 obj\n".encode("ascii") + body + b"\nendobj\n"
        xref = len(out)
        out += f"xref\n0 {len(self._objects)}\n0000000000 65535 f \n".encode("ascii")
        for number in range(1, len(self._objects)):
            out += f"{offsets[number]:010d} 00000 n \n".encode("ascii")
        identifier = hashlib.md5(bytes(out[:4096]) + str(len(out)).encode()).hexdigest().upper()
        out += (
            f"trailer\n<< /Size {len(self._objects)} /Root {catalog} 0 R /Info {info} 0 R "
            f"/ID [<{identifier}> <{identifier}>] >>\nstartxref\n{xref}\n%%EOF\n"
        ).encode("ascii")
        return bytes(out)


def _joins(op: tuple, baseline: float, run: GlyphRun) -> bool:
    """Whether a drawing operation continues the text object of ``run``."""
    if op[0] != "text":
        return False
    other: GlyphRun = op[3]
    return (
        not other.glyphs
        or abs(op[2] - baseline) < 1e-3
        and other.face is run.face
        and other.size == run.size
        and other.color == run.color
        and other.synthetic_italic == run.synthetic_italic
    )


def _record_text(used: dict[int, str], run: GlyphRun) -> None:
    clusters = sorted({glyph.cluster for glyph in run.glyphs})
    following = {value: clusters[i + 1] if i + 1 < len(clusters) else len(run.text)
                 for i, value in enumerate(clusters)}  # fmt: skip
    seen: set[int] = set()
    for glyph in run.glyphs:
        if glyph.cluster in seen:
            used.setdefault(glyph.gid, "")
            continue
        seen.add(glyph.cluster)
        piece = "".join(
            char
            for char in run.text[glyph.cluster : following[glyph.cluster]]
            if char not in _INVISIBLE
        )
        if run.rtl and len(piece) > 1:
            # PDFium and Poppler rebuild right-to-left words from visual order and
            # reverse a ligature's characters with them, so store them reversed.
            piece = piece[::-1]
        current = used.get(glyph.gid)
        if not current:
            used[glyph.gid] = piece


def _font_program(face: Face, gids: list[int]) -> bytes:
    request = hb.SubsetInput()
    for gid in gids:
        request.glyph_set.add(gid)
    request.flags = (
        hb.SubsetFlags.RETAIN_GIDS | hb.SubsetFlags.NO_HINTING | hb.SubsetFlags.NOTDEF_OUTLINE
    )
    for tag in _DROP_TABLES:
        request.drop_table_tag_set.add(_tag(tag))
    subset = hb.subset(face.hb_face, request)
    if subset is None:
        return face.data
    data = bytes(subset.blob.data)
    return data or face.data


def _tag(value: str) -> int:
    return int.from_bytes(value.encode("latin-1"), "big")


def _width_array(face: Face, gids: list[int], scale: float) -> str:
    groups: list[str] = []
    run: list[int] = []
    start = None
    previous = None
    for gid in gids:
        if previous is not None and gid == previous + 1:
            run.append(gid)
        else:
            if run:
                groups.append(f"{start} [" + " ".join(
                    _num(round(face.advance(g) * scale, 1)) for g in run) + "]")  # fmt: skip
            run = [gid]
            start = gid
        previous = gid
    if run:
        groups.append(
            f"{start} [" + " ".join(_num(round(face.advance(g) * scale, 1)) for g in run) + "]"
        )
    return "[" + " ".join(groups) + "]"


def _to_unicode(used: dict[int, str]) -> bytes:
    entries = [
        f"<{gid:04X}> <{text.encode('utf-16-be').hex().upper()}>"
        for gid, text in sorted(used.items())
        if text
    ]
    lines = [
        "/CIDInit /ProcSet findresource begin",
        "12 dict begin",
        "begincmap",
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
        "/CMapName /Adobe-Identity-UCS def",
        "/CMapType 2 def",
        "1 begincodespacerange",
        "<0000> <FFFF>",
        "endcodespacerange",
    ]
    for start in range(0, len(entries), 100):
        block = entries[start : start + 100]
        lines.append(f"{len(block)} beginbfchar")
        lines.extend(block)
        lines.append("endbfchar")
    lines += ["endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"]
    return "\n".join(lines).encode("ascii")


def _rect_path(x: float, y: float, w: float, h: float, radius: float) -> str:
    if radius <= 0:
        return f"{_num(round(x, 3))} {_num(round(y, 3))} {_num(round(w, 3))} {_num(round(h, 3))} re"
    r = min(radius, w / 2, h / 2)
    k = r * (1 - _KAPPA)
    pts = [
        f"{_num(round(x + r, 3))} {_num(round(y, 3))} m",
        f"{_num(round(x + w - r, 3))} {_num(round(y, 3))} l",
        f"{_num(round(x + w - k, 3))} {_num(round(y, 3))} {_num(round(x + w, 3))} {_num(round(y + k, 3))} "
        f"{_num(round(x + w, 3))} {_num(round(y + r, 3))} c",
        f"{_num(round(x + w, 3))} {_num(round(y + h - r, 3))} l",
        f"{_num(round(x + w, 3))} {_num(round(y + h - k, 3))} {_num(round(x + w - k, 3))} {_num(round(y + h, 3))} "
        f"{_num(round(x + w - r, 3))} {_num(round(y + h, 3))} c",
        f"{_num(round(x + r, 3))} {_num(round(y + h, 3))} l",
        f"{_num(round(x + k, 3))} {_num(round(y + h, 3))} {_num(round(x, 3))} {_num(round(y + h - k, 3))} "
        f"{_num(round(x, 3))} {_num(round(y + h - r, 3))} c",
        f"{_num(round(x, 3))} {_num(round(y + r, 3))} l",
        f"{_num(round(x, 3))} {_num(round(y + k, 3))} {_num(round(x + k, 3))} {_num(round(y, 3))} "
        f"{_num(round(x + r, 3))} {_num(round(y, 3))} c",
        "h",
    ]
    return " ".join(pts)


def _path(commands: list[tuple], height: float) -> str:
    parts: list[str] = []
    for command in commands:
        op = command[0]
        values = command[1:]
        flipped = [
            _num(round(height - value, 3)) if index % 2 else _num(round(value, 3))
            for index, value in enumerate(values)
        ]
        if op == "M":
            parts.append(f"{flipped[0]} {flipped[1]} m")
        elif op == "L":
            parts.append(f"{flipped[0]} {flipped[1]} l")
        elif op == "C":
            parts.append(" ".join(flipped) + " c")
        elif op == "Z":
            parts.append("h")
    return " ".join(parts)


def ellipse_commands(cx: float, cy: float, rx: float, ry: float) -> list[tuple]:
    """Bezier approximation of an ellipse in page coordinates."""
    kx, ky = rx * _KAPPA, ry * _KAPPA
    return [
        ("M", cx + rx, cy),
        ("C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
        ("C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
        ("C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
        ("C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
        ("Z",),
    ]


def arc_commands(cx: float, cy: float, radius: float, start: float, end: float) -> list[tuple]:
    """Bezier segments for a circular arc from ``start`` to ``end`` radians (no move-to)."""
    commands: list[tuple] = []
    segments = max(1, math.ceil(abs(end - start) / (math.pi / 2)))
    step = (end - start) / segments
    for index in range(segments):
        a0 = start + index * step
        a1 = a0 + step
        k = 4 / 3 * math.tan((a1 - a0) / 4)
        x0, y0 = cx + radius * math.cos(a0), cy + radius * math.sin(a0)
        x3, y3 = cx + radius * math.cos(a1), cy + radius * math.sin(a1)
        x1, y1 = x0 - k * radius * math.sin(a0), y0 + k * radius * math.cos(a0)
        x2, y2 = x3 + k * radius * math.sin(a1), y3 - k * radius * math.cos(a1)
        commands.append(("C", x1, y1, x2, y2, x3, y3))
    return commands
