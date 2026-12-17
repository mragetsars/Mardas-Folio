"""Assemble a complete, editable XeLaTeX document from composed publication semantics."""

from __future__ import annotations

import hashlib
import mimetypes
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup, Tag

from ..markdown import MarkdownRenderResult
from ..page_geometry import page_geometry
from ..render_contracts import PdfOptions, WatermarkOptions
from ..resume_assets import PublishedWatermark, ResumeImage
from ..sheet import Sheet
from ..typeset.document import cover_content, theme_for
from ..typeset.fonts import library_for
from ..typeset.htmlflow import LayoutBuilder
from ..typeset.paragraph import Composer
from ..typeset.theme import MM, Theme, css_percentage, length_pt
from . import latex_resume, web_design
from . import latex_text as text
from .design_context import footer_context
from .latex_assets import AssetStore, DiagramRenderer
from .latex_design import LatexDesign, logo_asset, syntax_definitions
from .latex_preamble import PREAMBLE_MACROS
from .latex_sheet import SHEET_PREAMBLE, build_sheet_pages
from .latex_writer import LatexWriter
from .remote_images import embed_remote_images

_PDF_UNSAFE = re.compile(r"[\\{}$%#&_^~]")
_CLASS_SIZES = (10, 11, 12)


@dataclass(frozen=True)
class LatexOutput:
    """A ``.tex`` source together with the companion files it includes."""

    source: str
    assets: dict[str, bytes]
    directory: str
    warnings: tuple[str, ...]
    # The typefaces staged in the companion folder, by family.
    fonts: tuple[str, ...] = ()


def asset_directory(stem: str) -> str:
    """Name the companion directory without spaces or characters TeX paths dislike."""
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", stem).strip("-_")
    if slug != stem:
        slug = f"{slug or 'document'}-{hashlib.sha256(stem.encode()).hexdigest()[:6]}"
    return f"{slug}-assets"


def document_direction(
    result: MarkdownRenderResult,
    options: PdfOptions,
    sample: str,
    *,
    composition_direction: object = None,
) -> text.Direction:
    for declared in (options.document_direction, composition_direction, result.metadata.get("dir")):
        if declared in {"ltr", "rtl"}:
            return "rtl" if declared == "rtl" else "ltr"
    return text.majority_direction(sample)


def _pdf_text(value: object) -> str:
    return _PDF_UNSAFE.sub(" ", text.plain(str(value or "")))


def _author_names(metadata: dict[str, Any]) -> list[str]:
    names = []
    for entry in metadata.get("authors") or []:
        name = entry.get("name") if isinstance(entry, dict) else entry
        if name:
            names.append(str(name))
    if not names and metadata.get("author"):
        names.append(str(metadata["author"]))
    return names


def _document_watermark(options: WatermarkOptions) -> PublishedWatermark | None:
    """The export's own watermark, as the PDF draws it: an image at its width, or words."""
    if not options.enabled:
        return None
    width = length_pt(options.width, 105 * MM) / MM
    opacity = float(options.opacity)
    image = None
    if options.image:
        path = Path(options.image)
        mime = mimetypes.guess_type(str(path))[0] or ""
        try:
            data = path.read_bytes()
        except OSError:
            data = b""
        if data and mime in {"image/png", "image/jpeg"}:
            image = ResumeImage(path, mime, data, 0, 0)
    words = options.text
    if image is None and not words:
        return None
    return PublishedWatermark(image, words, opacity, width)


def _simple_title(metadata: dict[str, Any], title: str, base: text.Direction) -> str:
    authors = ", ".join(text.inline(name, base) for name in _author_names(metadata))
    lines = [rf"\begin{{center}}{{\LARGE\bfseries {text.inline(title, base)}\par}}"]
    if authors:
        lines.append(rf"\vspace{{0.5em}}{{\large {authors}\par}}")
    lines.append(r"\end{center}")
    return "\n".join(lines)


_VERBATIM = re.compile(r"(\\begin\{Verbatim\}.*?\\end\{Verbatim\})", re.DOTALL)


def _tidy_blank_lines(body: str) -> str:
    """Collapse runs of blank lines between blocks; inside code a blank line is content."""
    parts = _VERBATIM.split(body)
    return "".join(
        part if index % 2 else re.sub(r"\n{3,}", "\n\n", part) for index, part in enumerate(parts)
    )


def _geometry(options: PdfOptions, sheet: Sheet | None = None, theme: Theme | None = None) -> str:
    geometry = page_geometry(options)
    if sheet is not None:
        # Each Sheet page respecifies its own text area; the shared paper box must hold the largest.
        sizes = [sheet.layout_for(page).dimensions_mm for page in sheet.pages]
        geometry = {
            **geometry,
            "width_mm": max(width for width, _ in sizes),
            "height_mm": max(height for _, height in sizes),
        }
    footer = ""
    if theme is not None:
        # The native footer: its hairline a third of the bottom margin (at most 18 pt) under the
        # text, the footer's baseline 1.55 of its 7.6 pt size under the hairline.
        footer = f",footskip={min(theme.margin_bottom * 0.32, 18) + 7.6 * 1.55:.2f}pt"
    return (
        f"paperwidth={geometry['width_mm']}mm,paperheight={geometry['height_mm']}mm,"
        f"top={geometry['margin_top_mm']}mm,bottom={geometry['margin_bottom_mm']}mm,"
        f"left={geometry['margin_x_mm']}mm,right={geometry['margin_x_mm']}mm{footer}"
    )


def build_latex(
    result: MarkdownRenderResult,
    options: PdfOptions,
    *,
    book: bool = False,
    directory: str = "assets",
) -> LatexOutput:
    result = embed_remote_images(result, options)
    sheet = result.sheet
    body_soup = BeautifulSoup(
        result.reference_lists_html + result.body_html + result.bibliography_html, "html.parser"
    )
    identifiers = {str(tag["id"]) for tag in body_soup.find_all(id=True)}
    referenced = {
        str(tag["href"])[1:]
        for tag in body_soup.find_all("a", href=True)
        if str(tag["href"]).startswith("#")
    }
    footnotes = {
        str(item["id"]): body
        for item in body_soup.find_all("li", class_="footnote-item")
        if item.get("id") and isinstance(body := item.find("div", class_="footnote-body"), Tag)
    }
    title = options.title or result.title
    sample = body_soup.get_text()
    resume = result.is_resume
    resume_root = body_soup.select_one(".folio-resume") if resume else None
    base = document_direction(
        result,
        options,
        sample,
        composition_direction=resume_root.get("dir") if resume_root is not None else None,
    )
    lang = "fa" if base == "rtl" else "en"
    context = footer_context(result, options, title)
    theme = web_design.design_theme(result, options, direction=base, lang=lang)
    cover = None
    if options.cover and sheet is None and not resume:
        cover = cover_content(result, options, title, context)
    cover_text = ""
    if cover is not None:
        cover_text = " ".join(
            [cover.title, cover.subtitle, cover.eyebrow, cover.brand_name, cover.brand_footer]
            + cover.summary
            + [part for label, values in cover.details for part in (label, *values)]
        )
    rtl_text = base == "rtl" or text.has_rtl(title + sample + cover_text + context.metadata)
    assets = AssetStore(directory)
    photo = resume and body_soup.select_one(".folio-resume-photo") is not None
    watermark = result.publication_watermark if resume else None

    def diagram_builder() -> LayoutBuilder:
        diagram_theme = theme_for(result, options, direction=base, lang=lang)
        return LayoutBuilder(diagram_theme, composer=Composer(library_for(options)))

    # A table's columns take the widths the PDF measures for them, so its lines break alike.
    measure: list[LayoutBuilder] = []

    def table_widths(table: Tag) -> list[float]:
        if not measure:
            measure.append(LayoutBuilder(theme, composer=Composer(library_for(options))))
        return measure[0].table_widths(table)

    with DiagramRenderer(options, diagram_builder) as diagrams:
        writer = LatexWriter(
            base=base,
            book=book,
            targets=identifiers & referenced,
            footnotes=footnotes,
            assets=assets,
            diagrams=diagrams,
            sectioning=sheet is None,
            break_before_h1=options.h1_page_break,
            rtl_text=rtl_text,
            resume=resume,
            block_headings=sheet is None and not resume,
            table_widths=table_widths if sheet is None and not resume else None,
        )
        body = (
            build_sheet_pages(sheet, body_soup, options, writer.render, rtl_base=base == "rtl")
            if sheet is not None
            else writer.children(body_soup).strip()
        )
        body = _tidy_blank_lines(body)
        logo = None
        if cover is not None and cover.brand_mode == "full":
            logo = logo_asset(cover.brand_logo, assets, diagrams)
    columns = resume and r"\begin{FolioResumeColumns}" in body
    timeline = resume and r"\begin{FolioResumeTimeline}" in body
    metadata = result.metadata
    if options.author is not None:
        metadata = {**metadata, "authors": [], "author": options.author}
    body_size = options.body_size_pt
    size = min(_CLASS_SIZES, key=lambda candidate: abs(candidate - body_size))
    document_class = (
        rf"\documentclass[{size}pt,openany]{{book}}"
        if book
        else rf"\documentclass[{size}pt]{{article}}"
    )
    authors = ", ".join(_author_names(metadata))
    keywords = ", ".join(str(item) for item in metadata.get("keywords") or [])
    subject = _pdf_text(options.description or metadata.get("summary"))[:300]
    # One design: the typefaces, colours and measures are the theme the PDF is set with.
    persian = context.lang.lower().startswith("fa")
    design = LatexDesign(theme, options, assets, base=base, rtl_text=rtl_text, persian=persian)
    math = bool(re.search(r"\\\(|\\\[|\\begin\{(?:equation|align|gather|multline)", body))
    numbering = result.page_numbers
    running = sheet is None and not options.no_header_footer and numbering != "never"
    document_watermark = WatermarkOptions.from_options(options)
    if watermark is None:
        watermark = _document_watermark(document_watermark)
    setup = [
        "% !TeX program = xelatex",
        "% Generated by Mardas Folio. Compile with XeLaTeX, twice, to settle contents and links:",
        "%   xelatex document.tex && xelatex document.tex",
        "% The design is the PDF's: its typefaces are in the companion folder and its colours,",
        "% measures and layout are the named colours, lengths and macros below.",
        document_class,
        rf"\usepackage[{_geometry(options, sheet, theme if running else None)}]{{geometry}}",
        r"\usepackage{amsmath,amssymb,graphicx,array,longtable,booktabs,multirow}",
        r"\usepackage[table]{xcolor}",
        r"\usepackage{etoolbox,enumitem,fvextra,fancyhdr,refcount,truncate}",
        r"\usepackage[most]{tcolorbox}",
        # largestsep: a heading straight after another keeps the larger gap, as the PDF does.
        *(
            [r"\usepackage[largestsep]{titlesec}", r"\usepackage{titletoc}"]
            if sheet is None and not resume
            else []
        ),
        r"\usepackage[normalem]{ulem}",
        rf"\usepackage[unicode,pdftitle={{{_pdf_text(title)}}},"
        rf"pdfauthor={{{_pdf_text(authors)}}},pdfsubject={{{subject}}},"
        rf"pdfkeywords={{{_pdf_text(keywords)}}}]{{hyperref}}",
        r"\usepackage{tikz}",
        *([r"\usepackage{eso-pic}"] if watermark is not None else []),
        *([r"\usepackage{multicol}"] if columns else []),
        *([r"\usepackage{needspace,zref-savepos,zref-abspage}"] if timeline else []),
        *design.fonts(math=math),
        PREAMBLE_MACROS,
        design.colors(),
        design.macros(),
        design.tables(),
        syntax_definitions(theme),
    ]
    if resume or sheet is not None:
        leading = body_size * (1.4 if resume else options.body_leading)
        setup.append(
            r"\makeatletter"
            rf"\renewcommand\normalsize{{\@setfontsize\normalsize{{{body_size:g}bp}}"
            rf"{{{leading:g}bp}}\abovedisplayskip=0.8em plus 0.2em minus 0.4em"
            r"\belowdisplayskip=\abovedisplayskip}\makeatother"
        )
    else:
        setup.append(design.body())
        setup.append(design.headings(book=book))
    if resume:
        from ..typeset.resume import resume_palette

        setup.append(latex_resume.resume_preamble(resume_palette(theme)))
    if photo:
        setup.append(latex_resume.PHOTO_PREAMBLE)
    if columns:
        setup.append(latex_resume.COLUMNS_PREAMBLE)
    if timeline:
        setup.append(latex_resume.TIMELINE_PREAMBLE)
    watermark_background = ""
    if watermark is not None:
        image = watermark.image
        path = assets.raster(image.mime, image.data) if image is not None else None
        percentage = (
            css_percentage(document_watermark.width)
            if path is not None and watermark is not result.publication_watermark
            else None
        )
        resources, watermark_background = design.watermark(
            words=text.inline(watermark.text or "", base),
            image=path,
            opacity=watermark.opacity,
            width_mm=watermark.width_mm,
            relative_width=percentage / 100 if percentage is not None else None,
        )
        setup.append(resources)
    warnings = set(writer.warnings | assets.warnings)
    if resume and body_soup.select_one(".folio-resume-layout-tags"):
        warnings.add("XeLaTeX lays out skill tags as editable lists.")
    if sheet is not None:
        warnings.add(
            "XeLaTeX checks the Sheet grid at compile time. If a page cannot fit its grid, "
            "the compiler reports that page and lays out its cells in reading order."
        )
    if result.fit_single_page and resume and latex_resume.can_fit(body):
        fit_setup, body = latex_resume.one_page_fit(body, size)
        setup.append(fit_setup)
        warnings.add(
            "XeLaTeX fits this résumé on one page while it compiles and names the scale it "
            "chose in its log. The fit is decided by the compiler, not confirmed by this export."
        )
    elif result.fit_single_page:
        warnings.add(
            "One-page fitting is measured only in PDF output; this LaTeX source keeps the "
            "template's normal size."
        )
    # A document may own its page-number policy: "never", or "auto" (only when it has several pages).
    if sheet is not None:
        setup.append(SHEET_PREAMBLE)
    elif not running:
        setup.append(r"\pagestyle{empty}")
    else:
        setup.append(
            design.footer(
                title=text.inline(context.title, base, explicit=rtl_text, european=True),
                meta=text.inline(context.metadata, base, explicit=rtl_text, european=True),
                persian=persian,
                numbering=numbering,
            )
        )
    front: list[str] = [r"\begin{document}", r"\normalsize"]
    if cover is not None:
        # Every cover line is a paragraph of its own: nothing before it makes a date Arabic.
        front.append(
            design.cover(cover, lambda value: text.inline(value, base, european=True), logo)
        )
    if watermark_background:
        front.append(watermark_background)
    if sheet is None:
        if cover is None and options.title and body_soup.select_one(".folio-note-title") is None:
            front.append(_simple_title(metadata, title, base))
        toc_title = BeautifulSoup(result.toc_html, "html.parser").find("h2")
        if result.toc_html and result.toc_entries:
            depth = max(0, min(5, options.toc_depth - (1 if book else 0)))
            if isinstance(toc_title, Tag) and toc_title.get_text(strip=True):
                heading = text.inline(toc_title.get_text(" ", strip=True), base)
                front.append(rf"\renewcommand{{\contentsname}}{{{heading}}}")
            front.append(rf"\setcounter{{tocdepth}}{{{depth}}}\tableofcontents\clearpage")
    return LatexOutput(
        source="\n".join([*setup, *front, "", body, "", r"\end{document}", ""]),
        assets=assets.files,
        directory=directory,
        warnings=tuple(sorted(warnings)),
        fonts=tuple(sorted(design.families)),
    )
