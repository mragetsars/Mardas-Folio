"""Documents request handling."""

from __future__ import annotations

from typing import Any, Callable, Mapping

from ..document_assets import import_document_asset, list_document_assets
from ..document_store import read_document, read_text_document, save_document, save_text_document
from ..render_contracts import CancellationCallback, ProgressCallback
from ..request_validation import optional_bool as _optional_bool
from ..request_validation import optional_string as _optional_string
from ..request_validation import required_content as _required_content
from ..request_validation import required_string as _required_string
from ..request_validation import validate_params as _validate_params
from .shared import _unsupported_method


def dispatch_documents(
    method: str,
    params: Mapping[str, Any],
    *,
    resolve_markdown_link: Callable[..., dict[str, Any]],
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method in {"document.read", "document.read_text"}:
        _validate_params(params, {"path"})
        read = read_document if method == "document.read" else read_text_document
        return read(_required_string(params, "path"))
    if method in {"document.save", "document.save_text"}:
        _validate_params(params, {"path", "content", "expected_revision", "force"})
        force = _optional_bool(params, "force", default=False)
        expected_revision = _optional_string(params, "expected_revision")
        save = save_document if method == "document.save" else save_text_document
        return save(
            _required_string(params, "path"),
            _required_content(params),
            expected_revision=expected_revision,
            force=force,
        )
    if method == "document.list_assets":
        _validate_params(params, {"path"})
        return list_document_assets(_required_string(params, "path"), cancelled=cancelled)
    if method == "document.import_asset":
        _validate_params(params, {"document_path", "source_path"})
        return import_document_asset(
            _required_string(params, "document_path"),
            _required_string(params, "source_path"),
        )
    if method == "document.resolve_markdown_link":
        _validate_params(params, {"document_path", "href", "project_path"})
        return resolve_markdown_link(
            _required_string(params, "document_path"),
            _required_string(params, "href"),
            project_path=_optional_string(params, "project_path"),
        )
    raise _unsupported_method(method)
