from __future__ import annotations

import os
import tempfile
from dataclasses import replace
from pathlib import Path

from .appearance import Appearance as Appearance  # noqa: F401 - compatibility facade
from .appearance import appearance_body_classes as appearance_body_classes
from .appearance import appearance_from_metadata as appearance_from_metadata
from .appearance import footer_kind as footer_kind
from .appearance import palette_css as palette_css
from .appearance import resolve_appearance as resolve_appearance
from .appearance import style_css_file as style_css_file
from .brand_assets import (
    product_logo_path as product_logo_path,  # noqa: F401 - compatibility facade
)
from .diagnostics import format_diagnostic, has_errors
from .file_io import open_atomic_output as _open_atomic_output  # noqa: F401 - compatibility facade
from .markdown import MarkdownInputError, MarkdownRenderResult
from .markdown import render_markdown_file as render_markdown_file  # compatibility facade
from .page_geometry import (
    NAMED_PAGE_DIMENSIONS as NAMED_PAGE_DIMENSIONS,
)
from .page_geometry import (
    _css_page_size as _css_page_size,  # noqa: F401 - compatibility facade
)
from .page_geometry import (
    page_geometry as page_geometry,
)
from .page_geometry import (
    validate_page_size as validate_page_size,
)
from .pdf_navigation import (  # noqa: F401 - compatibility facade
    NamedDestinationMap as NamedDestinationMap,
)
from .pdf_navigation import NavigationTracker as NavigationTracker
from .pdf_navigation import OutlineSourceEntry as OutlineSourceEntry
from .pdf_navigation import add_pdf_outline as _add_pdf_outline  # noqa: F401 - compatibility facade
from .pdf_navigation import (
    add_pdf_page_labels as _navigation_add_pdf_page_labels,  # noqa: F401 - compatibility facade
)
from .pdf_navigation import (
    copy_pdf_named_destinations as _copy_pdf_named_destinations,  # noqa: F401 - compatibility facade
)
from .pdf_navigation import enforce_navigation_quality as enforce_navigation_quality
from .pdf_navigation import (
    heading_destination_names as _heading_destination_names,  # noqa: F401 - compatibility
)
from .pdf_navigation import (
    locate_outline_pages as _locate_outline_pages,  # noqa: F401 - compatibility facade
)
from .pdf_navigation import pdf_page_texts as _pdf_page_texts  # noqa: F401 - compatibility facade
from .pdf_navigation import (
    rewrite_pdf_link_annotation_destinations as _rewrite_pdf_link_annotation_destinations,  # noqa: F401 - compatibility facade
)
from .print_layout import layout_css as _build_layout_css  # noqa: F401 - compatibility facade
from .publishing.design_context import appearance_options, resolved_appearance
from .publishing.html_document import (
    _MATH_SPAN_RE as _MATH_SPAN_RE,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    ALLOWED_EMBED_ASSET_MIME_TYPES as ALLOWED_EMBED_ASSET_MIME_TYPES,
)
from .publishing.html_document import (
    MAX_EMBED_ASSET_BYTES as MAX_EMBED_ASSET_BYTES,
)
from .publishing.html_document import (
    PRODUCT_BRAND_FOOTER as PRODUCT_BRAND_FOOTER,
)
from .publishing.html_document import (
    PRODUCT_BRAND_NAME as PRODUCT_BRAND_NAME,
)
from .publishing.html_document import (
    RTL_LANG_PREFIXES as RTL_LANG_PREFIXES,
)
from .publishing.html_document import (
    CoverBranding as CoverBranding,
)
from .publishing.html_document import (
    DocumentComposition as DocumentComposition,
)
from .publishing.html_document import (
    FooterContext as FooterContext,
)
from .publishing.html_document import (
    _apply_resolved_appearance as _apply_resolved_appearance,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _asset_path as _asset_path,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _asset_text as _asset_text,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _brand_logo_html as _brand_logo_html,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cached_font_data_uri as _cached_font_data_uri,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cached_small_image_data_uri as _cached_small_image_data_uri,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _count_math_expressions as _count_math_expressions,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cover_brand_html as _cover_brand_html,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cover_detail as _cover_detail,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cover_html as _cover_html,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _cover_logo_uri as _cover_logo_uri,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _default_logo_path as _default_logo_path,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _detect_document_direction as _detect_document_direction,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _first_metadata_value as _first_metadata_value,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _font_faces as _font_faces,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _font_source_url as _font_source_url,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _footer_context as _footer_context,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _footer_page_label as _footer_page_label,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _footer_template as _footer_template,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _image_data_uri as _image_data_uri,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _language_direction as _language_direction,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _layout_css as _layout_css,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _localized_labels as _localized_labels,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _mathjax_block as _mathjax_block,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _mathjax_script as _mathjax_script,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _metadata_dict as _metadata_dict,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _metadata_items as _metadata_items,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _metadata_nested_value as _metadata_nested_value,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _metadata_path as _metadata_path,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _paragraph_block_html as _paragraph_block_html,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _path_uri as _path_uri,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _plain_html_text as _plain_html_text,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _resolve_cover_branding as _resolve_cover_branding,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _resolved_appearance as _resolved_appearance,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _resolved_document_direction as _resolved_document_direction,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _stringify_metadata_value as _stringify_metadata_value,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _style_css as _style_css,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    _watermark_html as _watermark_html,  # noqa: F401 - compatibility facade
)
from .publishing.html_document import (
    build_html as build_html,
)
from .publishing.html_document import (
    compose_document as compose_document,
)
from .publishing.html_document import (
    normalize_document_direction as normalize_document_direction,
)
from .publishing.html_document import (
    normalize_language as normalize_language,
)
from .publishing.html_document import (
    preview_appearance_payload as preview_appearance_payload,
)
from .publishing.html_document import (
    preview_page_payload as preview_page_payload,
)
from .publishing.native_pdf import render_native_pdf
from .publishing.pdf_output import (
    _add_pdf_page_labels as _add_pdf_page_labels,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _apply_pdf_catalog_metadata as _apply_pdf_catalog_metadata,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _apply_pdf_metadata as _apply_pdf_metadata,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _atomic_write_pdf as _atomic_write_pdf,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _atomic_write_text as _atomic_write_text,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _copy_pdf_with_metadata as _copy_pdf_with_metadata,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _enforce_navigation_report as _enforce_navigation_report,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _keywords_metadata as _keywords_metadata,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _merge_pdfs as _merge_pdfs,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _outline_source_entries as _outline_source_entries,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _path_identity_key as _path_identity_key,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _paths_refer_to_same_file as _paths_refer_to_same_file,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _pdf_cover_page_prefix as _pdf_cover_page_prefix,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _pdf_date as _pdf_date,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _pdf_date_to_iso as _pdf_date_to_iso,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _pdf_metadata as _pdf_metadata,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _source_date_epoch as _source_date_epoch,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _validate_conversion_paths as _validate_conversion_paths,  # noqa: F401 - compatibility facade
)
from .publishing.pdf_output import (
    _xmp_packet as _xmp_packet,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    _check_cancel as _check_cancel,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    _enforce_quality_issue as _enforce_quality_issue,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    _font_directory_manifest as _font_directory_manifest,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    _resolve_quality_options as _resolve_quality_options,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    _write_quality_report as _write_quality_report,  # noqa: F401 - compatibility facade
)
from .publishing.quality import (
    prepare_quality_options,
)
from .publishing.render_session import RenderSession as RenderSession
from .quality import FontValidationError as FontValidationError  # noqa: F401 - compatibility facade
from .quality import MathJaxRenderError as MathJaxRenderError
from .quality import RenderQualityError as RenderQualityError
from .quality import RenderQualityLog
from .quality import handle_quality_issue as handle_quality_issue
from .quality import profile_policy as profile_policy
from .quality import validate_quality_profile as validate_quality_profile
from .render_contracts import (
    BRANDING_MODES as BRANDING_MODES,
)
from .render_contracts import (
    CancellationCallback as CancellationCallback,
)
from .render_contracts import (
    DocumentAssetError as DocumentAssetError,
)
from .render_contracts import (
    OutputExistsError as OutputExistsError,
)
from .render_contracts import (
    OutputPathError as OutputPathError,
)
from .render_contracts import (
    OutputSidecarUnsupportedError as OutputSidecarUnsupportedError,
)
from .render_contracts import (
    PdfOptions as PdfOptions,
)
from .render_contracts import (
    ProgressCallback as ProgressCallback,
)
from .render_contracts import (
    RenderCancelledError as RenderCancelledError,
)
from .render_contracts import publication_execution
from .render_contracts import (
    validate_branding_mode as validate_branding_mode,
)
from .source_documents import compose_source, prepare_document_source


def _report_progress(callback: ProgressCallback | None, message: str, fraction: float) -> None:
    """Report best-effort progress without letting UI code break conversion."""
    if callback is None:
        return
    try:
        callback(message, max(0.0, min(1.0, float(fraction))))
    except Exception:
        # Progress hooks are optional UX helpers; PDF generation must not fail
        # because a terminal or GUI progress callback raised unexpectedly.
        return


def convert_render_result(
    result: MarkdownRenderResult,
    options: PdfOptions,
    *,
    session: RenderSession | None = None,
) -> Path:
    """Render an already parsed Markdown result with the standard PDF pipeline."""
    with publication_execution(options) as execution:
        return _render_pdf_result(result, execution)


def _render_pdf_result(result: MarkdownRenderResult, options: PdfOptions) -> Path:
    progress = options.progress
    options = replace(
        options,
        input_path=Path(options.input_path),
        output_path=Path(options.output_path),
        debug_html=Path(options.debug_html) if options.debug_html else None,
        quality_report=Path(options.quality_report) if options.quality_report else None,
        protected_inputs=tuple(options.protected_inputs)
        + tuple(("document image", path) for path in result.source_assets),
    )
    options = prepare_quality_options(options, report=options.quality_log)
    _validate_conversion_paths(options)
    if options.output_create_only or options.output_pdf_only:
        if options.debug_html is not None or options.quality_report is not None:
            raise OutputSidecarUnsupportedError(
                "Desktop export cannot safely write debug HTML or a quality report yet. "
                "Clear those paths before exporting."
            )
    if options.output_create_only and os.path.lexists(options.output_path):
        raise OutputExistsError(
            f"The output PDF already exists. Choose a different output file: {options.output_path}"
        )
    appearance = resolved_appearance(result.metadata, options)
    options = appearance_options(options, appearance)
    _check_cancel(options)
    _report_progress(progress, "Markdown parsed", 0.16)

    title = options.title or _stringify_metadata_value(result.metadata.get("title")) or result.title
    pdf_metadata = _pdf_metadata(result, options, str(title))
    footer_context = _footer_context(result, options, str(title))
    outline_source_entries = _outline_source_entries(result)

    options.output_path.parent.mkdir(parents=True, exist_ok=True)

    if options.debug_html:
        full_debug_html = build_html(
            result,
            options,
            appearance=appearance,
            include_cover=True,
            include_content=True,
            include_watermark=True,
        )
        _atomic_write_text(options.debug_html, full_debug_html)
    _check_cancel(options)
    _report_progress(progress, "HTML prepared", 0.28)

    with tempfile.TemporaryDirectory(prefix="mardas-folio-") as tmpdir:
        tmp = Path(tmpdir)
        _check_cancel(options)
        _report_progress(progress, "Typesetting", 0.4)
        render_native_pdf(
            result,
            options,
            workdir=tmp,
            title=str(title),
            footer=footer_context,
            metadata=pdf_metadata,
            outline=outline_source_entries,
        )
    options.quality_log.record(
        "render",
        "passed",
        "PDF rendering and post-processing completed.",
        details={"output": str(options.output_path)},
    )
    try:
        _write_quality_report(options)
    except OSError as exc:
        options.quality_log.record(
            "report",
            "warning",
            "The PDF was published but the final quality report could not be written.",
            details={"error": str(exc)},
        )
    _report_progress(progress, "PDF created", 1.0)
    return options.output_path


def convert(options: PdfOptions, *, session: RenderSession | None = None) -> Path:
    output, _ = render_pdf(options, session=session)
    return output


def render_pdf(
    options: PdfOptions, *, session: RenderSession | None = None
) -> tuple[Path, RenderQualityLog]:
    """Return the published file and the report owned by this particular invocation."""
    with publication_execution(options) as execution:
        output = _render_pdf_source(execution)
        return output, execution.quality_log


def _render_pdf_source(options: PdfOptions) -> Path:
    progress = options.progress
    _check_cancel(options)
    _report_progress(progress, "Reading document", 0.03)

    options, content = prepare_document_source(options)
    options = replace(options, input_path=Path(options.input_path))
    result = compose_source(options, content)
    _check_cancel(options)
    if has_errors(result.diagnostics):
        raise MarkdownInputError("\n".join(format_diagnostic(item) for item in result.diagnostics))
    if not options.bibliography_sources and result.bibliography_sources:
        options = replace(options, bibliography_sources=result.bibliography_sources)
    return _render_pdf_result(result, options)
