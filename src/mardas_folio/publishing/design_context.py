"""Shared publication metadata, document direction, branding and appearance."""

from __future__ import annotations

import html
import mimetypes
import re
import stat
import unicodedata
from dataclasses import dataclass, replace
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..appearance import Appearance, appearance_from_metadata, resolve_appearance
from ..brand_assets import product_logo_path
from ..render_contracts import DocumentAssetError, PdfOptions, validate_branding_mode

if TYPE_CHECKING:
    from ..markdown import MarkdownRenderResult


RTL_LANG_PREFIXES = ("ar", "fa", "he", "iw", "ku", "ps", "sd", "ug", "ur", "yi")

MAX_EMBED_ASSET_BYTES = 20 * 1024 * 1024

ALLOWED_EMBED_ASSET_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
    "image/avif",
    "image/svg+xml",
}

PRODUCT_BRAND_NAME = "Mardas Folio"

PRODUCT_BRAND_FOOTER = "Markdown to PDF Engine"


def resolved_appearance(metadata: dict[str, Any], options: PdfOptions) -> Appearance:
    metadata_appearance = appearance_from_metadata(metadata)
    return resolve_appearance(
        style=options.style or metadata_appearance.style,
        palette=options.palette or metadata_appearance.palette,
        mode=options.mode or metadata_appearance.mode,
    )


def appearance_options(options: PdfOptions, appearance: Appearance) -> PdfOptions:
    return replace(
        options, style=appearance.style, palette=appearance.palette, mode=appearance.mode
    )


def apply_resolved_appearance(metadata: dict[str, Any], options: PdfOptions) -> Appearance:
    """Resolve CLI/config/front-matter appearance once and persist it on options."""
    appearance = resolved_appearance(metadata, options)
    options.style = appearance.style
    options.palette = appearance.palette
    options.mode = appearance.mode
    return appearance


def default_logo_path(*, variant: str = "default") -> Path | None:
    """Return the packaged Mardas Folio product logo for built-in branding."""
    return product_logo_path(variant=variant)


def _metadata_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _metadata_nested_value(metadata: dict[str, Any], section: str, *keys: str) -> Any:
    nested = _metadata_dict(metadata.get(section))
    for key in keys:
        value = nested.get(key)
        if value not in (None, ""):
            return value
    return ""


@dataclass(slots=True)
class CoverBranding:
    mode: str
    name: str
    footer: str
    logo: Path | None
    product: bool = False


@dataclass(slots=True)
class FooterContext:
    title: str
    metadata: str = ""
    lang: str = "en"
    document_direction: str = "ltr"


def resolve_cover_branding(
    metadata: dict[str, Any], options: PdfOptions, base_dir: Path
) -> CoverBranding:
    branding_meta = _metadata_dict(metadata.get("branding"))
    explicit_mode = (
        options.branding
        or branding_meta.get("mode")
        or first_metadata_value(metadata, "branding_mode", "brand_mode")
    )

    brand_name = (
        options.brand_name
        or _metadata_nested_value(metadata, "brand", "name", "title", "label")
        or branding_meta.get("name")
        or first_metadata_value(metadata, "brand_name")
    )
    brand_footer = (
        options.brand_footer
        or _metadata_nested_value(metadata, "brand", "footer", "tagline", "subtitle")
        or branding_meta.get("footer")
        or branding_meta.get("tagline")
        or first_metadata_value(metadata, "brand_footer", "brand_tagline")
    )

    logo_value = (
        _metadata_nested_value(metadata, "brand", "logo", "image")
        or branding_meta.get("logo")
        or branding_meta.get("image")
        or first_metadata_value(metadata, "brand_logo")
    )
    metadata_brand_logo = metadata_path(logo_value, base_dir)
    logo = options.brand_logo or metadata_brand_logo or options.cover_logo
    if "cover_logo" in options.explicit_options and options.cover_logo:
        logo = options.cover_logo

    has_user_brand = bool(
        stringify_metadata_value(brand_name) or stringify_metadata_value(brand_footer) or logo
    )
    mode = validate_branding_mode(explicit_mode or ("full" if has_user_brand else "off"))

    product_brand = not has_user_brand
    name = stringify_metadata_value(brand_name) or PRODUCT_BRAND_NAME
    footer = stringify_metadata_value(brand_footer) or (
        PRODUCT_BRAND_FOOTER if product_brand else ""
    )

    if not options.cover_logo_enabled:
        logo = None
    elif product_brand and mode == "full" and logo is None:
        logo = default_logo_path(variant="cover-label")

    return CoverBranding(mode=mode, name=name, footer=footer, logo=logo, product=product_brand)


def cover_curves(width: float, height: float, rtl: bool) -> list[tuple[float, ...]]:
    """Cubic page edges, reflected around the vertical axis for RTL covers."""
    curves = []
    for index in range(32):
        t = index / 31
        points = (
            (0.47 + 0.45 * t, 0.0),
            (0.56 + 0.32 * t, 0.22 - 0.19 * t),
            (0.82 - 0.09 * t, 0.02 + 0.19 * t),
            (1.0, 0.12 + 0.14 * t),
        )
        curves.append(
            tuple(v for x, y in points for v in ((1 - x if rtl else x) * width, y * height))
        )
    return curves


def first_metadata_value(metadata: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = metadata.get(key)
        if value not in (None, ""):
            return value
    return ""


def stringify_metadata_value(value: Any, *, item_separator: str = "، ") -> str:
    """Convert front-matter values into readable cover text.

    YAML front matter may contain strings, numbers, block strings, lists, or
    small dictionaries such as author records. The cover renderer should handle
    all of them without leaking Python list/dict syntax into the PDF.
    """
    active: set[int] = set()
    node_budget = 2048

    def stringify(item: Any, depth: int) -> str:
        nonlocal node_budget
        node_budget -= 1
        if node_budget < 0:
            raise ValueError("Front-matter value exceeds the supported complexity limit.")
        if depth > 16:
            raise ValueError("Front-matter value exceeds the supported nesting depth.")
        if item in (None, ""):
            return ""
        if isinstance(item, (list, tuple, set)):
            identity = id(item)
            if identity in active:
                raise ValueError("Front-matter value contains a recursive alias.")
            active.add(identity)
            try:
                return item_separator.join(
                    part for part in (stringify(child, depth + 1) for child in item) if part
                )
            finally:
                active.remove(identity)
        if isinstance(item, dict):
            identity = id(item)
            if identity in active:
                raise ValueError("Front-matter value contains a recursive alias.")
            active.add(identity)
            try:
                name = item.get("name") or item.get("title") or item.get("label") or ""
                details = []
                for key in ("email", "affiliation", "role"):
                    if item.get(key):
                        details.append(stringify(item[key], depth + 1))
                if name and details:
                    return f"{stringify(name, depth + 1)} ({' - '.join(details)})"
                if name:
                    return stringify(name, depth + 1)
                parts = []
                for key, child in item.items():
                    if child in (None, ""):
                        continue
                    parts.append(f"{stringify(key, depth + 1)}: {stringify(child, depth + 1)}")
                return item_separator.join(parts)
            finally:
                active.remove(identity)
        return str(item)

    return stringify(value, 0)


def normalize_language(value: Any, fallback: str = "") -> str:
    text = stringify_metadata_value(value).strip().replace("_", "-").lower()
    return text or fallback


def _language_direction(lang: str | None) -> str:
    normalized = normalize_language(lang)
    if not normalized:
        return "auto"
    if normalized.startswith(RTL_LANG_PREFIXES):
        return "rtl"
    return "ltr"


def localized_labels(lang: str | None) -> dict[str, str]:
    normalized = normalize_language(lang, "fa")
    family = "fa" if normalized.startswith(RTL_LANG_PREFIXES) else "en"
    labels = {
        "fa": {
            "generated_document": "سند تولیدشده",
            "pdf_report": "گزارش PDF",
            "author": "نویسنده",
            "authors": "نویسندگان",
            "date": "تاریخ",
            "institution": "مؤسسه",
            "course": "درس / دوره",
            "department": "دپارتمان",
            "supervisor": "راهنما / استاد",
            "student_id": "شماره دانشجویی",
            "group": "گروه",
            "version": "نسخه",
            "status": "وضعیت",
            "keywords": "کلیدواژه‌ها",
        },
        "en": {
            "generated_document": "Generated Document",
            "pdf_report": "PDF Report",
            "author": "Author",
            "authors": "Authors",
            "date": "Date",
            "institution": "Institution",
            "course": "Course",
            "department": "Department",
            "supervisor": "Supervisor",
            "student_id": "Student ID",
            "group": "Group",
            "version": "Version",
            "status": "Status",
            "keywords": "Keywords",
        },
    }
    return labels[family]


def normalize_document_direction(value: Any, *, default: str = "auto") -> str:
    text = stringify_metadata_value(value).strip().lower()
    if text in {"rtl", "right-to-left", "right_to_left"}:
        return "rtl"
    if text in {"ltr", "left-to-right", "left_to_right"}:
        return "ltr"
    if text in {"auto", "automatic", "detect", "detected", ""}:
        return default if default in {"rtl", "ltr", "auto"} else "auto"
    return default if default in {"rtl", "ltr", "auto"} else "auto"


def plain_html_text(html_text: str) -> str:
    text = re.sub(r"<script\b.*?</script>", " ", html_text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<style\b.*?</style>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    return html.unescape(re.sub(r"\s+", " ", text)).strip()


def _detect_document_direction(text: str, lang: str | None = None) -> str:
    """Choose a stable document-level direction for the root and layout.

    Individual paragraphs still use ``dir=auto``. This function only controls
    the page shell, TOC/list indentation direction, and default alignment.
    """
    rtl = 0
    ltr = 0
    for char in text:
        direction = unicodedata.bidirectional(char)
        if direction in {"R", "AL"}:
            rtl += 1
        elif direction == "L":
            ltr += 1
    if rtl or ltr:
        return "rtl" if rtl >= ltr else "ltr"

    lang_value = (lang or "").strip().lower()
    if lang_value.startswith(RTL_LANG_PREFIXES):
        return "rtl"
    return "ltr"


def resolved_document_direction(
    result: MarkdownRenderResult, options: PdfOptions, lang: str
) -> str:
    metadata = result.metadata
    requested = normalize_document_direction(
        options.document_direction
        if options.document_direction not in (None, "")
        else first_metadata_value(
            metadata, "dir", "direction", "text_direction", "document_direction"
        ),
        default="auto",
    )
    if requested in {"rtl", "ltr"}:
        return requested
    lang_direction = _language_direction(lang)
    if lang_direction in {"rtl", "ltr"}:
        return lang_direction
    sample = " ".join(
        part
        for part in [
            stringify_metadata_value(metadata.get("title")),
            stringify_metadata_value(metadata.get("subtitle")),
            plain_html_text(result.toc_html),
            plain_html_text(result.reference_lists_html),
            plain_html_text(result.body_html),
            plain_html_text(result.bibliography_html),
        ]
        if part
    )
    return _detect_document_direction(sample, lang)


def metadata_items(value: Any) -> list[str]:
    if value in (None, ""):
        return []
    if isinstance(value, (list, tuple, set)):
        items: list[str] = []
        for item in value:
            items.extend(metadata_items(item))
        return [item for item in items if item]
    text = stringify_metadata_value(value)
    return [text] if text else []


def footer_context(result: MarkdownRenderResult, options: PdfOptions, title: str) -> FooterContext:
    """Build the small running metadata line used in page footers."""
    metadata = result.metadata
    raw_lang = stringify_metadata_value(options.document_language or metadata.get("lang"))
    document_direction = resolved_document_direction(result, options, raw_lang)
    lang = raw_lang or ("fa" if document_direction == "rtl" else "en")

    pieces: list[str] = []
    for key in ("version", "status", "date"):
        value = stringify_metadata_value(metadata.get(key)).strip()
        if value and value not in pieces:
            pieces.append(value)
    course = stringify_metadata_value(
        first_metadata_value(metadata, "course", "institution")
    ).strip()
    if course and course not in pieces:
        pieces.insert(0, course)
    metadata_line = " · ".join(pieces[:3])
    return FooterContext(
        title=str(title or result.title or "Document"),
        metadata=metadata_line,
        lang=lang,
        document_direction=document_direction,
    )


def footer_page_label(lang: str | None) -> str:
    return "صفحه" if normalize_language(lang).startswith(RTL_LANG_PREFIXES) else "Page"


def metadata_path(value: Any, base_dir: Path) -> Path | None:
    text = stringify_metadata_value(value)
    if not text.strip():
        return None
    root = base_dir.resolve(strict=True)
    raw_path = Path(text).expanduser()
    if raw_path.is_absolute():
        raise DocumentAssetError(
            "Front-matter image paths must be relative to the Markdown document directory."
        )
    try:
        path = (root / raw_path).resolve(strict=True)
        path.relative_to(root)
    except (FileNotFoundError, OSError, ValueError) as exc:
        raise DocumentAssetError(
            f'Front-matter image path "{text}" is missing or outside the Markdown document directory.'
        ) from exc
    if not path.is_file() or not stat.S_ISREG(path.stat().st_mode):
        raise DocumentAssetError(f'Front-matter image path "{text}" must reference a regular file.')
    mime_type = (mimetypes.guess_type(str(path))[0] or "").lower()
    if mime_type not in ALLOWED_EMBED_ASSET_MIME_TYPES:
        raise DocumentAssetError(
            f'Front-matter image path "{text}" must reference a supported image file.'
        )
    if path.stat().st_size > MAX_EMBED_ASSET_BYTES:
        raise DocumentAssetError(
            f'Front-matter image path "{text}" exceeds the {MAX_EMBED_ASSET_BYTES}-byte limit.'
        )
    return path
