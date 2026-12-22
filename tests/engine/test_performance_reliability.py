from __future__ import annotations

import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from mardas_folio import renderer, studio_jobs
from mardas_folio.book import load_book_manifest, render_book
from mardas_folio.config import load_project_config
from mardas_folio.render_pool import RenderPool, RenderQueueFullError
from mardas_folio.renderer import PdfOptions, RenderCancelledError, RenderSession
from mardas_folio.studio_jobs import StudioExportJobError, StudioExportManager


def test_render_pool_reuses_one_thread_affine_session() -> None:
    with RenderPool(workers=1, queue_size=2, idle_timeout=10) as pool:
        first = pool.submit(lambda session, progress, cancelled: id(session))
        second = pool.submit(lambda session, progress, cancelled: id(session))
        assert first.result(timeout=5) == second.result(timeout=5)
        assert first.snapshot().status == "succeeded"
        assert second.snapshot().status == "succeeded"


def test_render_pool_cancels_queued_work_without_running_it() -> None:
    entered = threading.Event()
    release = threading.Event()
    executed_second = threading.Event()

    def slow_work(session, progress, cancelled):
        entered.set()
        assert release.wait(timeout=5)
        return "first"

    def queued_work(session, progress, cancelled):
        executed_second.set()
        return "second"

    with RenderPool(workers=1, queue_size=2, idle_timeout=10) as pool:
        first = pool.submit(slow_work)
        assert entered.wait(timeout=5)
        second = pool.submit(queued_work)
        assert second.cancel()
        release.set()
        assert first.result(timeout=5) == "first"
        with pytest.raises(RenderCancelledError):
            second.result(timeout=5)
        assert not executed_second.is_set()
        assert second.snapshot().status == "cancelled"


def test_render_pool_rejects_work_beyond_bounded_queue() -> None:
    entered = threading.Event()
    release = threading.Event()

    def slow_work(session, progress, cancelled):
        entered.set()
        assert release.wait(timeout=5)
        return "done"

    with RenderPool(workers=1, queue_size=1, idle_timeout=10) as pool:
        first = pool.submit(slow_work)
        assert entered.wait(timeout=5)
        second = pool.submit(lambda session, progress, cancelled: "queued")
        with pytest.raises(RenderQueueFullError):
            pool.submit(lambda session, progress, cancelled: "rejected")
        release.set()
        assert first.result(timeout=5) == "done"
        assert second.result(timeout=5) == "queued"


def test_render_future_records_real_progress_and_timings() -> None:
    def work(session, progress, cancelled):
        progress("Parsing Markdown", 0.2)
        progress("Rendering PDF", 0.8)
        return 42

    with RenderPool(workers=1, queue_size=1, idle_timeout=10) as pool:
        future = pool.submit(work, label="benchmark")
        assert future.result(timeout=5) == 42
        snapshot = future.snapshot()
    assert snapshot.label == "benchmark"
    assert snapshot.status == "succeeded"
    assert snapshot.message == "PDF ready"
    assert snapshot.progress == 1.0
    assert snapshot.queue_wait_ms is not None
    assert snapshot.render_ms is not None


def test_studio_export_manager_canonicalizes_temporary_root(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_root = tmp_path / "real-export-root"
    real_root.mkdir()
    alias_root = tmp_path / "alias-export-root"
    try:
        alias_root.symlink_to(real_root, target_is_directory=True)
    except OSError:
        pytest.skip("directory symlinks are unavailable")

    class AliasTemporaryDirectory:
        name = str(alias_root)

        def __init__(self, *args, **kwargs) -> None:
            pass

        def cleanup(self) -> None:
            pass

    monkeypatch.setattr(studio_jobs.tempfile, "TemporaryDirectory", AliasTemporaryDirectory)

    with StudioExportManager(workers=1, queue_size=1, idle_timeout=10) as manager:
        assert manager.root == real_root.resolve(strict=True)


def test_studio_export_manager_writes_results_outside_memory(tmp_path: Path) -> None:
    with StudioExportManager(workers=1, queue_size=1, idle_timeout=10) as manager:

        def work(directory, session, progress, cancelled):
            output = directory / "report.pdf"
            output.write_bytes(b"%PDF-1.7\n")
            return output

        job = manager.submit(label="report", filename="report.pdf", work=work)
        artifact = job.future.result(timeout=5)
        assert artifact.path.read_bytes() == b"%PDF-1.7\n"
        assert artifact.filename == "report.pdf"
        assert artifact.path.is_relative_to(manager.root)


def test_studio_export_manager_rejects_results_outside_job_directory(tmp_path: Path) -> None:
    outside = tmp_path / "outside.pdf"
    outside.write_bytes(b"%PDF-1.7\n")
    with StudioExportManager(workers=1, queue_size=1, idle_timeout=10) as manager:
        job = manager.submit(
            label="unsafe",
            filename="unsafe.pdf",
            work=lambda directory, session, progress, cancelled: outside,
        )
        with pytest.raises(StudioExportJobError, match="valid result file"):
            job.future.result(timeout=5)


def test_studio_export_manager_rejects_symlink_results(tmp_path: Path) -> None:
    target = tmp_path / "target.pdf"
    target.write_bytes(b"%PDF-1.7\n")
    with StudioExportManager(workers=1, queue_size=1, idle_timeout=10) as manager:

        def work(directory, session, progress, cancelled):
            output = directory / "linked.pdf"
            try:
                output.symlink_to(target)
            except OSError:
                pytest.skip("symlink creation is unavailable")
            return output

        job = manager.submit(label="symlink", filename="linked.pdf", work=work)
        with pytest.raises(StudioExportJobError, match="valid result file"):
            job.future.result(timeout=5)


def test_render_session_rejects_cross_thread_use() -> None:
    session = RenderSession()
    session.__enter__()
    errors: list[BaseException] = []

    def close_from_other_thread() -> None:
        try:
            session.close()
        except BaseException as exc:
            errors.append(exc)

    thread = threading.Thread(target=close_from_other_thread)
    thread.start()
    thread.join(timeout=5)
    session.close()
    assert errors
    assert "owning thread" in str(errors[0])


@pytest.mark.parametrize("precomposed", [False, True], ids=["source", "precomposed"])
def test_pdf_publication_claims_its_render_session(tmp_path: Path, precomposed: bool) -> None:
    source = tmp_path / "draft.md"
    source.write_text("# Thread-affine publication\n", encoding="utf-8")
    result = renderer.render_markdown_file(source)
    session = RenderSession()

    def publish(target: Path) -> Path:
        options = PdfOptions(source, target, cover=False)
        if precomposed:
            return renderer.convert_render_result(result, options, session=session)
        return renderer.convert(options, session=session)

    output = publish(tmp_path / "owner.pdf")
    assert output.read_bytes().startswith(b"%PDF-")
    foreign_output = tmp_path / "other-thread.pdf"
    with ThreadPoolExecutor(max_workers=1) as worker:
        attempt = worker.submit(publish, foreign_output)
        with pytest.raises(RuntimeError, match="owning thread"):
            attempt.result(timeout=5)
    assert not foreign_output.exists()
    session.close()


def test_convert_skips_full_debug_html_when_debug_output_is_disabled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "input.md"
    source.write_text("# Title\n", encoding="utf-8")
    output = tmp_path / "output.pdf"
    result = renderer.render_markdown_file(source)
    html_calls: list[tuple[bool, bool]] = []

    original_build_html = renderer.build_html

    def record_build_html(result, options, **kwargs):
        html_calls.append((kwargs.get("include_cover", True), kwargs.get("include_content", True)))
        return original_build_html(result, options, **kwargs)

    monkeypatch.setattr(renderer, "build_html", record_build_html)

    renderer.convert_render_result(result, PdfOptions(source, output, cover=True))
    # The native typesetter reads the semantic body directly; no print HTML is assembled.
    assert html_calls == []
    assert output.read_bytes().startswith(b"%PDF-")


def test_cancellation_is_checked_before_typesetting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "input.md"
    source.write_text("# Title\n", encoding="utf-8")
    result = renderer.render_markdown_file(source)
    typeset: list[object] = []
    monkeypatch.setattr(renderer, "render_native_pdf", lambda *args, **kwargs: typeset.append(1))
    with pytest.raises(RenderCancelledError):
        renderer.convert_render_result(
            result,
            PdfOptions(source, tmp_path / "output.pdf", cancelled=lambda: True),
        )
    assert typeset == []


def test_book_preparation_honors_cancellation_before_parsing(tmp_path: Path) -> None:
    chapters = tmp_path / "chapters"
    chapters.mkdir()
    (chapters / "01.md").write_text("# Chapter\n", encoding="utf-8")
    (tmp_path / "mardas.toml").write_text(
        'schema_version = 1\n[book]\nchapters = ["chapters/01.md"]\n',
        encoding="utf-8",
    )
    config = load_project_config(start=tmp_path).config
    manifest, diagnostics = load_book_manifest(config)
    assert manifest is not None
    assert not diagnostics

    with pytest.raises(RenderCancelledError):
        render_book(manifest, cancelled=lambda: True)


def test_exports_never_load_a_browser_driver(tmp_path: Path) -> None:
    """A fresh engine renders a PDF, a résumé and LaTeX without importing Playwright."""
    source = tmp_path / "input.md"
    source.write_text(
        "# Title\n\nMixed فارسی English.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n",
        encoding="utf-8",
    )
    script = (
        "import sys\n"
        "from pathlib import Path\n"
        "from mardas_folio.application import render_document\n"
        "from mardas_folio.render_contracts import PdfOptions\n"
        "source = Path(sys.argv[1])\n"
        "for name in ('out.pdf', 'out.tex'):\n"
        "    render_document(PdfOptions(source, source.with_name(name), cover=False))\n"
        "print(sorted(name for name in sys.modules if name.split('.')[0] in {'playwright', 'greenlet'}))\n"
    )
    completed = subprocess.run(
        [sys.executable, "-c", script, str(source)],
        capture_output=True,
        text=True,
        check=True,
        timeout=180,
    )
    assert completed.stdout.strip().splitlines()[-1] == "[]"
    assert (tmp_path / "out.pdf").stat().st_size > 1000
    assert (tmp_path / "out.tex").is_file()
