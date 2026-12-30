"""Regression tests for the complete, replaceable public PDF sample set."""

from __future__ import annotations

import os
import sys

import guide_samples as guides
import pytest
from bs4 import BeautifulSoup
from pypdf import PdfWriter
from pypdf.generic import NameObject, TextStringObject

from tests._paths import ROOT

NAMES = [
    f"GUIDE.{language}{kind}.pdf" for kind in ("", ".sheet", ".resume") for language in ("en", "fa")
]


def test_inputs_and_listed_paths_match_the_six_public_links(monkeypatch, capsys):
    assert len(guides.GUIDES) == len(NAMES)
    assert all((ROOT / source).is_file() for source in guides.GUIDES)
    monkeypatch.setattr(sys, "argv", ["guide_samples.py", "--list"])
    guides.main()
    assert capsys.readouterr().out.splitlines() == [f"examples/{name}" for name in NAMES]
    site = BeautifulSoup((ROOT / "docs/guide-samples.html").read_bytes(), "html.parser")
    assert sorted(a["href"] for a in site.select('a[href$=".pdf"]')) == sorted(NAMES)
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for name in NAMES:
        assert f"(https://mragetsars.github.io/Mardas-Folio/{name})" in readme


@pytest.fixture
def prepared(tmp_path, monkeypatch):
    folder = tmp_path.resolve() / "examples"
    folder.mkdir()
    for name in NAMES:
        (folder / name).write_text("previous")
    (folder / "fixture.md").write_text("fixture")
    monkeypatch.setattr(guides, "render", lambda source, pdf: pdf.write_text("current"))
    monkeypatch.setattr(guides, "verify", lambda source, pdf: None)
    return folder


def test_failed_last_check_preserves_prior_set(prepared, monkeypatch):
    def fail_last(source, pdf):
        if pdf.name == NAMES[-1]:
            raise ValueError("Invalid sample")

    monkeypatch.setattr(guides, "verify", fail_last)
    with pytest.raises(ValueError, match="Invalid sample"):
        guides.build(prepared)
    assert all((prepared / name).read_text() == "previous" for name in NAMES)


def test_failed_install_restores_old_files_and_removes_partial_additions(prepared, monkeypatch):
    (prepared / NAMES[0]).unlink()
    replace = os.replace

    def deny_last(source, target):
        if target.name == NAMES[-1]:
            raise PermissionError("PDF open")
        replace(source, target)

    monkeypatch.setattr(os, "replace", deny_last)
    with pytest.raises(PermissionError, match="PDF open"):
        guides.build(prepared)
    assert not (prepared / NAMES[0]).exists()
    assert all((prepared / name).read_text() == "previous" for name in NAMES[1:])


def test_only_the_six_targets_are_replaced(prepared):
    guides.build(prepared)
    assert all((prepared / name).read_text() == "current" for name in NAMES)
    assert (prepared / "fixture.md").read_text() == "fixture"
    assert len(list(prepared.iterdir())) == 7


def test_linked_destination_is_refused(prepared):
    linked = prepared / NAMES[-1]
    linked.unlink()
    try:
        linked.symlink_to(prepared / "fixture.md")
    except OSError:
        pytest.skip("Creating symbolic links is unavailable")
    with pytest.raises(ValueError, match="symlink"):
        guides.build(prepared)
    assert (prepared / "fixture.md").read_text() == "fixture"
    assert (prepared / NAMES[0]).read_text() == "previous"


def test_site_is_new_and_contains_only_the_public_files(prepared, monkeypatch):
    site = prepared.parent / "site"
    monkeypatch.chdir(ROOT)
    monkeypatch.setattr(sys, "argv", ["guide_samples.py", "--site", str(site)])
    guides.main()
    assert {f.name for f in site.iterdir()} == {"index.html", *NAMES}
    assert (site / "index.html").read_bytes() == (ROOT / "docs/guide-samples.html").read_bytes()
    with pytest.raises(FileExistsError):
        guides.main()


def test_wrong_language_and_blank_pages_are_rejected(tmp_path):
    pdf = tmp_path.resolve() / NAMES[0]
    writer = PdfWriter()
    writer.add_blank_page(100, 100)
    writer.add_metadata({"/Title": "Sample"})
    writer.add_outline_item(title="Sample", page_number=0)
    for lang, error in (("fa", "language"), ("en", "page content")):
        writer.root_object[NameObject("/Lang")] = TextStringObject(lang)
        writer.write(pdf)
        with pytest.raises(ValueError, match=error):
            guides.verify(guides.GUIDES[0], pdf)
