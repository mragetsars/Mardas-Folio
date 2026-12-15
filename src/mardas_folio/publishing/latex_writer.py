"""Translate the engine's semantic HTML into XeLaTeX body source."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from bs4 import Tag
from bs4.element import Comment, NavigableString

from ..resume_assets import PHOTO_SIZES
from ..typeset.theme import callout_style
from . import latex_text as text
from .latex_assets import AssetStore, DiagramRenderer, decode_data_uri
from .latex_code import render_code
from .latex_math import extract_formula
from .latex_resume import RESUME_LINES
from .latex_tables import render_table
from .latex_text import Direction

_SECTIONS = ("section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph")
_SAFE_HREF = re.compile(r"(?:https?://|mailto:)[^\s\\{}^|<>\"`]+\Z", re.IGNORECASE)
_SAFE_TEL = re.compile(r"tel:\+?[0-9(). -]+\Z", re.IGNORECASE)
_SPACE = re.compile(r"[ \t\r\n\f]+")
_CODE_SEPARATOR = re.compile(r"(?<=[A-Za-z0-9])[-_./:](?=[A-Za-z0-9])")
_ADDRESS = re.compile(r"(?:https?://|mailto:|www\.)\S{12,}")
_WRAPPERS = {
    "strong": r"\textbf{",
    "b": r"\textbf{",
    "em": r"\emph{",
    "i": r"\emph{",
    "cite": r"\emph{",
    "u": r"\uline{",
    "ins": r"\uline{",
    "s": r"\sout{",
    "del": r"\sout{",
    "sup": r"\textsuperscript{",
    "sub": r"\textsubscript{",
    "mark": r"\foliomark{",
    "kbd": r"\foliokbd{",
}
_SKIPPED = {"script", "style", "template", "head", "title", "meta", "link"}
_SKIPPED_CLASSES = {
    "heading-anchor",
    "footnote-backref",
    "footnote-backrefs",
    "md2pdf-bib-backref",
    "md2pdf-caption-label",
    "md2pdf-equation-number",
}
_MAX_LIST_DEPTH = 4
# In a right-to-left document the stylesheet sets a block with Persian punctuation right to left
# whatever its dir says (body.md2pdf-dir-rtl .persian-punctuation outranks [dir]), so a Persian
# sentence that opens with a Latin name reads right to left on screen and must here too.
_RTL_PUNCTUATION = frozenset({"persian-punctuation", "rtl-ascii-punctuation"})


class LatexWriter:
    """Convert one parsed HTML document, element by element, into LaTeX text."""

    def __init__(
        self,
        *,
        base: Direction,
        book: bool,
        targets: set[str],
        footnotes: dict[str, Tag],
        assets: AssetStore,
        diagrams: DiagramRenderer | None,
        sectioning: bool = True,
        break_before_h1: bool = False,
        rtl_text: bool = False,
        resume: bool = False,
        block_headings: bool = False,
        table_widths: Callable[[Tag], list[float]] | None = None,
    ) -> None:
        self.base: Direction = base
        self.rtl_text = rtl_text
        self.resume = resume
        # The PDF's column widths for a table, padding included, across the text block.
        self.table_widths = table_widths
        # The design sets every heading level as a block of its own, so the low levels need no
        # empty line to stop them running into their paragraph.
        self.block_headings = block_headings
        # Targets a list of figures or tables prints the page of.
        self.page_labels: set[str] = set()
        self._explicit = 0
        self.book = book
        self.targets = targets
        self.footnotes = footnotes
        self.assets = assets
        self.diagrams = diagrams
        self.sectioning = sectioning
        self.break_before_h1 = break_before_h1
        self.warnings: set[str] = set()
        self._pending: list[str] = []
        self._flat = 0
        self._european = 0
        self._ambient: Direction = base
        self._lists = 0
        self._timeline_index = 0
        self._seen_h1 = False
        self._footnotes_used: set[str] = set()

    # -- shared helpers --------------------------------------------------------------------
    @staticmethod
    def label(identifier: str) -> str:
        return "folio-" + hashlib.sha256(identifier.encode("utf-8")).hexdigest()[:20]

    def anchor(self, node: Tag, *, inline: bool = False, vertical: bool = False) -> str:
        """Return a PDF link target for ``node``; block targets wait for the next paragraph."""
        identifier = node.get("id")
        if not identifier or str(identifier) not in self.targets:
            return ""
        command = "foliotarget" if vertical else "hypertarget"
        name = self.label(str(identifier))
        target = rf"\{command}{{{name}}}" + ("" if vertical else "{}")
        if str(identifier) in self.page_labels:
            target += rf"\label{{{name}}}"
        if inline:
            return target
        self._pending.append(target)
        return ""

    @property
    def verbatim_ok(self) -> bool:
        """Verbatim environments cannot live in macro arguments, cells or Sheet boxes."""
        return self.sectioning and not self._flat

    def flush(self) -> str:
        pending, self._pending = "".join(self._pending), []
        return pending

    def children(self, node: Tag) -> str:
        return "".join(self.render(child) for child in node.children)

    def flat(self, node: Tag) -> str:
        """Render content that must not open paragraph-level environments (cells, notes)."""
        self._flat += 1
        try:
            return self.children(node)
        finally:
            self._flat -= 1

    def direction(self, node: Tag) -> Direction:
        if self.base == "rtl" and _RTL_PUNCTUATION.intersection(node.get("class") or ()):
            return "rtl"
        declared = str(node.get("dir") or "").casefold()
        if declared in {"ltr", "rtl"}:
            return "rtl" if declared == "rtl" else "ltr"
        return text.dominant_direction(node.get_text())

    @contextmanager
    def scope(self, direction: Direction) -> Iterator[Direction]:
        """Typeset a block in ``direction``; yields the direction that surrounds it."""
        outer = self._ambient
        if not self._flat:
            self._ambient = direction
        try:
            yield outer
        finally:
            self._ambient = outer

    @contextmanager
    def explicit(self) -> Iterator[None]:
        """Mark every script run, for text that TeX will typeset somewhere else too."""
        self._explicit += 1
        try:
            yield
        finally:
            self._explicit -= 1

    def wrap(self, body: str, direction: Direction, outer: Direction) -> str:
        """Open a language environment only when the block leaves the surrounding direction."""
        if direction == outer or self._flat or not self.rtl_text:
            return body
        name = "persian" if direction == "rtl" else "english"
        return f"\n\\begin{{{name}}}\n{body.strip()}\n\\end{{{name}}}\n"

    def ltr_block(self, body: str) -> str:
        return self.wrap(body, "ltr", self._ambient)

    def inline(self, value: str) -> str:
        return text.inline(
            _SPACE.sub(" ", value),
            self._ambient,
            explicit=self._explicit > 0 and self.rtl_text,
            european=self._european > 0,
        )

    def _t_bdi(self, node: Tag) -> str:
        """An HTML isolate keeps its own direction inside a right-to-left line, as in the browser.

        A left-to-right isolate (a telephone number, an e-mail address) is set as English, the
        one scope in which XeLaTeX keeps its digits in order; a right-to-left one with no
        Arabic-script letter (a date range) keeps hyphenated dates whole, because nothing before
        them inside the isolate makes them Arabic numbers.
        """
        if not self.rtl_text or self._ambient != "rtl":
            return self.children(node)
        if self.direction(node) == "ltr":
            # Inside, Persian words ("HTML و CSS") switch back to Persian on their own.
            outer, self._ambient = self._ambient, "ltr"
            try:
                return r"\textenglish{" + self.children(node) + "}"
            finally:
                self._ambient = outer
        if text.has_rtl(node.get_text()):
            return self.children(node)
        self._european += 1
        try:
            return self.children(node)
        finally:
            self._european -= 1

    def caption(self, caption: Tag | None, owner: Tag | None = None) -> str:
        """A numbered caption keeps the number the publication already computed."""
        if not isinstance(caption, Tag) or not caption.get_text(strip=True):
            return ""
        label = caption.find("span", class_="md2pdf-caption-label")
        anchor = self.anchor(owner, inline=True) if owner is not None else ""
        with self.explicit():
            number = self.inline(label.get_text(" ", strip=True)) if isinstance(label, Tag) else ""
            title = self.flat(caption).strip()
        return rf"\foliocaption{{{self.flush()}{anchor}{number}}}{{{title}}}" + "\n"

    # -- dispatch --------------------------------------------------------------------------
    def render(self, node: object) -> str:
        if isinstance(node, Comment):
            return ""
        if isinstance(node, NavigableString):
            if node.parent is None or node.parent.name == "[document]":
                return ""
            return self.inline(str(node))
        if not isinstance(node, Tag):
            return ""
        name = node.name
        classes = set(node.get_attribute_list("class"))
        if name in _SKIPPED or classes & _SKIPPED_CLASSES:
            return ""
        if re.fullmatch(r"h[1-6]", name):
            return self._heading(node)
        special = self._special(node, name, classes)
        if special is not None:
            return special
        handler = getattr(self, f"_t_{name}", None)
        if handler is not None:
            return str(handler(node))
        wrapper = _WRAPPERS.get(name)
        if wrapper is not None:
            return f"{self.anchor(node, inline=True)}{wrapper}{self.children(node)}}}"
        return self.anchor(node, inline=True) + self.children(node)

    def _special(self, node: Tag, name: str, classes: set[str]) -> str | None:
        if self.resume and "folio-resume-masthead" in classes:
            return self._resume_masthead(node)
        if self.resume and "folio-resume-layout-columns" in classes:
            return self._resume_columns(node)
        if self.resume and "folio-resume-timeline" in classes:
            return self._resume_timeline(node)
        if "md2pdf-page-break" in classes:
            return "\n\n\\clearpage\n\n"
        if name == "section" and "footnotes" in classes:
            return ""
        if name == "sup" and "footnote-ref" in classes:
            return self._footnote(node)
        if name == "figure":
            if "code-block" in classes:
                return render_code(self, node)
            return self._equation(node) if "md2pdf-equation" in classes else self._figure(node)
        if name == "div" and "codehilite" in classes:
            return render_code(self, node)
        if "math" in classes:
            return self._math(node, display="display" in classes)
        if name == "blockquote" and "callout" in classes:
            return self._callout(node, classes)
        if name == "section" and "md2pdf-bibliography" in classes:
            return self._bibliography(node)
        if "md2pdf-reference-list" in classes:
            return self._reference_list(node)
        if "md2pdf-reference-list-number" in classes:
            return self.children(node) + r"\ "
        if name == "strong" and "callout-title" in classes:
            return ""
        return None

    # -- blocks ----------------------------------------------------------------------------
    def _t_p(self, node: Tag) -> str:
        direction = self.direction(node)
        with self.scope(direction) as outer:
            body = self.children(node).strip()
            if not body:
                return ""
            paragraph = self.flush() + self.anchor(node, inline=True) + body
            for name in node.get_attribute_list("class"):
                if name in RESUME_LINES:
                    paragraph = rf"\{RESUME_LINES[name]}{{{paragraph}}}"
        return "\n\n" + self.wrap(paragraph, direction, outer) + "\n\n"

    def _t_figcaption(self, node: Tag) -> str:
        return self._t_p(node)

    def _t_summary(self, node: Tag) -> str:
        return rf"\par\textbf{{{self.children(node).strip()}}}\par" + "\n"

    def _t_details(self, node: Tag) -> str:
        return "\n\n" + self.children(node) + "\n\n"

    def _t_hr(self, node: Tag) -> str:
        return "\n\n\\foliorule\n\n"

    def _t_br(self, node: Tag) -> str:
        return r"\newline{}" + "\n"

    def _t_blockquote(self, node: Tag) -> str:
        return f"\n\\begin{{quote}}\n{self.children(node).strip()}\n\\end{{quote}}\n"

    def _t_table(self, node: Tag) -> str:
        return render_table(self, node)

    def _t_pre(self, node: Tag) -> str:
        if "folio-note" in node.get_attribute_list("class"):
            return self._literal(node.get_text())
        return render_code(self, node)

    def _t_code(self, node: Tag) -> str:
        code = self._inline_code(_SPACE.sub(" ", node.get_text()))
        # A slash between two code identifiers is a natural line break, including
        # when each identifier is an isolated Latin phrase in a Persian paragraph.
        if isinstance(node.next_sibling, NavigableString) and node.next_sibling.startswith("/"):
            code += r"\allowbreak{}"
        return code

    def _inline_code(self, value: str) -> str:
        value = text.clean(value)
        if text.has_rtl(value) and not any(kind == "L" for kind, _ in text.runs(value)):
            # A purely RTL token has no LTR code syntax to isolate. Its script
            # font also supplies the direction mark and shaped decimal digits.
            return rf"\textpersian{{{text.escape(value, literal=True)}}}"
        breakable = (
            _CODE_SEPARATOR.sub(lambda match: match[0] + "\u2063", value)
            if len(value) > 12
            else value
        )
        # Box short identifiers. Let phrases and longer paths wrap at their normal breaks.
        chip = len(value) <= 14 and not any(c.isspace() for c in value)
        command = r"\foliocodechip" if chip and not self.resume else r"\foliocode"
        body = command + "{" + text.inline(text.breakable(breakable), "ltr", literal=True) + "}"
        isolate = self.rtl_text and (self._ambient == "rtl" or self._explicit > 0)
        return rf"\textenglish{{{body}}}" if isolate else body

    def _t_input(self, node: Tag) -> str:
        box = r"\foliochecked" if node.has_attr("checked") else r"\foliounchecked"
        # A task item's own box is its marker, hung in the margin before the item's text.
        item = node.find_parent("li")
        task = (
            item is not None
            and "task-list-item" in item.get_attribute_list("class")
            and item.find("input", attrs={"type": "checkbox"}) is node
        )
        return rf"\foliotask{{{box}}}" if task else rf"\foliotick{{{box}}}"

    def _t_img(self, node: Tag) -> str:
        return self._image(node)

    def _t_svg(self, node: Tag) -> str:
        return self._diagram(node)

    def _t_a(self, node: Tag) -> str:
        label = node.get_text()
        if _ADDRESS.fullmatch(label) and all(isinstance(c, NavigableString) for c in node.children):
            # A printed address has no spaces; without break points it runs past the margin,
            # most of all in a heading such as an ATS résumé entry title.
            breaks = _CODE_SEPARATOR.sub(lambda match: match[0] + "⁣", label)
            body = self.inline(text.breakable(breaks))
        else:
            body = self.children(node)
        href = str(node.get("href") or "")
        anchor = self.anchor(node, inline=True)
        if not body.strip():
            # Permalinks carry no text; an empty \hyperlink inside a heading repeats the title.
            return anchor
        if href.startswith("#") and href[1:] in self.targets:
            return rf"{anchor}\hyperlink{{{self.label(href[1:])}}}{{{body}}}"
        if _SAFE_HREF.fullmatch(href):
            return rf"{anchor}\href{{{text.escape_url(href)}}}{{{body}}}"
        if _SAFE_TEL.fullmatch(href):
            return rf"{anchor}\href{{{re.sub(r'[(). -]', '', href)}}}{{{body}}}"
        return anchor + body

    def _resume_masthead(self, node: Tag) -> str:
        photo = node.find("img", class_="folio-resume-photo")
        copy = node.find("div", class_="folio-resume-masthead-text")
        if not isinstance(photo, Tag) or not isinstance(copy, Tag):
            return self.children(node)
        decoded = decode_data_uri(str(photo.get("src") or ""))
        path = self.assets.raster(*decoded) if decoded is not None else None
        body = self.children(copy).strip()
        if path is None:
            return body
        size = PHOTO_SIZES.get(str(photo.get("data-resume-photo-size")), PHOTO_SIZES["medium"])
        start = int(photo.get("data-resume-photo-position") == "start")
        width, height = (int(str(photo.get(field) or "1")) for field in ("width", "height"))
        dimension = "height" if width > height else "width"
        classes = photo.get_attribute_list("class")
        rectangle = "(0,0) rectangle (1,1)"
        if "folio-resume-photo-circle" in classes:
            clip = "(0.5,0.5) circle (0.5)"
        elif "folio-resume-photo-rounded" in classes:
            clip = "[rounded corners=2.5mm] " + rectangle
        else:
            clip = rectangle
        image = rf"\FolioResumePhoto{{{path}}}{{{size}}}{{{dimension}}}{{{clip}}}"
        return rf"\FolioResumeMasthead{{{size}}}{{{start}}}{{{body}}}{{{image}}}"

    def _resume_columns(self, node: Tag) -> str:
        heading = node.find("h2", recursive=False)
        contents = node.find("div", class_="folio-resume-columns", recursive=False)
        if not isinstance(heading, Tag) or not isinstance(contents, Tag):
            return self.children(node)
        columns = str(contents.get("data-resume-columns", ""))
        if columns not in {"2", "3"}:
            return self.children(node)
        rtl = int(self._ambient == "rtl")
        return (
            f"\n\\begin{{FolioResumeColumns}}{{{columns}}}{{{rtl}}}{{{self.render(heading).strip()}}}\n"
            f"{self.children(contents).strip()}\n\\end{{FolioResumeColumns}}\n"
        )

    def _resume_timeline(self, node: Tag) -> str:
        period = node.find("p", class_="folio-resume-period", recursive=False)
        copy = node.find("div", class_="folio-resume-timeline-copy", recursive=False)
        if not isinstance(period, Tag) or not isinstance(copy, Tag):
            return self.children(node)
        parts = []
        for child in copy.children:
            if isinstance(child, Tag) and child.name == "h3":
                with self.explicit():
                    title = self.children(child).strip()
                parts.append(rf"\FolioTimelineTitle{{{title}}}" + "\n")
            else:
                parts.append(self.render(child))
        body = "".join(parts).strip()
        if period.find("br") or len(period.get_text()) > 60:
            # A free-form period can be as long as a prose paragraph. Keep it breakable.
            date_label = ""
            body = self.render(period).strip() + "\n" + body
        else:
            date_label = self.children(period).strip()
        if not body or body.startswith(r"\begin{itemize}"):
            body = r"\leavevmode\strut\par" + "\n" + body
        self._timeline_index += 1
        index = self._timeline_index
        before, after = node.find_previous_sibling(), node.find_next_sibling()
        previous = (
            index - 1
            if isinstance(before, Tag)
            and "folio-resume-timeline" in before.get_attribute_list("class")
            else 0
        )
        following = (
            index + 1
            if isinstance(after, Tag)
            and "folio-resume-timeline" in after.get_attribute_list("class")
            else 0
        )
        return (
            f"\n\\begin{{FolioResumeTimeline}}{{{date_label}}}"
            f"{{{index}}}{{{previous}}}{{{following}}}\n" + body + "\n\\end{FolioResumeTimeline}\n"
        )

    def _heading(self, node: Tag) -> str:
        direction = self.direction(node)
        with self.scope(direction) as outer, self.explicit():
            title = self.children(node).strip()
        if not title:
            return ""
        level = int(node.name[1]) - 1
        if not self.sectioning:
            # Sheet cells scale headings from the cell's own size, as the HTML grid does.
            scale = (1.55, 1.35, 1.15)[min(level, 2)]
            size = rf"\fontsize{{{scale:g}\FolioSheetSize}}{{{scale * 1.2:g}\FolioSheetSize}}\selectfont"
            body = rf"{self.flush()}{{\bfseries{size} {title}}}\par"
            return "\n\n" + self.wrap(body, direction, outer) + "\n\n"
        command = "chapter" if self.book and level == 0 else _SECTIONS[max(0, level - self.book)]
        plain = re.sub(r"[\\{}$%#&_^~]", " ", text.plain(node.get_text())).strip()
        prefix = ""
        if self.break_before_h1 and level == 0 and not self.book:
            prefix = "\\clearpage\n" if self._seen_h1 else ""
        self._seen_h1 = self._seen_h1 or level == 0
        anchor = self.anchor(node, inline=True, vertical=True)
        run_in = r"\mbox{}\par" if level >= 3 and not self.block_headings else ""
        heading = anchor + rf"\{command}{{\texorpdfstring{{{title}}}{{{plain}}}}}{run_in}"
        return "\n\n" + prefix + self.wrap(heading, direction, outer) + "\n\n"

    def _t_ul(self, node: Tag) -> str:
        return self._list(node, ordered=False)

    def _t_ol(self, node: Tag) -> str:
        return self._list(node, ordered=True)

    def _list(self, node: Tag, *, ordered: bool) -> str:
        items = node.find_all("li", recursive=False)
        if not items:
            return ""
        classes = node.get_attribute_list("class")
        tasks = "task-list" in classes or any(
            "task-list-item" in item.get_attribute_list("class") for item in items
        )
        # A skill group's bullets follow the résumé's layout even when a technology name is LTR.
        is_resume_skills = self.resume and "folio-resume-skills" in classes
        direction = self.direction(node if is_resume_skills else items[0])
        if self._lists >= _MAX_LIST_DEPTH:
            self.warnings.add("Lists nested deeper than four levels are indented as quotations.")
            self._lists += 1
            try:
                body = "\n\n".join(rf"\textbullet\ {self.children(item).strip()}" for item in items)
            finally:
                self._lists -= 1
            return f"\n\\begin{{quote}}\n{body}\n\\end{{quote}}\n"
        with self.scope(direction) as outer:
            self._lists += 1
            try:
                body = "".join(self._item(item) for item in items)
            finally:
                self._lists -= 1
        environment = "enumerate" if ordered else "itemize"
        options = ["label={}", "leftmargin=1.55em"] if tasks else []
        start = str(node.get("start") or "")
        if ordered and re.fullmatch(r"-?[0-9]{1,9}", start):
            options.append(f"start={int(start)}")
        arguments = f"[{','.join(options)}]" if options else ""
        block = f"\\begin{{{environment}}}{arguments}\n{body}\\end{{{environment}}}"
        return "\n" + self.wrap(block, direction, outer) + "\n"

    def _item(self, item: Tag) -> str:
        if self.resume and "folio-resume-timeline" in item.get_attribute_list("class"):
            body = self._resume_timeline(item).strip()
        else:
            body = self.children(item).strip()
        return rf"\item\relax {self.flush()}{self.anchor(item, inline=True)}{body}" + "\n"

    def _t_dl(self, node: Tag) -> str:
        return f"\n\\begin{{description}}\n{self.children(node)}\\end{{description}}\n"

    def _t_dt(self, node: Tag) -> str:
        return rf"\item[{self.children(node).strip()}]" + "\n"

    def _t_dd(self, node: Tag) -> str:
        return self.children(node).strip() + "\n"

    def _callout(self, node: Tag, classes: set[str]) -> str:
        kind = callout_style(classes) or "note"
        title = node.find("strong", class_="callout-title")
        heading = self.inline(title.get_text()) if isinstance(title, Tag) else ""
        body = self.children(node).strip()
        block = rf"\begin{{foliocallout}}{{foliocallout{kind}}}{{{heading}}}" + "\n"
        return "\n\n" + block + body + "\n\\end{foliocallout}\n\n"

    def _bibliography(self, node: Tag) -> str:
        heading = node.find(["h1", "h2", "h3"])
        title = self._heading(heading) if isinstance(heading, Tag) else ""
        items = []
        for entry in node.find_all("div", class_="md2pdf-bibliography-entry"):
            items.append(
                rf"\item\relax {self.anchor(entry, inline=True)}{self.flat(entry).strip()}"
            )
        if not items:
            return title
        body = "\n".join(items)
        return title + f"\n\\begin{{foliobib}}\n{body}\n\\end{{foliobib}}\n\n"

    def _reference_list(self, node: Tag) -> str:
        heading = node.find(["h1", "h2", "h3"])
        if self.block_headings:
            return self._entry_list(node, heading)
        title = ""
        if isinstance(heading, Tag):
            title = rf"\section*{{{self.children(heading).strip()}}}" + "\n"
        items = [
            rf"\item\relax {self.children(item).strip()}"
            for item in node.find_all("li", class_="md2pdf-reference-list-item")
        ]
        if not items:
            return "\n\n" + title
        body = "\n".join(items)
        return (
            f"\n\n{title}\\begin{{itemize}}[label={{}},leftmargin=*]\n{body}\n\\end{{itemize}}\n\n"
        )

    def _entry_list(self, node: Tag, heading: Tag | None) -> str:
        """A list of figures, tables, equations or listings set as the PDF sets it: a small
        heading, then each entry with its number, title, a dotted leader and its page."""
        title = ""
        if isinstance(heading, Tag):
            title = rf"\foliolisthead{{{self.children(heading).strip()}}}" + "\n"
        entries = []
        for item in node.find_all("li", class_="md2pdf-reference-list-item"):
            link = item.find("a", href=True)
            if not isinstance(link, Tag):
                continue
            target = str(link["href"]).removeprefix("#")
            number = link.find(class_="md2pdf-reference-list-number")
            name = link.find(class_="md2pdf-reference-list-title")
            number_text = self.flat(number).strip() if isinstance(number, Tag) else ""
            name_text = self.flat(name if isinstance(name, Tag) else link).strip()
            # The target records its page so the entry can print it.
            self.page_labels.add(target)
            entries.append(rf"\folioentry{{{number_text}}}{{{name_text}}}{{{self.label(target)}}}")
        if not entries:
            return "\n\n" + title
        return "\n\n" + title + "\n".join(entries) + "\n\\foliolistend\n\n"

    def _literal(self, value: str) -> str:
        """Reproduce plain text exactly: every line, space and blank line is kept."""
        groups: list[tuple[Direction, list[str]]] = []
        for line in value.replace("\r\n", "\n").expandtabs(4).split("\n"):
            direction = text.dominant_direction(line) if line.strip() else None
            if direction is None:
                direction = groups[-1][0] if groups else self.base
            if not groups or groups[-1][0] != direction:
                groups.append((direction, []))
            groups[-1][1].append(line)
        blocks = []
        for direction, lines in groups:
            with self.scope(direction) as outer:
                body = "\n".join(self._literal_line(line) for line in lines)
            blocks.append(self.wrap(body, direction, outer))
        return "\n\n" + "\n".join(blocks) + "\n\n"

    def _literal_line(self, line: str) -> str:
        if not line.strip():
            return r"\noindent\strut\par"
        pieces = re.split(r"(^ +| {2,}| +$)", line)
        out = [
            (
                "~" * len(piece)
                if piece.strip() == "" and piece
                else text.inline(piece, self._ambient)
            )
            for piece in pieces
        ]
        return r"\noindent " + "".join(out) + r"\par"

    # -- figures, images, math, footnotes -------------------------------------------------
    def _image(self, node: Tag) -> str:
        decoded = decode_data_uri(str(node.get("src") or ""))
        path: str | None = None
        if decoded is not None:
            mime, data = decoded
            if mime == "image/svg+xml":
                pdf = self.diagrams.svg_image(data) if self.diagrams else None
                path = self.assets.add(pdf, "pdf", prefix="dgm") if pdf else None
            else:
                path = self.assets.raster(mime, data)
        if path is None:
            self.warnings.add("An image could not be embedded; its description is printed instead.")
            alt = str(node.get("alt") or "")
            return self.inline(alt or "[Image]")
        return rf"\foliofit{{\includegraphics{{{path}}}}}"

    def _diagram(self, node: Tag) -> str:
        pdf = self.diagrams.inline_svg(str(node)) if self.diagrams else None
        if pdf is None:
            self.warnings.add("A diagram could not be converted; its description is printed.")
            label = str(node.get("aria-label") or node.get("title") or "[Diagram]")
            return self.inline(label)
        return rf"\foliofit{{\includegraphics{{{self.assets.add(pdf, 'pdf', prefix='dgm')}}}}}"

    def _figure(self, node: Tag) -> str:
        media = node.find(["img", "svg"])
        if not isinstance(media, Tag):
            return "\n\n" + self.children(node) + "\n\n"
        graphic = self._diagram(media) if media.name == "svg" else self._image(media)
        caption = self.caption(node.find("figcaption"), node)
        return f"\n\n\\begin{{foliofigure}}\n{graphic}\n{caption}\\end{{foliofigure}}\n\n"

    def _math(self, node: Tag, *, display: bool) -> str:
        source = node.get_text().strip()
        expression = extract_formula(source)
        if expression is None:
            self.warnings.add(
                "Some equations use TeX syntax outside the supported math vocabulary. "
                "Their source is printed literally."
            )
            literal = self._inline_code(source)
            return "\n\n" + literal + "\n\n" if display else literal
        if display and node.name == "span":
            # `$$...$$` inside a sentence: display style without ending the paragraph.
            return f"\\[{self.flush()}{expression}\\]"
        if display:
            return f"\n\n\\[\n{self.flush()}{expression}\n\\]\n\n"
        return rf"\({expression}\)"

    def _equation(self, node: Tag) -> str:
        formula = node.find(class_="math")
        number = node.find("span", class_="md2pdf-equation-number")
        expression = extract_formula(formula.get_text()) if isinstance(formula, Tag) else None
        if expression is None:
            return self._math(formula, display=True) if isinstance(formula, Tag) else ""
        tag = ""
        if isinstance(number, Tag) and number.get_text(strip=True):
            with self.explicit():
                tag = rf"\tag*{{{self.inline(number.get_text(' ', strip=True))}}}"
        anchor = self.anchor(node, inline=True)
        body = f"{anchor}{tag}{expression}"
        return f"\n\n\\begin{{equation*}}\n{self.flush()}{body}\n\\end{{equation*}}\n\n"

    def _footnote(self, node: Tag) -> str:
        link = node.find("a", href=True)
        identifier = str(link["href"]).lstrip("#") if isinstance(link, Tag) else ""
        body = self.footnotes.get(identifier)
        if body is None:
            return self.inline(node.get_text())
        label = "fn-" + self.label(identifier)[6:]
        if identifier in self._footnotes_used:
            return rf"\textsuperscript{{\ref{{{label}}}}}"
        self._footnotes_used.add(identifier)
        with self.explicit():
            content = re.sub(r"\n{2,}", r" \\par ", self.flat(body).strip())
        return rf"\footnote{{\label{{{label}}}{content}}}"
