"""PDF export through Folio's own typesetter.

Markdown, Note, Book, Résumé and Sheet documents are laid out by :mod:`mardas_folio.typeset`
and then pass through the same pypdf finishing step as every other export: metadata,
XMP, page labels, the outline and link checking. No browser is involved.
"""

from __future__ import annotations

import warnings
from pathlib import Path

from ..markdown import MarkdownRenderResult
from ..pdf_navigation import OutlineSourceEntry
from ..quality import FontValidationError, MathJaxRenderError
from ..render_contracts import PdfOptions
from ..typeset.document import render_document
from ..typeset.fonts import library_for
from ..typeset.resume import render_resume_document
from ..typeset.sheet import render_sheet_document
from .html_document import FooterContext
from .pdf_output import _copy_pdf_with_metadata
from .quality import _check_cancel, _enforce_quality_issue
from .remote_images import embed_remote_images

PRODUCER = "Mardas Folio Typesetter + pypdf"


def is_resume(result: MarkdownRenderResult) -> bool:
    return result.layout.startswith("resume:")


def render_native_pdf(
    result: MarkdownRenderResult,
    options: PdfOptions,
    *,
    workdir: Path,
    title: str,
    footer: FooterContext,
    metadata: dict[str, str],
    outline: list[OutlineSourceEntry],
) -> int:
    """Typeset ``result`` into ``options.output_path``; returns the page count."""
    _validate_fonts(options)
    _check_font_folder(options)
    result = embed_remote_images(result, options)
    if result.sheet is not None:
        compose = render_sheet_document
    elif is_resume(result):
        compose = render_resume_document
    else:
        compose = render_document
    document = compose(result, options, title=title, footer=footer)
    _check_cancel(options)
    _record_warnings(options, document.warnings)
    for category, status, message, details in document.records:
        options.quality_log.record(category, status, message, details=details)
    content = workdir / "content.pdf"
    content.write_bytes(document.data)
    _copy_pdf_with_metadata(
        content,
        options.output_path,
        {**metadata, "/Producer": PRODUCER},
        outline,
        outline_start_page=document.cover_pages,
        page_label_lang=footer.lang,
        quality_options=options,
    )
    options.quality_log.record(
        "typesetting",
        "passed",
        f"The native typesetter set {document.page_count} pages.",
        details={
            "pages": document.page_count,
            "cover_pages": document.cover_pages,
            "timings_ms": {key: round(value * 1000) for key, value in document.timings.items()},
        },
    )
    return document.page_count


def _validate_fonts(options: PdfOptions) -> None:
    if not options.required_fonts:
        return
    available = {family.casefold() for family in library_for(options).families}
    missing = [name for name in options.required_fonts if name.casefold() not in available]
    details = {"required_fonts": list(options.required_fonts), "missing": missing}
    if missing:
        _enforce_quality_issue(
            options,
            category="fonts",
            policy=options.font_error_policy or "warn",
            message=f"Required publication fonts are unavailable: {', '.join(missing)}",
            details=details,
            error_type=FontValidationError,
        )
        return
    options.quality_log.record(
        "fonts", "passed", "Required publication fonts are available.", details=details
    )


def _check_font_folder(options: PdfOptions) -> None:
    """Say so when ``font_dir`` adds nothing; the bundled families are used either way."""
    folder = options.font_dir
    if not folder:
        return
    if not Path(folder).expanduser().is_dir():
        message = "The font folder was not found; the bundled fonts are used."
    elif not library_for(options).fallbacks:
        message = "The font folder holds no font that may be embedded; the bundled fonts are used."
    else:
        return
    # The folder's own name only: a full path would carry the author's directory layout.
    options.quality_log.record("fonts", "warning", message, details={"folder": Path(folder).name})
    warnings.warn(f"{message} ({Path(folder).name})", RuntimeWarning, stacklevel=3)


def _record_warnings(options: PdfOptions, issues: list[tuple[str, str]]) -> None:
    math = [message for category, message in issues if category == "math"]
    if math:
        _enforce_quality_issue(
            options,
            category="math",
            policy=options.math_error_policy or "warn",
            message=math[0] if len(math) == 1 else f"{len(math)} formulas need attention.",
            details={"issues": math},
            error_type=MathJaxRenderError,
        )
    for category, message in issues:
        if category != "math":
            options.quality_log.record(category, "warning", message)
