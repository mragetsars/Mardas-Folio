"""Measure how a résumé prints: its page count and, with one-page fitting, the scale it takes.

The answer comes from the same composition, stylesheet, fonts and Chromium print layout as the
exported PDF, and from the same fitting search, so the editor can say "prints on one page at
9.4 pt" as a fact rather than an estimate. Nothing is written to disk.
"""

from __future__ import annotations

from dataclasses import replace
from io import BytesIO
from typing import TYPE_CHECKING, Any

from ..page_geometry import _playwright_page_size_kwargs
from ..render_contracts import PdfOptions
from .html_document import _apply_resolved_appearance, build_html
from .resume_fit import _SET_SCALE, MIN_FONT_PT, SMALLEST_TEXT_RATIO, FitOutcome, fit_to_one_page

if TYPE_CHECKING:
    from .browser_session import RenderSession


def resume_layout_request(
    options: PdfOptions, content: str, *, session: RenderSession | None
) -> dict[str, Any]:
    """Serve ``resume.measure`` for an unsaved résumé buffer."""
    from pypdf import PdfReader

    from ..engine_errors import EngineError
    from ..quality import RenderQualityError
    from ..resume import render_resume
    from ..source_documents import document_options
    from .browser_session import _render_page
    from .quality import _check_cancel, _resolve_quality_options

    options = replace(
        document_options(options), cover=False, toc=False, quality_report=None, debug_html=None
    )
    _resolve_quality_options(options)
    _check_cancel(options)
    result = render_resume(content, source_path=options.input_path)
    _apply_resolved_appearance(result.metadata, options)
    html_text = build_html(
        result, options, include_cover=False, include_content=True, include_watermark=True
    )
    pdf_kwargs: dict[str, Any] = {
        "print_background": True,
        "prefer_css_page_size": True,
        "margin": {"top": "0", "right": "0", "bottom": "0", "left": "0"},
        **_playwright_page_size_kwargs(options.page_size),
    }
    try:
        with _render_page(options, session) as (page, _reused):
            _check_cancel(options)
            page.set_content(html_text, wait_until="load")
            page.evaluate("() => document.fonts && document.fonts.ready")
            page.emulate_media(media="print")

            def count_pages() -> int:
                _check_cancel(options)
                data = page.pdf(**pdf_kwargs)
                _check_cancel(options)
                return len(PdfReader(BytesIO(data)).pages)

            if result.fit_single_page:
                outcome = fit_to_one_page(page, count_pages)
            else:
                base_pt = float(page.evaluate(_SET_SCALE, 1.0) or 0)
                outcome = FitOutcome(1.0, count_pages(), base_pt)
    except (OSError, RenderQualityError) as exc:
        raise EngineError(str(exc), code="MARDAS-RESUME-MEASURE-FAILED") from exc
    return {
        "fit": "one-page" if result.fit_single_page else "none",
        "pages": outcome.pages,
        "scale": outcome.scale,
        "base_pt": round(outcome.base_pt, 2),
        "font_pt": outcome.font_pt,
        "smallest_text_pt": round(outcome.font_pt * SMALLEST_TEXT_RATIO, 2),
        "minimum_text_pt": MIN_FONT_PT,
        "fits": outcome.fits,
    }
