"""Assemble a complete, editable XeLaTeX document from composed publication semantics."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from typing import Any

from bs4 import BeautifulSoup, Tag

from ..appearance import PALETTES, resolve_appearance
from ..markdown import MarkdownRenderResult
from ..page_geometry import page_geometry
from ..render_contracts import PdfOptions
from ..sheet import Sheet
from ..typeset.document import theme_for
from ..typeset.fonts import library_for
from ..typeset.htmlflow import LayoutBuilder
from ..typeset.paragraph import Composer
from . import latex_resume
from . import latex_text as text
from .latex_assets import AssetStore, DiagramRenderer
from .latex_code import style_definitions
from .latex_preamble import PREAMBLE_MACROS, font_setup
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


def _title_page(metadata: dict[str, Any], title: str, base: text.Direction) -> str:
    def part(value: object) -> str:
        return text.inline(str(value), base) if value else ""

    authors = r" \\ ".join(part(name) for name in _author_names(metadata))
    lines = [r"\begin{titlepage}", r"\centering", r"\vspace*{0.14\textheight}"]
    if metadata.get("cover_label"):
        lines.append(rf"{{\large\scshape {part(metadata['cover_label'])}\par}}\vspace{{1.4em}}")
    lines.append(rf"{{\Huge\bfseries {part(title)}\par}}")
    if metadata.get("subtitle"):
        lines.append(rf"\vspace{{0.8em}}{{\LARGE {part(metadata['subtitle'])}\par}}")
    if authors:
        lines.append(rf"\vspace{{2.2em}}{{\Large {authors}\par}}")
    details = [
        part(metadata.get(key)) for key in ("institution", "course") if metadata.get(key)
    ] + [part(metadata.get(key)) for key in ("version", "status", "date") if metadata.get(key)]
    if details:
        lines.append(r"\vspace{1.4em}{\large " + r" \\ ".join(details) + r"\par}")
    summary = str(metadata.get("summary") or "").strip()
    if summary:
        lines.append(r"\vfill\begin{minipage}{0.82\linewidth}\small\noindent{} " + part(summary))
        lines.append(r"\end{minipage}\vspace*{0.06\textheight}")
    else:
        lines.append(r"\vfill")
    lines.append(r"\end{titlepage}")
    return "\n".join(lines)


def _simple_title(metadata: dict[str, Any], title: str, base: text.Direction) -> str:
    authors = ", ".join(text.inline(name, base) for name in _author_names(metadata))
    lines = [rf"\begin{{center}}{{\LARGE\bfseries {text.inline(title, base)}\par}}"]
    if authors:
        lines.append(rf"\vspace{{0.5em}}{{\large {authors}\par}}")
    lines.append(r"\end{center}")
    return "\n".join(lines)


def _geometry(options: PdfOptions, sheet: Sheet | None = None) -> str:
    geometry = page_geometry(options)
    if sheet is not None:
        # Each Sheet page respecifies its own text area; the shared paper box must hold the largest.
        sizes = [sheet.layout_for(page).dimensions_mm for page in sheet.pages]
        geometry = {
            **geometry,
            "width_mm": max(width for width, _ in sizes),
            "height_mm": max(height for _, height in sizes),
        }
    return (
        f"paperwidth={geometry['width_mm']}mm,paperheight={geometry['height_mm']}mm,"
        f"top={geometry['margin_top_mm']}mm,bottom={geometry['margin_bottom_mm']}mm,"
        f"left={geometry['margin_x_mm']}mm,right={geometry['margin_x_mm']}mm"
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
    resume = result.layout.startswith("resume:")
    resume_root = body_soup.select_one(".folio-resume") if resume else None
    base = document_direction(
        result,
        options,
        sample,
        composition_direction=resume_root.get("dir") if resume_root is not None else None,
    )
    rtl_text = base == "rtl" or text.has_rtl(title + sample)
    assets = AssetStore(directory)
    photo = resume and body_soup.select_one(".folio-resume-photo") is not None
    watermark = result.publication_watermark if resume else None

    def diagram_builder() -> LayoutBuilder:
        theme = theme_for(result, options, direction=base, lang="fa" if base == "rtl" else "en")
        return LayoutBuilder(theme, composer=Composer(library_for(options)))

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
        )
        body = (
            build_sheet_pages(sheet, body_soup, options, writer.render, rtl_base=base == "rtl")
            if sheet is not None
            else writer.children(body_soup).strip()
        )
    body = re.sub(r"\n{3,}", "\n\n", body)
    columns = resume and r"\begin{FolioResumeColumns}" in body
    timeline = resume and r"\begin{FolioResumeTimeline}" in body
    appearance = resolve_appearance(style=options.style, mode=options.mode)
    metadata = result.metadata
    if options.author is not None:
        metadata = {**metadata, "authors": [], "author": options.author}
    template = result.layout.partition(":")[2]
    body_size = options.body_size_pt * (latex_resume.size_factor(template) if resume else 1)
    size = min(_CLASS_SIZES, key=lambda candidate: abs(candidate - body_size))
    document_class = (
        rf"\documentclass[{size}pt,openany]{{book}}"
        if book
        else rf"\documentclass[{size}pt]{{article}}"
    )
    authors = ", ".join(_author_names(metadata))
    keywords = ", ".join(str(item) for item in metadata.get("keywords") or [])
    subject = _pdf_text(options.description or metadata.get("summary"))[:300]
    setup = [
        "% !TeX program = xelatex",
        "% Generated by Mardas Folio. Compile with XeLaTeX, twice, to settle contents and links:",
        "%   xelatex document.tex && xelatex document.tex",
        "% Required packages: geometry, fontspec, polyglossia, amsmath, amssymb, graphicx, xcolor,",
        "% longtable, booktabs, multirow, array, enumitem, fvextra, framed, ulem, fancyhdr, hyperref.",
        document_class,
        rf"\usepackage[{_geometry(options, sheet)}]{{geometry}}",
        r"\usepackage{fontspec}",
        r"\usepackage{amsmath,amssymb,graphicx,xcolor,array,longtable,booktabs,multirow}",
        r"\usepackage{enumitem,fvextra,framed,fancyhdr}",
        r"\usepackage[normalem]{ulem}",
        rf"\usepackage[hidelinks,unicode,pdftitle={{{_pdf_text(title)}}},"
        rf"pdfauthor={{{_pdf_text(authors)}}},pdfsubject={{{subject}}},"
        rf"pdfkeywords={{{_pdf_text(keywords)}}}]{{hyperref}}",
        *([r"\usepackage{tikz}"] if photo or watermark is not None else []),
        *([r"\usepackage{eso-pic}"] if watermark is not None else []),
        *([r"\usepackage{multicol}"] if columns else []),
        *([r"\usepackage{needspace}"] if timeline else []),
        *font_setup(options, base=base, rtl_text=rtl_text),
        PREAMBLE_MACROS,
        style_definitions(appearance.mode == "dark"),
    ]
    leading = body_size * (latex_resume.leading(template) if resume else options.body_leading)
    setup.append(
        r"\makeatletter"
        rf"\renewcommand\normalsize{{\@setfontsize\normalsize{{{body_size:g}bp}}"
        rf"{{{leading:g}bp}}\abovedisplayskip=0.8em plus 0.2em minus 0.4em"
        r"\belowdisplayskip=\abovedisplayskip}\makeatother"
    )
    if resume:
        accent = PALETTES.get(appearance.palette, PALETTES["blue"])["accent"].lstrip("#")
        setup.append(latex_resume.resume_preamble(template, accent.upper()))
    if photo:
        setup.append(latex_resume.PHOTO_PREAMBLE)
    if columns:
        setup.append(latex_resume.COLUMNS_PREAMBLE)
    if timeline:
        setup.append(latex_resume.TIMELINE_PREAMBLE)
    if watermark is not None:
        image = watermark.image
        if image is not None and (path := assets.raster(image.mime, image.data)) is not None:
            mark = rf"\includegraphics[width={watermark.width_mm}mm,height=.38\paperheight,keepaspectratio]{{{path}}}"
        else:
            mark = rf"\resizebox{{{watermark.width_mm}mm}}{{!}}{{\bfseries {text.inline(watermark.text, base)}}}"
        setup.append(
            "% The watermark is a background, repeated on each page.\n"
            r"\AddToShipoutPictureBG{\AtPageCenter{\makebox(0,0){"
            r"\begin{tikzpicture}"
            rf"\node[rotate=22,opacity={watermark.opacity:g},inner sep=0pt] {{{mark}}};"
            r"\end{tikzpicture}}}}"
        )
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
    numbering = result.page_numbers
    if sheet is not None:
        setup.append(SHEET_PREAMBLE)
    elif options.no_header_footer or numbering == "never":
        setup.append(r"\pagestyle{empty}")
    else:
        # A page can end inside a language environment; the number must not inherit its font.
        number = r"\textenglish{\thepage}" if rtl_text else r"\thepage"
        if numbering == "auto":
            # Set from the previous run's \label, so it settles on the second compile.
            number = rf"\ifnum\getpagerefnumber{{foliolast}}>1 {number}\fi"
            setup.append(r"\AtEndDocument{\label{foliolast}}")
        setup.append(
            rf"\newcommand{{\foliopage}}{{{number}}}"
            r"\pagestyle{fancy}\fancyhf{}\renewcommand{\headrulewidth}{0pt}"
            r"\fancyfoot[C]{\small\foliopage}\fancypagestyle{plain}{\fancyhf{}"
            r"\renewcommand{\headrulewidth}{0pt}\fancyfoot[C]{\small\foliopage}}"
        )
    front: list[str] = [r"\begin{document}", r"\normalsize"]
    if sheet is None:
        if options.cover:
            front.append(_title_page(metadata, title, base))
        elif options.title and body_soup.select_one(".folio-note-title") is None:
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
    )
