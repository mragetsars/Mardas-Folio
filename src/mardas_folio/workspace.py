from __future__ import annotations

import tempfile
from dataclasses import replace
from pathlib import Path
from typing import Callable

from .book import (
    BookManifest,
    BookRenderBundle,
    book_pdf_options,
    convert_book,
)
from .book import load_book_manifest as load_book_manifest  # noqa: F401 - compatibility facade
from .book import render_book as render_book
from .citations import (
    MAX_BIBLIOGRAPHY_ENTRIES as MAX_BIBLIOGRAPHY_ENTRIES,  # noqa: F401 - compatibility facade
)
from .citations import load_bibliography
from .config import CONFIG_FILENAME as CONFIG_FILENAME  # noqa: F401 - compatibility facade
from .config import default_config_text as default_config_text
from .config import load_project_config as load_project_config
from .config import tomllib as tomllib
from .diagnostics import Diagnostic, has_errors
from .file_io import FILE_WRITE_LOCK as FILE_WRITE_LOCK
from .file_io import atomic_write_text as atomic_write_text  # noqa: F401 - compatibility facade
from .file_io import serialized_file_write as serialized_file_write
from .file_io import sync_directory as sync_directory
from .markdown import render_markdown
from .markup.resources import embed_local_images
from .projects.books import (
    _BOOK_PROJECT_DIRECTIONS as _BOOK_PROJECT_DIRECTIONS,
)
from .projects.books import (
    _BOOK_PROJECT_LANGUAGES as _BOOK_PROJECT_LANGUAGES,
)
from .projects.books import (
    _TOML_KEY_PATTERN as _TOML_KEY_PATTERN,
)
from .projects.books import (
    _TOML_TABLE_HEADER as _TOML_TABLE_HEADER,
)
from .projects.books import (
    _WINDOWS_RESERVED_NAMES as _WINDOWS_RESERVED_NAMES,
)
from .projects.books import (
    MAX_BOOK_CHAPTER_TITLE_CHARS as MAX_BOOK_CHAPTER_TITLE_CHARS,
)
from .projects.books import (
    MAX_BOOK_CHAPTERS as MAX_BOOK_CHAPTERS,
)
from .projects.books import (
    MAX_BOOK_PROJECT_FOLDER_CHARS as MAX_BOOK_PROJECT_FOLDER_CHARS,
)
from .projects.books import (
    MAX_BOOK_PROJECT_TITLE_CHARS as MAX_BOOK_PROJECT_TITLE_CHARS,
)
from .projects.books import (
    _book_chapter_entries as _book_chapter_entries,
)
from .projects.books import (
    _book_section_text as _book_section_text,
)
from .projects.books import (
    _commit_book_chapters as _commit_book_chapters,
)
from .projects.books import (
    _next_chapter_path as _next_chapter_path,
)
from .projects.books import (
    _relative_book_output as _relative_book_output,
)
from .projects.books import (
    _replace_toml_section as _replace_toml_section,
)
from .projects.books import (
    _safe_project_folder_name as _safe_project_folder_name,
)
from .projects.books import (
    _slug as _slug,
)
from .projects.books import (
    _toml_header_lines as _toml_header_lines,
)
from .projects.books import (
    _toml_string as _toml_string,
)
from .projects.books import (
    _validate_book_title as _validate_book_title,
)
from .projects.books import (
    _write_book_chapters as _write_book_chapters,
)
from .projects.books import (
    add_workspace_book_chapter as add_workspace_book_chapter,
)
from .projects.books import (
    create_book_workspace as create_book_workspace,
)
from .projects.books import (
    duplicate_workspace_book_chapter as duplicate_workspace_book_chapter,
)
from .projects.books import (
    remove_workspace_book_chapter as remove_workspace_book_chapter,
)
from .projects.books import (
    reorder_workspace_book_chapters as reorder_workspace_book_chapters,
)
from .projects.discovery import (
    MAX_WORKSPACE_DEPTH as MAX_WORKSPACE_DEPTH,
)
from .projects.discovery import (
    MAX_WORKSPACE_FILES as MAX_WORKSPACE_FILES,
)
from .projects.discovery import (
    MAX_WORKSPACE_SCAN_ENTRIES as MAX_WORKSPACE_SCAN_ENTRIES,
)
from .projects.discovery import (
    WORKSPACE_TEXT_SUFFIXES as WORKSPACE_TEXT_SUFFIXES,
)
from .projects.discovery import (
    _chapter_map as _chapter_map,
)
from .projects.discovery import (
    _contains_path as _contains_path,
)
from .projects.discovery import (
    _iter_workspace_files as _iter_workspace_files,
)
from .projects.discovery import (
    _kind_for_path as _kind_for_path,
)
from .projects.discovery import (
    _relative_path as _relative_path,
)
from .projects.discovery import (
    _safe_workspace_file as _safe_workspace_file,
)
from .projects.discovery import (
    _workspace_files as _workspace_files,
)
from .projects.files import (
    _WORKSPACE_SAVE_LOCK as _WORKSPACE_SAVE_LOCK,
)
from .projects.files import (
    MAX_WORKSPACE_TEXT_BYTES as MAX_WORKSPACE_TEXT_BYTES,
)
from .projects.files import (
    _atomic_replace_text as _atomic_replace_text,
)
from .projects.files import (
    _config_sha256 as _config_sha256,
)
from .projects.files import (
    _file_hash as _file_hash,
)
from .projects.files import (
    _read_bytes as _read_bytes,
)
from .projects.files import (
    _read_file_snapshot as _read_file_snapshot,
)
from .projects.files import (
    _validate_expected_config_sha256 as _validate_expected_config_sha256,
)
from .projects.files import (
    _write_workspace_file_locked as _write_workspace_file_locked,
)
from .projects.files import (
    read_workspace_file as read_workspace_file,
)
from .projects.files import (
    write_workspace_file as write_workspace_file,
)
from .projects.loading import (
    _diagnostic_dict as _diagnostic_dict,
)
from .projects.loading import (
    load_workspace as load_workspace,
)
from .projects.loading import (
    refresh_workspace as refresh_workspace,
)
from .projects.loading import (
    validate_workspace_book_payload as validate_workspace_book_payload,
)
from .projects.loading import (
    workspace_diagnostics_payload as workspace_diagnostics_payload,
)
from .projects.loading import (
    workspace_payload as workspace_payload,
)
from .projects.models import (
    ProjectWorkspace as ProjectWorkspace,
)
from .projects.models import (
    WorkspaceError as WorkspaceError,
)
from .projects.models import (
    WorkspaceFile as WorkspaceFile,
)
from .projects.paths import (
    WORKSPACE_IGNORED_PARTS as WORKSPACE_IGNORED_PARTS,
)
from .projects.search import (
    _LARGE_REGEX_REPEAT as _LARGE_REGEX_REPEAT,
)
from .projects.search import (
    _MAX_REGEX_REPEAT as _MAX_REGEX_REPEAT,
)
from .projects.search import (
    _PERSIAN_LETTER_FOLD as _PERSIAN_LETTER_FOLD,
)
from .projects.search import (
    _UNSAFE_REGEX_TOKENS as _UNSAFE_REGEX_TOKENS,
)
from .projects.search import (
    MAX_WORKSPACE_SEARCH_LINE_CHARS as MAX_WORKSPACE_SEARCH_LINE_CHARS,
)
from .projects.search import (
    MAX_WORKSPACE_SEARCH_QUERY_CHARS as MAX_WORKSPACE_SEARCH_QUERY_CHARS,
)
from .projects.search import (
    MAX_WORKSPACE_SEARCH_RESULTS as MAX_WORKSPACE_SEARCH_RESULTS,
)
from .projects.search import (
    _compile_workspace_regex as _compile_workspace_regex,
)
from .projects.search import (
    _has_quantified_regex_group as _has_quantified_regex_group,
)
from .projects.search import (
    _variable_regex_quantifier_count as _variable_regex_quantifier_count,
)
from .projects.search import (
    fold_persian_letters as fold_persian_letters,
)
from .projects.search import (
    search_workspace as search_workspace,
)
from .projects.search import (
    workspace_bibliography as workspace_bibliography,
)
from .projects.validation import (  # noqa: F401 - compatibility facade
    project_config_diagnostics as project_config_diagnostics,
)
from .projects.validation import validate_book_project as validate_book_project
from .render_requests import pdf_options_from_project
from .renderer import CancellationCallback, PdfOptions, RenderSession, build_html
from .renderer import (
    RenderCancelledError as RenderCancelledError,  # noqa: F401 - compatibility facade
)


def _validated_book_workspace(
    workspace: ProjectWorkspace,
    *,
    progress: Callable[[str, float], None] | None = None,
    cancelled: CancellationCallback | None = None,
) -> tuple[ProjectWorkspace, BookManifest, BookRenderBundle]:
    refreshed = refresh_workspace(workspace, progress=progress, cancelled=cancelled)
    if refreshed.manifest is None or refreshed.bundle is None or has_errors(refreshed.diagnostics):
        raise WorkspaceError(
            "Book project has validation errors. Resolve Problems before preview or export.",
            code="project_validation_failed",
            status=422,
            diagnostics=refreshed.diagnostics,
        )
    return refreshed, refreshed.manifest, refreshed.bundle


def render_workspace_book_html(
    workspace: ProjectWorkspace,
    *,
    progress: Callable[[str, float], None] | None = None,
    cancelled: CancellationCallback | None = None,
) -> tuple[str, ProjectWorkspace]:
    refreshed, manifest, bundle = _validated_book_workspace(
        workspace,
        progress=((lambda stage, value: progress(stage, value * 0.8)) if progress else None),
        cancelled=cancelled,
    )
    if cancelled and cancelled():
        raise WorkspaceError(
            "Book preview was cancelled.",
            code="book_preview_cancelled",
            status=499,
        )
    if progress:
        progress("Building full-book preview", 0.85)
    options = book_pdf_options(manifest)
    html = build_html(
        bundle.result,
        options,
        include_cover=True,
        include_content=True,
        include_watermark=True,
    )
    if cancelled and cancelled():
        raise WorkspaceError(
            "Book preview was cancelled.",
            code="book_preview_cancelled",
            status=499,
        )
    if progress:
        progress("Full-book preview ready", 1.0)
    return html, refreshed


def export_workspace_book_pdf(
    workspace: ProjectWorkspace,
    output_path: Path,
    *,
    session: RenderSession | None = None,
    progress: Callable[[str, float], None] | None = None,
    cancelled: CancellationCallback | None = None,
    create_only: bool = False,
    replace_existing: bool = False,
) -> tuple[Path, str, ProjectWorkspace]:
    refreshed, manifest, bundle = _validated_book_workspace(
        workspace,
        progress=((lambda stage, value: progress(stage, value * 0.35)) if progress else None),
        cancelled=cancelled,
    )
    built, _bundle, diagnostics = convert_book(
        manifest,
        output_path=output_path,
        bundle=bundle,
        session=session,
        progress=(
            (lambda stage, value: progress(stage, 0.35 + value * 0.65)) if progress else None
        ),
        cancelled=cancelled,
        create_only=create_only,
        replace_existing=replace_existing,
    )
    if built is None or has_errors(diagnostics):
        raise WorkspaceError(
            "Book export failed validation.",
            code="project_export_failed",
            status=422,
            diagnostics=diagnostics,
        )
    return built, manifest.output_path.name, refreshed


def render_workspace_book_pdf(
    workspace: ProjectWorkspace,
    *,
    session: RenderSession | None = None,
    progress: Callable[[str, float], None] | None = None,
    cancelled: CancellationCallback | None = None,
) -> tuple[bytes, str, ProjectWorkspace]:
    with tempfile.TemporaryDirectory(prefix="mardas-studio-book-") as directory:
        output = Path(directory) / "book.pdf"
        built, filename, refreshed = export_workspace_book_pdf(
            workspace,
            output,
            session=session,
            progress=progress,
            cancelled=cancelled,
        )
        data = built.read_bytes()
    return data, filename, refreshed


def _workspace_pdf_options(workspace: ProjectWorkspace, source_path: Path) -> PdfOptions:
    target = workspace.root / ".mardas-studio-preview.pdf"
    if workspace.manifest is not None:
        return replace(
            book_pdf_options(workspace.manifest), input_path=source_path, output_path=target
        )
    return pdf_options_from_project(workspace.config, source=source_path, target=target)


_MISSING_REFERENCE_PREFIX = "Reference target is not defined: "


def _cross_chapter_preview_reference_labels(
    workspace: ProjectWorkspace, source_path: Path
) -> frozenset[str]:
    if workspace.manifest is None or workspace.bundle is None:
        return frozenset()

    source_resolved = source_path.resolve(strict=False)
    current_chapter_index = next(
        (
            chapter.index
            for chapter in workspace.manifest.chapters
            if chapter.path.resolve(strict=False) == source_resolved
        ),
        None,
    )
    if current_chapter_index is None:
        return frozenset()

    labels: set[str] = set()
    for item in workspace.bundle.result.reference_objects:
        label = item.get("label")
        chapter_index = item.get("chapter_index")
        if isinstance(label, str) and label and chapter_index != current_chapter_index:
            labels.add(label)
    return frozenset(labels)


def _is_valid_cross_chapter_preview_reference(
    diagnostic: Diagnostic, known_labels: frozenset[str]
) -> bool:
    if diagnostic.code != "MARDAS-E602" or not diagnostic.message.startswith(
        _MISSING_REFERENCE_PREFIX
    ):
        return False

    label = diagnostic.message.removeprefix(_MISSING_REFERENCE_PREFIX).strip()
    return label in known_labels


def render_workspace_file_html(
    workspace: ProjectWorkspace, relative_path: str, content: str
) -> tuple[str, ProjectWorkspace]:
    refreshed = refresh_workspace(workspace)
    source_path = _safe_workspace_file(refreshed, relative_path)
    if _kind_for_path(source_path) != "markdown":
        raise WorkspaceError(
            "Only Markdown project files have renderer-backed previews.",
            code="project_preview_unsupported",
            status=422,
        )
    options = _workspace_pdf_options(refreshed, source_path)
    bibliography_library = None
    diagnostics: list[Diagnostic] = []
    if options.citations_enabled and options.bibliography_sources:
        bibliography_library, bibliography_diagnostics = load_bibliography(
            options.bibliography_sources
        )
        diagnostics.extend(bibliography_diagnostics)
    result = render_markdown(
        content,
        toc="toc" in options.explicit_options and options.toc,
        toc_depth=options.toc_depth,
        appearance_style=options.style,
        appearance_mode=options.mode,
        language=options.document_language,
        unsafe_html=options.unsafe_html,
        allow_remote_images=options.allow_remote_assets,
        references_enabled=bool(options.references_enabled),
        numbering_scope=options.numbering_scope or "global",
        list_of_figures=bool(options.list_of_figures),
        list_of_tables=bool(options.list_of_tables),
        list_of_equations=bool(options.list_of_equations),
        list_of_listings=bool(options.list_of_listings),
        citations_enabled=bool(options.citations_enabled),
        citation_style=options.citation_style or "author-date",
        bibliography_title=options.bibliography_title,
        bibliography_include_uncited=bool(options.bibliography_include_uncited),
        bibliography_library=bibliography_library,
        source_path=source_path,
    )
    result.body_html = embed_local_images(
        result.body_html,
        source_path.parent,
        document_root=refreshed.root,
        allow_remote_images=options.allow_remote_assets,
    )
    known_cross_chapter_references = _cross_chapter_preview_reference_labels(refreshed, source_path)
    diagnostics.extend(
        item
        for item in result.diagnostics
        if not _is_valid_cross_chapter_preview_reference(item, known_cross_chapter_references)
    )
    if has_errors(diagnostics):
        raise WorkspaceError(
            "Project file preview has validation errors.",
            code="project_validation_failed",
            status=422,
            diagnostics=diagnostics,
        )
    return (
        build_html(
            result,
            options,
            include_cover=True,
            include_content=True,
            include_watermark=True,
        ),
        refreshed,
    )


# One Persian letter, typed two ways.
#
# A Persian keyboard produces ی U+06CC and ک U+06A9. An Arabic layout, older
# Windows keyboards, and most text pasted from the web produce ي U+064A and
# ك U+0643 instead. The pairs are indistinguishable on screen, so a document
# that mixes them looks uniform — and searching it for a word spelled the other
# way returned nothing at all, which reads as "the text is not there" rather
# than "you typed a different code point".
#
# Every mapping is one character to one character, so folding a line leaves
# every offset in it exactly where it was and the reported column stays true.
# Letters that merely look similar are left alone: آ and ا are different
# letters in Persian, and Persian and Latin digits mean different things.
