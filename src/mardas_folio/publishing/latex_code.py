"""Pygments-highlighted code as fancyvrb ``Verbatim`` blocks in the design's code panel.

The token colours are the theme's (``latex_design.syntax_definitions``)."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from bs4 import Tag
from bs4.element import Comment, NavigableString

from . import latex_text as text

if TYPE_CHECKING:
    from .latex_writer import LatexWriter

_TOKEN = re.compile(r"[a-z][a-z0-9]{0,3}\Z")
_CHANGES = {"code-change--added": "foliodiffadd", "code-change--removed": "foliodiffdel"}
_BANDS = {"foliodiffadd": "foliochangeadd", "foliodiffdel": "foliochangedel"}
Segment = tuple[str | None, str | None, str]


def _token(span: Tag) -> str | None:
    classes = span.get_attribute_list("class")
    first = str(classes[0]) if classes else ""
    return first if _TOKEN.fullmatch(first) else None


def _segments(node: Tag, token: str | None, change: str | None, out: list[Segment]) -> None:
    for child in node.children:
        if isinstance(child, Comment):
            continue
        if isinstance(child, NavigableString):
            out.append((token, change, str(child)))
        elif isinstance(child, Tag) and child.name != "br":
            classes = child.get_attribute_list("class")
            marked = next((_CHANGES[name] for name in classes if name in _CHANGES), change)
            _segments(child, _token(child) or token, marked, out)


_FLOW = {
    "\\": r"\PYZbs{}",
    "{": r"\PYZob{}",
    "}": r"\PYZcb{}",
    "#": r"\PYZsh{}",
    "%": r"\PYZpc{}",
    "&": r"\PYZam{}",
    "$": r"\PYZdl{}",
    "_": r"\PYZus{}",
    "^": r"\PYZca{}",
    "~": r"\PYZti{}",
    "<": r"\PYZlt{}",
    ">": r"\PYZgt{}",
    " ": r"\ ",
}


def _flow_escape(value: str) -> str:
    """Escape code for ordinary TeX text, where verbatim environments cannot be used."""
    return "".join(_FLOW.get(char, char) for char in text.clean(value))


def _escape(piece: str, flow: bool) -> str:
    """Escape one line of code, keeping right-to-left words shaped in their own font."""
    parts = []
    for kind, value in text.runs(piece):
        escaped = _flow_escape(value) if flow else text.escape_highlight(value)
        parts.append(rf"\textpersian{{{escaped}}}" if kind == "R" else text.script_marks(escaped))
    return "".join(parts)


def verbatim_lines(node: Tag, *, flow: bool = False) -> list[str]:
    """Convert highlighted markup to fancyvrb lines that call Pygments' ``\\PY`` macro."""
    segments: list[Segment] = []
    _segments(node, None, None, segments)
    lines: list[list[str]] = [[]]
    changes: list[str | None] = [None]
    for token, change, value in segments:
        for index, piece in enumerate(value.replace("\r\n", "\n").split("\n")):
            if index:
                lines.append([])
                changes.append(None)
            if not piece:
                continue
            rendered = _escape(piece, flow)
            if token and token != "w" and piece.strip():
                rendered = rf"\PY{{{token}}}{{{rendered}}}"
            if change and flow:
                rendered = rf"\textcolor{{{change}}}{{{rendered}}}"
            elif change:
                # As in the PDF, an added or removed line keeps its token colours on a band.
                changes[-1] = _BANDS[change]
            lines[-1].append(rendered)
    joined = [
        (rf"\foliochanged{{{band}}}" if band else "") + "".join(line)
        for line, band in zip(lines, changes, strict=True)
    ]
    while joined and not joined[-1].strip():
        joined.pop()
    return joined


def _title(writer: "LatexWriter", caption: Tag | None, owner: Tag) -> str:
    """The text of a listing's header band: its title, or its numbered caption, in capitals."""
    if not isinstance(caption, Tag) or not caption.get_text(strip=True):
        return ""
    anchor = writer.anchor(owner, inline=True)
    # The band is left to right; every script run carries its own language.
    with writer.explicit():
        title = writer.flat(caption).strip()
    return rf"{writer.flush()}{anchor}\MakeUppercase{{{title}}}"


def _highlighted(pre: Tag) -> list[int]:
    """The 1-based lines Pygments marked with ``hll``, the ones printed on a tinted band."""
    marked: list[int] = []
    line = 1
    for item in pre.descendants:
        if isinstance(item, NavigableString) and not isinstance(item, Comment):
            line += str(item).count("\n")
        elif isinstance(item, Tag) and "hll" in item.get_attribute_list("class"):
            if not marked or marked[-1] != line:
                marked.append(line)
    return marked


def _ranges(lines: list[int]) -> str:
    """``1,3-5`` for fvextra's ``highlightlines``."""
    parts: list[str] = []
    for line in lines:
        if parts and "-" not in parts[-1] and int(parts[-1]) == line - 1:
            parts[-1] = f"{parts[-1]}-{line}"
        elif parts and "-" in parts[-1] and int(parts[-1].split("-")[1]) == line - 1:
            parts[-1] = f"{parts[-1].split('-')[0]}-{line}"
        else:
            parts.append(str(line))
    return ",".join(parts)


def render_code(writer: "LatexWriter", node: Tag) -> str:
    """Render a ``figure.code-block`` or a bare ``pre`` as the PDF's code panel: a header band
    when it has a title, the line numbers in a muted gutter, highlighted lines on a tinted band
    and long lines wrapped under their own indentation."""
    pre = node if node.name == "pre" else node.find("pre")
    if not isinstance(pre, Tag):
        return ""
    code_cell = node.find("td", class_="code") if node.name != "pre" else None
    if isinstance(code_cell, Tag) and isinstance(inner := code_cell.find("pre"), Tag):
        pre = inner
    flow = not writer.verbatim_ok
    lines = verbatim_lines(pre, flow=flow)
    if not lines:
        return ""
    classes = node.get_attribute_list("class")
    numbered = "code-block--numbered" in classes or (node.find("td", class_="linenos") is not None)
    options = [r"formatcom=\normalcolor"]
    start = str(node.get("data-line-start") or "")
    first = int(start) if numbered and start.isdigit() else 1
    if numbered:
        digits = len(str(first + len(lines) - 1))
        # The gutter the PDF keeps for the numbers: 0.62 em a digit and 1.2 em beside them.
        options += ["numbers=left", rf"xleftmargin={0.62 * digits + 1.2:.2f}\foliocodeem"]
        if first != 1:
            options.append(f"firstnumber={first}")
    if marked := _highlighted(pre):
        options.append("highlightlines={" + _ranges(marked) + "}")
    captions = node.find_all("figcaption", recursive=False) if node.name != "pre" else []
    children = [child for child in node.children if isinstance(child, Tag)]
    # As in the PDF: a caption above the code heads its band, one below stays a caption.
    leading = captions[0] if captions and children and children[0] is captions[0] else None
    title = _title(writer, leading, node)
    below = [caption for caption in captions if caption is not leading]
    trailing = "".join(
        writer.caption(caption, None if title or index else node)
        for index, caption in enumerate(below)
    )
    if flow:
        # Code reads left to right in a right-to-left Sheet cell too, as it does in the HTML.
        label = rf"\foliocodelabel{{{title}}}" + "\n" if title else ""
        block = "\\begin{foliolisting}\n" + "\\par\n".join(line or r"\strut" for line in lines)
        return (
            "\n\n" + writer.ltr_block(label + block + "\n\\end{foliolisting}") + trailing + "\n\n"
        )
    verbatim = (
        (r"\begin{Verbatim}[" + ",".join(options) + "]\n") + "\n".join(lines) + "\n\\end{Verbatim}"
    )
    if title:
        body = (
            rf"\begin{{foliocodetitled}}{{{title}}}" + "\n" + verbatim + "\n\\end{foliocodetitled}"
        )
    else:
        body = "\\begin{foliocodeblock}\n" + verbatim + "\n\\end{foliocodeblock}"
    return "\n\n" + writer.ltr_block(body) + "\n\\par\\normalcolor\n" + trailing + "\n\n"
