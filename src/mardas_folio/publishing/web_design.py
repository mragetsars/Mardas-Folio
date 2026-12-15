"""The web edition's design: the PDF's theme, typefaces and colours, as CSS.

Every format is one design. The native typesetter reads its tokens from
``typeset.theme.build_theme``; this module turns the same tokens into custom properties
for the canonical stylesheet (``assets/folio.css``), the syntax colours into rules for
Pygments' classes, and the theme's typefaces into ``@font-face`` rules whose fonts are the
bundled files the PDF embeds, subset to the characters the page uses.
"""

from __future__ import annotations

import base64
import re
from functools import lru_cache
from html import unescape
from importlib import resources
from typing import Any

import uharfbuzz as hb
from pygments.token import STANDARD_TYPES

from ..typeset.canvas import Color, hex_color, mix
from ..typeset.theme import MM, Theme, css_hex, diagram_colors

_CALLOUTS = {
    "note": ("#0969da", "#58a6ff"),
    "tip": ("#1a7f37", "#3fb950"),
    "important": ("#8250df", "#a371f7"),
    "warning": ("#9a6700", "#d29922"),
    "caution": ("#cf222e", "#f85149"),
}
_TAGS = re.compile(r"<(script|style)\b.*?</\1>|<[^>]+>", re.DOTALL | re.IGNORECASE)
# Always present: digits, punctuation and the Latin letters of labels the page adds itself.
_BASE_TEXT = (
    "".join(chr(code) for code in range(0x20, 0x7F)) + "–—‘’“”…·•◦▪→←↩×" + "۰۱۲۳۴۵۶۷۸۹٫٬،؛؟«»"
)


def is_resume(result: Any) -> bool:
    return str(getattr(result, "layout", "") or "").startswith("resume")


def design_theme(result: Any, options: Any, *, direction: str, lang: str) -> Theme:
    """The theme the PDF is set with; a résumé's is its template's page and typefaces."""
    if is_resume(result):
        from ..typeset.resume import resume_theme

        return resume_theme(result, options, direction=direction, lang=lang)
    from ..typeset.document import theme_for

    return theme_for(result, options, direction=direction, lang=lang)


def resume_markup(content: str, result: Any, options: Any, *, direction: str, lang: str) -> str:
    """The résumé with the arrangement the typesetter measured: the role beside the name or
    under it, and each column block's widths."""
    from bs4 import BeautifulSoup

    from ..typeset.resume import web_layout

    soup = BeautifulSoup(content, "html.parser")
    root = soup.find("div", class_="folio-resume")
    if root is None:
        return content
    measured = web_layout(result, options, direction=direction, lang=lang)
    if not measured["role_inline"]:
        root["class"] = [*root.get_attribute_list("class"), "folio-resume-role-apart"]
    blocks = soup.find_all("div", class_="folio-resume-columns")
    for node, (widths, equal) in zip(blocks, measured["columns"], strict=False):
        if not widths:
            continue
        if equal:
            tracks = f"repeat({len(widths)}, minmax(0, 1fr))"
            gutter = _pt(12 * measured["k"])
        else:
            # Proportional tracks: the PDF's widths at the PDF's measure, and narrower in step
            # on a narrower screen.
            tracks = " ".join(f"minmax(0, {width:.3f}fr)" for width in widths)
            gutter = "0px"
        style = str(node.get("style") or "").strip().rstrip(";")
        node["style"] = "; ".join(
            part
            for part in (style, f"--resume-tracks: {tracks}", f"--resume-gutter: {gutter}")
            if part
        )
    return str(soup)


def _pt(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".") + "pt"


def _stack(*families: str, generic: str) -> str:
    names = list(dict.fromkeys(name for name in families if name))
    return ", ".join([*(f'"{name}"' for name in names), generic])


def _mix(a: Color, b: Color, amount: float) -> str:
    return css_hex(mix(a, b, amount))


def _h2_mark(theme: Theme, options: Any) -> str:
    """Where the accent square of a section title starts, in the title's em.

    The PDF centres the square 0.36 em above the baseline. A browser puts the baseline of a
    1.3 line box half the leading plus the ascent below its top, so the square's top follows
    from the heading face's own extents.
    """
    from ..typeset.fonts import library_for

    family = theme.heading_rtl_family if theme.rtl else theme.heading_family
    try:
        face, _ = library_for(options).face(family, 700)
    except KeyError:
        return "0.5em"
    ascent = face.ascender / face.upem
    descent = face.descender / face.upem
    baseline = (1.3 - ascent - descent) / 2 + ascent
    return f"{baseline - 0.36 - 0.15:.3f}em"


def tokens_css(theme: Theme, options: Any, *, resume: bool = False, selector: str = ":root") -> str:
    """The theme as custom properties on the document root."""
    background = theme.background
    serif = "Libertinus" in theme.family or "Naskh" in theme.family or theme.family == "Caladea"
    generic = "serif" if serif else "sans-serif"
    align = {
        "start": "start",
        "end": "end",
        "left": "start",
        "right": "end",
        "center": "center",
    }.get(theme.align, "justify")
    values: dict[str, str] = {
        "--folio-page": css_hex(background),
        "--folio-ink": css_hex(theme.ink),
        "--folio-heading": css_hex(theme.heading),
        "--folio-muted": css_hex(theme.muted),
        "--folio-line": css_hex(theme.line),
        "--folio-line-strong": css_hex(theme.line_strong),
        "--folio-grid-line": css_hex(theme.grid_line),
        "--folio-soft": css_hex(theme.soft),
        "--folio-panel": css_hex(theme.panel),
        "--folio-code": css_hex(theme.code),
        "--folio-zebra": css_hex(theme.zebra),
        "--folio-mark": css_hex(theme.mark),
        "--folio-accent": css_hex(theme.accent),
        "--folio-accent-2": css_hex(theme.accent_2),
        "--folio-accent-soft": css_hex(theme.accent_soft),
        "--folio-accent-line": css_hex(theme.accent_line),
        "--folio-quote": _mix(theme.ink, theme.muted, 0.45),
        "--folio-inline-code": _mix(theme.ink, theme.accent, 0.25),
        "--folio-summary": _mix(theme.ink, theme.muted, 0.25),
        "--folio-cover-decor": _mix(theme.accent_soft, theme.accent, 0.18),
        "--folio-code-hll": _mix(theme.code, theme.accent, 0.12),
        "--folio-code-added": _mix(
            theme.code, theme.muted if theme.monochrome else (0.1, 0.7, 0.3), 0.14
        ),
        "--folio-code-removed": _mix(
            theme.code, theme.ink if theme.monochrome else (0.9, 0.2, 0.2), 0.14
        ),
        "--folio-font": _stack(theme.family, theme.rtl_family, generic=generic),
        "--folio-heading-font": _stack(
            theme.heading_family, theme.heading_rtl_family, generic=generic
        ),
        "--folio-mono": _stack(theme.mono_family, theme.rtl_family, generic="monospace"),
        "--folio-size": _pt(theme.size),
        "--folio-leading": f"{theme.leading:g}",
        "--folio-align": align,
        "--folio-code-size": _pt(theme.code_size),
        "--folio-small": _pt(theme.small_size),
        "--folio-para": _pt(theme.paragraph_space),
        "--folio-measure": _pt(theme.content_width),
        "--folio-margin-top": _pt(theme.margin_top),
        "--folio-margin-bottom": _pt(theme.margin_bottom),
        "--folio-margin-x": _pt(theme.margin_x),
        "--folio-paper-ratio": f"{theme.page_width:.2f} / {theme.page_height:.2f}",
        # The cover is drawn in millimetres of paper; these are its edges, in millimetres.
        "--folio-paper-mm": f"{theme.page_width / MM:.2f}",
        "--folio-cover-inset": f"{theme.margin_x / MM:.2f}",
        "--folio-cover-top": f"{max(theme.margin_top, 16 * MM) / MM:.2f}",
        "--folio-cover-bottom": f"{max(theme.margin_bottom, 16 * MM) / MM:.2f}",
        "--folio-h2-mark": _h2_mark(theme, options),
    }
    for level in range(1, 7):
        values[f"--folio-h{level}"] = _pt(theme.heading_size(level))
    for kind, (light, dark) in _CALLOUTS.items():
        color = (
            theme.accent
            if kind == "note" or theme.monochrome
            else hex_color(dark if theme.dark else light)
        )
        values[f"--folio-{kind}"] = css_hex(color)
        values[f"--folio-{kind}-fill"] = _mix(background, color, 0.12 if theme.dark else 0.055)
        values[f"--folio-{kind}-line"] = _mix(background, color, 0.35 if theme.dark else 0.25)
    for name, value in diagram_colors(theme).items():
        values[f"--folio-diagram-{name.replace('_', '-')}"] = value
    if resume:
        from ..typeset.resume import resume_palette, size_scale

        palette = resume_palette(theme)
        values.update(
            {
                "--resume-text": css_hex(palette.text),
                "--resume-strong": css_hex(palette.strong),
                "--resume-accent": css_hex(palette.accent),
                "--resume-link": css_hex(palette.link),
                "--resume-muted": css_hex(palette.muted),
                "--resume-k": f"{size_scale(options):g}",
            }
        )
    body = "".join(f"\n  {name}: {value};" for name, value in values.items())
    scheme = "dark" if theme.dark else "light"
    return f"{selector} {{{body}\n  color-scheme: {scheme};\n}}\n"


def syntax_css(theme: Theme, prefix: str = "") -> str:
    """Pygments' classes in the theme's syntax colours, the colours the PDF prints."""
    rules = []
    for short in sorted({name for name in STANDARD_TYPES.values() if name}):
        color, bold, italic = theme.token_style(short)
        declarations = []
        if color is not None:
            declarations.append(f"color: {css_hex(color)}")
        if bold:
            declarations.append("font-weight: 700")
        if italic:
            declarations.append("font-style: italic")
        if declarations:
            rules.append(f"{prefix}.codehilite .{short} {{ {'; '.join(declarations)} }}")
    return "\n".join(rules) + "\n"


def reader_css(dark: Theme, options: Any, *, resume: bool) -> str:
    selector = ":root:has(.folio-reader > .folio-theme > input:checked)"
    colors = tokens_css(dark, options, resume=resume, selector=selector)
    syntax = syntax_css(dark, prefix=selector + " ")
    return f"@media screen {{\n{colors}{syntax}}}\n" + _reader_stylesheet()


@lru_cache(maxsize=1)
def _reader_stylesheet() -> str:
    return (resources.files("mardas_folio") / "assets" / "reader.css").read_text(encoding="utf-8")


@lru_cache(maxsize=1)
def stylesheet() -> str:
    return (resources.files("mardas_folio") / "assets" / "folio.css").read_text(encoding="utf-8")


def page_css(theme: Theme, *, cover_full_bleed: bool = False) -> str:
    """Paper size and margins when the web page is printed."""
    width, height = theme.page_width / MM, theme.page_height / MM
    margins = (
        "0"
        if cover_full_bleed
        else f"{_pt(theme.margin_top)} {_pt(theme.margin_x)} {_pt(theme.margin_bottom)}"
    )
    return f"@page {{ size: {width:.1f}mm {height:.1f}mm; margin: {margins}; }}\n"


# Fonts ---------------------------------------------------------------------------------------
def page_text(*parts: str) -> str:
    """The characters a page shows, to subset its fonts to."""
    text = unescape(_TAGS.sub(" ", " ".join(parts)))
    return "".join(sorted(set(text + _BASE_TEXT)))


@lru_cache(maxsize=48)
def _subset(face: Any, text: str) -> tuple[str, str]:
    request = hb.SubsetInput()
    request.unicode_set.update(ord(char) for char in text)
    request.flags = hb.SubsetFlags.NO_HINTING
    result = hb.subset(face.hb_face, request)
    data = bytes(result.blob.data) if result is not None else b""
    data = data or face.data
    kind = "opentype" if face.is_cff else "truetype"
    mime = "font/otf" if face.is_cff else "font/ttf"
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}", kind


def font_faces_css(theme: Theme, options: Any, text: str, *, code: bool, italic: bool) -> str:
    """``@font-face`` rules for the theme's typefaces, embedded and subset to ``text``.

    The files are the ones the PDF embeds (the bundled set, or the export's font folder), so
    a web page and its PDF show the same letters. Italic and monospaced styles are only
    included when the page has text in them.
    """
    from ..typeset.fonts import library_for

    library = library_for(options)
    wanted: list[tuple[str, int, bool]] = []
    for family in dict.fromkeys(
        (theme.family, theme.rtl_family, theme.heading_family, theme.heading_rtl_family)
    ):
        wanted += [(family, 400, False), (family, 700, False)]
        if italic:
            wanted += [(family, 400, True), (family, 700, True)]
    if code:
        wanted += [(theme.mono_family, 400, False), (theme.mono_family, 700, False)]
        if italic:
            wanted.append((theme.mono_family, 400, True))
    rules = []
    seen: set[str] = set()
    for family, weight, slanted in wanted:
        if not library.has_family(family):
            continue
        face, synthesized = library.face(family, weight, slanted)
        if synthesized or face.weight != weight:
            # The browser synthesizes what the family lacks, as the PDF does.
            continue
        key = f"{face.key}:{weight}:{slanted}"
        if key in seen:
            continue
        seen.add(key)
        url, kind = _subset(face, text)
        rules.append(
            "@font-face { "
            f'font-family: "{family}"; src: url("{url}") format("{kind}"); '
            f"font-weight: {weight}; font-style: {'italic' if slanted else 'normal'}; "
            "font-display: swap; }"
        )
    return "\n".join(rules) + ("\n" if rules else "")
