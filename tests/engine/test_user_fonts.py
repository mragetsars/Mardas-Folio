"""A font folder (``font_dir``) joins the native typesetter's library.

The fonts are made on the fly from a bundled font under a fictional family name, so the
tests need no font of their own and nothing they write is distributed.
"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from pypdf import PdfReader

from mardas_folio.application import render_document
from mardas_folio.engine_errors import EngineError
from mardas_folio.quality import FontValidationError
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.typeset.fonts import FONT_DIR, library, library_for
from mardas_folio.typeset.paragraph import Composer, TextStyle

ttLib = pytest.importorskip("fontTools.ttLib")

FAMILY = "Folio Sample Face"
PRIVATE = 0xE000  # a private-use character no bundled font draws


def _user_font(folder: Path, *, licence: int = 0) -> Path:
    font = ttLib.TTFont(FONT_DIR / "Caladea-Regular.ttf")
    for record in font["name"].names:
        if record.nameID in (1, 16):
            record.string = FAMILY
        elif record.nameID == 4:
            record.string = f"{FAMILY} Regular"
        elif record.nameID == 6:
            record.string = FAMILY.replace(" ", "") + "-Regular"
    glyph = font.getBestCmap()[ord("A")]
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[PRIVATE] = glyph
    font["OS/2"].fsType = licence
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "FolioSampleFace-Regular.ttf"
    font.save(path)
    return path


def test_a_font_folder_joins_the_library_and_draws_what_the_template_lacks(tmp_path) -> None:
    _user_font(tmp_path / "fonts")
    fonts = library_for(SimpleNamespace(font_dir=tmp_path / "fonts"))
    assert FAMILY in fonts.families and fonts.fallbacks == (FAMILY,)
    assert FAMILY not in library().families
    style = TextStyle(family="IBM Plex Sans", rtl_family="Vazirmatn", size=10.0)
    text = f"Sign {chr(PRIVATE)} here"

    def face_of(composer: Composer) -> str:
        paragraph = composer.compose(
            [(text, style)], 300.0, direction="ltr", align="start", line_height=1.4,
            base_style=style,
        )  # fmt: skip
        runs = [placed.run for placed in paragraph.lines[0].items if placed.run is not None]
        return next(run.face.family for run in runs if chr(PRIVATE) in run.text)

    assert face_of(Composer(fonts)) == FAMILY
    assert face_of(Composer()) != FAMILY


def test_a_font_that_may_not_be_embedded_is_left_out(tmp_path) -> None:
    _user_font(tmp_path / "fonts", licence=0x0002)
    assert FAMILY not in library_for(SimpleNamespace(font_dir=tmp_path / "fonts")).families


@pytest.mark.parametrize("folder", ["missing", "empty"])
def test_a_font_folder_that_adds_nothing_is_reported(tmp_path, folder) -> None:
    if folder == "empty":
        (tmp_path / folder).mkdir()
    source = tmp_path / "sample.md"
    source.write_text("# Sample\n\nText.\n", encoding="utf-8")
    report = tmp_path / "quality.json"
    options = PdfOptions(
        source, tmp_path / "sample.pdf", font_dir=tmp_path / folder, quality_report=report,
        cover=False,
    )  # fmt: skip
    with pytest.warns(RuntimeWarning, match="bundled fonts are used"):
        render_document(options)
    events = json.loads(report.read_text(encoding="utf-8"))["events"]
    warning = next(event for event in events if event["category"] == "fonts")
    assert warning["status"] == "warning" and warning["details"] == {"folder": folder}
    assert str(tmp_path) not in json.dumps(warning)


def test_the_pdf_embeds_the_folder_font_and_honours_required_fonts(tmp_path) -> None:
    _user_font(tmp_path / "fonts")
    source = tmp_path / "sample.md"
    source.write_text(f"# Sample\n\nA mark {chr(PRIVATE)} in the text.\n", encoding="utf-8")
    strict = {"required_fonts": (FAMILY,), "font_error_policy": "error", "cover": False}
    with pytest.raises(EngineError) as error:
        render_document(PdfOptions(source, tmp_path / "missing.pdf", **strict))
    assert isinstance(error.value.__cause__, FontValidationError)
    options = PdfOptions(source, tmp_path / "sample.pdf", font_dir=tmp_path / "fonts", **strict)
    render_document(options)
    fonts = PdfReader(options.output_path).pages[0]["/Resources"]["/Font"].values()
    assert any("FolioSampleFace" in str(font["/BaseFont"]) for font in fonts)
