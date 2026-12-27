from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from mardas_folio.application import EngineService
from mardas_folio.engine_errors import EngineError
from mardas_folio.library import index_path, read_index, write_index


@pytest.fixture(autouse=True)
def profile(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))


def row(path: str, identifier: str = "first") -> dict:
    return {"path": path, "id": identifier, "title": "گلستان", "type": "note", "appearance": {}}


def test_new_profile_and_removal_leave_the_source_alone(tmp_path: Path) -> None:
    source = tmp_path / "قفسه.txt"
    original = "این متن فقط در فایل اصلی است.".encode()
    source.write_bytes(original)
    service = EngineService()
    assert service.dispatch("library.read", {}) == {"revision": 0, "items": []}
    assert not index_path().exists()
    entries = [row(str(source))]
    entries[0]["appearance"] = {"material": "cotton", "pinColor": "#27554c"}
    assert service.dispatch("library.write", {"expected_revision": 0, "items": entries}) == {
        "revision": 1
    }
    assert EngineService().dispatch("library.read", {}) == {"revision": 1, "items": entries}
    assert original not in index_path().read_bytes()
    assert write_index(1, []) == {"revision": 2}
    assert source.read_bytes() == original


@pytest.mark.parametrize(
    "alter",
    [
        {"id": ""},
        {"type": "unknown"},
        {"type": []},
        {"title": "x" * 241},
        {"content": "source"},
        {"appearance": {"picture": "https://invalid.example/image.jpg"}},
        {"appearance": {"texture": "felt"}},
        {"appearance": {"color": ["red"]}},
        {"appearance": {"pinColor": "red"}},
    ],
)
def test_rejects_invalid_rows_without_clobbering_previous_data(alter: dict) -> None:
    before = [row("/one")]
    write_index(0, before)
    with pytest.raises(EngineError) as error:
        write_index(1, [{**before[0], **alter}])
    assert error.value.code == "MARDAS-LIBRARY-INVALID"
    assert read_index() == {"revision": 1, "items": before}


def test_duplicate_path_identity_and_stale_revision() -> None:
    first = row("D:/Mixed/Note.txt")
    with pytest.raises(EngineError):
        write_index(0, [first, row(r"d:\mixed\note.txt", "second")])
    with pytest.raises(EngineError):
        write_index(0, [first, row("/different")])
    write_index(0, [first])
    with pytest.raises(EngineError) as error:
        write_index(0, [])
    assert error.value.code == "MARDAS-LIBRARY-CONFLICT"


def test_separate_writers_commit_one_complete_snapshot() -> None:
    def attempt(i: int) -> str:
        try:
            write_index(0, [row(f"/note{i}")])
            return "saved"
        except EngineError as exc:
            return exc.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(attempt, (1, 2)))
    assert sorted(outcomes) == ["MARDAS-LIBRARY-CONFLICT", "saved"]
    current = read_index()
    assert current["revision"] == 1
    assert current["items"] in ([row("/note1")], [row("/note2")])


def test_delete_source_requires_matching_entry_and_keeps_other_files(tmp_path: Path) -> None:
    source = tmp_path / "قفسه.txt"
    beside = tmp_path / "keep.txt"
    source.write_text("delete this", encoding="utf-8")
    beside.write_text("keep this", encoding="utf-8")
    entries = [row(str(source)), row(str(beside), "beside")]
    write_index(0, entries)
    service = EngineService()
    with pytest.raises(EngineError):
        service.dispatch("library.delete_source", {"id": "first", "path": str(beside)})
    assert source.is_file()
    assert read_index()["items"] == entries
    result = service.dispatch("library.delete_source", {"id": "first", "path": str(source)})
    assert result == read_index() == {"revision": 2, "items": entries[1:]}
    assert not source.exists()
    assert beside.read_text(encoding="utf-8") == "keep this"


def test_delete_book_clears_the_project_and_its_shelf_entries(tmp_path: Path) -> None:
    service = EngineService()
    created = service.dispatch(
        "book.create",
        {"parent_path": str(tmp_path), "folder_name": "draft", "title": "Notes"},
    )
    source = Path(created["path"])
    child = source / "note.txt"
    child.write_text("test", encoding="utf-8")
    nearby = tmp_path / "nearby.txt"
    nearby.write_text("keep", encoding="utf-8")
    entries = [
        {**row(str(source)), "type": "book"},
        row(str(child), "child"),
        row(str(nearby), "nearby"),
    ]
    write_index(0, entries)
    result = service.dispatch("library.delete_source", {"id": "first", "path": str(source)})
    assert result["items"] == entries[2:]
    assert not source.exists()
    assert nearby.read_text(encoding="utf-8") == "keep"


def test_delete_source_rejects_directory_not_owned_by_a_book(tmp_path: Path) -> None:
    source = tmp_path / "folder"
    source.mkdir()
    original = source / "file.txt"
    original.write_text("keep this", encoding="utf-8")
    write_index(0, [{**row(str(source)), "type": "book"}])
    with pytest.raises(EngineError):
        EngineService().dispatch("library.delete_source", {"id": "first", "path": str(source)})
    assert original.read_text(encoding="utf-8") == "keep this"
    assert read_index()["revision"] == 1


def test_failed_index_commit_restores_source(tmp_path: Path) -> None:
    import sqlite3

    source = tmp_path / "notes.txt"
    source.write_bytes(b"preserve my edits")
    before = [row(str(source))]
    write_index(0, before)
    with sqlite3.connect(index_path()) as conn:
        conn.execute(
            "CREATE TRIGGER block_change BEFORE UPDATE ON shelf BEGIN SELECT RAISE(ABORT,'write failed'); END"
        )
    conn.close()
    with pytest.raises(EngineError):
        EngineService().dispatch("library.delete_source", {"id": "first", "path": str(source)})
    assert source.read_bytes() == b"preserve my edits"
    assert read_index() == {"revision": 1, "items": before}
    assert not list(tmp_path.glob(".folio-removing-*"))


def test_locked_removal_does_not_block_shelf_and_retries_cleanup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "locked.txt"
    source.write_bytes(b"remove")
    write_index(0, [row(str(source))])
    unlink = Path.unlink

    def held(path: Path, *args, **kwargs):
        if path.name.startswith(".folio-removing-"):
            raise PermissionError("still in use")
        return unlink(path, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", held)
        EngineService().dispatch("library.delete_source", {"id": "first", "path": str(source)})
        assert read_index() == {"revision": 2, "items": []}
        assert len(list(tmp_path.glob(".folio-removing-*"))) == 1
    source.write_bytes(b"replacement")
    assert read_index() == {"revision": 2, "items": []}
    assert not list(tmp_path.glob(".folio-removing-*"))
    assert source.read_bytes() == b"replacement"


@pytest.mark.parametrize("committed", [0, 1, 2, None, "unknown"])
def test_interrupted_removal_requires_an_explicit_journal_decision(
    tmp_path: Path, committed: int | str | None
) -> None:
    import sqlite3
    from contextlib import closing

    source = tmp_path / "draft.txt"
    source.write_bytes(b"unpublished changes")
    token = "a" * 32
    staged = tmp_path / f".folio-removing-{token}"
    rows = [] if committed == 1 else [row(str(source))]
    write_index(0, rows)
    source.rename(staged)
    status = staged.stat()
    with closing(sqlite3.connect(index_path())) as conn, conn:
        conn.execute(
            "INSERT INTO removal VALUES (?, ?, ?, ?, ?)",
            (token, str(source), str(status.st_dev), str(status.st_ino), committed),
        )

    if committed not in (0, 1):
        with pytest.raises(EngineError) as error:
            read_index()
        assert error.value.code == "MARDAS-LIBRARY-READ"
        assert not source.exists()
        assert staged.read_bytes() == b"unpublished changes"
        return

    assert read_index() == {"revision": 1, "items": rows}
    assert not staged.exists()
    if committed == 0:
        assert source.read_bytes() == b"unpublished changes"
    else:
        assert not source.exists()
    with closing(sqlite3.connect(index_path())) as conn:
        assert conn.execute("SELECT count(*) FROM removal").fetchone() == (0,)
