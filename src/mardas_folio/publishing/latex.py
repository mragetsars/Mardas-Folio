"""Translate composed publication semantics into editable XeLaTeX source."""

from __future__ import annotations

import hashlib
import re

from bs4 import BeautifulSoup, Tag
from bs4.element import Comment, NavigableString

from ..markdown import MarkdownRenderResult
from ..page_geometry import page_geometry
from ..render_contracts import PdfOptions
from .latex_sheet import SHEET_PREAMBLE, build_sheet_pages

_ESCAPES = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "#": r"\#",
    "$": r"\$",
    "%": r"\%",
    "&": r"\&",
    "_": r"\_",
    "^": r"\textasciicircum{}",
    "~": r"\textasciitilde{}",
}
_ARABIC_LETTERS = "\u0620-\u063f\u0641-\u064a\u066e-\u06d3\u06fa-\u06ff\u0750-\u077f\u08a0-\u08c9"
_RTL_RUN = re.compile(
    rf"[{_ARABIC_LETTERS}](?:[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\u200c\u200d ]*[{_ARABIC_LETTERS}])?"
)
_MATH_COMMAND = re.compile(r"\\([A-Za-z]+|[^A-Za-z])")
_MATH_ENV = re.compile(r"\\(begin|end)\s*\{([A-Za-z*]+)\}")
_MATH_ENVIRONMENTS = frozenset(
    {
        "aligned",
        "alignedat",
        "gathered",
        "cases",
        "matrix",
        "pmatrix",
        "bmatrix",
        "vmatrix",
        "Vmatrix",
    }
)
_MATH_COMMANDS = frozenset(
    r"""alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi
    pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda
    Xi Pi Sigma Upsilon Phi Psi Omega frac dfrac tfrac sqrt sum prod coprod int iint iiint oint lim
    inf sup min max log ln exp sin cos tan cot arcsin arccos arctan sec csc sinh cosh tanh mod pmod
    left right middle big Big bigg Bigg bigl bigr Bigl Bigr cdot times div pm mp neq ne le ge leq geq
    approx sim simeq equiv propto in notin ni subset supset subseteq supseteq cup cap varnothing
    emptyset forall exists not nabla partial infty to gets mapsto longmapsto rightarrow leftarrow
    leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow implies iff
    therefore because ldots cdots dots vdots ddots vert Vert lvert rvert lVert rVert langle rangle
    lceil rceil lfloor rfloor overline underline hat widehat bar vec dot ddot tilde widetilde
    overbrace underbrace binom dbinom tbinom limits nolimits mathbf mathrm mathit mathsf mathbb
    mathcal mathfrak boldsymbol operatorname quad qquad text textbf textit phantom
    displaystyle textstyle scriptstyle overset underset begin end lbrace rbrace backslash
    \\ { } , ; : ! | _ & # %""".split()
)
_HEADINGS = ("section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph")
_SAFE_HREF = re.compile(r"(?:https?://|mailto:)[A-Za-z0-9._~:/?&=+@%\-]+\Z", re.IGNORECASE)


def _escape(text: str) -> str:
    return "".join(_ESCAPES.get(char, char) for char in text if ord(char) >= 32 or char in "\n\t")


def _text(text: str) -> str:
    result: list[str] = []
    offset = 0
    for match in _RTL_RUN.finditer(text):
        result.append(_escape(text[offset : match.start()]))
        result.append(r"\textpersian{" + _escape(match[0]) + "}")
        offset = match.end()
    result.append(_escape(text[offset:]))
    return "".join(result)


def _label(value: str) -> str:
    return "folio-" + hashlib.sha256(value.encode("utf-8")).hexdigest()[:20]


def _safe_math(value: str) -> bool:
    if not value or len(value) > 16000 or "^^" in value:
        return False
    if any(match[1] not in _MATH_COMMANDS for match in _MATH_COMMAND.finditer(value)):
        return False
    if re.search(r"\\(?:begin|end)\b", _MATH_ENV.sub("", value)):
        return False
    depth = 0
    environments: list[str] = []
    for match in _MATH_ENV.finditer(value):
        if match[2] not in _MATH_ENVIRONMENTS:
            return False
        if match[1] == "begin":
            environments.append(match[2])
        elif not environments or environments.pop() != match[2]:
            return False
    plain = _MATH_COMMAND.sub("", value)
    if re.search(r"[^\x20-\x7e\n\t]|[$%#~\\]", plain) or (
        "&" in plain and not _MATH_ENV.search(value)
    ):
        return False
    for char in plain:
        depth += (char == "{") - (char == "}")
        if not 0 <= depth <= 48:
            return False
    return depth == 0 and not environments


def _literal_lines(value: str, *, code: bool) -> str:
    lines = []
    for line in value.split("\n"):
        parts = re.split(r"(\t+| {2,}|^ | $)", line)
        encoded = "".join(
            rf"\hspace*{{{len(part.expandtabs(4)) * 0.33:.2f}em}}"
            if part and not part.strip()
            else _text(part)
            for part in parts
        )
        lines.append(r"\noindent " + (encoded or r"\strut") + r"\par")
    body = "\n".join(lines)
    return ("\n{\\ttfamily\n" + body + "\n}\n") if code else "\n" + body + "\n"


class _Writer:
    def __init__(self, *, book: bool, targets: set[str]) -> None:
        self.book = book
        self.targets = targets
        self.warnings: set[str] = set()

    def children(self, element: Tag) -> str:
        return "".join(self.render(child) for child in element.children)

    def render(self, element: object) -> str:
        if isinstance(element, Comment):
            return ""
        if isinstance(element, NavigableString):
            return (
                _text(str(element))
                if element.parent and element.parent.name != "[document]"
                else ""
            )
        if not isinstance(element, Tag):
            return ""
        name = element.name
        classes = [str(name) for name in element.get_attribute_list("class")]
        identifier = element.get("id")
        anchor = rf"\hypertarget{{{_label(str(identifier))}}}{{}}" if identifier else ""
        if name in {"script", "style", "template"} or "heading-anchor" in classes:
            return ""
        if "math" in classes:
            formula = element.get_text().strip()
            match = re.fullmatch(
                r"(?:\$\$(.*)\$\$|\\+\((.*)\\+\)|\\+\[(.*)\\+\])", formula, re.DOTALL
            )
            if match:
                expression = next((group for group in match.groups() if group is not None), "")
                if _safe_math(expression):
                    left, right = (r"\[", r"\]") if "display" in classes else (r"\(", r"\)")
                    return anchor + left + expression + right
            self.warnings.add(
                "Some equations use TeX syntax outside the supported math vocabulary. Their source is printed literally."
            )
            return anchor + _text(formula)
        if name == "pre":
            return anchor + _literal_lines(element.get_text(), code="folio-note" not in classes)
        if name == "img" or name == "svg":
            self.warnings.add("Images and diagrams are represented as text in this LaTeX export.")
            label = str(element.get("alt") or element.get("aria-label") or "")
            return _text(label or ("[Diagram]" if name == "svg" else "[Image]"))
        if name == "table":
            rows = element.find_all("tr")
            width = max(
                (len(row.find_all(["td", "th"], recursive=False)) for row in rows), default=0
            )
            if not width:
                return ""
            if (
                width > 10
                or element.find(attrs={"rowspan": True})
                or element.find(attrs={"colspan": True})
            ):
                self.warnings.add(
                    "A wide or merged table is represented as ordered text in this LaTeX export."
                )
                return (
                    anchor
                    + "\n\n".join(_text(row.get_text(" | ", strip=True)) for row in rows)
                    + "\n\n"
                )
            lines = []
            for row in rows:
                cells = [
                    _text(cell.get_text(" ", strip=True))
                    for cell in row.find_all(["td", "th"], recursive=False)
                ]
                lines.append(" & ".join(cells + [""] * (width - len(cells))) + r" \\ \hline")
            return (
                anchor
                + "\n\\begin{tabularx}{\\linewidth}{|"
                + "X|" * width
                + "}\\hline\n"
                + "\n".join(lines)
                + "\n\\end{tabularx}\n\n"
            )
        body = self.children(element)
        if re.fullmatch(r"h[1-6]", name):
            level = int(name[1]) - 1
            command = (
                "chapter" if self.book and level == 0 else _HEADINGS[max(0, level - self.book)]
            )
            return f"\n\\{command}*{{{body.strip()}}}{anchor}\n"
        if name in {"ul", "ol"}:
            env = "enumerate" if name == "ol" else "itemize"
            return f"\n{anchor}\\begin{{{env}}}\n{body}\\end{{{env}}}\n"
        if name == "li":
            return f"\n\\item {anchor}{body.strip()}\n"
        if name in {"blockquote", "aside"}:
            return f"\n{anchor}\\begin{{quote}}\n{body}\\end{{quote}}\n"
        if name in {"strong", "b", "em", "i", "code", "s", "del"}:
            command = {
                "strong": "textbf",
                "b": "textbf",
                "em": "emph",
                "i": "emph",
                "code": "texttt",
                "s": "sout",
                "del": "sout",
            }[name]
            return f"{anchor}\\{command}{{{body}}}"
        if name == "a":
            href = str(element.get("href") or "")
            if href.startswith("#") and href[1:] in self.targets:
                return rf"{anchor}\hyperlink{{{_label(href[1:])}}}{{{body}}}"
            if _SAFE_HREF.fullmatch(href):
                url = href.replace("%", r"\%").replace("&", r"\&").replace("_", r"\_")
                return rf"{anchor}\href{{{url}}}{{{body}}}"
        if name == "br":
            return r"\newline{}" + "\n"
        if name == "hr":
            return "\n\\par\\medskip\\hrule\\medskip\n"
        if name in {"p", "figcaption", "summary", "article", "section"}:
            return "\n" + anchor + body.rstrip() + "\n\n"
        return anchor + body


def build_latex(
    result: MarkdownRenderResult, options: PdfOptions, *, book: bool = False
) -> tuple[str, tuple[str, ...]]:
    soup = BeautifulSoup(result.body_html + result.bibliography_html, "html.parser")
    writer = _Writer(book=book, targets={str(tag["id"]) for tag in soup.find_all(id=True)})
    body = (
        build_sheet_pages(result.sheet, soup, options, writer.render)
        if result.sheet is not None
        else writer.children(soup).strip()
    )
    title = options.title or result.title
    geometry = page_geometry(options)
    size = (
        f"paperwidth={geometry['width_mm']}mm,paperheight={geometry['height_mm']}mm,"
        f"top={geometry['margin_top_mm']}mm,bottom={geometry['margin_bottom_mm']}mm,"
        f"left={geometry['margin_x_mm']}mm,right={geometry['margin_x_mm']}mm"
    )
    rtl = bool(_RTL_RUN.search(title + soup.get_text()))
    preamble = [
        "% !TeX program = xelatex",
        r"\documentclass{" + ("book" if book else "article") + "}",
        rf"\usepackage[{size}]{{geometry}}",
        r"\usepackage{fontspec}",
        r"\usepackage{amsmath,amssymb,tabularx}",
        r"\usepackage[normalem]{ulem}",
        r"\usepackage[hidelinks]{hyperref}",
    ]
    if rtl:
        preamble.extend(
            (
                r"\usepackage{polyglossia}",
                r"\setdefaultlanguage{english}",
                r"\setotherlanguage{persian}",
                r"\newfontfamily\persianfont[Script=Arabic]{Amiri}",
            )
        )
    preamble.append(r"\setlength{\parindent}{0pt}")
    if result.sheet is not None:
        preamble.append(SHEET_PREAMBLE)
    if options.no_header_footer:
        preamble.append(r"\pagestyle{empty}")
    preamble.append(r"\begin{document}")
    if result.sheet is None and (options.cover or options.title):
        preamble.append(r"\begin{center}\LARGE " + _text(title) + r"\end{center}")
    return "\n".join([*preamble, "", body, "", r"\end{document}", ""]), tuple(
        sorted(writer.warnings)
    )
