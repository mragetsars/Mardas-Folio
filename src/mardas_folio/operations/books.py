"""Books request handling."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable, Mapping

from ..engine_errors import EngineError
from ..render_contracts import CancellationCallback, ProgressCallback
from ..renderer import (
    OutputExistsError,
    OutputPathError,
    OutputSidecarUnsupportedError,
    RenderSession,
)
from ..request_validation import optional_bool as _optional_bool
from ..request_validation import optional_int as _optional_int
from ..request_validation import optional_string as _optional_string
from ..request_validation import required_content as _required_content
from ..request_validation import required_string as _required_string
from ..request_validation import string_list as _string_list
from ..request_validation import validate_params as _validate_params
from ..workspace import (
    ProjectWorkspace,
    WorkspaceError,
    add_workspace_book_chapter,
    create_book_workspace,
    duplicate_workspace_book_chapter,
    remove_workspace_book_chapter,
    render_workspace_book_html,
    reorder_workspace_book_chapters,
    validate_workspace_book_payload,
    workspace_payload,
)
from .shared import _unsupported_method, _workspace_error


def dispatch_books(
    method: str,
    params: Mapping[str, Any],
    *,
    _load_workspace_request: Callable[..., ProjectWorkspace],
    export_workspace_book_pdf: Callable[..., tuple[Path, str, ProjectWorkspace]],
    render_session: Callable[[], RenderSession],
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method == "book.create":
        _validate_params(
            params,
            {"parent_path", "folder_name", "title", "language", "direction"},
        )
        try:
            workspace = create_book_workspace(
                Path(_required_string(params, "parent_path")),
                folder_name=_required_string(params, "folder_name"),
                title=_required_string(params, "title"),
                language=_optional_string(params, "language") or "fa-IR",
                direction=_optional_string(params, "direction") or "auto",
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload = workspace_payload(workspace)
        payload["path"] = str(workspace.root)
        return payload
    if method == "book.add_chapter":
        _validate_params(
            params,
            {
                "project_path",
                "title",
                "expected_config_sha256",
                "position",
                "content",
            },
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        position_value = params.get("position")
        position = (
            _optional_int(
                params,
                "position",
                default=0,
                minimum=0,
                maximum=500,
            )
            if position_value is not None
            else None
        )
        try:
            refreshed, chapter = add_workspace_book_chapter(
                workspace,
                title=_required_string(params, "title"),
                expected_config_sha256=_required_string(params, "expected_config_sha256"),
                position=position,
                content=(_required_content(params) if params.get("content") is not None else None),
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload = workspace_payload(refreshed)
        payload["path"] = str(refreshed.root)
        payload["created_chapter"] = chapter
        return payload
    if method == "book.duplicate_chapter":
        _validate_params(
            params,
            {
                "project_path",
                "relative_path",
                "title",
                "expected_config_sha256",
            },
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            refreshed, chapter = duplicate_workspace_book_chapter(
                workspace,
                relative_path=_required_string(params, "relative_path"),
                title=_optional_string(params, "title"),
                expected_config_sha256=_required_string(params, "expected_config_sha256"),
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload = workspace_payload(refreshed)
        payload["path"] = str(refreshed.root)
        payload["created_chapter"] = chapter
        return payload
    if method == "book.reorder_chapters":
        _validate_params(
            params,
            {"project_path", "ordered_paths", "expected_config_sha256"},
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            refreshed = reorder_workspace_book_chapters(
                workspace,
                ordered_paths=_string_list(params.get("ordered_paths", ()), "ordered_paths"),
                expected_config_sha256=_required_string(params, "expected_config_sha256"),
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload = workspace_payload(refreshed)
        payload["path"] = str(refreshed.root)
        return payload
    if method == "book.remove_chapter":
        _validate_params(
            params,
            {
                "project_path",
                "relative_path",
                "expected_config_sha256",
            },
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            refreshed = remove_workspace_book_chapter(
                workspace,
                relative_path=_required_string(params, "relative_path"),
                expected_config_sha256=_required_string(params, "expected_config_sha256"),
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload = workspace_payload(refreshed)
        payload["path"] = str(refreshed.root)
        return payload
    if method == "book.validate":
        _validate_params(params, {"project_path"})
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            payload, refreshed = validate_workspace_book_payload(
                workspace,
                progress=progress,
                cancelled=cancelled,
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        payload["project"] = workspace_payload(refreshed)
        payload["project"]["path"] = str(refreshed.root)
        return payload
    if method == "book.preview":
        _validate_params(params, {"project_path"})
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            html, refreshed = render_workspace_book_html(
                workspace,
                progress=progress,
                cancelled=cancelled,
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        project = workspace_payload(refreshed)
        project["path"] = str(refreshed.root)
        return {"html": html, "project": project}
    if method == "book.export":
        _validate_params(params, {"project_path", "output_path", "create_only", "replace_existing"})
        output_path = Path(_required_string(params, "output_path")).expanduser()
        create_only = _optional_bool(params, "create_only", default=False)
        replace_existing = _optional_bool(params, "replace_existing", default=False)
        if create_only and replace_existing:
            raise EngineError(
                "Replacing a publication cannot use the create-only flag.",
                code="MARDAS-INVALID-PARAMS",
            )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        try:
            built, suggested_name, refreshed = export_workspace_book_pdf(
                workspace,
                output_path,
                session=render_session(),
                progress=progress,
                cancelled=cancelled,
                create_only=create_only,
                replace_existing=replace_existing,
            )
        except WorkspaceError as exc:
            raise _workspace_error(exc) from exc
        except OutputExistsError as exc:
            raise EngineError(str(exc), code="MARDAS-OUTPUT-EXISTS") from exc
        except OutputSidecarUnsupportedError as exc:
            raise EngineError(str(exc), code="MARDAS-OUTPUT-SIDECAR-UNSUPPORTED") from exc
        except OutputPathError as exc:
            raise EngineError(str(exc), code="MARDAS-OUTPUT-PATH-COLLISION") from exc
        except OSError as exc:
            raise EngineError(str(exc), code="MARDAS-OUTPUT-WRITE") from exc
        project = workspace_payload(refreshed)
        project["path"] = str(refreshed.root)
        return {
            "output_path": str(built),
            "size_bytes": built.stat().st_size,
            "suggested_name": suggested_name,
            "project": project,
        }
    raise _unsupported_method(method)
