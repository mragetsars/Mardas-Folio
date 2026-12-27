"""Library request handling."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable, Mapping

from ..library import delete_source, read_index, write_index
from ..render_contracts import CancellationCallback, ProgressCallback
from ..request_validation import validate_params as _validate_params
from ..workspace import ProjectWorkspace
from .shared import _unsupported_method


def dispatch_library(
    method: str,
    params: Mapping[str, Any],
    *,
    _load_workspace_request: Callable[..., ProjectWorkspace],
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method == "library.read":
        _validate_params(params, set())
        return read_index()
    if method == "library.write":
        _validate_params(params, {"expected_revision", "items"})
        return write_index(params.get("expected_revision"), params.get("items"))
    if method == "library.delete_source":
        _validate_params(params, {"id", "path"})

        def is_book_root(path: Path) -> bool:
            workspace = _load_workspace_request(str(path))
            return bool(
                workspace.root == path
                and workspace.config.path
                and workspace.config.path.parent == path
                and workspace.manifest
            )

        return delete_source(params.get("id"), params.get("path"), is_book_root=is_book_root)
    raise _unsupported_method(method)
