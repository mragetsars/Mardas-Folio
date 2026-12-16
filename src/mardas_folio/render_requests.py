"""Resolve project defaults and validate per-request publication options."""

from __future__ import annotations

import os
from dataclasses import fields
from pathlib import Path
from typing import Any, Callable, Mapping

from .config import (
    RENDER_OPTION_SPECS,
    ConfigValueError,
    LoadedProjectConfig,
    load_project_config,
)
from .diagnostics import has_errors
from .document_store import read_text_document
from .engine_errors import EngineError, EngineValidationError
from .page_geometry import page_geometry
from .render_contracts import BODY_TYPOGRAPHY_FIELDS, PdfOptions
from .source_kind import source_kind

ProgressCallback = Callable[[str, float], None]
CancellationCallback = Callable[[], bool]

OPTION_FIELDS = {
    item.name
    for item in fields(PdfOptions)
    if item.name
    not in {
        "input_path",
        "output_path",
        "quality_log",
        "progress",
        "cancelled",
        "protected_inputs",
        "project_typography",
        "explicit_options",
        "output_create_only",
        "output_pdf_only",
    }
}
_PATH_OPTIONS = {
    "debug_html",
    "font_dir",
    "cover_logo",
    "brand_logo",
    "watermark_image",
    "quality_report",
}
_TUPLE_PATH_OPTIONS = {"bibliography_sources"}
_TUPLE_STRING_OPTIONS = {"required_fonts"}
_DESTINATION_ALIASES = {
    "no_cover": ("cover", lambda value: not bool(value)),
    "no_cover_logo": ("cover_logo_enabled", lambda value: not bool(value)),
    "watermark": ("watermark_text", lambda value: value),
}


PUBLICATION_DESTINATIONS = OPTION_FIELDS | _DESTINATION_ALIASES.keys()


def publication_options_from_destinations(values: Mapping[str, Any]) -> dict[str, Any]:
    """Translate parser and TOML destination names to publication option names."""
    options: dict[str, Any] = {}
    for key in values.keys() & PUBLICATION_DESTINATIONS:
        if key in _DESTINATION_ALIASES:
            target, transform = _DESTINATION_ALIASES[key]
            options[target] = transform(values[key])
        else:
            options[key] = values[key]
    return options


_OPTION_SPEC_FIELDS = frozenset(RENDER_OPTION_SPECS)
if _OPTION_SPEC_FIELDS != OPTION_FIELDS:
    missing = sorted(OPTION_FIELDS - _OPTION_SPEC_FIELDS)
    extra = sorted(_OPTION_SPEC_FIELDS - OPTION_FIELDS)
    raise RuntimeError(
        "Render option validation schema is out of sync with PdfOptions "
        f"(missing={missing}, extra={extra})."
    )


def path_value(value: Any, *, base_dir: Path, resolve_leaf: bool = True) -> Path | None:
    if value is None or value == "":
        return None
    if not isinstance(value, (str, os.PathLike)):
        raise EngineError(
            "Path option must be a string.",
            code="MARDAS-INVALID-PARAMS",
            details={"value_type": type(value).__name__},
        )
    candidate = Path(value).expanduser()
    if not candidate.is_absolute():
        candidate = base_dir / candidate
    if resolve_leaf:
        return candidate.resolve(strict=False)
    return candidate.parent.resolve(strict=False) / candidate.name


def _validate_option_values(values: Mapping[str, Any]) -> dict[str, Any]:
    """Validate untrusted per-request overrides before path normalization."""

    unknown = sorted(set(values) - OPTION_FIELDS)
    if unknown:
        raise EngineError(
            "Unsupported render options were supplied.",
            code="MARDAS-INVALID-PARAMS",
            details={"unknown_options": unknown},
        )

    validated: dict[str, Any] = {}
    for option, value in values.items():
        spec = RENDER_OPTION_SPECS[option]
        if value is None:
            if spec.nullable:
                validated[option] = None
                continue
            raise EngineError(
                f"Render option '{option}' cannot be null.",
                code="MARDAS-INVALID-PARAMS",
                details={"option": option, "reason": "value cannot be null"},
            )
        try:
            validated[option] = spec.validator(value)
        except ConfigValueError as exc:
            raise EngineError(
                f"Invalid render option '{option}': {exc}.",
                code="MARDAS-INVALID-PARAMS",
                details={"option": option, "reason": str(exc)},
            ) from exc
    return validated


def _normalize_option_values(values: Mapping[str, Any], *, base_dir: Path) -> dict[str, Any]:
    unknown = sorted(set(values) - OPTION_FIELDS)
    if unknown:
        raise EngineError(
            "Unsupported render options were supplied.",
            code="MARDAS-INVALID-PARAMS",
            details={"unknown_options": unknown},
        )
    normalized: dict[str, Any] = {}
    for key, value in values.items():
        if key in _PATH_OPTIONS:
            normalized[key] = path_value(value, base_dir=base_dir)
        elif key == "chromium_path":
            path = path_value(value, base_dir=base_dir)
            normalized[key] = str(path) if path is not None else None
        elif key in _TUPLE_PATH_OPTIONS:
            if value is None:
                normalized[key] = ()
            elif isinstance(value, (list, tuple)):
                normalized[key] = tuple(
                    item
                    for item in (path_value(entry, base_dir=base_dir) for entry in value)
                    if item is not None
                )
            else:
                raise EngineError(
                    f"{key} must be an array of paths.",
                    code="MARDAS-INVALID-PARAMS",
                )
        elif key in _TUPLE_STRING_OPTIONS:
            if value is None:
                normalized[key] = ()
            elif isinstance(value, (list, tuple)):
                normalized[key] = tuple(value)
            else:
                raise EngineError(
                    f"{key} must be an array of strings.",
                    code="MARDAS-INVALID-PARAMS",
                    details={"option": key},
                )
        else:
            normalized[key] = value
    return normalized


def _load_document_config(
    input_path: Path,
    *,
    config_path: Path | None,
    discover_config: bool,
) -> LoadedProjectConfig:
    loaded = load_project_config(
        start=input_path,
        explicit_path=config_path,
        disabled=not discover_config and config_path is None,
    )
    if has_errors(loaded.diagnostics):
        raise EngineValidationError("Project configuration is invalid.", loaded.diagnostics)
    return loaded.config


def _generic_sheet_uses_its_own_geometry(source: Path, source_content: str | None) -> bool:
    # Inspect saved JSON only when ordinary document geometry would reject the request.
    name = source.name.casefold()
    if source.suffix.casefold() != ".json" or name.endswith(".resume.json"):
        return False
    if source_content is None:
        try:
            source_content = read_text_document(source)["content"]
        except EngineError:
            return False
    return source_kind(source, source_content) == "sheet"


def resolve_publication_options(
    config: LoadedProjectConfig,
    *,
    source: Path,
    target: Path,
    requested: Mapping[str, Any],
    defaults: Mapping[str, Any] | None = None,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
    replace_existing: bool = False,
) -> PdfOptions:
    """Merge typed publication choices with project values and preserve their origins."""
    base_dir = config.root if config.discovered else source.parent
    project_values = _normalize_option_values(
        publication_options_from_destinations(config.values), base_dir=base_dir
    )
    project_typography = frozenset(
        key for key in BODY_TYPOGRAPHY_FIELDS if key in project_values and key not in requested
    )
    if requested.get("palette"):
        project_values.pop("accent_color", None)
    merged = {**project_values, **requested}
    if "brand_logo" in merged:
        merged.setdefault("cover_logo", merged["brand_logo"])
    return PdfOptions(
        input_path=source,
        output_path=target,
        progress=progress,
        cancelled=cancelled,
        output_pdf_only=replace_existing,
        explicit_options=frozenset(merged),
        project_typography=project_typography,
        protected_inputs=(("project configuration", config.path),)
        if config.path is not None
        else (),
        **{**(defaults or {}), **merged},
    )


def pdf_options_from_project(
    config: LoadedProjectConfig,
    *,
    source: Path,
    target: Path,
    options: Mapping[str, Any] | None = None,
    defaults: Mapping[str, Any] | None = None,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
    replace_existing: bool = False,
) -> PdfOptions:
    """Validate request overrides and resolve publication options for a loaded project."""
    base_dir = config.root if config.discovered else source.parent
    requested = _normalize_option_values(_validate_option_values(options or {}), base_dir=base_dir)
    return resolve_publication_options(
        config,
        source=source,
        target=target,
        requested=requested,
        defaults=defaults,
        progress=progress,
        cancelled=cancelled,
        replace_existing=replace_existing,
    )


def pdf_options_from_request(
    *,
    input_path: str | os.PathLike[str],
    output_path: str | os.PathLike[str] | None = None,
    config_path: str | os.PathLike[str] | None = None,
    discover_config: bool = True,
    options: Mapping[str, Any] | None = None,
    progress: ProgressCallback | None = None,
    cancelled: CancellationCallback | None = None,
    replace_existing: bool = False,
    source_content: str | None = None,
) -> PdfOptions:
    """Create ``PdfOptions`` from a stable desktop/sidecar request contract."""

    source = Path(input_path).expanduser().resolve(strict=False)
    explicit_config = (
        Path(config_path).expanduser().resolve(strict=False) if config_path is not None else None
    )
    config = _load_document_config(
        source,
        config_path=explicit_config,
        discover_config=bool(discover_config),
    )
    base_dir = config.root if config.discovered else source.parent
    target = (
        path_value(output_path, base_dir=base_dir, resolve_leaf=False)
        if output_path
        else source.with_suffix(".pdf")
    )
    assert target is not None

    resolved = pdf_options_from_project(
        config,
        source=source,
        target=target,
        options=options,
        progress=progress,
        cancelled=cancelled,
        replace_existing=replace_existing,
    )
    if source_kind(source) != "sheet":
        geometry = page_geometry(resolved)
        has_no_printable_area = (
            geometry["width_mm"] <= 2 * geometry["margin_x_mm"]
            or geometry["height_mm"] <= geometry["margin_top_mm"] + geometry["margin_bottom_mm"]
        )
        if has_no_printable_area and not _generic_sheet_uses_its_own_geometry(
            source, source_content
        ):
            raise EngineError(
                "The selected margins leave no space on the page.",
                code="MARDAS-INVALID-PARAMS",
                details={"option": "page_size"},
            )
    return resolved
