from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest

from mardas_folio import application, document_store, workspace
from mardas_folio.projects import files as workspace_files


def test_document_read_revision_describes_the_returned_content(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "report.md"
    path.write_bytes(b"# Original\n")
    read_snapshot = document_store._document_snapshot

    def replace_after_snapshot(source: Path):
        snapshot = read_snapshot(source)
        source.write_text("# External edit\n", encoding="utf-8")
        return snapshot

    monkeypatch.setattr(document_store, "_document_snapshot", replace_after_snapshot)
    opened = application.read_document(path)
    monkeypatch.setattr(document_store, "_document_snapshot", read_snapshot)

    assert opened["content"] == "# Original\n"
    assert opened["revision"] != document_store._document_revision(path)
    with pytest.raises(application.EngineError) as error:
        application.save_document(path, "# Editor\n", expected_revision=opened["revision"])
    assert error.value.code == "MARDAS-DOCUMENT-CONFLICT"
    assert path.read_text(encoding="utf-8") == "# External edit\n"


def test_document_save_detects_changes_during_temporary_write(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "report.md"
    path.write_text("# Original\n", encoding="utf-8")
    opened = application.read_document(path)
    real_fsync = application.os.fsync

    def external_edit_after_flush(descriptor: int) -> None:
        real_fsync(descriptor)
        path.write_text("# External edit\n", encoding="utf-8")

    monkeypatch.setattr(application.os, "fsync", external_edit_after_flush)
    with pytest.raises(application.EngineError) as error:
        application.save_document(path, "# Editor\n", expected_revision=opened["revision"])
    assert error.value.code == "MARDAS-DOCUMENT-CONFLICT"
    assert path.read_text(encoding="utf-8") == "# External edit\n"
    assert list(tmp_path.iterdir()) == [path]


def test_concurrent_document_saves_do_not_both_replace_the_same_revision(tmp_path: Path) -> None:
    path = tmp_path / "report.md"
    path.write_text("# Original\n", encoding="utf-8")
    revision = application.read_document(path)["revision"]
    ready = Barrier(2)

    def save(content: str) -> str:
        ready.wait(timeout=5)
        try:
            application.save_document(path, content, expected_revision=revision)
            return "saved"
        except application.EngineError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(save, ["# First\n", "# Second\n"]))
    assert sorted(results) == ["MARDAS-DOCUMENT-CONFLICT", "saved"]


def test_workspace_save_detects_changes_during_temporary_write(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "mardas.toml").write_text("schema_version = 1\n", encoding="utf-8")
    path = tmp_path / "report.md"
    path.write_text("# Original\n", encoding="utf-8")
    project = workspace.load_workspace(tmp_path)
    opened = workspace.read_workspace_file(project, "report.md")
    real_fsync = workspace_files.os.fsync

    def external_edit_after_flush(descriptor: int) -> None:
        real_fsync(descriptor)
        path.write_text("# External edit\n", encoding="utf-8")

    monkeypatch.setattr(workspace_files.os, "fsync", external_edit_after_flush)
    with pytest.raises(workspace.WorkspaceError) as error:
        workspace.write_workspace_file(
            project, "report.md", "# Editor\n", expected_sha256=str(opened["sha256"])
        )
    assert error.value.code == "project_file_changed"
    assert path.read_text(encoding="utf-8") == "# External edit\n"
    assert sorted(path.name for path in tmp_path.iterdir()) == ["mardas.toml", "report.md"]


def test_workspace_save_response_describes_written_buffer_after_external_replacement(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "mardas.toml").write_text("schema_version = 1\n", encoding="utf-8")
    path = tmp_path / "report.md"
    path.write_text("# Original\n", encoding="utf-8")
    project = workspace.load_workspace(tmp_path)
    opened = workspace.read_workspace_file(project, "report.md")
    real_replace = workspace_files.os.replace

    def external_edit_after_replace(source, target):
        real_replace(source, target)
        Path(target).write_text("# External edit\n", encoding="utf-8")

    monkeypatch.setattr(workspace_files.os, "replace", external_edit_after_replace)
    saved = workspace.write_workspace_file(
        project, "report.md", "# Editor\n", expected_sha256=str(opened["sha256"])
    )
    assert saved["content"] == "# Editor\n"
    assert saved["sha256"] != workspace.read_workspace_file(project, "report.md")["sha256"]
    with pytest.raises(workspace.WorkspaceError) as error:
        workspace.write_workspace_file(
            project, "report.md", "# Next edit\n", expected_sha256=str(saved["sha256"])
        )
    assert error.value.code == "project_file_changed"


@pytest.mark.parametrize("kind", ["markdown", "text", "project"])
@pytest.mark.parametrize("change", ["deleted", "read_only", "read_only_during_write"])
def test_authoring_save_preserves_external_deletion_or_permissions(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, kind: str, change: str
) -> None:
    config = tmp_path / "mardas.toml"
    config.write_text("schema_version = 1\n", encoding="utf-8")
    target = tmp_path / ("notes.txt" if kind == "text" else "report.md")
    original = "Original\n"
    target.write_text(original, encoding="utf-8")
    service = application.EngineService()
    path = {"path": str(target)}
    if kind == "project":
        path = {"project_path": str(config), "relative_path": target.name}
        read_method, save_method = "project.read", "project.save"
        revision_key, expected_key = "sha256", "expected_sha256"
        code = (
            "MARDAS-PROJECT-FILE-NOT-FOUND"
            if change == "deleted"
            else "MARDAS-PROJECT-FILE-READ-ONLY"
        )
    else:
        suffix = "_text" if kind == "text" else ""
        read_method, save_method = f"document.read{suffix}", f"document.save{suffix}"
        revision_key, expected_key = "revision", "expected_revision"
        code = "MARDAS-DOCUMENT-CONFLICT" if change == "deleted" else "MARDAS-DOCUMENT-READ-ONLY"

    opened = service.dispatch(read_method, path)
    original_mode = target.stat().st_mode
    if change != "deleted":
        target.chmod(0o444)
        writable = os.access(target, os.W_OK)
        target.chmod(original_mode)
        if writable:
            pytest.skip("This process can write files whose permission bits are read-only")
    if change == "deleted":
        target.unlink()
    elif change == "read_only":
        target.chmod(0o444)
    else:
        real_fsync = os.fsync

        def protect_after_flush(descriptor: int) -> None:
            real_fsync(descriptor)
            target.chmod(0o444)

        monkeypatch.setattr(os, "fsync", protect_after_flush)

    try:
        with pytest.raises(application.EngineError) as caught:
            service.dispatch(
                save_method, {**path, "content": "Editor\n", expected_key: opened[revision_key]}
            )
        assert caught.value.code == code
        if change == "deleted":
            assert not target.exists()
        else:
            assert target.read_text(encoding="utf-8") == original
            assert not os.access(target, os.W_OK)
        assert not list(tmp_path.glob(".*.tmp"))
    finally:
        if target.exists():
            target.chmod(original_mode)
