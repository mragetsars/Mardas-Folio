"""Font faces, the bundled font library and HarfBuzz shaping."""

from __future__ import annotations

import json
import struct
import threading
from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import uharfbuzz

# The extension module ships no type information.
hb: Any = uharfbuzz
FONT_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
DEFAULT_FEATURES = {"kern": True, "liga": True}
_SHAPE_CACHE_SIZE = 16384


@dataclass(frozen=True, slots=True)
class Glyph:
    """One shaped glyph in font units; ``cluster`` indexes the shaped text."""

    gid: int
    cluster: int
    advance: int
    dx: int
    dy: int


class Face:
    """One font file: metrics, character coverage and cached shaping."""

    def __init__(
        self, path: Path, *, family: str = "", weight: int = 400, italic: bool = False
    ) -> None:
        self.path = path
        self.data = path.read_bytes()
        self.hb_face = hb.Face(hb.Blob(self.data))
        self.hb_font = hb.Font(self.hb_face)
        self.upem = self.hb_face.upem
        self.family = family or (self.hb_face.get_name(1) or path.stem)
        self.weight = weight
        self.italic = italic
        self.key = path.name
        tags = set(self.hb_face.table_tags)
        self.is_cff = "CFF " in tags
        self.has_math = bool(self.hb_face.has_math_data)
        extents = self.hb_font.get_font_extents("ltr")
        self.ascender = extents.ascender
        self.descender = -extents.descender
        self.line_gap = extents.line_gap
        self.postscript_name = (self.hb_face.get_name(6) or path.stem.replace(" ", "")).replace(
            " ", ""
        )
        self.cap_height = self._metric(hb.OTMetricsTag.CAP_HEIGHT, int(self.ascender * 0.7))
        self.x_height = self._metric(hb.OTMetricsTag.X_HEIGHT, int(self.ascender * 0.5))
        self.bbox = self._head_bbox()
        self.italic_angle = float(self.hb_font.get_style_value(hb.StyleTag.SLANT_ANGLE) or 0.0)
        self._glyphs: dict[int, int] = {}
        self._advances: dict[int, int] = {}
        self._shapes: OrderedDict[tuple, tuple[Glyph, ...]] = OrderedDict()
        self._lock = threading.Lock()
        space = self.glyph(0x20)
        self.space_advance = self.advance(space) if space else self.upem // 4

    def _metric(self, tag: Any, fallback: int) -> int:
        try:
            value = self.hb_font.get_metric_position(tag)
        except (KeyError, ValueError):
            value = None
        return int(value) if value else fallback

    def _head_bbox(self) -> tuple[int, int, int, int]:
        head = self.hb_face.reference_table("head")
        data = bytes(head.data) if head is not None else b""
        if len(data) >= 44:
            return struct.unpack(">hhhh", data[36:44])
        return (0, -self.descender, self.upem, self.ascender)

    def glyph(self, code: int) -> int:
        """Nominal glyph id for a code point, 0 when the face lacks it."""
        cached = self._glyphs.get(code)
        if cached is None:
            cached = self.hb_font.get_nominal_glyph(code) or 0
            self._glyphs[code] = cached
        return cached

    def covers(self, char: str) -> bool:
        return self.glyph(ord(char)) != 0

    def advance(self, gid: int) -> int:
        cached = self._advances.get(gid)
        if cached is None:
            cached = self.hb_font.get_glyph_h_advance(gid)
            self._advances[gid] = cached
        return cached

    def shape(
        self,
        text: str,
        *,
        rtl: bool = False,
        script: str | None = None,
        language: str | None = None,
        features: tuple[tuple[str, bool], ...] = (),
    ) -> tuple[Glyph, ...]:
        """Shape ``text`` as one run; glyphs come in visual (left-to-right) order."""
        key = (text, rtl, script, language, features)
        with self._lock:
            cached = self._shapes.get(key)
            if cached is not None:
                self._shapes.move_to_end(key)
                return cached
        buffer = hb.Buffer()
        # Joiners and bidi controls steer shaping but must not become glyphs: HarfBuzz
        # would otherwise draw them as zero-width copies of the space glyph.
        buffer.flags = hb.BufferFlags.REMOVE_DEFAULT_IGNORABLES
        buffer.add_str(text)
        buffer.direction = "rtl" if rtl else "ltr"
        if script:
            buffer.script = script
        if language:
            buffer.language = language
        buffer.guess_segment_properties()
        options = dict(DEFAULT_FEATURES)
        options.update(features)
        hb.shape(self.hb_font, buffer, options)
        glyphs = tuple(
            Glyph(info.codepoint, info.cluster, pos.x_advance, pos.x_offset, pos.y_offset)
            for info, pos in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True)
        )
        with self._lock:
            self._shapes[key] = glyphs
            if len(self._shapes) > _SHAPE_CACHE_SIZE:
                self._shapes.popitem(last=False)
        return glyphs

    def width(self, glyphs: tuple[Glyph, ...], size: float) -> float:
        return sum(glyph.advance for glyph in glyphs) * size / self.upem

    def __repr__(self) -> str:
        return f"Face({self.key})"


@dataclass(frozen=True, slots=True)
class FaceEntry:
    family: str
    file: str
    weight: int
    italic: bool


class FontLibrary:
    """The bundled faces by family, weight and style, loaded on first use."""

    def __init__(self, directory: Path = FONT_DIR) -> None:
        self.directory = directory
        manifest = json.loads((directory / "fonts.json").read_text(encoding="utf-8"))
        self.entries = [
            FaceEntry(item["family"], item["file"], int(item["weight"]), bool(item["italic"]))
            for item in manifest["fonts"]
        ]
        self.families = sorted({entry.family for entry in self.entries})
        self._faces: dict[str, Face] = {}
        self._lock = threading.Lock()

    def _load(self, entry: FaceEntry) -> Face:
        with self._lock:
            face = self._faces.get(entry.file)
            if face is None:
                face = Face(
                    self.directory / entry.file,
                    family=entry.family,
                    weight=entry.weight,
                    italic=entry.italic,
                )
                self._faces[entry.file] = face
            return face

    def has_family(self, family: str) -> bool:
        return family in self.families

    def face(self, family: str, weight: int = 400, italic: bool = False) -> tuple[Face, bool]:
        """Return the nearest face and whether italic must be synthesized."""
        candidates = [entry for entry in self.entries if entry.family == family]
        if not candidates:
            raise KeyError(family)
        styled = [entry for entry in candidates if entry.italic == italic] or candidates
        best = min(styled, key=lambda entry: (abs(entry.weight - weight), entry.weight < weight))
        return self._load(best), italic and not best.italic


@lru_cache(maxsize=1)
def library() -> FontLibrary:
    return FontLibrary()
