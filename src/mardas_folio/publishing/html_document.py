"""Publication HTML, cover composition, embedded assets, and appearance payloads."""

from __future__ import annotations

import base64
import html
import mimetypes
import re
import stat
import warnings
from dataclasses import dataclass, replace
from functools import lru_cache
from importlib import resources
from pathlib import Path
from typing import Any

from ..appearance import (
    Appearance,
    appearance_body_classes,
    style_css_file,
)
from ..markdown import MarkdownRenderResult
from ..page_geometry import page_geometry
from ..print_layout import layout_css as _build_layout_css
from ..quality import MathJaxRenderError
from ..render_contracts import (
    BODY_TYPOGRAPHY_FIELDS,
    PdfOptions,
    WatermarkOptions,
)
from ..resume_assets import PublishedWatermark
from . import web_design
from .design_context import (
    ALLOWED_EMBED_ASSET_MIME_TYPES as ALLOWED_EMBED_ASSET_MIME_TYPES,
)
from .design_context import (
    MAX_EMBED_ASSET_BYTES as MAX_EMBED_ASSET_BYTES,
)
from .design_context import (
    PRODUCT_BRAND_FOOTER as PRODUCT_BRAND_FOOTER,
)
from .design_context import (
    PRODUCT_BRAND_NAME as PRODUCT_BRAND_NAME,
)
from .design_context import (
    RTL_LANG_PREFIXES as RTL_LANG_PREFIXES,
)
from .design_context import (
    CoverBranding as CoverBranding,
)
from .design_context import (
    FooterContext as FooterContext,
)
from .design_context import (
    _detect_document_direction as _detect_document_direction,
)
from .design_context import (
    _language_direction as _language_direction,
)
from .design_context import (
    _metadata_dict as _metadata_dict,
)
from .design_context import (
    _metadata_nested_value as _metadata_nested_value,
)
from .design_context import appearance_options, cover_curves
from .design_context import apply_resolved_appearance as _apply_resolved_appearance  # noqa: F401
from .design_context import (
    default_logo_path as _default_logo_path,
)
from .design_context import (
    first_metadata_value as _first_metadata_value,
)
from .design_context import (
    footer_context as _footer_context,
)
from .design_context import (
    footer_page_label as _footer_page_label,
)
from .design_context import (
    localized_labels as _localized_labels,
)
from .design_context import (
    metadata_items as _metadata_items,
)
from .design_context import (
    metadata_path as _metadata_path,
)
from .design_context import (
    normalize_document_direction as normalize_document_direction,
)
from .design_context import (
    normalize_language as normalize_language,
)
from .design_context import plain_html_text as _plain_html_text  # noqa: F401
from .design_context import (
    resolve_cover_branding as _resolve_cover_branding,
)
from .design_context import (
    resolved_appearance as _resolved_appearance,
)
from .design_context import (
    resolved_document_direction as _resolved_document_direction,
)
from .design_context import (
    stringify_metadata_value as _stringify_metadata_value,
)
from .quality import _enforce_quality_issue

_MATH_SPAN_RE = re.compile(r'<(?i:span|div)\b[^>]*?\s(?i:class)="(?:[^"]*\s)?math(?:\s[^"]*)?"')


def _layout_css(
    options: PdfOptions, *, cover_full_bleed: bool = False, document_direction: str = "rtl"
) -> tuple[str, str]:
    return _build_layout_css(
        options,
        cover_full_bleed=cover_full_bleed,
        document_direction=normalize_document_direction(document_direction, default="rtl"),
    )


@lru_cache(maxsize=16)
def _asset_text(relative_path: str) -> str:
    return (resources.files("mardas_folio") / "assets" / relative_path).read_text(encoding="utf-8")


def _asset_path(relative_path: str) -> Path:
    return Path(str(resources.files("mardas_folio") / "assets" / relative_path))


@lru_cache(maxsize=8)
def _cached_font_data_uri(path_text: str, mtime_ns: int, size: int, font_format: str) -> str:
    del mtime_ns, size
    mime = "font/woff2" if font_format == "woff2" else "font/ttf"
    encoded = base64.b64encode(Path(path_text).read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _font_source_url(path: Path, font_format: str, *, embed: bool) -> str:
    """A URL the consumer can actually load the font from.

    Chromium is handed the page over ``set_content`` and reads ``file://``
    happily. The desktop preview runs inside a webview whose content-security
    policy forbids it, so the same font has to arrive as a data URI there.
    """
    if not embed:
        return path.as_uri()
    stats = path.stat()
    return _cached_font_data_uri(str(path), stats.st_mtime_ns, stats.st_size, font_format)


def _font_faces(font_dir: Path | None, *, embed: bool = False) -> str:
    if not font_dir:
        return ""
    font_dir = font_dir.resolve()
    if not font_dir.exists() or not font_dir.is_dir():
        warnings.warn(
            f"Font directory not found; falling back to system fonts: {font_dir}",
            RuntimeWarning,
            stacklevel=2,
        )
        return ""
    candidates = {
        "Vazirmatn": [
            "Vazirmatn-Regular.woff2",
            "Vazirmatn[wght].woff2",
            "Vazirmatn-Regular.ttf",
            "Vazirmatn.ttf",
        ],
        "Vazirmatn Bold": [
            "Vazirmatn-Bold.woff2",
            "Vazirmatn-Bold.ttf",
        ],
    }
    chunks: list[str] = []
    for family, filenames in candidates.items():
        for filename in filenames:
            path = font_dir / filename
            if path.exists():
                weight = (
                    "100 900" if "[wght]" in filename else ("800" if "Bold" in family else "400")
                )
                family_name = "Vazirmatn"
                font_format = "truetype" if filename.lower().endswith(".ttf") else "woff2"
                url = _font_source_url(path, font_format, embed=embed)
                chunks.append(
                    "@font-face {"
                    f"font-family: '{family_name}'; src: url('{url}') format('{font_format}'); "
                    f"font-weight: {weight}; font-style: normal; font-display: swap;"
                    "}"
                )
                break
    if not chunks:
        warnings.warn(
            f"No Vazirmatn font files found in {font_dir}; falling back to system fonts.",
            RuntimeWarning,
            stacklevel=2,
        )
    return "\n".join(chunks)


@lru_cache(maxsize=1)
def _mathjax_script() -> str:
    path = _asset_path("mathjax/tex-svg-full.js")
    if path.exists():
        return path.read_text(encoding="utf-8")
    return ""


def _style_css(appearance: Appearance) -> str:
    return _asset_text(style_css_file(appearance.style, appearance.mode))


def preview_design(
    options: PdfOptions,
    metadata: dict[str, Any],
    *,
    web: bool = False,
    appearance: Appearance | None = None,
) -> dict[str, Any]:
    """Expose the effective shared controls for every preview, including inherited values."""
    appearance = appearance or _resolved_appearance(metadata, options)
    colors = {"palette": appearance.palette}
    if not web:
        colors["mode"] = appearance.mode
    return {
        "appearance": colors,
        "settings": {
            "accent_color": options.accent_color,
            "page_size": options.page_size,
            "cover": options.cover,
            "toc": options.toc,
            "toc_depth": options.toc_depth,
            "branding": options.branding,
            "cover_logo_enabled": options.cover_logo_enabled,
            "watermark_text": bool(options.watermark_text),
            "watermark_image": bool(options.watermark_image),
            "watermark_width": options.watermark_width,
            "watermark_opacity": options.watermark_opacity,
            "quality_profile": options.quality_profile,
            "no_mathjax": options.no_mathjax,
            "citations_enabled": options.citations_enabled,
            "references_enabled": options.references_enabled,
        },
        "typography": {
            key: {"value": getattr(options, key), "from_project": key in options.project_typography}
            for key in BODY_TYPOGRAPHY_FIELDS
        },
    }


def preview_appearance_payload(result: MarkdownRenderResult, options: PdfOptions) -> dict[str, Any]:
    """The stylesheet, design tokens and body classes the document is published with.

    The authoring preview otherwise shows generic Markdown, which cannot answer
    the question the export screen exists to answer: what will the published
    document look like. These are the web edition's own stylesheet and the tokens
    of the theme the PDF is set with, so the preview is the real appearance.
    """
    appearance = _resolved_appearance(result.metadata, options)
    options = appearance_options(options, appearance)
    raw_lang = _stringify_metadata_value(options.document_language or result.metadata.get("lang"))
    direction = _resolved_document_direction(result, options, raw_lang)
    lang = raw_lang or ("fa" if direction == "rtl" else "en")
    theme = web_design.design_theme(result, options, direction=direction, lang=lang)
    return {
        "style": appearance.style,
        "palette": appearance.palette,
        "mode": appearance.mode,
        "style_css": web_design.stylesheet(),
        "palette_css": web_design.tokens_css(theme, options),
        "body_classes": appearance_body_classes(appearance),
    }


def preview_page_payload(
    result: MarkdownRenderResult,
    options: PdfOptions,
) -> dict[str, Any]:
    """The published page, in the pieces a paginated preview has to draw.

    The exporter prints a full-bleed cover as its own PDF and the content with
    the running footer as a second one, then merges them. A preview that wants
    to be believable has to reproduce that structure — including the fact that
    the cover has no margins and no page number — so both compositions are
    returned rather than one flattened article.

    The payload gives the desktop its paginated HTML approximation, with math
    markup and an expression count. The exact PDF preview comes from the
    native typesetter and is rasterized separately.
    """

    appearance = _resolved_appearance(result.metadata, options)
    content = compose_document(
        result,
        options,
        appearance=appearance,
        include_cover=False,
        include_content=True,
        include_watermark=True,
        embed_fonts=True,
    )
    cover = (
        compose_document(
            result,
            options,
            appearance=appearance,
            include_cover=True,
            include_content=False,
            include_watermark=False,
            cover_full_bleed=True,
            embed_fonts=True,
        )
        if options.cover
        else None
    )
    footer_context = _footer_context(result, options, content.title)
    return {
        "title": content.title,
        "lang": content.lang,
        "direction": content.document_direction,
        "page": page_geometry(options),
        **preview_design(options, result.metadata, appearance=appearance),
        "css": {
            "fonts": content.font_faces_css,
            "pygments": content.pygments_css,
            "style": content.style_css,
            "palette": content.palette_css,
            "layout": content.layout_css,
        },
        "body_classes": f"{content.appearance_classes} {content.body_classes}".strip(),
        "content_html": content.content_html,
        "watermark_html": content.watermark_html,
        "cover": None
        if cover is None
        else {
            "html": cover.cover_html,
            "layout_css": cover.layout_css,
            "body_classes": f"{cover.appearance_classes} {cover.body_classes}".strip(),
        },
        "footer": {
            "enabled": result.sheet is None and not options.no_header_footer,
            "html": _footer_template(footer_context, appearance.style, appearance.mode),
            "page_label": _footer_page_label(footer_context.lang),
        },
        "math": {
            "typeset_at_export": not options.no_mathjax,
            "expressions": _count_math_expressions(content.content_html),
        },
    }


def _reader_controls(lang: str) -> str:
    """Native controls keep the standalone file interactive without script permissions."""
    if lang.lower().split("-")[0] == "fa":
        width, theme, dark = "عرض متن سند", "پوسته", "حالت تیره"
        labels = ("باریک", "معمولی", "عریض")
    else:
        width, theme, dark = "Document text width", "Theme", "Dark mode"
        labels = ("Narrow", "Standard", "Wide")
    choices = "".join(
        f'<label><input type="radio" name="folio-width" value="{value}"'
        f"{' checked' if value == 'standard' else ''}><span>{label}</span></label>"
        for value, label in zip(("narrow", "standard", "wide"), labels, strict=True)
    )
    return (
        '<div class="folio-reader">'
        f'<div role="radiogroup" aria-label="{width}" title="{width}">{choices}</div>'
        f'<label title="{theme}" class="folio-theme">'
        f'<input type="checkbox" role="switch" aria-label="{dark}">'
        f"<span>{theme}</span></label></div>"
    )


def _compose_web_publication(
    result: MarkdownRenderResult, options: PdfOptions, appearance: Appearance | None = None
) -> DocumentComposition:
    return compose_document(result, options, appearance=appearance, include_mathjax=False, web=True)


def html_publication_payload(result: MarkdownRenderResult, options: PdfOptions) -> dict[str, Any]:
    """The HTML publication as drawable parts for the desktop's own math renderer."""
    appearance = _resolved_appearance(result.metadata, options)
    composed = _compose_web_publication(result, options, appearance)
    return {
        "format": "html",
        **preview_design(options, result.metadata, web=True, appearance=appearance),
        "title": composed.title,
        "lang": composed.lang,
        "direction": composed.document_direction,
        "css": {
            "fonts": composed.font_faces_css,
            "pygments": composed.pygments_css,
            "style": composed.style_css,
            "palette": composed.palette_css,
            "layout": composed.layout_css,
            "web": composed.web_css,
        },
        "body_classes": f"{composed.appearance_classes} {composed.body_classes}".strip(),
        "watermark_html": composed.watermark_html,
        "content_html": composed.cover_html + composed.content_html,
        "math": {
            "typeset_at_export": not options.no_mathjax,
            "expressions": _count_math_expressions(composed.content_html),
        },
    }


def _count_math_expressions(html_text: str) -> int:
    return len(_MATH_SPAN_RE.findall(html_text or ""))


def _path_uri(path: Path | None) -> str | None:
    if not path:
        return None
    return path.resolve().as_uri()


@lru_cache(maxsize=16)
def _cached_small_image_data_uri(path_text: str, mtime_ns: int, size: int, mime_type: str) -> str:
    del mtime_ns, size
    encoded = base64.b64encode(Path(path_text).read_bytes()).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def _image_data_uri(path: Path | None) -> str | None:
    """Embed local images as data URIs so Chromium PDF can render them reliably."""
    if not path:
        return None
    path = path.resolve()
    if not path.exists() or not path.is_file():
        return None
    try:
        mode = path.stat().st_mode
    except OSError:
        return None
    if not stat.S_ISREG(mode):
        return None
    size = path.stat().st_size
    if size > MAX_EMBED_ASSET_BYTES:
        warnings.warn(
            f"Skipping asset larger than {MAX_EMBED_ASSET_BYTES} bytes: {path}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    mime_type = mimetypes.guess_type(str(path))[0] or ""
    if mime_type.lower() not in ALLOWED_EMBED_ASSET_MIME_TYPES:
        warnings.warn(
            f"Skipping non-image or unsupported embedded asset: {path}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    stat_result = path.stat()
    if size <= 2 * 1024 * 1024:
        return _cached_small_image_data_uri(
            str(path), stat_result.st_mtime_ns, stat_result.st_size, mime_type
        )
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def _cover_logo_uri(options: PdfOptions) -> str | None:
    if not options.cover_logo_enabled:
        return None
    return _image_data_uri(
        options.cover_logo or options.brand_logo or _default_logo_path(variant="cover-label")
    )


def _brand_logo_html(branding: CoverBranding) -> str:
    logo_uri = _image_data_uri(branding.logo) if branding.logo else None
    if logo_uri:
        return f'<img class="md2pdf-cover__logo" src="{html.escape(logo_uri)}" alt="{html.escape(branding.name)} logo">'
    initial = (branding.name.strip()[:1] or "M").upper()
    return f'<span class="md2pdf-cover__logo md2pdf-cover__logo--fallback">{html.escape(initial)}</span>'


def _cover_brand_html(branding: CoverBranding) -> str:
    if branding.mode == "off":
        return ""
    if branding.mode == "subtle" and branding.product:
        return (
            '<div class="md2pdf-cover__brand md2pdf-cover__brand--subtle" dir="ltr">'
            '<span class="md2pdf-cover__brand-copy">'
            f"<strong>Generated with {html.escape(PRODUCT_BRAND_NAME)}</strong>"
            "</span>"
            "</div>"
        )
    mark_html = (
        ""
        if branding.mode == "subtle" or (branding.product and not branding.logo)
        else f'<span class="md2pdf-cover__mark">{_brand_logo_html(branding)}</span>'
    )
    footer_html = f"<em>{html.escape(branding.footer)}</em>" if branding.footer else ""
    brand_kind = "product" if branding.product else "custom"
    brand_classes = (
        f"md2pdf-cover__brand md2pdf-cover__brand--{html.escape(branding.mode)} "
        f"md2pdf-cover__brand--{brand_kind}"
    )
    return (
        f'<div class="{brand_classes}" dir="ltr">'
        f"{mark_html}"
        '<span class="md2pdf-cover__brand-copy">'
        f"<strong>{html.escape(branding.name)}</strong>"
        f"{footer_html}"
        "</span>"
        "</div>"
    )


def _watermark_html(options: PdfOptions, publication: PublishedWatermark | None = None) -> str:
    if publication is not None:
        opacity = f"{publication.opacity:g}"
        if publication.image is not None:
            return (
                '<div class="md2pdf-watermark md2pdf-watermark--image" aria-hidden="true" '
                f'style="--watermark-opacity: {opacity}; --watermark-width: {publication.width_mm}mm;">'
                f'<img src="{publication.image.data_uri()}" alt=""></div>'
            )
        return (
            '<div class="md2pdf-watermark md2pdf-watermark--text folio-resume-watermark" aria-hidden="true" '
            f'style="--watermark-opacity: {opacity}; --resume-watermark-width: {publication.width_mm}mm;">'
            f'<bdi dir="auto">{html.escape(publication.text)}</bdi></div>'
        )
    watermark = WatermarkOptions.from_options(options)
    if not watermark.enabled:
        return ""
    if watermark.image:
        image_uri = _image_data_uri(watermark.image)
        if image_uri:
            return (
                '<div class="md2pdf-watermark md2pdf-watermark--image" aria-hidden="true" '
                f'style="--watermark-opacity: {watermark.opacity}; --watermark-width: {html.escape(watermark.width)};">'
                f'<img src="{html.escape(image_uri)}" alt="">'
                "</div>"
            )
    if watermark.text:
        return (
            '<div class="md2pdf-watermark md2pdf-watermark--text" aria-hidden="true" '
            f'style="--watermark-opacity: {watermark.opacity};">'
            f"{html.escape(watermark.text)}"
            "</div>"
        )
    return ""


def _paragraph_block_html(value: Any, class_name: str) -> str:
    text = _stringify_metadata_value(value, item_separator="\n")
    if not text.strip():
        return ""
    paragraphs = [
        paragraph.strip() for paragraph in re.split(r"\n\s*\n", text.strip()) if paragraph.strip()
    ]
    if not paragraphs:
        return ""
    rendered = []
    for paragraph in paragraphs:
        # A blank line separates paragraphs; a single line break is a space, as in Markdown.
        escaped = html.escape(re.sub(r"\s*\n\s*", " ", paragraph))
        rendered.append(f'<p dir="auto">{escaped}</p>')
    # The block keeps the document's direction, so its rule stands at the document's start edge;
    # each paragraph takes its own.
    return f'<div class="{html.escape(class_name)}">{"".join(rendered)}</div>'


def _cover_detail(label: str, value: Any, *, multiline: bool = False) -> str:
    if multiline:
        items = _metadata_items(value)
        if not items:
            return ""
        value_html = "".join(
            f'<span class="md2pdf-cover__detail-line" dir="auto">{html.escape(item)}</span>'
            for item in items
        )
    else:
        text = _stringify_metadata_value(value)
        if not text.strip():
            return ""
        value_html = html.escape(text).replace("\n", "<br>")
    return (
        '<div class="md2pdf-cover__detail" dir="auto">'
        f"<span>{html.escape(label)}</span>"
        f"<strong>{value_html}</strong>"
        "</div>"
    )


def _cover_html(
    title: str,
    author: Any,
    date: Any,
    description: Any,
    options: PdfOptions,
    *,
    subtitle: Any = "",
    extra_details: list[tuple[str, Any]] | None = None,
    eyebrow: Any = "Generated Document",
    lang: str = "fa",
    document_direction: str = "rtl",
    labels: dict[str, str] | None = None,
    branding: CoverBranding | None = None,
) -> str:
    labels = labels or _localized_labels(lang)
    detail_cards: list[str] = []
    author_items = _metadata_items(author)
    if author_items:
        label = labels["authors"] if len(author_items) > 1 else labels["author"]
        detail_cards.append(_cover_detail(label, author_items, multiline=True))
    if date:
        detail_cards.append(_cover_detail(labels["date"], date))
    for label, value in extra_details or []:
        if label == labels["keywords"]:
            # Keywords run on as one list, as the printed cover sets them.
            separator = "، " if document_direction == "rtl" else ", "
            value = _stringify_metadata_value(value, item_separator=separator)
        card = _cover_detail(label, value, multiline=isinstance(value, (list, tuple, set)))
        if card:
            detail_cards.append(card)
    subtitle_text = _stringify_metadata_value(subtitle)
    subtitle_html = (
        f'<p class="md2pdf-cover__subtitle" dir="auto">{html.escape(subtitle_text)}</p>'
        if subtitle_text
        else ""
    )
    summary_html = _paragraph_block_html(description, "md2pdf-cover__summary")
    details_html = "".join(detail_cards)
    branding = branding or CoverBranding(
        mode="off", name=PRODUCT_BRAND_NAME, footer=PRODUCT_BRAND_FOOTER, logo=None, product=True
    )
    brand_html = _cover_brand_html(branding)
    edges = "".join(
        f'<path d="M{x:.2f} {y:.2f} C{a:.2f} {b:.2f} {c:.2f} {d:.2f} {e:.2f} {f:.2f}"/>'
        for x, y, a, b, c, d, e, f in cover_curves(1000, 1000, document_direction == "rtl")
    )
    cover_classes = f"md2pdf-cover md2pdf-cover--branding-{branding.mode}"
    if len(str(title)) >= 48:
        cover_classes += " md2pdf-cover--long-title"
    if branding.mode == "off":
        cover_classes += " md2pdf-cover--unbranded"

    return f"""
      <header class="{cover_classes}" lang="{html.escape(str(lang))}" dir="{html.escape(document_direction)}">
        <svg class="md2pdf-cover__decor" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">{edges}</svg>
        <section class="md2pdf-cover__top" dir="ltr">
          {brand_html}
        </section>
        <section class="md2pdf-cover__content">
          <span class="md2pdf-cover__eyebrow">{html.escape(_stringify_metadata_value(eyebrow) or labels["generated_document"])}</span>
          <h1 dir="auto">{html.escape(str(title))}</h1>
          {subtitle_html}
          {summary_html}
        </section>
        {'<section class="md2pdf-cover__details">' + details_html + "</section>" if details_html else "<div></div>"}
      </header>
    """


def _mathjax_block(options: PdfOptions) -> str:
    if options.no_mathjax:
        return ""
    mathjax_config = """
      <script>
        window.MathJax = {
          tex: {
            inlineMath: [['\\\\(', '\\\\)'], ['$', '$']],
            displayMath: [['\\\\[', '\\\\]'], ['$$', '$$']],
            processEscapes: true,
            packages: {'[+]': ['ams', 'noerrors', 'noundefined']}
          },
          svg: { fontCache: 'global' },
          // TeX is only what the engine wrapped as math, as on screen: a dollar sign
          // in prose (\\$5 and \\$6) or in a code-free caption stays text.
          options: { enableMenu: false, ignoreHtmlClass: '.*', processHtmlClass: 'math' }
        };
      </script>
    """
    mathjax_js = _mathjax_script()
    if mathjax_js:
        return f"{mathjax_config}<script>{mathjax_js}</script>"
    message = "Bundled MathJax asset missing; equations will remain in TeX form."
    _enforce_quality_issue(
        options,
        category="mathjax",
        policy=options.math_error_policy or "warn",
        message=message,
        details={"asset": "assets/mathjax/tex-svg-full.js"},
        error_type=MathJaxRenderError,
    )
    return "<!-- MathJax asset missing: equations will remain in TeX form. -->"


@dataclass(frozen=True)
class DocumentComposition:
    """The finished page, kept as parts rather than as one HTML string.

    ``build_html`` used to be the only way to obtain any of this, which meant the
    only consumer that could see the real published page was the PDF renderer
    itself. Splitting composition from serialisation lets the desktop preview
    draw the same cover, contents, watermark and stylesheets the exporter uses,
    instead of approximating them.
    """

    lang: str
    document_direction: str
    title: str
    author: str
    description: str
    body_classes: str
    appearance_classes: str
    font_faces_css: str
    pygments_css: str
    style_css: str
    palette_css: str
    layout_css: str
    cover_html: str
    content_html: str
    watermark_html: str
    mathjax_block: str
    web_css: str


def compose_document(
    result: MarkdownRenderResult,
    options: PdfOptions,
    *,
    include_cover: bool = True,
    include_content: bool = True,
    include_watermark: bool = True,
    cover_full_bleed: bool = False,
    include_mathjax: bool | None = None,
    embed_fonts: bool = False,
    web: bool = False,
    appearance: Appearance | None = None,
) -> DocumentComposition:
    """Assemble every part of the published page for one document."""

    if include_mathjax is not None:
        options = replace(options, no_mathjax=not include_mathjax)
    del embed_fonts  # the page's fonts are always embedded, subset to what it shows
    appearance = appearance or _resolved_appearance(result.metadata, options)
    if web:
        appearance = replace(appearance, mode="light")
    options = appearance_options(options, appearance)
    metadata = result.metadata
    title = options.title or _stringify_metadata_value(metadata.get("title")) or result.title
    author = (
        options.author
        if options.author is not None
        else _first_metadata_value(metadata, "authors", "author")
    )
    description = (
        options.description
        if options.description is not None
        else _first_metadata_value(metadata, "description", "summary")
    )
    raw_lang = _stringify_metadata_value(options.document_language or metadata.get("lang"))
    document_direction = _resolved_document_direction(result, options, raw_lang)
    lang = raw_lang or ("fa" if document_direction == "rtl" else "en")
    labels = _localized_labels(lang)
    date = _first_metadata_value(metadata, "date")
    subtitle = _first_metadata_value(metadata, "subtitle", "subject")
    eyebrow = (
        _first_metadata_value(
            metadata,
            "cover_label",
            "cover_eyebrow",
            "document_label",
            "eyebrow",
            "document_type",
            "type",
        )
        or labels["generated_document"]
    )
    _, body_classes = _layout_css(
        options,
        cover_full_bleed=cover_full_bleed,
        document_direction=document_direction,
    )

    cover_options = options
    base_dir = options.input_path.resolve().parent
    metadata_logo = _metadata_path(_first_metadata_value(metadata, "cover_logo", "logo"), base_dir)
    if metadata_logo and not options.cover_logo:
        cover_options = replace(options, cover_logo=metadata_logo)
    branding = _resolve_cover_branding(metadata, cover_options, base_dir)

    extra_details: list[tuple[str, Any]] = []
    detail_fields = [
        (labels["institution"], "institution", "university", "organization"),
        (labels["course"], "course", "lesson"),
        (labels["department"], "department"),
        (labels["supervisor"], "supervisor", "teacher", "advisor"),
        (labels["student_id"], "student_id", "student_number"),
        (labels["group"], "group", "team"),
        (labels["version"], "version"),
        (labels["status"], "status"),
        (labels["keywords"], "keywords", "tags"),
    ]
    for label, *keys in detail_fields:
        value = _first_metadata_value(metadata, *keys)
        if value not in (None, ""):
            extra_details.append((label, value))

    cover = (
        _cover_html(
            str(title),
            author,
            date,
            description,
            cover_options,
            subtitle=subtitle,
            extra_details=extra_details,
            eyebrow=eyebrow,
            lang=str(lang),
            document_direction=document_direction,
            labels=labels,
            branding=branding,
        )
        if include_cover
        and options.cover
        and result.sheet is None
        and not web_design.is_resume(result)
        else ""
    )
    content = ""
    if include_content:
        content = f"{result.toc_html}{result.reference_lists_html}{result.body_html}{result.bibliography_html}"
    watermark = (
        _watermark_html(options, result.publication_watermark)
        if include_content and include_watermark
        else ""
    )

    # One design: the web page is drawn from the theme, typefaces and colours the PDF is set
    # with, not from a stylesheet of its own.
    theme = web_design.design_theme(result, options, direction=document_direction, lang=lang)
    resume = web_design.is_resume(result)
    if resume and content:
        content = web_design.resume_markup(
            content, result, options, direction=document_direction, lang=lang
        )
    web_css = ""
    if web:
        dark_options = replace(options, mode="dark")
        dark = web_design.design_theme(
            result, dark_options, direction=document_direction, lang=lang
        )
        web_css = web_design.reader_css(dark, dark_options, resume=resume)
        content = _reader_controls(str(lang)) + f'<div class="folio-reading">{content}</div>'
    shown = cover + content + watermark + str(title)
    font_faces = web_design.font_faces_css(
        theme,
        options,
        web_design.page_text(shown),
        code=bool(re.search(r"<(?:code|pre|kbd|samp)\b", shown)),
        italic=bool(re.search(r"<(?:em|i|cite|var|dfn)\b|md2pdf-bib-title", shown)),
    )
    page = web_design.page_css(theme, cover_full_bleed=cover_full_bleed)
    if cover:
        page += "@page :first { margin: 0; }\n"

    return DocumentComposition(
        lang=str(lang),
        document_direction=document_direction,
        title=str(title),
        author=_stringify_metadata_value(author),
        description=_stringify_metadata_value(description),
        body_classes=body_classes,
        appearance_classes=appearance_body_classes(appearance),
        font_faces_css=font_faces,
        pygments_css=web_design.syntax_css(theme),
        style_css=web_design.stylesheet(),
        palette_css=web_design.tokens_css(theme, options, resume=resume),
        layout_css=page + (result.publication_css if include_content else ""),
        cover_html=cover,
        content_html=content,
        watermark_html=watermark,
        mathjax_block=_mathjax_block(options),
        web_css=web_css,
    )


def build_html(
    result: MarkdownRenderResult,
    options: PdfOptions,
    *,
    include_cover: bool = True,
    include_content: bool = True,
    include_watermark: bool = True,
    cover_full_bleed: bool = False,
    include_mathjax: bool | None = None,
    portable: bool = False,
    web: bool = False,
    appearance: Appearance | None = None,
) -> str:
    """Compose the document as one HTML file.

    ``web`` marks the HTML publication, which is read in a browser window rather
    than printed, and adds the screen rules that make it a readable web page.
    """
    composed = compose_document(
        result,
        options,
        include_cover=include_cover,
        include_content=include_content,
        include_watermark=include_watermark,
        cover_full_bleed=cover_full_bleed,
        include_mathjax=include_mathjax,
        embed_fonts=portable,
        web=web,
        appearance=appearance,
    )
    return _serialize_document(
        composed, portable=portable, web=web, allow_remote_assets=options.allow_remote_assets
    )


def build_html_publication(result: MarkdownRenderResult, options: PdfOptions) -> str:
    """Serialize the web composition with its standalone reader and math runtime."""
    options = replace(options, unsafe_html=False)
    composed = _compose_web_publication(result, options)
    if not options.no_mathjax and _count_math_expressions(composed.content_html):
        composed = replace(composed, mathjax_block=_mathjax_block(options))
    return _serialize_document(
        composed, portable=True, web=True, allow_remote_assets=options.allow_remote_assets
    )


def _serialize_document(
    composed: DocumentComposition, *, portable: bool, web: bool, allow_remote_assets: bool
) -> str:
    policy = ""
    if portable:
        import hashlib

        scripts = re.findall(r"<script>(.*?)</script>", composed.mathjax_block, flags=re.DOTALL)
        digests = [
            "'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"
            for script in scripts
        ]
        script_sources = " ".join(digests) or "'none'"
        image_sources = "data: https: http:" if allow_remote_assets else "data:"
        policy = (
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
            f"script-src {script_sources}; style-src 'unsafe-inline'; "
            f"img-src {image_sources}; font-src data:; base-uri 'none'; form-action 'none'\">"
        )

    metadata_tags = "\n  ".join(
        f'<meta name="{key}" content="{html.escape(value)}">'
        for key, value in (("author", composed.author), ("description", composed.description))
        if value
    )
    return f"""<!doctype html>
<html lang="{html.escape(composed.lang)}" dir="{html.escape(composed.document_direction)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  {policy}
  {metadata_tags}
  <title>{html.escape(composed.title)}</title>
  <style>{composed.font_faces_css}</style>
  <style>{composed.pygments_css}</style>
  <style>{composed.style_css}</style>
  <style>{composed.palette_css}</style>
  <style>{composed.layout_css}</style>
  {f"<style>{composed.web_css}</style>" if web else ""}
  {composed.mathjax_block}
</head>
<body class="{html.escape(composed.appearance_classes)} {html.escape(composed.body_classes)}" dir="{html.escape(composed.document_direction)}">
  {composed.watermark_html}
  <main class="md2pdf-document">
    <article class="md2pdf-article">
      {composed.cover_html}
      {composed.content_html}
    </article>
  </main>
</body>
</html>"""


def _footer_template(
    context: FooterContext | str,
    style: str | None = "modern",
    mode: str | None = "light",
) -> str:
    if isinstance(context, FooterContext):
        title = context.title
        metadata = context.metadata
        lang = context.lang
        document_direction = context.document_direction
    else:
        title = str(context)
        metadata = ""
        lang = "en"
        document_direction = "ltr"

    color = "#64748b"
    rule_color = "#dbe3ef"
    font_family = "Vazirmatn, 'Noto Sans Arabic', Tahoma, Arial, sans-serif"
    title_weight = "650"
    page_weight = "700"
    if mode == "dark":
        color = "#cbd5e1"
        rule_color = "#475569"
        title_weight = "700"
        page_weight = "800"
    safe_title = html.escape(title)
    safe_meta = html.escape(metadata)
    page_label = html.escape(_footer_page_label(lang))
    title_align = "right" if document_direction == "rtl" else "left"
    center_style = (
        "position:absolute; left:50%; transform:translateX(-50%); "
        "max-width:35%; min-width:0; overflow:hidden; text-overflow:ellipsis; "
        "white-space:nowrap; text-align:center; opacity:.82; font-weight:600;"
    )
    meta_html = (
        f'<span dir="auto" style="{center_style}">{safe_meta}</span>'
        if safe_meta
        else '<span aria-hidden="true" style="position:absolute; left:50%; transform:translateX(-50%);"></span>'
    )
    if normalize_language(lang).startswith(RTL_LANG_PREFIXES):
        page_html = (
            f'<span dir="rtl" style="display:block; white-space:nowrap; text-align:left; direction:rtl; unicode-bidi:plaintext; font-weight:{page_weight}; font-family:Vazirmatn, Arial, sans-serif;">'
            f'{page_label} <span class="pageNumber"></span> از <span class="totalPages"></span></span>'
        )
    else:
        page_html = (
            f'<span dir="ltr" style="display:block; white-space:nowrap; text-align:right; direction:ltr; unicode-bidi:isolate; font-weight:{page_weight}; font-family:Arial, sans-serif;">'
            f'{page_label} <span class="pageNumber"></span>/<span class="totalPages"></span></span>'
        )
    title_html = (
        f'<span dir="auto" style="display:block; min-width:0; direction:{html.escape(document_direction)}; unicode-bidi:plaintext; '
        f'text-align:{title_align}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:{title_weight};">{safe_title}</span>'
    )
    if document_direction == "rtl":
        left_html = page_html
        right_html = title_html
    else:
        left_html = title_html
        right_html = page_html
    return f"""
    <div style="width:100%; font-size:8px; color:{color}; padding:0 16mm; font-family:{font_family};">
      <div style="position:relative; min-height:11px; border-top:1px solid {rule_color}; padding-top:4.5px; display:flex; align-items:center; justify-content:space-between; gap:5mm; direction:ltr;">
        <span style="display:block; width:35%; min-width:0;">{left_html}</span>
        {meta_html}
        <span style="display:block; width:35%; min-width:0;">{right_html}</span>
      </div>
    </div>
    """
