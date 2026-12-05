"""Pygments-highlighted code as fancyvrb ``Verbatim`` blocks."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from bs4 import Tag
from bs4.element import Comment, NavigableString
from pygments.formatters import LatexFormatter

from . import latex_text as text

if TYPE_CHECKING:
    from .latex_writer import LatexWriter

_TOKEN = re.compile(r"[a-z][a-z0-9]{0,3}\Z")
_CHANGES = {"code-change--added": "foliodiffadd", "code-change--removed": "foliodiffdel"}
Segment = tuple[str | None, str | None, str]


def style_definitions(dark: bool) -> str:
    """Pygments' own LaTeX macros for a print-friendly palette."""
    return LatexFormatter(style="bw" if dark else "friendly").get_style_defs().strip()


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
        parts.append(rf"\textpersian{{{escaped}}}" if kind == "R" else escaped)
    return "".join(parts)


def verbatim_lines(node: Tag, *, flow: bool = False) -> list[str]:
    """Convert highlighted markup to fancyvrb lines that call Pygments' ``\\PY`` macro."""
    segments: list[Segment] = []
    _segments(node, None, None, segments)
    lines: list[list[str]] = [[]]
    for token, change, value in segments:
        for index, piece in enumerate(value.replace("\r\n", "\n").split("\n")):
            if index:
                lines.append([])
            if not piece:
                continue
            rendered = _escape(piece, flow)
            if token and token != "w" and piece.strip():
                rendered = rf"\PY{{{token}}}{{{rendered}}}"
            if change:
                rendered = rf"\textcolor{{{change}}}{{{rendered}}}"
            lines[-1].append(rendered)
    joined = ["".join(line) for line in lines]
    while joined and not joined[-1].strip():
        joined.pop()
    return joined


def _tag(writer: "LatexWriter", caption: Tag | None, owner: Tag) -> str:
    """Language tags and plain titles label the listing in place instead of centring a caption."""
    if not isinstance(caption, Tag) or not caption.get_text(strip=True):
        return ""
    anchor = writer.anchor(owner, inline=True)
    title = writer.flat(caption).strip()
    return rf"\foliocodelabel{{{writer.flush()}{anchor}{title}}}" + "\n"


def render_code(writer: "LatexWriter", node: Tag) -> str:
    """Render a ``figure.code-block`` or a bare ``pre`` as a framed, wrapping listing."""
    pre = node if node.name == "pre" else node.find("pre")
    if not isinstance(pre, Tag):
        return ""
    flow = not writer.verbatim_ok
    lines = verbatim_lines(pre, flow=flow)
    if not lines:
        return ""
    classes = node.get_attribute_list("class")
    numbered = "code-block--numbered" in classes or (node.find("td", class_="linenos") is not None)
    options = [r"formatcom=\normalcolor"]
    if numbered:
        options.extend(["numbers=left", "numbersep=6pt"])
    start = str(node.get("data-line-start") or "")
    if numbered and start.isdigit():
        options.append(f"firstnumber={int(start)}")
    caption = node.find("figcaption") if node.name != "pre" else None
    numbered_caption = isinstance(caption, Tag) and (
        caption.find("span", class_="md2pdf-caption-label") is not None
    )
    heading = writer.caption(caption, node) if numbered_caption else ""
    tag = "" if numbered_caption else _tag(writer, caption, node)
    if flow:
        # Code reads left to right in a right-to-left Sheet cell too, as it does in the HTML.
        block = "\\begin{foliolisting}\n" + "\\par\n".join(line or r"\strut" for line in lines)
        return "\n\n" + heading + writer.ltr_block(tag + block + "\n\\end{foliolisting}") + "\n\n"
    verbatim = (
        (r"\begin{Verbatim}[" + ",".join(options) + "]\n") + "\n".join(lines) + "\n\\end{Verbatim}"
    )
    body = tag + "\\begin{snugshade}\n" + verbatim + "\n\\end{snugshade}"
    # XeTeX's bidi adaptation of a split shaded frame can leave the frame's
    # background color active for the following paragraph. Restore the normal
    # text color in vertical mode after both the frame and its language scope.
    return "\n\n" + heading + writer.ltr_block(body) + "\n\\par\\normalcolor\n\n"
