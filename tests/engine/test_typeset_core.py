"""The typesetter's core: bidi, line breaking, paragraphs, images and PDF output."""

from __future__ import annotations

import io
import struct
import zlib

import pytest
from pypdf import PdfReader

from mardas_folio.typeset import bidi
from mardas_folio.typeset.canvas import Page
from mardas_folio.typeset.images import ImageError, load_image
from mardas_folio.typeset.linebreak import BOX, GLUE, PENALTY, Items, break_lines, greedy_breaks
from mardas_folio.typeset.paragraph import Composer, TextStyle
from mardas_folio.typeset.pdf import PdfWriter

BASE = TextStyle("Libertinus Serif", "Vazirmatn", 11)


@pytest.fixture(scope="module")
def composer() -> Composer:
    return Composer()


def _visual(text: str, direction: str | None) -> str:
    paragraph = bidi.resolve(text, direction)
    levels = paragraph.line_levels(0, len(text))
    return "".join(text[i] for i in bidi.visual_order(levels))


def test_bidi_resolves_paragraph_direction_and_embedded_runs() -> None:
    assert bidi.resolve("abc", None).base == 0
    assert bidi.resolve("سلام abc", None).base == 1
    assert bidi.resolve("123 سلام", None).base == 1
    # Latin inside Persian keeps its own order; the Persian words reverse.
    assert _visual("اب cd جد", "rtl") == "دج cd با"
    # Numbers stay left-to-right inside right-to-left text.
    assert _visual("ا 12 ب", "rtl") == "ب 12 ا"


def test_bidi_pairs_brackets_with_their_content() -> None:
    paragraph = bidi.resolve("ا (ب) c", "rtl")
    assert paragraph.levels[2] == paragraph.levels[4] == 1


def test_bidi_resets_trailing_white_space_to_the_paragraph_level() -> None:
    paragraph = bidi.resolve("abc اب  ", "ltr")
    assert paragraph.line_levels(0, 8)[-2:] == [0, 0]


def _words(widths: list[float], space: float = 3.0) -> Items:
    items = Items.empty()
    for index, width in enumerate(widths):
        if index:
            items.add(GLUE, space, space / 2, space / 3)
        items.add(BOX, width)
    items.add(PENALTY, 0, penalty=10000)
    items.add(GLUE, 0, 10000)
    items.add(PENALTY, 0, penalty=-10000)
    return items


def test_knuth_plass_keeps_every_line_within_the_measure() -> None:
    widths = [20.0, 35.0, 12.0, 40.0, 18.0, 25.0, 30.0, 22.0, 16.0, 38.0, 27.0, 14.0]
    items = _words(widths, space=10.0)
    breaks = break_lines(items, lambda _line: 100.0, tolerance=3.0)
    assert breaks is not None and breaks[-1] == len(items) - 1
    start = 0
    for end in breaks[:-1]:
        natural = sum(items.widths[k] for k in range(start, end) if items.kinds[k] != PENALTY)
        shrink = sum(items.shrink[k] for k in range(start, end) if items.kinds[k] == GLUE)
        assert natural - shrink <= 100.0 + 1e-6
        start = end + 1


def test_greedy_breaking_always_finds_lines_for_overlong_words() -> None:
    items = _words([140.0, 20.0, 30.0])
    assert break_lines(items, lambda _line: 100.0) is None
    breaks = greedy_breaks(items, lambda _line: 100.0)
    assert breaks[-1] == len(items) - 1 and len(breaks) >= 2


def test_justified_lines_fill_the_measure(composer: Composer) -> None:
    text = (
        "Typesetting is the composition of text by means of arranging physical type or "
        "its digital equivalents, retrieved and ordered according to orthography. " * 3
    )
    paragraph = composer.compose([(text, BASE)], 240, base_style=BASE, align="justify")
    assert len(paragraph.lines) > 3
    for line in paragraph.lines[:-1]:
        assert line.width == pytest.approx(240, abs=0.05)
    assert paragraph.lines[-1].width < 240


def test_persian_text_falls_back_to_the_rtl_family_and_reads_right_to_left(
    composer: Composer,
) -> None:
    paragraph = composer.compose([("سلام دنیا Folio", BASE)], 300, base_style=BASE, direction="rtl")
    runs = [item for item in paragraph.lines[0].items if item.run is not None]
    by_text = {item.run.text: item for item in runs if item.run}
    assert by_text["سلام"].run.face.family == "Vazirmatn"
    assert by_text["Folio"].run.face.family == "Libertinus Serif"
    assert by_text["سلام"].x > by_text["دنیا"].x > by_text["Folio"].x
    assert paragraph.direction == "rtl"


def test_ligatures_and_kerning_come_from_shaping(composer: Composer) -> None:
    paragraph = composer.compose([("office", BASE)], 300, base_style=BASE)
    run = paragraph.lines[0].items[0].run
    assert run is not None and len(run.glyphs) < len("office")


def _png(width: int, height: int, color_type: int, pixels: bytes) -> bytes:
    channels = {0: 1, 2: 3, 6: 4}[color_type]
    rows = b"".join(
        b"\x00" + pixels[row * width * channels : (row + 1) * width * channels]
        for row in range(height)
    )

    def chunk(kind: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body))
            + kind
            + body
            + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


def test_png_images_embed_natively_with_alpha() -> None:
    opaque = load_image(_png(2, 1, 2, bytes([255, 0, 0, 0, 0, 255])))
    assert opaque.filter == "FlateDecode" and opaque.decode_parms and opaque.alpha is None
    translucent = load_image(_png(2, 1, 6, bytes([255, 0, 0, 128, 0, 0, 255, 255])))
    assert translucent.alpha == bytes([128, 255])
    assert zlib.decompress(translucent.data) == bytes([255, 0, 0, 0, 0, 255])
    with pytest.raises(ImageError):
        load_image(b"GIF89a")


@pytest.mark.parametrize("cut", [12, 20, 40])
def test_a_cut_off_png_is_refused(cut: int) -> None:
    """Losing the end of the file (a dropped download) refuses the image instead of embedding a
    truncated stream or failing deep inside the decoder."""
    whole = _png(2, 1, 2, bytes([255, 0, 0, 0, 0, 255]))
    with pytest.raises(ImageError):
        load_image(whole[:-cut])
    translucent = _png(2, 1, 6, bytes([255, 0, 0, 128, 0, 0, 255, 255]))
    with pytest.raises(ImageError):
        load_image(translucent[:-cut])


def _pdfium_text(data: bytes) -> str:
    """Text as the app's preview engine (and Chromium-based viewers) read it."""
    pdfium = pytest.importorskip("pypdfium2")
    document = pdfium.PdfDocument(data)
    try:
        return document[0].get_textpage().get_text_range()
    finally:
        document.close()


def test_pdf_writer_embeds_subset_fonts_text_links_and_destinations(
    composer: Composer,
) -> None:
    link = BASE.derive(link="https://example.com", underline=True)
    paragraph = composer.compose([("Hello ", BASE), ("world", link)], 400, base_style=BASE)
    persian = composer.compose([("سلام دنیا", BASE)], 400, base_style=BASE, direction="rtl")
    page = Page(595.0, 842.0)
    paragraph.lines[0].draw(page, 72, 72)
    persian.lines[0].draw(page, 72, 90)
    page.dest("intro", 72, 72)
    page.link(72, 100, 50, 12, "#intro")
    page.rect(72, 120, 100, 20, fill=(0.2, 0.4, 0.6), radius=4, opacity=0.5)
    data = PdfWriter(title="Test", lang="en").render([page])
    reader = PdfReader(io.BytesIO(data))
    text = reader.pages[0].extract_text()
    assert "Hello" in text and "world" in text and "سلام" in _pdfium_text(data)
    fonts = reader.pages[0]["/Resources"]["/Font"]
    names = {str(font.get_object()["/BaseFont"]) for font in fonts.values()}
    assert any(name.endswith("LibertinusSerif-Regular") and "+" in name for name in names)
    annotations = [a.get_object() for a in reader.pages[0]["/Annots"]]
    assert any(a.get("/A", {}).get("/URI") == "https://example.com" for a in annotations)
    assert any(a.get("/Dest") == "intro" for a in annotations)
    assert "intro" in reader.named_destinations
    assert reader.trailer["/Root"]["/Lang"] == "en"
