"""System request handling."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Mapping

from ..engine_errors import EngineError
from ..render_contracts import CancellationCallback, ProgressCallback
from ..request_validation import required_string as _required_string
from ..request_validation import validate_params as _validate_params
from ..support import SupportBundleError, create_support_bundle
from .shared import _unsupported_method


def dispatch_system(
    method: str,
    params: Mapping[str, Any],
    *,
    ENGINE_API_VERSION: str,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
) -> dict[str, Any]:
    if method == "system.support_bundle":
        _validate_params(params, {"output_path"})
        try:
            return create_support_bundle(
                Path(_required_string(params, "output_path")),
                engine_api_version=ENGINE_API_VERSION,
            )
        except SupportBundleError as exc:
            raise EngineError(
                str(exc),
                code="MARDAS-SUPPORT-BUNDLE-ERROR",
            ) from exc
    raise _unsupported_method(method)
