"""Publication request handling."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Callable, Mapping

from ..diagnostics import Diagnostic
from ..engine_errors import EngineError, EngineValidationError
from ..markdown import MarkdownInputError
from ..pdf_preview import PAGE_IMAGE_MAX_WIDTH, PAGE_IMAGE_MIN_WIDTH, PdfPreview
from ..publishing.publication import publication_format
from ..publishing.resume_measure import resume_layout_request
from ..publishing.sheet_measure import sheet_layout_request
from ..quality import RenderQualityError
from ..render_contracts import CancellationCallback, ProgressCallback
from ..render_requests import path_value as _path_value
from ..render_requests import pdf_options_from_request
from ..renderer import OutputPathError, RenderSession
from ..request_validation import mapping as _mapping
from ..request_validation import optional_bool as _optional_bool
from ..request_validation import optional_int as _optional_int
from ..request_validation import optional_string as _optional_string
from ..request_validation import required_content as _required_content
from ..request_validation import required_string as _required_string
from ..request_validation import validate_params as _validate_params
from .shared import _unsupported_method


def dispatch_publication(
    method: str,
    params: Mapping[str, Any],
    *,
    pdf_preview_available: Callable[[], bool],
    preview_document: Callable[..., dict[str, Any]],
    preview_document_text: Callable[..., dict[str, Any]],
    preview_page_document_text: Callable[..., dict[str, Any]],
    preview_publication_text: Callable[..., dict[str, Any]],
    render_book_project: Callable[..., dict[str, Any]],
    render_document: Callable[..., dict[str, Any]],
    validate_book: Callable[..., dict[str, Any]],
    validate_document: Callable[..., dict[str, Any]],
    validate_document_text: Callable[..., dict[str, Any]],
    render_session: Callable[[], RenderSession],
    preview: PdfPreview,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method == "preview.pdf_release":
        _validate_params(params, {"pdf_id"})
        return {"released": preview.release(_required_string(params, "pdf_id"))}
    if method in {"preview.pdf", "preview.pdf_page"}:
        if not pdf_preview_available():
            raise _unsupported_method(method)
        if method == "preview.pdf_page":
            _validate_params(params, {"pdf_id", "page_number", "width_px"})
            return preview.page_image(
                _required_string(params, "pdf_id"),
                _optional_int(params, "page_number", default=0, minimum=1, maximum=2**31 - 1),
                None
                if params.get("width_px") is None
                else _optional_int(
                    params,
                    "width_px",
                    default=0,
                    minimum=PAGE_IMAGE_MIN_WIDTH,
                    maximum=PAGE_IMAGE_MAX_WIDTH,
                ),
            )
        _validate_params(params, {"input_path", "config_path", "discover_config", "options"})
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
        )
        try:
            return preview.render(options, session=render_session())
        except (MarkdownInputError, OutputPathError, RenderQualityError, OSError) as exc:
            raise EngineError(str(exc), code="MARDAS-PDF-PREVIEW-FAILED") from exc
    if method == "resume.measure":
        _validate_params(
            params, {"input_path", "content", "config_path", "discover_config", "options"}
        )
        content = _required_content(params)
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
            source_content=content,
        )
        return resume_layout_request(options, content, session=render_session())
    if method in {"sheet.measure", "sheet.continue_cell"}:
        allowed = {"input_path", "content", "config_path", "discover_config", "options"}
        if method == "sheet.continue_cell":
            allowed |= {"page_id", "cell_id"}
        _validate_params(params, allowed)
        content = _required_content(params)
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
            source_content=content,
        )
        return sheet_layout_request(
            method,
            options,
            content,
            page_id=_optional_string(params, "page_id"),
            cell_id=_optional_string(params, "cell_id"),
            session=render_session(),
            cancelled=cancelled,
        )
    if method == "publication.inspect_output":
        _validate_params(params, {"output_path"})
        candidate = Path(_required_string(params, "output_path")).expanduser()
        try:
            publication_format(candidate)
        except OutputPathError as exc:
            raise EngineError(str(exc), code="MARDAS-INVALID-PARAMS") from exc
        return {"exists": os.path.lexists(candidate)}
    if method == "render.document":
        _validate_params(
            params,
            {
                "input_path",
                "output_path",
                "config_path",
                "discover_config",
                "options",
                "create_only",
                "replace_existing",
            },
        )
        output_path = _optional_string(params, "output_path")
        create_only = _optional_bool(params, "create_only", default=False)
        replace_existing = _optional_bool(params, "replace_existing", default=False)
        if replace_existing and (create_only or not output_path):
            raise EngineError(
                "Replacing a publication requires an explicit output path and no create-only flag.",
                code="MARDAS-INVALID-PARAMS",
            )
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            output_path=output_path,
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            progress=progress,
            cancelled=cancelled,
            replace_existing=replace_existing,
        )
        options.output_create_only = create_only
        return render_document(options, session=render_session())
    if method == "validate.document":
        _validate_params(
            params,
            {"input_path", "output_path", "config_path", "discover_config", "options"},
        )
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            output_path=_optional_string(params, "output_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
        )
        return validate_document(options)
    if method in {
        "validate.document_text",
        "preview.document_text",
        "preview.document_page",
    }:
        _validate_params(
            params,
            {"input_path", "content", "config_path", "discover_config", "options"},
        )
        content = _required_content(params)
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
            source_content=content,
        )
        if method == "validate.document_text":
            return validate_document_text(options, content)
        if method == "preview.document_page":
            return preview_page_document_text(options, content)
        return preview_document_text(options, content)
    if method == "preview.publication":
        _validate_params(
            params,
            {"input_path", "content", "config_path", "discover_config", "options", "format"},
        )
        output_format = _required_string(params, "format")
        if output_format not in {"html", "latex"}:
            raise EngineError(
                "format must be html or latex.",
                code="MARDAS-INVALID-PARAMS",
                details={"parameter": "format"},
            )
        content = _required_content(params)
        options = pdf_options_from_request(
            input_path=_required_string(params, "input_path"),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
            source_content=content,
        )
        try:
            return preview_publication_text(options, content, output_format)
        except MarkdownInputError as exc:
            raise EngineValidationError(
                "Document validation failed.",
                (Diagnostic("MARDAS-E203", "error", str(exc), path=options.input_path),),
            ) from exc
    if method == "preview.document":
        _validate_params(
            params,
            {"input_path", "output_path", "config_path", "discover_config", "options"},
        )
        source = _required_string(params, "input_path")
        preview_path = _required_string(params, "output_path")
        options = pdf_options_from_request(
            input_path=source,
            output_path=str(Path(preview_path).with_suffix(".pdf")),
            config_path=_optional_string(params, "config_path"),
            discover_config=_optional_bool(params, "discover_config", default=True),
            options=_mapping(params.get("options", {}), "options"),
            cancelled=cancelled,
        )
        target = Path(preview_path).expanduser().resolve(strict=False)
        return preview_document(options, output_path=target)
    if method in {"render.book", "validate.book"}:
        allowed = (
            {"config_path"}
            if method == "validate.book"
            else {"config_path", "output_path", "debug_html"}
        )
        _validate_params(params, allowed)
        config_path = Path(_required_string(params, "config_path")).expanduser().resolve()
        if method == "validate.book":
            return validate_book(config_path, cancelled=cancelled)
        output_value = _optional_string(params, "output_path")
        debug_value = _optional_string(params, "debug_html")
        base_dir = config_path.parent
        return render_book_project(
            config_path,
            output_path=(
                _path_value(output_value, base_dir=base_dir, resolve_leaf=False)
                if output_value
                else None
            ),
            debug_html=(_path_value(debug_value, base_dir=base_dir) if debug_value else None),
            progress=progress,
            cancelled=cancelled,
            session=render_session(),
        )
    raise _unsupported_method(method)
