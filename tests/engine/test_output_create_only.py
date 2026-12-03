from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier

import pytest
from pypdf import PdfWriter

from mardas_folio.application import EngineError, EngineService
from mardas_folio.renderer import (
    OutputExistsError,
    RenderCancelledError,
    _atomic_write_pdf,
)


def writer() -> PdfWriter:
    result = PdfWriter()
    result.add_blank_page(width=100, height=100)
    return result


def test_existing_output_is_never_replaced(tmp_path: Path) -> None:
    destination = tmp_path / "existing.pdf"
    destination.write_bytes(b"previous output")
    with pytest.raises(OutputExistsError):
        _atomic_write_pdf(writer(), destination, create_only=True)
    assert destination.read_bytes() == b"previous output"
    assert sorted(path.name for path in tmp_path.iterdir()) == ["existing.pdf"]


@pytest.mark.skipif(os.name != "nt", reason="Windows rename semantics")
def test_windows_create_only_export_does_not_require_hard_links(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unsupported_link(*args: object) -> None:
        raise OSError("The output filesystem does not support hard links")

    monkeypatch.setattr(os, "link", unsupported_link)
    destination = tmp_path / "new.pdf"
    _atomic_write_pdf(writer(), destination, create_only=True)
    assert destination.read_bytes().startswith(b"%PDF-")
    assert sorted(path.name for path in tmp_path.iterdir()) == ["new.pdf"]


def test_concurrent_create_only_exports_have_one_winner(tmp_path: Path) -> None:
    destination = tmp_path / "new.pdf"
    barrier = Barrier(2)

    def export() -> bool:
        barrier.wait()
        try:
            _atomic_write_pdf(writer(), destination, create_only=True)
            return True
        except OutputExistsError:
            return False

    with ThreadPoolExecutor(max_workers=2) as executor:
        outcomes = list(executor.map(lambda _: export(), range(2)))
    assert sorted(outcomes) == [False, True]
    assert destination.read_bytes().startswith(b"%PDF-")
    assert sorted(path.name for path in tmp_path.iterdir()) == ["new.pdf"]


@pytest.mark.parametrize("create_only", [True, False])
def test_cancellation_before_commit_preserves_existing_output(
    tmp_path: Path, create_only: bool
) -> None:
    destination = tmp_path / "existing.pdf"
    destination.write_bytes(b"previous output")
    with pytest.raises(RenderCancelledError):
        _atomic_write_pdf(writer(), destination, create_only=create_only, cancelled=lambda: True)
    assert destination.read_bytes() == b"previous output"


def test_legacy_callers_can_replace_existing_output(tmp_path: Path) -> None:
    destination = tmp_path / "existing.pdf"
    destination.write_bytes(b"previous output")
    _atomic_write_pdf(writer(), destination)
    assert destination.read_bytes().startswith(b"%PDF-")


def test_desktop_export_inspection_and_existing_output_are_fail_closed(tmp_path: Path) -> None:
    source = tmp_path / "source.md"
    source.write_text("# A document\n", encoding="utf-8")
    destination = tmp_path / "source.pdf"
    destination.write_bytes(b"prior bytes")
    service = EngineService()
    assert service.dispatch("publication.inspect_output", {"output_path": str(destination)}) == {
        "exists": True
    }
    with pytest.raises(EngineError) as caught:
        service.dispatch(
            "render.document",
            {
                "input_path": str(source),
                "output_path": str(destination),
                "discover_config": False,
                "create_only": True,
            },
        )
    assert caught.value.code == "MARDAS-OUTPUT-EXISTS"
    assert destination.read_bytes() == b"prior bytes"


def test_desktop_pdf_export_keeps_the_selected_destination_leaf(tmp_path: Path) -> None:
    source = tmp_path / "source.md"
    source.write_text("# A document\n", encoding="utf-8")
    destination = tmp_path / "selected.pdf"
    redirected = tmp_path / "other.pdf"
    try:
        destination.symlink_to(redirected)
    except OSError as exc:
        if os.name == "nt" and getattr(exc, "winerror", None) == 1314:
            pytest.skip("This Windows account cannot create symbolic links")
        raise
    with closing(EngineService()) as service:
        with pytest.raises(EngineError) as caught:
            service.dispatch(
                "render.document",
                {
                    "input_path": str(source),
                    "output_path": str(destination),
                    "discover_config": False,
                    "create_only": True,
                },
            )
    assert caught.value.code == "MARDAS-OUTPUT-PATH-COLLISION"
    assert destination.is_symlink()
    assert not redirected.exists()


@pytest.mark.parametrize("mode", ["create_only", "replace_existing"])
def test_desktop_export_rejects_auxiliary_outputs_until_protected(
    tmp_path: Path, mode: str
) -> None:
    source = tmp_path / "source.md"
    source.write_text("# A document\n", encoding="utf-8")
    destination = tmp_path / "source.pdf"
    report = tmp_path / "quality.json"
    report.write_bytes(b"prior report")
    service = EngineService()
    with pytest.raises(EngineError) as caught:
        service.dispatch(
            "render.document",
            {
                "input_path": str(source),
                "output_path": str(destination),
                "discover_config": False,
                "options": {"quality_report": str(report)},
                mode: True,
            },
        )
    assert caught.value.code == "MARDAS-OUTPUT-SIDECAR-UNSUPPORTED"
    assert report.read_bytes() == b"prior report"
    assert not destination.exists()
