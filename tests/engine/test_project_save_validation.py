from __future__ import annotations

from pathlib import Path

import pytest

from mardas_folio import application
from mardas_folio.projects.files import MAX_WORKSPACE_TEXT_BYTES


@pytest.mark.parametrize(
    ("filename", "original", "invalid"),
    [
        ("mardas.toml", "schema_version = 1\n", "[project\ninvalid"),
        ("references.bib", "@article{good, title={Good}}\n", "@article{broken, title={"),
        ("references.json", '[{"id":"good","title":"Good"}]\n', '{"items": ['),
    ],
)
def test_project_save_preserves_invalid_managed_files(
    tmp_path: Path,
    filename: str,
    original: str,
    invalid: str,
) -> None:
    config = tmp_path / "mardas.toml"
    config.write_text("schema_version = 1\n", encoding="utf-8")
    if filename.endswith(".json"):
        config.write_text(
            'schema_version = 1\n[bibliography]\nenabled = true\nsources = ["references.json"]\n',
            encoding="utf-8",
        )
    target = tmp_path / filename
    if filename != "mardas.toml":
        target.write_text(original, encoding="utf-8")
    before = target.read_bytes()
    service = application.EngineService()
    read = service.dispatch(
        "project.read", {"project_path": str(tmp_path), "relative_path": filename}
    )
    with pytest.raises(application.EngineError):
        service.dispatch(
            "project.save",
            {
                "project_path": str(tmp_path),
                "relative_path": filename,
                "content": invalid,
                "expected_sha256": read["sha256"],
            },
        )
    assert target.read_bytes() == before
    assert not list(tmp_path.glob(f".{target.stem}.*{target.suffix}"))


def test_project_save_rejects_invalid_utf8_before_cancellable_discovery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def unexpected_load(*args, **kwargs):
        raise AssertionError("invalid request content must be rejected before project discovery")

    monkeypatch.setattr(application, "_load_workspace_request", unexpected_load)
    with pytest.raises(application.EngineError) as caught:
        application.EngineService().dispatch(
            "project.save",
            {
                "project_path": "/project",
                "relative_path": "chapter.md",
                "content": "\ud800",
                "expected_sha256": "revision",
            },
            cancelled=lambda: True,
        )
    assert caught.value.code == "MARDAS-INVALID-PROJECT-CONTENT"
    assert str(caught.value) == "Project file content must be valid UTF-8 text."


def test_project_save_rejects_non_string_before_cancellable_discovery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def unexpected_load(*args, **kwargs):
        raise AssertionError("invalid request content must be rejected before project discovery")

    monkeypatch.setattr(application, "_load_workspace_request", unexpected_load)
    with pytest.raises(application.EngineError) as caught:
        application.EngineService().dispatch(
            "project.save",
            {
                "project_path": "/project",
                "relative_path": "chapter.md",
                "content": 123,
                "expected_sha256": "revision",
            },
            cancelled=lambda: True,
        )
    assert caught.value.code == "MARDAS-INVALID-PARAMS"


@pytest.mark.parametrize("character", ["x", "ژ", "😀"])
def test_project_text_limit_counts_utf8_bytes_on_read_and_save(tmp_path, engine_service, character):
    config = tmp_path / "mardas.toml"
    config.write_text("schema_version = 1\n", encoding="utf-8")
    target = tmp_path / "متن آزمایشی.txt"
    path = {"project_path": str(tmp_path), "relative_path": target.name}

    def text_at_size(size):
        repeat, padding = divmod(size, len(character.encode("utf-8")))
        return character * repeat + "x" * padding

    one_below = text_at_size(MAX_WORKSPACE_TEXT_BYTES - 1)
    exact = text_at_size(MAX_WORKSPACE_TEXT_BYTES)
    too_large = text_at_size(MAX_WORKSPACE_TEXT_BYTES + 1)
    target.write_text(one_below, encoding="utf-8")
    opened = engine_service.dispatch("project.read", path)
    assert opened["size"] == MAX_WORKSPACE_TEXT_BYTES - 1
    assert opened["content"] == one_below

    saved = engine_service.dispatch(
        "project.save", {**path, "content": exact, "expected_sha256": opened["sha256"]}
    )
    assert saved["size"] == MAX_WORKSPACE_TEXT_BYTES
    assert engine_service.dispatch("project.read", path)["content"] == exact

    with pytest.raises(application.EngineError) as rejected_save:
        engine_service.dispatch(
            "project.save", {**path, "content": too_large, "expected_sha256": saved["sha256"]}
        )
    assert rejected_save.value.code == "MARDAS-PROJECT-FILE-TOO-LARGE"
    assert target.read_bytes() == exact.encode("utf-8")

    target.write_text(too_large, encoding="utf-8")
    with pytest.raises(application.EngineError) as rejected_read:
        engine_service.dispatch("project.read", path)
    assert rejected_read.value.code == "MARDAS-PROJECT-FILE-TOO-LARGE"
    assert not list(tmp_path.glob(".*.tmp"))
