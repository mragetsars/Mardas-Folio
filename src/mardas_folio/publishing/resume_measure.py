"""Measure how a résumé prints: its page count and, with one-page fitting, the scale it takes.

The answer comes from the same layout and fitting search as the exported PDF, so the editor
can say "prints on one page at 9.4 pt" as a fact rather than an estimate. Nothing is written
to disk and no browser is involved.
"""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any

from ..render_contracts import PdfOptions
from .design_context import appearance_options, footer_context, resolved_appearance

if TYPE_CHECKING:
    from .render_session import RenderSession


def resume_layout_request(
    options: PdfOptions, content: str, *, session: RenderSession | None
) -> dict[str, Any]:
    """Serve ``resume.measure`` for an unsaved résumé buffer."""
    from ..resume import render_resume
    from ..source_documents import document_options
    from ..typeset.resume import measure_resume
    from .quality import _check_cancel, prepare_quality_options

    del session  # kept for the request handler's signature; layout needs no worker state
    options = replace(
        document_options(options), cover=False, toc=False, quality_report=None, debug_html=None
    )
    options = prepare_quality_options(options)
    _check_cancel(options)
    result = render_resume(content, source_path=options.input_path)
    options = appearance_options(options, resolved_appearance(result.metadata, options))
    title = options.title or result.title
    footer = footer_context(result, options, str(title))
    measured = measure_resume(
        result, options, direction=footer.document_direction, lang=footer.lang
    )
    _check_cancel(options)
    return measured
