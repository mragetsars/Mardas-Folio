from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest

from tests._paths import ROOT

sys.path.insert(0, str(ROOT / "scripts"))
from build_desktop_frontend import source_files  # noqa: E402
from clean_workspace import main  # noqa: E402

from lib.build.paths import MARKER, mark_output, prepare_output  # noqa: E402


def test_generated_guides_stay_out_of_git_and_versioned_releases(tmp_path: Path) -> None:
    if not (ROOT / ".git").exists():
        pytest.skip("Git index checks only apply to checkouts")
    names = [
        f"{directory}/GUIDE.{language}{kind}.pdf"
        for directory in ("examples", "docs/guides")
        for language in ("en", "fa")
        for kind in ("", ".sheet", ".resume")
    ]
    tracked = subprocess.check_output(
        ["git", "ls-files", "--", "examples/*.pdf", "docs/guides/*.pdf", "*.pyc", "*.pyo"], cwd=ROOT
    )
    assert not tracked
    # Exercise the shared rules without relying on a developer's local excludes.
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    (tmp_path / ".gitignore").write_bytes((ROOT / ".gitignore").read_bytes())
    ignored = subprocess.check_output(
        ["git", "-c", f"core.excludesFile={os.devnull}", "check-ignore", "--no-index", *names],
        cwd=tmp_path,
        text=True,
    )
    assert ignored.splitlines() == names
    workflow = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
    gate = (ROOT / "scripts/release_gate.sh").read_text(encoding="utf-8")
    assert "scripts/build_examples.sh" in gate
    assert "scripts/release_gate.sh" in workflow
    assert "scripts/build_examples.sh --list" in gate
    assert '"${guide_pdfs[@]}"' in gate
    assert "examples/" not in workflow
    assert "GUIDE." not in workflow


def test_frontend_bundles_public_runtime_and_not_local_notes(tmp_path: Path) -> None:
    (tmp_path / ".local").mkdir()
    (tmp_path / ".local/data.json").write_text("{}")
    (tmp_path / "notes.md").write_text("private")
    public = {"THIRD_PARTY_NOTICES.md", "index.html", "main.mjs"}
    for name in public:
        (tmp_path / name).write_text(name)
    assert {p.name for p in source_files(tmp_path)} == public


def _finished(root: Path, relative: str = "dist") -> Path:
    target = prepare_output(root / relative, workspace=root, clean=True)
    (target / "generated").write_bytes(b"test")
    mark_output(target, workspace=root, completed=True)
    return target


def _apply(root: Path, category: str = "packages") -> int:
    return main(["--apply", "--category", category, "--older-than", "0"], root=root)


def test_preview_retention_and_explicit_scope(tmp_path: Path, capsys) -> None:
    target = _finished(tmp_path)
    other = _finished(tmp_path, "build/release/visual-qa")
    for relative in ("patches", "build/local-containment/history", "build/other"):
        path = tmp_path / relative
        path.mkdir(parents=True)
        (path / "draft.md").write_text("keep")
    assert main(["--older-than", "0"], root=tmp_path) == 0
    preview = capsys.readouterr().out
    assert "WOULD REMOVE dist" in preview and "Eligible logical bytes: " in preview
    assert main(["--apply", "--category", "packages"], root=tmp_path) == 0
    assert target.exists()
    assert _apply(tmp_path) == 0
    assert not target.exists() and other.is_dir()
    assert _apply(tmp_path) == 0
    assert _apply(tmp_path, "qa") == 0
    assert not other.exists()
    assert len(list(tmp_path.rglob("draft.md"))) == 3


@pytest.mark.parametrize(
    "args", [["--apply"], ["--patches"], ["--older-than", "-1"], ["--category", "../"]]
)
def test_invalid_requests_fail_closed(tmp_path: Path, args: list[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(args, root=tmp_path)
    assert exc.value.code == 2


@pytest.mark.parametrize("kind", ["new", "modified", "invalid-marker", "unmarked", "hardlink"])
def test_unexpected_data_survives_cleanup_and_rebuild(tmp_path: Path, kind: str) -> None:
    target = _finished(tmp_path)
    marker = target / MARKER
    generated = target / "generated"
    if kind == "new":
        (target / "personal.sqlite").write_bytes(b"private")
    elif kind == "modified":
        generated.write_bytes(b"mine")
    elif kind == "invalid-marker":
        marker.write_text("{")
    elif kind == "hardlink":
        os.link(generated, tmp_path / "outside")
    else:
        marker.unlink()
    assert _apply(tmp_path) == 1
    with pytest.raises(ValueError):
        prepare_output(target, workspace=tmp_path, clean=True)
    assert generated.is_file()


@pytest.mark.parametrize("where", ["ancestor", "target", "nested", "marker"])
def test_symlinks_are_never_traversed(tmp_path: Path, where: str) -> None:
    root = tmp_path / "work"
    root.mkdir()
    outside = _finished(tmp_path)
    relative = "build/release/visual-qa"
    output = root / relative
    if where == "ancestor":
        link = root / "build"
    elif where == "target":
        output.parent.mkdir(parents=True)
        link = output
    else:
        _finished(root, relative)
        link = output / ("personal" if where == "nested" else MARKER)
        link.unlink(missing_ok=True)
    try:
        link.symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("symbolic links are unavailable")
    assert _apply(root, "qa") == 1
    assert link.is_symlink() and (outside / "generated").read_bytes() == b"test"


def test_zero_days_ignores_clock_skew_after_validation(tmp_path: Path) -> None:
    target = _finished(tmp_path)
    # A filesystem can round modifications past the cleanup process's clock.
    future = target.stat().st_mtime + 60
    os.utime(target, (future, future))
    assert main(["--apply", "--category", "packages", "--older-than", "1"], root=tmp_path) == 0
    assert target.exists()
    assert _apply(tmp_path) == 0
    assert not target.exists()


def test_cache_requires_producer_marker_and_recognized_entries(tmp_path: Path) -> None:
    cache = tmp_path / ".ruff_cache"
    cache.mkdir()
    assert _apply(tmp_path, "cache") == 1
    (cache / "CACHEDIR.TAG").write_text("Signature: 8a477f597d28d172789f06886806bc55")
    (cache / ".gitignore").write_text("# Automatically created by ruff.\n*\n")
    unexpected = cache / "book"
    unexpected.mkdir()
    assert _apply(tmp_path, "cache") == 1
    assert unexpected.is_dir()
    unexpected.rmdir()
    assert _apply(tmp_path, "cache") == 0
    assert not cache.exists()


def test_whole_build_roots_and_unowned_subdirectories_are_protected(tmp_path: Path) -> None:
    personal = tmp_path / "build/local-containment/personal"
    personal.mkdir(parents=True)
    file = personal / "manuscript.md"
    file.write_text("keep")
    for path in [personal, personal.parent, personal.parent.parent]:
        with pytest.raises(ValueError):
            prepare_output(path, workspace=tmp_path, clean=True)
    assert file.read_text() == "keep"
