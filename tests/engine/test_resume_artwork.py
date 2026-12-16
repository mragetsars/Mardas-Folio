import json
import os
import struct
import subprocess
import unicodedata
import zlib

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.application import render_document
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import ResumeValidationError, parse_resume, render_resume


def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def _png(color=b"\x3b\x85\x9c"):
    return b"".join(
        [
            b"\x89PNG\r\n\x1a\n",
            _chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0)),
            _chunk(b"tEXt", b"Comment\x00Private pixel annotation"),
            _chunk(b"IDAT", zlib.compress(b"\x00" + color * 2)),
            _chunk(b"IEND", b""),
        ]
    )


def _document(*, lang="en", **publication):
    return json.dumps(
        {
            "kind": "mardas-resume",
            "version": 1,
            "lang": lang,
            "basics": {
                "name": "آوا آزاده" if lang == "fa" else "Ava Sample",
                "label": "Research Engineer",
            },
            "sections": [
                {
                    "id": "study",
                    "kind": "education",
                    "layout": "timeline",
                    "entries": [{"title": "Doctoral research", "startDate": "2023"}],
                }
            ],
            "publication": publication,
        }
    )


@pytest.mark.parametrize(
    "path", ["../escape.png", "/path.png", "C:/path.png", "assets/a.svg", "assets/a.png:stream"]
)
def test_resume_artwork_requires_local_raster_paths(path):
    with pytest.raises(ResumeValidationError, match=r"publication\.photo\.path"):
        parse_resume(_document(photo={"enabled": True, "path": path}))


def test_resume_artwork_stays_local_discards_metadata_and_rejects_symlinks(tmp_path):
    asset = tmp_path / "sample.png"
    asset.write_bytes(_png())
    photo = {"enabled": True, "path": asset.name, "shape": "rounded"}
    watermark = {"enabled": True, "path": asset.name, "text": "Internal draft"}
    source_path = tmp_path / "resume.json"
    markup = render_resume(_document(photo=photo, watermark=watermark), source_path=source_path)
    soup = BeautifulSoup(markup.body_html, "html.parser")
    assert soup.select_one("img.folio-resume-photo-rounded")["width"] == "2"
    assert b"Private pixel annotation" not in markup.publication_watermark.image.data
    assert str(tmp_path) not in markup.body_html
    assert not markup.diagnostics

    link = tmp_path / "redirect.png"
    try:
        link.symlink_to(asset)
    except OSError:
        pytest.skip("This filesystem does not permit creating symlinks.")
    blocked = render_resume(
        _document(
            photo={**photo, "path": link.name}, watermark={**watermark, "path": "missing.png"}
        ),
        source_path=source_path,
    )
    assert 'class="folio-resume-photo' not in blocked.body_html
    assert blocked.publication_watermark.image is None
    assert blocked.publication_watermark.text == "Internal draft"
    assert [item.code for item in blocked.diagnostics] == ["MARDAS-R201", "MARDAS-R202"]
    assert all(item.path is None for item in blocked.diagnostics)


def test_resume_artwork_visibility_does_not_change_source(tmp_path):
    (tmp_path / "sample.png").write_bytes(_png())
    config = {"path": "sample.png", "enabled": True}
    active = _document(template="ats", photo=config, watermark=config)
    plain = render_resume(active, source_path=tmp_path / "resume.json")
    disabled = render_resume(
        _document(photo={**config, "enabled": False}, watermark={**config, "enabled": False}),
        source_path=tmp_path / "resume.json",
    )
    assert "<img" in plain.body_html
    assert plain.publication_watermark is not None
    assert "<img" not in disabled.body_html
    assert disabled.publication_watermark is None
    assert not disabled.source_assets
    assert parse_resume(active).source["publication"]["photo"] == config


def test_explicit_article_default_margin_overrides_resume_template(tmp_path):
    pytest.importorskip("pypdfium2")

    from mardas_folio.render_requests import pdf_options_from_request

    from .test_publication_formats import _x_of

    source = tmp_path / "layout.resume.json"
    original = _document(template="academic", fit="one-page")
    source.write_text(original, encoding="utf-8")
    outputs = {}
    for case, requested in (("template", {}), ("explicit-default", {"margin_x": "16mm"})):
        target = tmp_path / f"{case}.pdf"
        options = pdf_options_from_request(input_path=source, output_path=target, options=requested)
        assert ("margin_x" in options.explicit_options) == bool(requested)
        render_document(options)
        assert len(PdfReader(target).pages) == 1
        outputs[case] = _x_of(target, "Doctoral research")
    assert outputs["explicit-default"] - outputs["template"] == pytest.approx(
        16 * 72 / 25.4 - 36, abs=0.1
    )
    assert source.read_text(encoding="utf-8") == original


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1", reason="Render smoke test (MARDAS_RENDER_SMOKE=1)"
)
@pytest.mark.parametrize(("watermark_image", "lang"), [(False, "en"), (True, "fa")])
def test_resume_artwork_publishes_to_all_formats(tmp_path, watermark_image, lang):
    (tmp_path / "sample.png").write_bytes(_png())
    (tmp_path / "mark.png").write_bytes(_png(b"\x52\x90\x4c"))
    source = tmp_path / "artwork.resume.json"
    document = json.loads(
        _document(
            lang=lang,
            template="academic",
            fit="one-page",
            photo={"enabled": True, "path": "sample.png", "shape": "circle"},
            watermark={
                "enabled": True,
                "path": "mark.png" if watermark_image else "",
                "text": "نمونه" if lang == "fa" else "Sample",
            },
            hiddenSections=["draft"],
        )
    )
    document["basics"]["summary"] = "پژوهش دانشگاهی / Research summary"
    document["basics"]["unpublished"] = "Local note retained"
    document["sections"][0]["entries"][0].update(startDate="1403-02", calendar="persian")
    document["sections"].append(
        {
            "id": "draft",
            "kind": "custom",
            "title": "Unpublished draft",
            "entries": [{"title": "Draft note"}],
        }
    )
    original = json.dumps(document, ensure_ascii=False)
    source.write_text(original, encoding="utf-8")
    for extension in ("html", "pdf", "tex"):
        render_document(PdfOptions(input_path=source, output_path=tmp_path / f"folio.{extension}"))
    html = (tmp_path / "folio.html").read_text(encoding="utf-8")
    assert "folio-resume-photo-circle" in html
    month = "اردیبهشت" if lang == "fa" else "Ordibehesht"
    assert month in BeautifulSoup(html, "html.parser").get_text()
    assert document["basics"]["summary"] in html
    assert "md2pdf-watermark--" + ("image" if watermark_image else "text") in html
    pdf = PdfReader(tmp_path / "folio.pdf")
    assert len(pdf.pages) == 1
    page = pdf.pages[0]
    assert len(page.images) >= (2 if watermark_image else 1)
    assert "Doctoral research" in page.extract_text()
    tex = (tmp_path / "folio.tex").read_text(encoding="utf-8")
    assert r"\FolioResumePhoto{folio-assets/" in tex
    assert r"\AddToShipoutPictureBG" in tex
    assert month in tex
    for published in (html, page.extract_text(), tex):
        assert "Unpublished draft" not in published
        assert "Draft note" not in published
        assert "Local note retained" not in published
    assert source.read_text(encoding="utf-8") == original
    saved = parse_resume(original)
    assert saved.sections[0].entries[0].calendar == "persian"
    assert saved.sections[0].entries[0].start_date == "1403-02"
    assert saved.source["basics"]["unpublished"] == "Local note retained"
    assert month in unicodedata.normalize("NFKC", page.extract_text()).replace(" ", "")
    compiled = subprocess.run(
        [
            "xelatex",
            "-no-shell-escape",
            "-halt-on-error",
            "-interaction=nonstopmode",
            "-jobname=compiled",
            "folio.tex",
        ],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        timeout=45,
        check=False,
    )
    assert compiled.returncode == 0, compiled.stdout[-1800:] + compiled.stderr
    generated = PdfReader(tmp_path / "compiled.pdf")
    assert len(generated.pages) == 1
    assert "Doctoral research" in generated.pages[0].extract_text()
