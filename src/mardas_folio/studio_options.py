"""Form validation for the browser Studio, before publication resolution."""

from __future__ import annotations

from typing import Any

from .appearance import validate_mode_name, validate_palette_name, validate_style_name
from .page_geometry import validate_page_size
from .quality import validate_error_policy, validate_quality_profile
from .render_contracts import validate_branding_mode


class StudioRequestError(ValueError):
    """Client-facing Studio request error with a stable JSON error code."""

    def __init__(self, message: str, *, status: int = 400, code: str = "bad_request") -> None:
        super().__init__(message)
        self.status = status
        self.code = code


def _json_bool(value: Any, *, default: bool, code: str, label: str) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes", "on"}:
            return True
        if normalized in {"false", "0", "no", "off", ""}:
            return False
    if isinstance(value, int) and value in {0, 1}:
        return bool(value)
    raise StudioRequestError(f"{label} must be true or false.", code=code)


def _json_int_range(
    value: Any,
    *,
    default: int,
    minimum: int,
    maximum: int,
    code: str,
    label: str,
) -> int:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        raise StudioRequestError(
            f"{label} must be an integer from {minimum} to {maximum}.", code=code
        )
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise StudioRequestError(
            f"{label} must be an integer from {minimum} to {maximum}.", code=code
        ) from exc
    if not minimum <= number <= maximum:
        raise StudioRequestError(f"{label} must be between {minimum} and {maximum}.", code=code)
    return number


def _json_float_range(
    value: Any,
    *,
    default: float,
    minimum: float,
    maximum: float,
    code: str,
    label: str,
) -> float:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        raise StudioRequestError(
            f"{label} must be a number from {minimum:g} to {maximum:g}.", code=code
        )
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise StudioRequestError(
            f"{label} must be a number from {minimum:g} to {maximum:g}.", code=code
        ) from exc
    if not minimum <= number <= maximum:
        raise StudioRequestError(f"{label} must be between {minimum:g} and {maximum:g}.", code=code)
    return number


def _validated_render_options(options: dict[str, Any]) -> dict[str, Any]:
    """Normalize Studio render options and turn bad input into 400 errors."""
    try:
        page_size = validate_page_size(str(options.get("pageSize") or "A4"))
    except ValueError as exc:
        raise StudioRequestError(f"pageSize {exc}", code="invalid_page_size") from exc

    direction = str(options.get("direction") or "").strip().lower()
    if direction not in {"", "auto", "rtl", "ltr"}:
        raise StudioRequestError("direction must be auto, rtl, or ltr.", code="invalid_direction")

    try:
        style = validate_style_name(options.get("style") or "modern")
    except ValueError as exc:
        raise StudioRequestError(str(exc), code="invalid_style") from exc
    try:
        palette = validate_palette_name(options.get("palette"))
    except ValueError as exc:
        raise StudioRequestError(str(exc), code="invalid_palette") from exc
    try:
        mode = validate_mode_name(options.get("mode") or "light")
    except ValueError as exc:
        raise StudioRequestError(str(exc), code="invalid_mode") from exc
    try:
        branding = validate_branding_mode(options.get("branding") or "off")
    except ValueError as exc:
        raise StudioRequestError(str(exc), code="invalid_branding") from exc

    try:
        quality_profile = validate_quality_profile(options.get("qualityProfile"))
    except ValueError as exc:
        raise StudioRequestError(f"qualityProfile {exc}", code="invalid_quality_profile") from exc

    quality_policies: dict[str, str | None] = {}
    for key, option_name, code in (
        ("math_error_policy", "mathErrorPolicy", "invalid_math_error_policy"),
        ("font_error_policy", "fontErrorPolicy", "invalid_font_error_policy"),
        (
            "navigation_error_policy",
            "navigationErrorPolicy",
            "invalid_navigation_error_policy",
        ),
    ):
        raw = options.get(option_name)
        if raw is None or not str(raw).strip():
            quality_policies[key] = None
            continue
        try:
            quality_policies[key] = validate_error_policy(str(raw))
        except ValueError as exc:
            raise StudioRequestError(f"{option_name} {exc}", code=code) from exc

    raw_required_fonts = options.get("requiredFonts") or []
    if isinstance(raw_required_fonts, str):
        raw_required_fonts = [part.strip() for part in raw_required_fonts.split(",")]
    if not isinstance(raw_required_fonts, list):
        raise StudioRequestError(
            "requiredFonts must be a comma-separated string or a JSON array.",
            code="invalid_required_fonts",
        )
    required_fonts: list[str] = []
    for value in raw_required_fonts:
        font = str(value).strip()
        if not font:
            continue
        if len(font) > 120:
            raise StudioRequestError(
                "Each required font name must be 120 characters or fewer.",
                code="invalid_required_fonts",
            )
        if font not in required_fonts:
            required_fonts.append(font)
    if len(required_fonts) > 16:
        raise StudioRequestError(
            "At most 16 required fonts may be checked.", code="invalid_required_fonts"
        )

    return {
        "style": style,
        "palette": palette,
        "mode": mode,
        "branding": branding,
        "toc": _json_bool(options.get("toc"), default=True, code="invalid_toc", label="toc"),
        "toc_depth": _json_int_range(
            options.get("tocDepth"),
            default=6,
            minimum=1,
            maximum=6,
            code="invalid_toc_depth",
            label="tocDepth",
        ),
        "toc_page_break": _json_bool(
            options.get("tocPageBreak"),
            default=True,
            code="invalid_toc_page_break",
            label="tocPageBreak",
        ),
        "h1_page_break": _json_bool(
            options.get("h1PageBreak"),
            default=True,
            code="invalid_h1_page_break",
            label="h1PageBreak",
        ),
        "page_size": page_size,
        "document_direction": direction or None,
        "cover": not _json_bool(
            options.get("noCover"), default=False, code="invalid_no_cover", label="noCover"
        ),
        "watermark_opacity": _json_float_range(
            options.get("watermarkOpacity"),
            default=0.065,
            minimum=0,
            maximum=1,
            code="invalid_watermark_opacity",
            label="watermarkOpacity",
        ),
        "no_header_footer": _json_bool(
            options.get("noHeaderFooter"),
            default=False,
            code="invalid_no_header_footer",
            label="noHeaderFooter",
        ),
        "no_mathjax": _json_bool(
            options.get("noMathjax"), default=False, code="invalid_no_mathjax", label="noMathjax"
        ),
        "quality_profile": quality_profile,
        **quality_policies,
        "required_fonts": tuple(required_fonts),
    }
