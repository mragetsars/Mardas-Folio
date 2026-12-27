"""Error mapping and workspace acquisition shared by use cases."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

from ..engine_errors import EngineError
from ..render_contracts import CancellationCallback
from ..workspace import ProjectWorkspace, WorkspaceError, load_workspace


def _unsupported_method(method: str) -> EngineError:
    return EngineError(
        f"Unsupported application method: {method}",
        code="MARDAS-METHOD-NOT-FOUND",
        details={"method": method},
    )


def _workspace_error(exc: WorkspaceError) -> EngineError:
    return EngineError(
        str(exc),
        code=f"MARDAS-{exc.code.replace('_', '-').upper()}",
        details={
            "status": exc.status,
            "diagnostics": [item.to_dict() for item in exc.diagnostics],
        },
    )


def _workspace_call(callback: Callable[[], dict[str, Any]]) -> dict[str, Any]:
    try:
        return callback()
    except WorkspaceError as exc:
        raise _workspace_error(exc) from exc


def _load_workspace_request(
    path: str,
    *,
    cancelled: CancellationCallback | None = None,
    validate_content: bool = False,
) -> ProjectWorkspace:
    try:
        return load_workspace(Path(path), cancelled=cancelled, validate_content=validate_content)
    except WorkspaceError as exc:
        raise _workspace_error(exc) from exc
