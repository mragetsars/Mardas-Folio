"""Application orchestration and the stable desktop/sidecar API facade."""

from __future__ import annotations

import json
import os
from dataclasses import replace
from functools import partial
from pathlib import Path, PureWindowsPath
from typing import Any, Callable, Mapping
from urllib.parse import unquote, urlsplit

from . import __version__
from .book import (
    BookManifest,
    book_context,
    convert_book,
    load_book_manifest,
    render_book,
)
from .config import (
    load_project_config,
)
from .diagnostics import Diagnostic, has_errors
from .document_assets import (
    import_document_asset as import_document_asset,
)
from .document_assets import (
    list_document_assets as list_document_assets,
)
from .document_store import (
    MARKDOWN_DOCUMENT_EXTENSIONS as _MARKDOWN_DOCUMENT_EXTENSIONS,
)
from .document_store import (
    MAX_DOCUMENT_BYTES as MAX_DOCUMENT_BYTES,
)
from .document_store import (
    read_document as read_document,
)
from .document_store import (
    read_text_document as read_text_document,
)
from .document_store import (
    save_document as save_document,
)
from .document_store import (
    save_text_document as save_text_document,
)
from .engine_errors import (
    EngineError as EngineError,
)
from .engine_errors import (
    EngineValidationError as EngineValidationError,
)
from .file_io import atomic_write_text as _atomic_write_text
from .file_io import paths_refer_to_same_file as _paths_refer_to_same_file
from .markdown import MarkdownInputError, MarkdownRenderResult
from .operations.books import dispatch_books
from .operations.documents import dispatch_documents
from .operations.library import dispatch_library
from .operations.projects import dispatch_projects
from .operations.publication import dispatch_publication
from .operations.shared import _load_workspace_request, _unsupported_method, _workspace_call
from .operations.system import dispatch_system
from .pdf_preview import (
    PdfPreview,
    pdf_preview_available,
)
from .protocol import PROTOCOL_NAME, PROTOCOL_VERSION
from .publishing.publication import (
    publication_preview,
    publish_text,
    requested_format,
)
from .quality import RenderQualityError
from .render_contracts import publication_execution
from .render_requests import (
    OPTION_FIELDS as _OPTION_FIELDS,
)
from .render_requests import (
    pdf_options_from_request as pdf_options_from_request,
)
from .renderer import (
    OutputExistsError,
    OutputPathError,
    OutputSidecarUnsupportedError,
    PdfOptions,
    RenderSession,
    build_html,
    preview_appearance_payload,
    preview_page_payload,
    render_pdf,
)
from .runtime import runtime_info
from .source_documents import compose_source, document_options, prepare_document_source
from .workspace import (
    export_workspace_book_pdf,
    read_workspace_file,
)

ProgressCallback = Callable[[str, float], None]
CancellationCallback = Callable[[], bool]
# 1.8.0 adds portable HTML and XeLaTeX publication.
# 1.9.0 adds Sheet print measurement (sheet.measure) and continuation (sheet.continue_cell),
# résumé print measurement (resume.measure), and the HTML and LaTeX an export would write
# (preview.publication).
ENGINE_API_VERSION = "1.9.0"


def resolve_markdown_link(
    document_path: str | os.PathLike[str],
    href: str,
    *,
    project_path: str | os.PathLike[str] | None = None,
) -> dict[str, str | None]:
    """Resolve a relative Markdown link without opening arbitrary local paths."""

    parsed = urlsplit(href.strip())
    if parsed.scheme or parsed.netloc or parsed.query:
        raise EngineError(
            "Only relative Markdown file links are supported here.",
            code="MARDAS-LINK-UNSUPPORTED",
        )
    try:
        relative = unquote(parsed.path, errors="strict")
        fragment = unquote(parsed.fragment, errors="strict")
    except (UnicodeDecodeError, ValueError) as exc:
        raise EngineError(
            "The linked Markdown path is not valid URL encoding.",
            code="MARDAS-LINK-INVALID",
        ) from exc
    if (
        not relative
        or "\x00" in relative
        or "\\" in relative
        or relative.startswith("/")
        or PureWindowsPath(relative).is_absolute()
        or PureWindowsPath(relative).drive
    ):
        raise EngineError(
            "The linked path must be a relative Markdown file.",
            code="MARDAS-LINK-UNSUPPORTED",
        )
    if Path(relative).suffix.casefold() not in _MARKDOWN_DOCUMENT_EXTENSIONS:
        raise EngineError(
            "Only Markdown file links are supported in the document preview.",
            code="MARDAS-LINK-UNSUPPORTED",
        )

    try:
        source = Path(document_path).expanduser().resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise EngineError(
            "The current document is no longer available.",
            code="MARDAS-LINK-CONTEXT",
        ) from exc
    if not source.is_file() or source.suffix.casefold() not in _MARKDOWN_DOCUMENT_EXTENSIONS:
        raise EngineError(
            "Links can only be opened from a saved Markdown document.",
            code="MARDAS-LINK-CONTEXT",
        )

    workspace = _load_workspace_request(str(project_path)) if project_path else None
    root = workspace.root if workspace is not None else source.parent
    if not source.is_relative_to(root):
        raise EngineError(
            "The current document is outside the linked project.",
            code="MARDAS-LINK-CONTEXT",
        )
    try:
        target = (source.parent / relative).resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise EngineError(
            "The linked Markdown file could not be found.",
            code="MARDAS-LINK-NOT-FOUND",
            details={"href": href},
        ) from exc
    if not target.is_relative_to(root):
        raise EngineError(
            "The linked Markdown file is outside the current document folder or project.",
            code="MARDAS-LINK-OUTSIDE-ROOT",
        )
    if not target.is_file() or target.suffix.casefold() not in _MARKDOWN_DOCUMENT_EXTENSIONS:
        raise EngineError(
            "Only existing Markdown files can be opened from the preview.",
            code="MARDAS-LINK-UNSUPPORTED",
        )

    relative_path: str | None = None
    if workspace is not None:
        relative_path = target.relative_to(root).as_posix()
        payload = _workspace_call(lambda: read_workspace_file(workspace, relative_path))
        if payload.get("kind") != "markdown":
            raise EngineError(
                "The linked file is not part of the project's Markdown documents.",
                code="MARDAS-LINK-UNSUPPORTED",
            )
        target = root / relative_path
    return {"path": str(target), "relative_path": relative_path, "fragment": fragment}


def _prepare_text_publication(
    options: PdfOptions, content: str | None = None
) -> tuple[PdfOptions, MarkdownRenderResult]:
    effective, content = prepare_document_source(options, content)
    effective = replace(effective, unsafe_html=False)
    result = compose_source(effective, content)
    if has_errors(result.diagnostics):
        raise EngineValidationError("Document validation failed.", result.diagnostics)
    return effective, result


def render_document(options: PdfOptions, *, session: RenderSession | None = None) -> dict[str, Any]:
    """Render one document through the common application API used by CLI/sidecar."""

    diagnostics = ()
    try:
        output_format = requested_format(options)
        if output_format == "pdf":
            output, quality = render_pdf(options, session=session)
        else:
            with publication_execution(options) as execution:
                effective, composed = _prepare_text_publication(execution)
                output, warnings = publish_text(composed, effective)
                diagnostics = composed.diagnostics + warnings
                quality = execution.quality_log
    except OutputExistsError as exc:
        raise EngineError(str(exc), code="MARDAS-OUTPUT-EXISTS") from exc
    except OutputSidecarUnsupportedError as exc:
        raise EngineError(str(exc), code="MARDAS-OUTPUT-SIDECAR-UNSUPPORTED") from exc
    except OutputPathError as exc:
        raise EngineError(str(exc), code="MARDAS-OUTPUT-PATH-COLLISION") from exc
    except MarkdownInputError as exc:
        raise EngineValidationError(
            "Document validation failed.",
            (Diagnostic("MARDAS-E203", "error", str(exc), path=options.input_path),),
        ) from exc
    except RenderQualityError as exc:
        raise EngineError(str(exc), code="MARDAS-PUBLICATION-LAYOUT") from exc
    except OSError as exc:
        raise EngineError(str(exc), code="MARDAS-OUTPUT-WRITE") from exc
    result: dict[str, Any] = {
        "output_path": str(output),
        "size_bytes": output.stat().st_size,
        "quality": quality.payload(),
    }
    if options.debug_html is not None and Path(options.debug_html).is_file():
        result["debug_html"] = str(options.debug_html)
    if options.quality_report is not None and Path(options.quality_report).is_file():
        result["quality_report"] = str(options.quality_report)
    if diagnostics:
        result["diagnostics"] = [item.to_dict() for item in diagnostics]
    if output_format != "pdf":
        result["format"] = output_format
    return result


def _render_markdown_for_options(options: PdfOptions) -> MarkdownRenderResult:
    options, content = prepare_document_source(options)
    return compose_source(options, content)


def _render_markdown_text_for_options(options: PdfOptions, content: str) -> MarkdownRenderResult:
    if not isinstance(content, str):
        raise EngineError(
            "content must be a string.",
            code="MARDAS-INVALID-PARAMS",
            details={"parameter": "content"},
        )
    return compose_source(document_options(options, content), content)


def _json_safe(value: Any) -> Any:
    encoded = json.dumps(value, ensure_ascii=True, default=str)
    return json.loads(encoded, parse_constant=lambda _value: None)


def _document_summary(result: MarkdownRenderResult) -> dict[str, Any]:
    return {
        "title": result.title,
        "headings": len(result.toc_entries),
        "metadata_keys": sorted(str(key) for key in result.metadata),
        "numbered_objects": len(result.reference_objects),
        "cited_entries": len(result.cited_keys),
        "outline": [
            {"level": level, "title": title, "id": heading_id, "number": number}
            for level, title, heading_id, number in result.toc_entries
        ],
        "metadata": _json_safe(result.metadata),
        "citation_entries": _json_safe(result.citation_entries),
        "cited_keys": list(result.cited_keys),
        "source_map": [dict(item) for item in result.source_map],
    }


def validate_document(options: PdfOptions) -> dict[str, Any]:
    try:
        result = _render_markdown_for_options(options)
    except (MarkdownInputError, OSError, UnicodeError, ValueError) as exc:
        diagnostic = Diagnostic(
            "MARDAS-E203",
            "error",
            str(exc),
            path=options.input_path,
        )
        return {"ok": False, "diagnostics": [diagnostic.to_dict()]}
    diagnostics = tuple(result.diagnostics)
    return {
        "ok": not has_errors(diagnostics),
        "diagnostics": [item.to_dict() for item in diagnostics],
        "document": _document_summary(result),
    }


def validate_document_text(options: PdfOptions, content: str) -> dict[str, Any]:
    """Validate an unsaved editor buffer against its intended source path."""

    try:
        result = _render_markdown_text_for_options(options, content)
    except (MarkdownInputError, OSError, UnicodeError, ValueError) as exc:
        diagnostic = Diagnostic(
            "MARDAS-E203",
            "error",
            str(exc),
            path=options.input_path,
        )
        return {"ok": False, "diagnostics": [diagnostic.to_dict()]}
    diagnostics = tuple(result.diagnostics)
    return {
        "ok": not has_errors(diagnostics),
        "diagnostics": [item.to_dict() for item in diagnostics],
        "document": _document_summary(result),
    }


def preview_document_text(options: PdfOptions, content: str) -> dict[str, Any]:
    """Return a safe in-memory authoring preview for a dirty editor buffer."""

    result = _render_markdown_text_for_options(options, content)
    if has_errors(result.diagnostics):
        raise EngineValidationError("Document validation failed.", result.diagnostics)
    return {
        "title": result.title,
        "body_html": result.body_html,
        "toc_html": result.toc_html,
        "reference_lists_html": result.reference_lists_html,
        "bibliography_html": result.bibliography_html,
        "pygments_css": result.pygments_css,
        "diagnostics": [item.to_dict() for item in result.diagnostics],
        "source_map": [dict(item) for item in result.source_map],
        "document": _document_summary(result),
        "appearance": preview_appearance_payload(result, options),
    }


def preview_page_document_text(options: PdfOptions, content: str) -> dict[str, Any]:
    """Return the published page itself, laid out as the exporter will print it.

    ``preview.document_text`` answers "what does the body look like"; this
    answers "what will the PDF look like", which is a different question and the
    only one the export screen is actually asking. Cover, contents, watermark
    and running footer come back with the page geometry so the caller can draw
    real sheets instead of a scrolling article.
    """

    result = _render_markdown_text_for_options(options, content)
    if has_errors(result.diagnostics):
        raise EngineValidationError("Document validation failed.", result.diagnostics)
    payload = preview_page_payload(result, document_options(options, content))
    payload["diagnostics"] = [item.to_dict() for item in result.diagnostics]
    payload["document"] = _document_summary(result)
    return payload


def preview_publication_text(
    options: PdfOptions, content: str, output_format: str
) -> dict[str, Any]:
    """Return what an HTML or LaTeX export of this text would write, writing nothing."""

    effective, result = _prepare_text_publication(options, content)
    payload = publication_preview(result, effective, output_format)
    payload["diagnostics"] = [item.to_dict() for item in result.diagnostics]
    return payload


def preview_document(options: PdfOptions, *, output_path: Path) -> dict[str, Any]:
    target = Path(output_path).expanduser().resolve(strict=False)
    if _paths_refer_to_same_file(options.input_path, target):
        raise EngineError(
            "Preview HTML and input Markdown paths must reference different files.",
            code="MARDAS-PREVIEW-PATH-COLLISION",
            details={"input_path": str(options.input_path), "output_path": str(target)},
        )
    if target.suffix.casefold() not in {".htm", ".html"}:
        raise EngineError(
            "Preview output must use the .html or .htm extension.",
            code="MARDAS-PREVIEW-OUTPUT-TYPE",
            details={"output_path": str(target)},
        )
    options, content = prepare_document_source(options)
    result = compose_source(options, content)
    if has_errors(result.diagnostics):
        raise EngineValidationError("Document validation failed.", result.diagnostics)
    html_text = build_html(
        result,
        options,
        include_cover=True,
        include_content=True,
        include_watermark=True,
    )
    _atomic_write_text(target, html_text)
    return {
        "output_path": str(target),
        "size_bytes": target.stat().st_size,
        "title": result.title,
        "headings": len(result.toc_entries),
    }


def _load_book(config_path: Path) -> tuple[BookManifest, tuple[Diagnostic, ...]]:
    loaded = load_project_config(start=config_path, explicit_path=config_path)
    diagnostics = list(loaded.diagnostics)
    manifest: BookManifest | None = None
    if not has_errors(diagnostics):
        manifest, manifest_diagnostics = load_book_manifest(loaded.config)
        diagnostics.extend(manifest_diagnostics)
    if manifest is None or has_errors(diagnostics):
        raise EngineValidationError("Book project configuration is invalid.", diagnostics)
    return manifest, tuple(diagnostics)


def validate_book(
    config_path: Path,
    *,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    manifest, diagnostics = _load_book(config_path)
    bundle, render_diagnostics = render_book(manifest, cancelled=cancelled)
    diagnostics = diagnostics + render_diagnostics
    context = book_context(manifest, bundle)
    return {
        "ok": bundle is not None and not has_errors(diagnostics),
        "diagnostics": [item.to_dict() for item in diagnostics],
        "book": context,
    }


def render_book_project(
    config_path: Path,
    *,
    output_path: Path | None = None,
    debug_html: Path | None = None,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
    session: RenderSession | None = None,
) -> dict[str, Any]:
    manifest, diagnostics = _load_book(config_path)
    output, bundle, render_diagnostics = convert_book(
        manifest,
        output_path=output_path,
        debug_html=debug_html,
        progress=progress,
        cancelled=cancelled,
        session=session,
    )
    diagnostics = diagnostics + render_diagnostics
    if output is None or has_errors(diagnostics):
        raise EngineValidationError("Book rendering failed.", diagnostics)
    result: dict[str, Any] = {
        "output_path": str(output),
        "size_bytes": output.stat().st_size,
        "diagnostics": [item.to_dict() for item in diagnostics],
        "book": book_context(manifest, bundle),
    }
    quality_path = manifest.config.values.get("quality_report")
    if quality_path is not None and Path(quality_path).is_file():
        result["quality_report"] = str(quality_path)
        try:
            result["quality"] = json.loads(Path(quality_path).read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError):
            pass
    return result


class EngineService:
    """Long-lived, thread-affine application service for desktop sidecars."""

    def __init__(self) -> None:
        self._session: RenderSession | None = None
        self._pdf_preview = PdfPreview()

    def _render_session(self) -> RenderSession:
        if self._session is None:
            self._session = RenderSession()
        return self._session

    def close(self) -> None:
        self._pdf_preview.close()
        if self._session is not None:
            self._session.close()
            self._session = None

    def health(self) -> dict[str, Any]:
        runtime_payload = runtime_info().to_dict()
        return {
            "status": "ok",
            "engine_version": __version__,
            "engine_api_version": ENGINE_API_VERSION,
            "protocol": PROTOCOL_NAME,
            "protocol_version": PROTOCOL_VERSION,
            "runtime": runtime_payload,
        }

    def capabilities(self) -> dict[str, Any]:
        return {
            "engine_version": __version__,
            "engine_api_version": ENGINE_API_VERSION,
            "protocol": PROTOCOL_NAME,
            "protocol_version": PROTOCOL_VERSION,
            "methods": [
                "system.health",
                "system.capabilities",
                "system.shutdown",
                "system.support_bundle",
                "job.cancel",
                "library.read",
                "library.write",
                "library.delete_source",
                "document.read",
                "document.read_text",
                "document.save",
                "document.save_text",
                "document.list_assets",
                "document.import_asset",
                "document.resolve_markdown_link",
                "project.open",
                "project.refresh",
                "project.read",
                "project.save",
                "project.search",
                "bibliography.index",
                "book.create",
                "book.add_chapter",
                "book.duplicate_chapter",
                "book.reorder_chapters",
                "book.remove_chapter",
                "book.validate",
                "book.preview",
                "book.export",
                "publication.inspect_output",
                "render.document",
                "render.book",
                "preview.document",
                "preview.document_text",
                "preview.document_page",
                "preview.publication",
                *(
                    ("preview.pdf", "preview.pdf_page", "preview.pdf_release")
                    if pdf_preview_available()
                    else ()
                ),
                "validate.document",
                "validate.document_text",
                "validate.book",
                "sheet.measure",
                "sheet.continue_cell",
                "resume.measure",
            ],
            "render_options": sorted(_OPTION_FIELDS),
            "output_formats": ["pdf", "html", "latex"],
            "quality_profiles": ["standard", "strict-publication"],
            "error_policies": ["error", "warn", "ignore"],
            "concurrency": {"render_jobs": 1, "cancellation": True},
        }

    def dispatch(
        self,
        method: str,
        params: Mapping[str, Any],
        *,
        progress: ProgressCallback | None = None,
        cancelled: CancellationCallback | None = None,
    ) -> dict[str, Any]:
        """Route each request to its use-case family; transport controls live in the sidecar."""
        publication = partial(
            dispatch_publication,
            pdf_preview_available=pdf_preview_available,
            preview_document=preview_document,
            preview_document_text=preview_document_text,
            preview_page_document_text=preview_page_document_text,
            preview_publication_text=preview_publication_text,
            render_book_project=render_book_project,
            render_document=render_document,
            validate_book=validate_book,
            validate_document=validate_document,
            validate_document_text=validate_document_text,
            render_session=self._render_session,
            preview=self._pdf_preview,
        )
        projects = partial(dispatch_projects, _load_workspace_request=_load_workspace_request)
        handlers: dict[str, Callable[..., dict[str, Any]]] = {
            "library": partial(dispatch_library, _load_workspace_request=_load_workspace_request),
            "system": partial(dispatch_system, ENGINE_API_VERSION=ENGINE_API_VERSION),
            "document": partial(dispatch_documents, resolve_markdown_link=resolve_markdown_link),
            "project": projects,
            "bibliography": projects,
            "book": partial(
                dispatch_books,
                _load_workspace_request=_load_workspace_request,
                export_workspace_book_pdf=export_workspace_book_pdf,
                render_session=self._render_session,
            ),
            "publication": publication,
            "render": publication,
            "preview": publication,
            "sheet": publication,
            "resume": publication,
            "validate": publication,
        }
        handler = handlers.get(method.partition(".")[0])
        if handler is None:
            raise _unsupported_method(method)
        return handler(method, params, progress=progress, cancelled=cancelled)
