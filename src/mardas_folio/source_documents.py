"""Load supported document sources and compose their publication content."""

from __future__ import annotations

import html
import json
from dataclasses import replace
from pathlib import Path

from .document_store import read_text_document
from .markdown import (
    MarkdownInputError,
    MarkdownRenderResult,
    render_markdown_file,
    render_markdown_text,
)
from .render_contracts import PdfOptions


def document_type(options: PdfOptions, content: str | None = None) -> str:
    path = Path(options.input_path)
    name = path.name.casefold()
    if name.endswith(".sheet.json"):
        return "sheet"
    if (
        path.suffix.casefold() == ".json"
        and not name.endswith(".resume.json")
        and content is not None
    ):
        try:
            source = json.loads(content.removeprefix(chr(0xFEFF)))
        except (ValueError, RecursionError):
            pass  # The format parser reports detailed source errors.
        else:
            if isinstance(source, dict) and source.get("type") == "mardas-folio-sheet":
                return "sheet"
    return {".txt": "note", ".json": "resume"}.get(path.suffix.casefold(), "article")


def document_options(options: PdfOptions, content: str | None = None) -> PdfOptions:
    kind = document_type(options, content)
    if kind == "article":
        return options
    return replace(
        options,
        cover=False,
        no_header_footer=options.no_header_footer or kind == "sheet",
        toc=False,
        toc_page_break=False,
        h1_page_break=False,
        unsafe_html=False,
        no_mathjax=options.no_mathjax or kind == "note",
    )


def prepare_document_source(
    options: PdfOptions, content: str | None = None
) -> tuple[PdfOptions, str | None]:
    """Apply type-specific settings to the same JSON snapshot used for publication."""
    if content is None and Path(options.input_path).suffix.casefold() == ".json":
        content = read_text_document(options.input_path)["content"]
    return document_options(options, content), content


def compose_source(options: PdfOptions, content: str | None = None) -> MarkdownRenderResult:
    kind = document_type(options)
    if kind != "article":
        if content is None:
            content = read_text_document(options.input_path)["content"]
        assert content is not None
        kind = document_type(options, content)
        if kind == "note":
            title = options.title or ""
            heading = f'<h1 class="folio-note-title">{html.escape(title)}</h1>' if title else ""
            direction = options.document_direction
            if direction not in {"ltr", "rtl"}:
                direction = "auto"
            alignment = options.paragraph_align
            if alignment not in {"start", "end", "left", "right", "center", "justify"}:
                alignment = "start"
            return MarkdownRenderResult(
                layout="note",
                body_html=(
                    f'{heading}<pre class="folio-note" dir="{direction}">'
                    f"<span>{html.escape(content)}</span></pre>"
                ),
                title=title or Path(options.input_path).stem,
                publication_css=(
                    ".folio-note[dir=auto] { unicode-bidi: plaintext; }"
                    ".folio-note { white-space: pre-wrap; overflow-wrap: anywhere; "
                    f"font: inherit; text-align: {alignment}; margin: 0; border: 0; padding: 0; "
                    "background: transparent; color: inherit; break-inside: auto; }"
                ),
            )
        try:
            if kind == "sheet":
                from .publishing.sheet_composition import compose_sheet
                from .sheet import parse_sheet

                return compose_sheet(parse_sheet(content), options)

            from .resume import render_resume

            return render_resume(content, source_path=options.input_path)
        except (ValueError, RecursionError) as exc:
            raise MarkdownInputError(str(exc)) from exc

    settings = {
        "toc": options.toc,
        "toc_depth": options.toc_depth,
        "appearance_style": options.style,
        "appearance_mode": options.mode,
        "language": options.document_language,
        "unsafe_html": options.unsafe_html,
        "allow_remote_images": options.allow_remote_assets,
        "references_enabled": options.references_enabled,
        "numbering_scope": options.numbering_scope,
        "list_of_figures": options.list_of_figures,
        "list_of_tables": options.list_of_tables,
        "list_of_equations": options.list_of_equations,
        "list_of_listings": options.list_of_listings,
        "citations_enabled": options.citations_enabled,
        "bibliography_sources": options.bibliography_sources or None,
        "citation_style": options.citation_style,
        "bibliography_title": options.bibliography_title,
        "bibliography_include_uncited": options.bibliography_include_uncited,
    }
    if content is None:
        return render_markdown_file(options.input_path, **settings)
    return render_markdown_text(content, source_path=options.input_path, **settings)
