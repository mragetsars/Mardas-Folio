"""Projects request handling."""

from __future__ import annotations

import os
from typing import Any, Callable, Mapping

from ..render_contracts import CancellationCallback, ProgressCallback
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
    read_workspace_file,
    search_workspace,
    workspace_bibliography,
    workspace_payload,
    write_workspace_file,
)
from .shared import _unsupported_method, _workspace_call, _workspace_error


def dispatch_projects(
    method: str,
    params: Mapping[str, Any],
    *,
    _load_workspace_request: Callable[..., ProjectWorkspace],
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method in {"project.open", "project.refresh"}:
        _validate_params(params, {"path"})
        workspace = _load_workspace_request(
            _required_string(params, "path"),
            cancelled=cancelled,
            validate_content=True,
        )
        payload = workspace_payload(workspace)
        payload["path"] = str(workspace.root)
        return payload
    if method == "project.read":
        _validate_params(params, {"project_path", "relative_path"})
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        relative_path = _required_string(params, "relative_path")
        payload = _workspace_call(lambda: read_workspace_file(workspace, relative_path))
        absolute_path = (workspace.root / str(payload["path"])).resolve(strict=False)
        payload["absolute_path"] = str(absolute_path)
        payload["revision"] = f"{payload['mtime_ns']}:{payload['size']}:{payload['sha256']}"
        payload["read_only"] = not os.access(absolute_path, os.W_OK)
        return payload
    if method == "project.save":
        _validate_params(
            params,
            {"project_path", "relative_path", "content", "expected_sha256"},
        )
        content = _required_content(params)
        # Reject malformed request text before a cancellable project scan.
        # Shutdown may cancel discovery, but must not hide invalid content.
        try:
            content.encode("utf-8")
        except UnicodeEncodeError as exc:
            raise _workspace_error(
                WorkspaceError(
                    "Project file content must be valid UTF-8 text.",
                    code="invalid_project_content",
                )
            ) from exc
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        relative_path = _required_string(params, "relative_path")
        payload = _workspace_call(
            lambda: write_workspace_file(
                workspace,
                relative_path,
                content,
                expected_sha256=_required_string(params, "expected_sha256"),
            )
        )
        absolute_path = (workspace.root / str(payload["path"])).resolve(strict=False)
        payload["absolute_path"] = str(absolute_path)
        payload["revision"] = f"{payload['mtime_ns']}:{payload['size']}:{payload['sha256']}"
        payload["read_only"] = not os.access(absolute_path, os.W_OK)
        return payload
    if method == "project.search":
        _validate_params(
            params,
            {
                "project_path",
                "query",
                "regex",
                "case_sensitive",
                "max_results",
            },
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        return _workspace_call(
            lambda: search_workspace(
                workspace,
                _required_string(params, "query"),
                regex=_optional_bool(params, "regex", default=False),
                case_sensitive=_optional_bool(params, "case_sensitive", default=False),
                max_results=_optional_int(
                    params, "max_results", default=200, minimum=1, maximum=500
                ),
                cancelled=cancelled,
            )
        )
    if method == "bibliography.index":
        _validate_params(
            params,
            {"project_path", "query", "cited_keys", "max_results"},
        )
        workspace = _load_workspace_request(
            _required_string(params, "project_path"),
            cancelled=cancelled,
        )
        cited_keys = _string_list(params.get("cited_keys", ()), "cited_keys")
        return _workspace_call(
            lambda: workspace_bibliography(
                workspace,
                query=_optional_string(params, "query") or "",
                cited_keys=cited_keys,
                max_results=_optional_int(
                    params,
                    "max_results",
                    default=500,
                    minimum=1,
                    maximum=10_000,
                ),
            )
        )
    raise _unsupported_method(method)
