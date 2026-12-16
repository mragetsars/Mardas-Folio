"""The LaTeX edition's design: the PDF's theme, typefaces and colours, as a XeLaTeX preamble.

Every format is one design. The native typesetter reads its tokens from
``typeset.theme.build_theme``; the web edition turns them into CSS (``web_design``) and this
module turns the same tokens into TeX: named colours, the bundled typefaces staged beside the
``.tex`` file, headings, lists, callouts, quotations, code blocks, tables, contents, notes,
the running footer and the cover, each with the native layout's measures. The source stays an
ordinary, editable LaTeX document: every decision is a macro or a length in its preamble.
"""

from __future__ import annotations

import json
import math
import mimetypes
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pygments.formatters import LatexFormatter
from pygments.style import Style
from pygments.token import STANDARD_TYPES

from ..typeset.canvas import Color, mix
from ..typeset.fonts import FONT_DIR, Face, FontLibrary, library_for
from ..typeset.theme import CALLOUT_COLORS, MM, Theme, css_hex
from . import latex_text as text
from .latex_assets import AssetStore

# The native heading gaps, in body sizes: space above and below each level.
_HEADING_SPACE = {1: (2.1, 0.77), 2: (1.75, 0.55), 3: (1.4, 0.4), 4: (1.2, 0.4), 5: (1.0, 0.4)}
_ARTICLE = ("section", "subsection", "subsubsection", "paragraph", "subparagraph")
_BOOK = ("chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph")


def _hex(color: Color) -> str:
    return css_hex(color)[1:].upper()


def _pt(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".") + "pt"


def _licences() -> dict[str, str]:
    manifest = json.loads((FONT_DIR / "fonts.json").read_text(encoding="utf-8"))
    return {item["file"]: item.get("licence", "") for item in manifest["fonts"]}


def syntax_definitions(theme: Theme) -> str:
    """Pygments' LaTeX macros in the theme's syntax colours, the colours the PDF prints."""
    styles: dict[Any, str] = {}
    for token, short in STANDARD_TYPES.items():
        if not short:
            continue
        color, bold, italic = theme.token_style(short)
        parts = [*(["bold"] if bold else []), *(["italic"] if italic else [])]
        if color is not None:
            parts.append(css_hex(color))
        if parts:
            styles[token] = " ".join(parts)
    style = type("FolioSyntax", (Style,), {"styles": styles, "background_color": ""})
    return LatexFormatter(style=style).get_style_defs().strip()


@dataclass
class _Typeface:
    """One family's four styles as staged files, and what XeLaTeX must synthesize."""

    files: dict[str, str]
    fake_bold: bool
    fake_slant: set[str]


class LatexDesign:
    """The preamble pieces for one document, drawn from the theme its PDF is set with."""

    def __init__(
        self,
        theme: Theme,
        options: Any,
        assets: AssetStore,
        *,
        base: text.Direction,
        rtl_text: bool,
        persian: bool = False,
    ) -> None:
        self.theme = theme
        self.options = options
        self.assets = assets
        self.base = base
        self.rtl_text = rtl_text
        # A Persian document numbers its pages in Persian digits, as the PDF does.
        self.persian = persian and rtl_text
        self.library: FontLibrary = library_for(options)
        self._staged: dict[str, str] = {}
        self._licences = _licences()
        self.notices: dict[str, str] = {}
        self.families: set[str] = set()

    # Colours ---------------------------------------------------------------------------
    def colors(self) -> str:
        theme = self.theme
        background = theme.background
        named: dict[str, Color] = {
            "foliopage": background,
            "folioink": theme.ink,
            "folioheading": theme.heading,
            "foliomuted": theme.muted,
            "folioline": theme.line,
            "foliolinestrong": theme.line_strong,
            "foliogridline": theme.grid_line,
            "foliosoft": theme.soft,
            "foliopanel": theme.panel,
            "foliocodebg": theme.code,
            "foliozebra": theme.zebra,
            "foliomarkbg": theme.mark,
            "folioaccent": theme.accent,
            "folioaccenttwo": theme.accent_2,
            "folioaccentsoft": theme.accent_soft,
            "folioaccentline": theme.accent_line,
            "folioquote": mix(theme.ink, theme.muted, 0.45),
            "folioinlinecode": mix(theme.ink, theme.accent, 0.25),
            "foliosummary": mix(theme.ink, theme.muted, 0.25),
            "foliocoverdecor": mix(theme.accent_soft, theme.accent, 0.18),
            "foliocodehll": mix(theme.code, theme.accent, 0.12),
            "foliodiffadd": theme.token_style("gi")[0] or theme.muted,
            "foliodiffdel": theme.token_style("gd")[0] or theme.ink,
            # Added and removed lines: the PDF's bands, drawn at 14% over the code panel.
            "foliochangeadd": (0.1, 0.7, 0.3),
            "foliochangedel": (0.9, 0.2, 0.2),
        }
        for kind in CALLOUT_COLORS:
            color, fill, stroke = theme.callout_colors(kind)
            named[f"foliocallout{kind}"] = color
            named[f"foliocallout{kind}fill"] = fill
            named[f"foliocallout{kind}line"] = stroke
        lines = [
            rf"\definecolor{{{name}}}{{HTML}}{{{_hex(color)}}}" for name, color in named.items()
        ]
        if theme.page is not None:
            # Dark paper: the page colour and the text colour are the document's own.
            lines.append(r"\pagecolor{foliopage}\AtBeginDocument{\color{folioink}}")
        else:
            lines.append(r"\AtBeginDocument{\color{folioink}}")
        return "\n".join(lines)

    # Typefaces -------------------------------------------------------------------------
    def _stage(self, face: Face) -> str:
        """Copy a font file beside the source once and return its name there."""
        key = face.key
        self.families.add(face.family)
        if key not in self._staged:
            suffix = "otf" if face.is_cff else "ttf"
            path = self.assets.add(face.data, suffix, prefix="font")
            self._staged[key] = path.rsplit("/", 1)[1]
            licence = self._licences.get(face.path.name, "")
            if licence and face.path.parent == FONT_DIR:
                notice = (FONT_DIR / licence).read_bytes()
                self.notices[face.family] = self.assets.add(notice, "txt", prefix="lic")
        return self._staged[key]

    def _typeface(self, family: str) -> _Typeface:
        files: dict[str, str] = {}
        fake_slant: set[str] = set()
        upright, _ = self.library.face(family, 400, False)
        bold, _ = self.library.face(family, 700, False)
        fake_bold = bold.weight < 600
        files["Upright"] = self._stage(upright)
        files["Bold"] = self._stage(upright if fake_bold else bold)
        for shape, weight in (("Italic", 400), ("BoldItalic", 700)):
            face, synthesized = self.library.face(family, weight, True)
            if synthesized:
                fake_slant.add(shape)
                face = upright if weight == 400 or fake_bold else bold
            files[shape] = self._stage(face)
        return _Typeface(files, fake_bold, fake_slant)

    def _font_options(self, family: str, *features: str) -> str:
        face = self._typeface(family)
        parts = [f"Path={self.assets.directory}/", *features]
        for shape in ("Upright", "Bold", "Italic", "BoldItalic"):
            parts.append(f"{shape}Font={{{face.files[shape]}}}")
            extra = []
            if face.fake_bold and shape.startswith("Bold"):
                extra.append("FakeBold=2")
            if shape in face.fake_slant:
                extra.append("FakeSlant=0.18")
            if extra:
                parts.append(f"{shape}Features={{{','.join(extra)}}}")
        return "[" + ",".join(parts) + "]"

    def fonts(self, *, math: bool) -> list[str]:
        """The theme's typefaces, staged beside the source, and the languages they set."""
        theme = self.theme
        arabic = "Script=Arabic"
        # The PDF's word space shrinks by a quarter of itself (XeTeX's default is a third).
        space = "WordSpace={1,1,0.75}"
        latin = self._font_options(theme.family, space)
        lines = [r"\usepackage{fontspec}"]
        if math:
            math_face, _ = self.library.face(theme.math_family, 400, False)
            lines.append(r"\usepackage{unicode-math}")
            lines.append(
                rf"\setmathfont{{{self._stage(math_face)}}}[Path={self.assets.directory}/]"
            )
        rtl = self.base == "rtl"
        if not self.rtl_text:
            lines.append(rf"\setmainfont{{FolioBody}}{latin}")
        else:
            persian = self._font_options(theme.rtl_family, arabic, space)
            lines.append(r"\usepackage{polyglossia}")
            if rtl:
                lines += [
                    r"\setmainlanguage[numerals=western]{persian}",
                    r"\setotherlanguage{english}",
                    rf"\setmainfont{{FolioPersian}}{persian}",
                    rf"\newfontfamily\englishfont{{FolioBody}}{latin}",
                ]
            else:
                lines += [
                    r"\setmainlanguage{english}",
                    r"\setotherlanguage[numerals=western]{persian}",
                    rf"\setmainfont{{FolioBody}}{latin}",
                    rf"\newfontfamily\persianfont{{FolioPersian}}{persian}",
                ]
            # A Persian-digit number left to right, so ۳.۱۴ is not split at its point; Persian
            # inside code is set in the Persian face, as the PDF sets it.
            lines += [
                rf"\newfontfamily\foliopersianface{{FolioPersianDigits}}{persian}",
                r"\newcommand{\foliopersiannumber}[1]{\textenglish{{\foliopersianface#1}}}",
                rf"\newfontfamily\persianfonttt{{FolioPersianMono}}{persian}",
                r"\let\arabicfonttt\persianfonttt",
                # Each language switch restores its spacing from this flag: one word space after
                # a full stop, as the PDF sets it. (\PolyglossiaSetup would reset the rest too.)
                r"\ExplSyntaxOn\bool_gset_true:N\g__xpg_english_fs_bool"
                r"\bool_gset_true:N\g__xpg_persian_fs_bool\ExplSyntaxOff",
            ]
        heading, heading_rtl = theme.heading_family, theme.heading_rtl_family
        if rtl and self.rtl_text and heading_rtl != theme.rtl_family:
            options = self._font_options(heading_rtl, arabic)
            lines.append(rf"\newfontfamily\folioheadingfont{{FolioHeading}}{options}")
        elif not rtl and heading != theme.family:
            lines.append(
                rf"\newfontfamily\folioheadingfont{{FolioHeading}}{self._font_options(heading)}"
            )
        else:
            lines.append(r"\newcommand{\folioheadingfont}{\normalfont}")
        lines.append(rf"\setmonofont{{FolioMono}}{self._font_options(theme.mono_family)}")
        # XeTeX positions words with glue. Include the space glyph in each text face's
        # subset so PDF text extractors can look up its advance instead of guessing it.
        # A shipout artifact has no ink and takes no space in the document layout.
        families = [r"\normalfont", r"\folioheadingfont", r"\ttfamily"]
        if self.rtl_text:
            families.append(r"\englishfont" if rtl else r"\persianfont")
        samples = "".join(rf"{{{family}\foliospaces}}" for family in families)
        lines.extend(
            [
                r"\newcommand{\foliospaces}{\char32{\bfseries\char32}"
                r"{\itshape\char32}{\bfseries\itshape\char32}}",
                r"\AddToHookNext{shipout/background}{\put(0,0){\special{pdf:content /Artifact BMC}"
                + samples
                + r"\special{pdf:content EMC}}}",
            ]
        )
        notices = ", ".join(
            rf"{family}: \foliolicense{{{path}}}" for family, path in sorted(self.notices.items())
        )
        if notices:
            lines.insert(
                0, f"% Typefaces (SIL Open Font License 1.1; see each licence file): {notices}"
            )
        return lines

    # Type, spacing and the page --------------------------------------------------------
    def body(self) -> str:
        theme = self.theme
        size, lead = theme.size, theme.size * theme.leading
        small = theme.small_size
        para = theme.paragraph_space
        align = {
            "start": r"\raggedleft" if self.base == "rtl" else r"\raggedright",
            "end": r"\raggedright" if self.base == "rtl" else r"\raggedleft",
            "left": r"\raggedright",
            "right": r"\raggedleft",
            "center": r"\centering",
        }.get(theme.align, "")
        return "\n".join(
            [
                r"\makeatletter",
                rf"\renewcommand\normalsize{{\@setfontsize\normalsize{{{_pt(size)}}}{{{_pt(lead)}}}"
                r"\abovedisplayskip=0.8em plus 0.2em minus 0.4em"
                r"\belowdisplayskip=\abovedisplayskip}",
                rf"\renewcommand\small{{\@setfontsize\small{{{_pt(small)}}}{{{_pt(small * 1.42)}}}}}",
                r"\makeatother",
                # The PDF never squeezes a page to fit: no shrink, and stretch for nothing but
                # the ragged foot of the page.
                rf"\setlength{{\parskip}}{{{_pt(para)} plus {_pt(para * 0.25)}}}",
                r"\raggedbottom",
                *([rf"\AtBeginDocument{{{align}}}"] if align else []),
            ]
        )

    def macros(self) -> str:
        """Inline marks, callouts, quotations, code blocks, figures, lists and notes."""
        theme = self.theme
        u = theme.size
        code = theme.code_size
        para = theme.paragraph_space
        digits = r"\foliofadigits{#1}" if self.persian else "#1"
        # The PDF measures a block's gap from the line box of the text beside it; tcolorbox's
        # balanced skips measure from 0.3 and 0.7 of the baseline skip, so the difference is
        # folded into the skip. Gaps collapse to the larger of two, as \addvspace does.
        line = u * theme.leading
        family = theme.rtl_family if self.base == "rtl" else theme.family
        top, bottom = self._line(family, u, theme.leading)

        def before(gap: float) -> str:
            return _pt(gap + bottom - 0.3 * line)

        def after(gap: float) -> str:
            return _pt(gap + top - 0.7 * line)

        # Inside a code panel the lines are a baseline skip of 1.5 code sizes apart, the first
        # and last set on struts of 0.7 and 0.3 of it; the PDF pads its own line boxes instead.
        code_top, code_bottom = self._line(theme.mono_family, code, 1.5)
        rule = 0.6
        code_pad_top = u * 0.8 + code_top - 1.05 * code - rule
        code_pad_titled = u * 0.7 + code_top - 1.05 * code - 0.5
        code_pad_bottom = u * 0.8 + code_bottom - 0.45 * code - rule
        # The PDF's line is never shorter than its paragraph's font: the label's small type sits
        # on a line box of the body face, at the label's leading.
        label_top, label_bottom = (
            max(pair)
            for pair in zip(
                self._line(theme.family, u * 0.68, 1.2, 700),
                self._line(theme.family, u, 1.2),
                strict=True,
            )
        )
        label_strut = rf"\rule[-{_pt(label_bottom)}]{{0pt}}{{{_pt(label_top + label_bottom)}}}"

        return rf"""
\makeatletter
% Which edge a line starts at: the bar of a callout or a quotation sits there.
\newcommand\folio@ifrtl[2]{{\@ifundefined{{if@RTL}}{{#2}}{{\csname if@RTL\endcsname#1\else#2\fi}}}}
\newcommand\foliocodesize{{\@setfontsize\foliocodesize{{{_pt(code)}}}{{{_pt(code * 1.5)}}}}}
% Page numbers in the document's digits: \foliodigits{{12}} is ۱۲ in a Persian document.
\def\folio@fadigit#1{{\ifcase#1 ۰\or ۱\or ۲\or ۳\or ۴\or ۵\or ۶\or ۷\or ۸\or ۹\fi}}
\def\folio@fa#1{{\ifx#1\relax\else\folio@fadigit#1\expandafter\folio@fa\fi}}
\newcommand\foliofadigits[1]{{\expandafter\folio@fa\number#1\relax}}
\newcommand\foliodigits[1]{{{digits}}}
% The page a target is on, read back from the previous run.
\newcommand\foliopageof[1]{{\foliodigits{{\getpagerefnumber{{#1}}}}}}
\makeatother
% The PDF sets words apart by one space and breaks lines only where a word has a hyphen; a
% justified line may stretch its spaces to twice their stretch (badness 800).
\frenchspacing\hyphenpenalty=10000\tolerance=800\relax
% A list keeps the paragraph gap round it (its own 0.35 em is the smaller of the two in the
% PDF), 0.22 em between items, and 0.35 em above a nested list.
\setlist{{itemsep={_pt(u * 0.22)},topsep=0pt,partopsep=0pt,parsep=0pt,leftmargin={_pt(u * 1.45)}}}
\setlist[2]{{topsep={_pt(u * 0.35)}}}
\setlist[3]{{topsep={_pt(u * 0.35)}}}
\setlist[itemize,1]{{label=\textcolor{{folioaccent}}{{\textbullet}}}}
\setlist[itemize,2]{{label=\textcolor{{folioaccent}}{{\raisebox{{0.1ex}}{{\scriptsize$\circ$}}}}}}
\setlist[itemize,3]{{label=\textcolor{{folioaccent}}{{\rule[0.25ex]{{0.32em}}{{0.32em}}}}}}
\setlist[enumerate,1]{{label=\textcolor{{folioaccent}}{{\bfseries\arabic*.}}}}
\setlist[enumerate,2]{{label=\textcolor{{folioaccent}}{{\bfseries\alph*.}}}}
\newcommand{{\foliocode}}[1]{{\begingroup\ttfamily\color{{folioinlinecode}}%
  \fontsize{{0.88em}}{{1em}}\selectfont #1\endgroup}}
\makeatletter
\newtcbox{{\folio@chip}}{{on line,colback=foliosoft,colframe=folioline,boxrule=0.5pt,arc=2.2pt,
  boxsep=0pt,left=2.2pt,right=2.2pt,top=1.1pt,bottom=1.1pt}}
\newcommand{{\foliocodechip}}[1]{{\texorpdfstring{{\folio@chip{{\foliocode{{#1}}}}}}{{#1}}}}
\makeatother
\newcommand{{\foliomark}}[1]{{{{\setlength{{\fboxsep}}{{1pt}}\colorbox{{foliomarkbg}}{{#1}}}}}}
\newcommand{{\foliokbd}}[1]{{{{\setlength{{\fboxsep}}{{1.2pt}}\setlength{{\fboxrule}}{{0.6pt}}%
  \fcolorbox{{foliolinestrong}}{{foliopanel}}{{\ttfamily\fontsize{{0.86em}}{{1em}}\selectfont #1}}}}}}
% A checkbox is the PDF's: a 0.78 em square sitting 0.04 em under the baseline, filled in the
% accent with a white tick when checked, a hairline when not. A task item's box hangs in the
% start margin with its text 1.55 em in; a box in running text keeps 1.35 em.
\newcommand{{\foliochecked}}{{\tikz[baseline=0pt,x=0.78em,y=0.78em]{{%
  \fill[folioaccent,rounded corners=0.17em] (0,-0.05) rectangle (1,0.95);
  \draw[white,line width=0.1em,line cap=round,line join=round] (0.24,0.43)--(0.43,0.23)--(0.78,0.65);}}}}
\newcommand{{\foliounchecked}}{{\tikz[baseline=0pt,x=0.78em,y=0.78em]{{%
  \draw[foliolinestrong,line width=0.7pt,rounded corners=0.17em] (0,-0.05) rectangle (1,0.95);}}}}
\newcommand{{\foliotask}}[1]{{\leavevmode\kern-1.55em#1\kern0.77em\ignorespaces}}
\newcommand{{\foliotick}}[1]{{#1\kern0.57em\ignorespaces}}
\newcommand{{\foliorule}}{{\par\vspace{{{_pt(u * 0.8)}}}\noindent{{\color{{foliolinestrong}}%
  \rule{{\linewidth}}{{0.75pt}}}}\par\vspace{{{_pt(u * 0.8)}}}}}
\hypersetup{{colorlinks=true,linkcolor=folioaccent,urlcolor=folioaccent,citecolor=folioaccent}}
% A callout: the tinted panel, a hairline round it and the coloured bar at its start edge.
\makeatletter
\newcommand\folio@bar[1]{{%
  \begin{{scope}}\clip[rounded corners={_pt(u * 0.5)}] (frame.south west) rectangle (frame.north east);
  \folio@ifrtl{{\fill[#1] ([xshift=-2.4pt]frame.south east) rectangle (frame.north east);}}%
    {{\fill[#1] (frame.south west) rectangle ([xshift=2.4pt]frame.north west);}}%
  \end{{scope}}}}
\newtcolorbox{{foliocalloutbox}}[1]{{enhanced,breakable,colback=#1fill,colframe=#1line,coltext=folioink,
  boxrule=0.6pt,arc={_pt(u * 0.5)},boxsep=0pt,left={_pt(u * 0.75 + 2.4)},right={_pt(u * 0.75 + 2.4)},
  top={_pt(u * 0.75)},bottom={_pt(u * 0.75)},
  before skip balanced={before(para * 1.2)},after skip balanced={after(para * 1.2)},
  overlay unbroken and first={{\folio@bar{{#1}}}},overlay middle and last={{\folio@bar{{#1}}}},
  before upper={{\parskip={_pt(para * 0.6)}}}}}
\newenvironment{{foliocallout}}[2]%
  {{\begin{{foliocalloutbox}}{{#1}}\ifx\relax#2\relax\else{{\color{{#1}}\bfseries #2}}\par\nobreak
    \vspace{{-\parskip}}\fi}}%
  {{\end{{foliocalloutbox}}}}
% A quotation: the strong rule at the start edge, the text inset and quieter.
\newtcolorbox{{folioquotebox}}[1][]{{enhanced,breakable,blanker,
  left={_pt(u * 1.1)},right=0pt,top={_pt(u * 0.15)},bottom={_pt(u * 0.15)},
  before skip balanced={before(para * 1.2)},after skip balanced={after(para * 1.2)},
  overlay={{\folio@ifrtl{{\fill[foliolinestrong] ([xshift=-2.2pt]frame.south east) rectangle (frame.north east);}}%
    {{\fill[foliolinestrong] (frame.south west) rectangle ([xshift=2.2pt]frame.north west);}}}},
  before upper={{\color{{folioquote}}\parskip={_pt(para * 0.6)}}},#1}}
\renewenvironment{{quote}}{{\folio@ifrtl{{\begin{{folioquotebox}}[left=0pt,right={_pt(u * 1.1)}]}}%
  {{\begin{{folioquotebox}}}}}}{{\end{{folioquotebox}}}}
\makeatother
% A code block: the code panel, a header band when it is titled, lines that wrap under their
% own indentation, and the highlighted lines in full-width bands.
\tcbset{{folio code/.style={{enhanced,breakable,colback=foliocodebg,colframe=folioline,boxrule=0.6pt,
  arc={_pt(u * 0.5)},boxsep=0pt,left={_pt(u * 0.8)},right={_pt(u * 0.8)},
  top={_pt(code_pad_top)},bottom={_pt(code_pad_bottom)},
  before skip balanced={before(para * 1.1)},after skip balanced={after(para * 1.2)},
  before upper={{\parskip=0pt}}}}}}
\newtcolorbox{{foliocodeblock}}{{folio code}}
% The title band: the label on the PDF's own line box, half a step of padding round it.
\newtcolorbox{{foliocodetitled}}[1]{{folio code,top={_pt(code_pad_titled)},title={{{label_strut}#1}},
  colbacktitle=foliocodebg,coltitle=foliomuted,toptitle={_pt(u * 0.5 - rule)},bottomtitle={_pt(u * 0.5)},
  lefttitle={_pt(u * 0.8)},titlerule=0.5pt,
  fonttitle={{\normalfont\bfseries\fontsize{{{_pt(u * 0.68)}}}{{{_pt(u * 0.82)}}}\selectfont}}}}
% A highlighted or changed line: a band across the whole panel, padding included, drawn
% translucent so the line number over it stays legible.
\makeatletter
\newcommand\folio@band[2]{{\rlap{{\hspace*{{-\dimexpr\leftmargin+{_pt(u * 0.8)}\relax}}%
  \tikz[baseline=0pt]\fill[#1,fill opacity=#2] (0pt,-\dp\strutbox) rectangle
  (\hsize+{_pt(u * 1.6)},\ht\strutbox);}}}}
\def\FancyVerbHighlightLineFirst#1{{\folio@band{{folioaccent}}{{0.12}}#1}}
\let\FancyVerbHighlightLineMiddle\FancyVerbHighlightLineFirst
\let\FancyVerbHighlightLineLast\FancyVerbHighlightLineFirst
\let\FancyVerbHighlightLineSingle\FancyVerbHighlightLineFirst
\newcommand\foliochanged[1]{{\folio@band{{#1}}{{0.14}}}}
\makeatother
\newlength\foliocodeem\setlength\foliocodeem{{{_pt(code)}}}
% Long lines wrap under their own indentation, two spaces further in.
\fvset{{commandchars=\\\{{\}},breaklines=true,breakanywhere=true,breakautoindent=true,
  breakindent=1.2\foliocodeem,breaksymbolleft={{}},fontsize=\foliocodesize,tabsize=4,
  highlightcolor=foliocodehll,numbersep={_pt(code * 0.9)},
  listparameters={{\setlength{{\topsep}}{{0pt}}\setlength{{\partopsep}}{{0pt}}}}}}
\renewcommand{{\theFancyVerbLine}}{{\textcolor{{foliomuted}}{{\foliocodesize\number\value{{FancyVerbLine}}}}}}
\newcommand{{\foliocodelabel}}[1]{{\par\medskip\noindent{{\color{{foliomuted}}\bfseries
  \fontsize{{{_pt(u * 0.68)}}}{{{_pt(u * 0.82)}}}\selectfont #1}}\par\nopagebreak\vspace{{-0.15em}}}}
% Figures and captions: the caption small and muted under its figure, its label in the ink.
% A figure keeps 1.2 paragraph gaps round it and ends as a line of text would, so the next
% paragraph's own skip and baseline make up the rest of the gap below.
\newenvironment{{foliofigure}}%
  {{\par\addvspace{{{_pt(para * 0.2)}}}\noindent\begin{{minipage}}{{\linewidth}}\centering}}%
  {{\end{{minipage}}\par\prevdepth={_pt(bottom)}\addvspace{{{_pt(para * 0.2)}}}}}
\newcommand{{\foliocaption}}[2]{{\par\begingroup\small\centering\color{{foliomuted}}%
  \vspace{{{_pt(u * 0.45)}}}\ifx\relax#1\relax\else{{\color{{folioink}}\bfseries #1}}\ \fi #2\par\endgroup}}
\newenvironment{{foliobib}}%
  {{\begin{{list}}{{}}{{\setlength{{\leftmargin}}{{1.5em}}\setlength{{\itemindent}}{{-1.5em}}%
    \setlength{{\itemsep}}{{0.45em}}\setlength{{\parsep}}{{0pt}}}}\sloppy}}{{\end{{list}}}}
\newenvironment{{foliolisting}}%
  {{\par\begingroup\ttfamily\foliocodesize\raggedright\setlength{{\parindent}}{{0pt}}}}{{\par\endgroup\medskip}}
% Notes: a short rule at the start edge, the notes small and quieter than the text.
\makeatletter
\renewcommand\footnoterule{{\kern-3pt\hbox to\columnwidth{{\folio@ifrtl{{\hfill}}{{}}%
  {{\color{{foliolinestrong}}\vrule width 0.3\columnwidth height 0.6pt}}\folio@ifrtl{{}}{{\hfill}}}}\kern 2.4pt}}
\renewcommand\footnotesize{{\@setfontsize\footnotesize{{{_pt(theme.small_size)}}}{{{_pt(theme.small_size * 1.42)}}}}}
\makeatother
""".strip()

    # Tables ----------------------------------------------------------------------------
    def tables(self) -> str:
        u = self.theme.size
        pad = u * 0.42
        para = self.theme.paragraph_space
        family = self.theme.rtl_family if self.base == "rtl" else self.theme.family
        _, body_depth = self._line(family, u, self.theme.leading)
        return "\n".join(
            [
                "% Tables: cells padded as printed, header text bold in the heading colour.",
                rf"\newcommand{{\foliotablesize}}{{\fontsize{{{_pt(u * 0.9)}}}"
                rf"{{{_pt(u * 0.9 * 1.45)}}}\selectfont}}",
                rf"\newcommand{{\foliotablesetup}}{{\setlength{{\tabcolsep}}{{{_pt(u * 0.65)}}}"
                rf"\setlength{{\extrarowheight}}{{{_pt(pad)}}}\setlength{{\arrayrulewidth}}{{0.6pt}}"
                r"\arrayrulecolor{folioline}}",
                rf"\newcommand{{\foliocellpad}}{{\rule[-\dimexpr\dp\strutbox+{_pt(pad)}\relax]{{0pt}}{{0pt}}}}",
                r"\newcommand{\foliothead}[1]{{\color{folioheading}\bfseries #1}}",
                r"\newcommand{\folioheadrule}{\arrayrulecolor{foliolinestrong}\hline"
                r"\arrayrulecolor{folioline}}",
                # A table keeps 1.1 paragraph gaps round it, as the PDF does. It ends as a line
                # of text would, a line box's depth under its last rule, so what follows is set
                # from it as from a paragraph: the next paragraph's own skip makes up the rest.
                rf"\setlength{{\LTpre}}{{{_pt(para * 1.1 + 3)}}}"
                rf"\setlength{{\LTpost}}{{{_pt(para * 0.1)}}}",
                rf"\AfterEndEnvironment{{longtable}}{{\ifvmode\prevdepth={_pt(body_depth)}\fi}}",
            ]
        )

    # Headings and contents -------------------------------------------------------------
    def headings(self, *, book: bool) -> str:
        theme = self.theme
        u = theme.size
        para = theme.paragraph_space
        commands = _BOOK if book else _ARTICLE
        rtl = self.base == "rtl"
        body_family = theme.rtl_family if rtl else theme.family
        heading_family = theme.heading_rtl_family if rtl else theme.heading_family
        body_top, body_depth = self._line(body_family, u, theme.leading)
        line = u * theme.leading
        lines = [
            # The accent square a section title starts with, centred 0.36 em above the baseline.
            r"\newcommand{\foliosquare}{\tikz[baseline=0pt]\fill[folioaccent,rounded corners=0.084em]"
            r" (0,0.21em) rectangle (0.3em,0.51em);\hspace{0.32em}}"
        ]
        for index, command in enumerate(commands):
            level = min(index + 1, 5)
            size = theme.heading_size(level)
            before, after = _HEADING_SPACE[level]
            # TeX adds the paragraph skip on either side of a heading and sets each line a
            # baseline skip below the one before; the PDF stacks the line boxes and puts only
            # its own gap between them. The differences are folded into the two spaces.
            top, depth = self._line(heading_family, size, 1.3, 700)
            above = u * before - para + top + body_depth - size * 1.3
            below = u * after - para + depth + body_top - line
            format_ = (
                rf"\folioheadingfont\bfseries\color{{folioheading}}"
                rf"\fontsize{{{_pt(size)}}}{{{_pt(size * 1.3)}}}\selectfont"
            )
            prefix = r"\foliosquare" if level == 2 else ""
            rule = ""
            if level == 1:
                rule = (
                    rf"[\vspace{{{_pt(u * 0.33)}}}{{\color{{foliolinestrong}}\titlerule[0.9pt]}}]"
                )
            lines.append(
                rf"\titleformat{{\{command}}}[block]{{{format_}}}{{}}{{0pt}}{{{prefix}}}{rule}"
            )
            lines.append(
                rf"\titlespacing*{{\{command}}}{{0pt}}"
                rf"{{{_pt(above)} plus {_pt(u * 0.3)}}}{{{_pt(below)}}}"
            )
        # Contents: titles in the ink (the first level bold in the heading colour), indented a
        # step per level, the page numbers muted at the end behind a dotted leader.
        leader = r"\titlerule*[3.2pt]{\textcolor{foliolinestrong}{.}}"
        # A mixed-language heading can leave the contents entry in the Latin font.
        number = (
            r"\foliopersiannumber{\foliodigits{\thecontentspage}}"
            if self.persian
            else r"\contentspage"
        )
        page = rf"\hspace{{4pt}}\textcolor{{foliomuted}}{{\normalfont{number}}}"
        for index, command in enumerate(commands[:4]):
            indent = u * 1.4 * index
            strong = index == 0
            style = r"\bfseries\color{folioheading}" if strong else r"\color{folioink}"
            space = rf"\addvspace{{{_pt(u * 0.35)}}}" if strong else ""
            lines.append(
                rf"\titlecontents{{{command}}}[{_pt(indent)}]{{{space}{style}}}"
                rf"{{}}{{}}{{\hspace{{4pt}}{leader}{page}}}"
            )
        # A list of figures or tables: headed at the third level, its entries set like the
        # contents (the number in the accent, a dotted leader, the page muted at the end).
        lines.append(rf"\newcommand{{\foliolisthead}}[1]{{\{commands[2]}*{{#1}}}}")
        lines.append(
            r"\newcommand{\folioentry}[3]{\par\begingroup\noindent\hypersetup{linkcolor=folioink}"
            r"\hyperlink{#3}{\ifx\relax#1\relax\else{\color{folioaccent}\ttfamily\bfseries"
            r"\fontsize{0.86em}{1em}\selectfont #1}\ \fi#2}\nobreak"
            r"\leaders\hbox to 3.2pt{\hss\textcolor{foliolinestrong}{.}\hss}\hfill"
            rf"\hbox to {_pt(u * 2.6)}{{\hfill\textcolor{{foliomuted}}{{\foliopageof{{#3}}}}}}"
            r"\par\endgroup}"
        )
        lines.append(rf"\newcommand{{\foliolistend}}{{\par\vspace{{{_pt(para * 0.5)}}}}}")
        # Section titles mark their own language runs. Ignore Polyglossia's saved
        # language switches while reading the contents so every row follows the document.
        toc_language = r"\RenewDocumentCommand\selectlanguage{s O{} m}{}" if self.rtl_text else ""
        lines.append(
            r"\makeatletter\let\folio@toc\tableofcontents"
            r"\renewcommand{\tableofcontents}{\begingroup\hypersetup{linkcolor=folioink}"
            rf"{toc_language}\folio@toc\endgroup}}\makeatother"
        )
        return "\n".join(lines)

    # Running footer --------------------------------------------------------------------
    def footer(self, *, title: str, meta: str, persian: bool, numbering: str) -> str:
        """The native running footer: a hairline, the title at the start edge, the
        document's details in the middle and "Page n/N" at the end edge."""
        size = 7.6
        persian = persian and self.persian
        number = r"\foliodigits{\number\value{page}}"
        total = r"\foliopageof{foliolast}"
        label = (
            rf"\textpersian{{صفحه {number} از {total}}}"
            if persian
            else rf"\textenglish{{Page {number}/{total}}}"
            if self.rtl_text
            else rf"Page {number}/{total}"
        )
        start, end = ("R", "L") if self.base == "rtl" else ("L", "R")
        lines = [
            r"\AtEndDocument{\label{foliolast}}",
            r"\newif\iffoliofooter\foliofootertrue",
        ]
        if numbering == "auto":
            # Set from the previous run's \label, so it settles on the second compile.
            lines.append(
                r"\AtBeginDocument{\ifnum\getpagerefnumber{foliolast}>1 \else\foliofooterfalse\fi}"
            )
        font = rf"\normalfont\fontsize{{{_pt(size)}}}{{{_pt(size * 1.2)}}}\selectfont"
        # The hairline sits 1.55 footer sizes above the footer's baseline. Each part opens its
        # line with a strut of a fixed height (a colour change first would leave the box an
        # empty first line), and the rule carries its own gap: bidi's fancyhdr has no
        # \footruleskip.
        cap = size * 0.76
        gap = size * 1.55 - 0.6 - cap
        open_line = rf"\leavevmode\rule{{0pt}}{{{_pt(cap)}}}"
        if self.rtl_text:
            # A page can end inside a passage in the other language; the footer keeps the
            # document's own language and typeface.
            main = r"\textpersian" if self.base == "rtl" else r"\textenglish"
            title = rf"{main}{{{title}}}"
            meta = rf"{main}{{{meta}}}"

        def field(slot: str, color: str, value: str, *, bold: bool = False) -> str:
            weight = r"\bfseries " if bold else ""
            body = rf"{font}\color{{{color}}}{weight}{value}"
            if self.base == "rtl":
                # Keep the direction switches inside each fancyhdr paragraph. The strut
                # remains outside that group, so its placement cannot inherit the last language.
                body = rf"{{\setRL {body}}}"
            return rf"\fancyfoot[{slot}]{{{open_line}\iffoliofooter{body}\fi}}"

        lines += [
            r"\pagestyle{fancy}\fancyhf{}\renewcommand{\headrulewidth}{0pt}",
            r"\renewcommand{\footrulewidth}{\iffoliofooter 0.6pt\else 0pt\fi}",
            r"\renewcommand{\footrule}{{\color{folioline}\hrule width\headwidth"
            rf" height\footrulewidth}}\vskip{_pt(gap)}\relax}}",
            r"\renewcommand{\footruleskip}{0pt}",
            # The title on one line, shortened with an ellipsis when it is too long, as printed.
            field(start, "foliomuted", rf"\truncate{{0.36\headwidth}}{{{title}}}", bold=True),
            field("C", "foliomuted", meta),
            field(end, "folioink", label, bold=True),
            # Chapter and contents pages carry the same footer; only the cover has none.
            r"\fancypagestyle{plain}{}",
        ]
        return "\n".join(lines)

    # Cover -----------------------------------------------------------------------------
    def _line(
        self, family: str, size: float, leading: float, weight: int = 400
    ) -> tuple[float, float]:
        """The height and depth of one line box as the typesetter measures it: the font's
        ascender and descender with the leading's slack shared above and below."""
        face, _ = self.library.face(family, weight, False)
        ascent = face.ascender * size / face.upem
        descent = face.descender * size / face.upem
        slack = size * leading - (ascent + descent)
        return ascent + slack / 2, descent + slack / 2

    def _strut(self, family: str, size: float, leading: float, weight: int = 400) -> str:
        height, depth = self._line(family, size, leading, weight)
        return rf"\rule[-{_pt(depth)}]{{0pt}}{{{_pt(height + depth)}}}"

    def cover(self, cover: Any, inline: Callable[[str], str], logo: str | None) -> str:
        """The native cover drawn with TikZ: the accent rule, the corner circles, the brand,
        the label pill, the title block and the details grid, at the PDF's measures.

        Every position is measured from the page's top corner or from the block above, as the
        typesetter flows them, so a longer title moves what follows it down.
        """
        theme = self.theme
        rtl = self.base == "rtl"
        width, height = theme.page_width, theme.page_height
        left = theme.margin_x
        content = width - 2 * left
        anchor = "north east" if rtl else "north west"
        align = "right" if rtl else "left"
        sign = -1 if rtl else 1
        corner = 18 * MM if rtl else width - 18 * MM
        inner = corner + (16 * MM if rtl else -16 * MM)
        # TikZ sets a node left to right whatever the language: a paragraph node turns right to
        # left in a minipage, a one-line node with \RL{...}, the details table with \setRL.
        direction = r"\setRL " if rtl else ""

        def line(body: str, raw_text: str) -> str:
            # An English-only label already has an LTR language group from inline().
            return rf"\RL{{{body}}}" if rtl and text.has_rtl(raw_text) else body

        def at(x: float, y: float) -> str:
            """A point ``x`` from the page's left edge and ``y`` below its top."""
            return f"([xshift={_pt(x)},yshift={_pt(-y)}]current page.north west)"

        body_family = theme.rtl_family if rtl else theme.family
        heading_family = theme.heading_rtl_family if rtl else theme.heading_family

        def node(name: str, where: str, style: str, body: str, measure: float, strut: str) -> str:
            # The struts make the first and last lines as tall as the PDF's line boxes. The
            # style comes first: a colour change inside a right-to-left line widens its box.
            if rtl:
                # A minipage: TikZ's own text width rebuilds a one-line node left to right.
                return (
                    rf"\node[anchor={anchor},inner sep=0pt] ({name}) at {where}"
                    rf" {{\begin{{minipage}}[t]{{{_pt(measure)}}}\setRL\raggedleft"
                    rf"{style}{strut}{body}{strut}\end{{minipage}}}};"
                )
            return (
                rf"\node[anchor={anchor},inner sep=0pt,text width={_pt(measure)},align={align}]"
                rf" ({name}) at {where} {{{style}{strut}{body}{strut}}};"
            )

        start = width - left if rtl else left
        parts = [
            r"\begin{titlepage}\thispagestyle{empty}",
            r"\begin{tikzpicture}[remember picture,overlay]",
            rf"\coordinate (start) at {at(start, 0)};",
            rf"\fill[folioaccentsoft] {at(corner, 20 * MM)} circle ({_pt(78 * MM)});",
            rf"\fill[foliocoverdecor,opacity=0.8] {at(inner, 62 * MM)} circle ({_pt(30 * MM)});",
            r"\fill[folioaccent] (current page.north west) rectangle"
            r" ([yshift=-4.2pt]current page.north east);",
        ]
        top = max(theme.margin_top, 16 * MM)
        if cover.brand_mode == "subtle" and cover.brand_product:
            words = f"Generated with {inline(cover.brand_name)}"
            if self.rtl_text:
                words = rf"\textenglish{{{words}}}"
            parts.append(
                node(
                    "brand",
                    at(start, top),
                    r"\fontsize{8pt}{9.6pt}\selectfont\bfseries\color{foliomuted}",
                    words,
                    content,
                    self._strut(theme.family, 8, 1.2, 700),
                )
            )
        elif cover.brand_mode != "off":
            mark = 11 * MM
            mark_left = width - left - mark if rtl else left
            tile = rf"\fill[folioaccent,rounded corners={_pt(mark * 0.28)}] {at(mark_left, top)}"
            tile += rf" rectangle {at(mark_left + mark, top + mark)};"
            centre = at(mark_left + mark / 2, top + mark / 2)
            size = f"width={_pt(mark)},height={_pt(mark)}"
            if logo is not None and cover.brand_product:
                # The product mark is white, drawn to sit on the accent tile.
                parts.append(tile)
                parts.append(
                    rf"\node[inner sep=0pt] at {centre} {{\includegraphics[{size}]{{{logo}}}}};"
                )
            elif logo is not None:
                parts.append(
                    rf"\node[inner sep=0pt] at {centre}"
                    rf" {{\includegraphics[{size},keepaspectratio]{{{logo}}}}};"
                )
            else:
                initial = inline((cover.brand_name.strip()[:1] or "M").upper())
                font = rf"\normalfont\bfseries\fontsize{{{_pt(mark * 0.55)}}}{{{_pt(mark * 0.55)}}}\selectfont"
                parts.append(tile)
                parts.append(
                    rf"\node[inner sep=0pt,text=white,font={font}] at {centre} {{{initial}}};"
                )
            # The name and the line under it, centred as a pair on the mark.
            text_x = mark_left - 3.2 * MM if rtl else mark_left + mark + 3.2 * MM
            side = "east" if rtl else "west"
            middle = top + mark / 2
            name_base = middle - 1.2 if cover.brand_footer else middle + 3.2
            name = line(
                r"\fontsize{9.2pt}{11pt}\selectfont\bfseries\color{folioheading}"
                + inline(cover.brand_name),
                cover.brand_name,
            )
            parts.append(
                rf"\node[anchor=base {side},inner sep=0pt] at {at(text_x, name_base)} {{{name}}};"
            )
            if cover.brand_footer:
                footer = line(
                    r"\fontsize{7.8pt}{9.75pt}\selectfont\color{foliomuted}"
                    + inline(cover.brand_footer),
                    cover.brand_footer,
                )
                parts.append(
                    rf"\node[anchor=base {side},inner sep=0pt] at {at(text_x, middle + 9.2)}"
                    rf" {{{footer}}};"
                )

        # The title block, from 30% down the page; each block below the one above it.
        previous = None
        if cover.eyebrow:
            label = inline(cover.eyebrow.upper())
            pill_height, pill_depth = self._line(body_family, 8.4, 1.2, 700)
            parts.append(
                rf"\node[anchor={anchor},inner xsep=8pt,inner ysep=4pt,fill=folioaccentsoft,"
                r"rounded corners=9pt,text=folioaccent,"
                rf"text height={_pt(pill_height)},text depth={_pt(pill_depth)},"
                r"font=\normalfont\bfseries\fontsize{8.4pt}{10.08pt}\selectfont]"
                rf" (eyebrow) at {at(start, height * 0.3)} {{{line(label, cover.eyebrow)}}};"
            )
            previous = ("eyebrow", 9 * MM)

        def below(gap: float) -> str:
            if previous is None:
                return at(start, height * 0.3)
            name, space = previous
            return f"([yshift={_pt(-(space + gap))}]{name}.south -| start)"

        title_size = 30.0 if len(cover.title) < 48 else 25.0
        title_style = (
            r"\folioheadingfont\bfseries\color{folioheading}"
            rf"\fontsize{{{_pt(title_size)}}}{{{_pt(title_size * 1.18)}}}\selectfont "
        )
        title_strut = self._strut(heading_family, title_size, 1.18, 700)
        parts.append(
            node("title", below(0), title_style, inline(cover.title), content * 0.92, title_strut)
        )
        previous = ("title", 0.0)
        if cover.subtitle:
            subtitle_style = (
                rf"\color{{foliomuted}}\fontsize{{14.5pt}}{{{_pt(14.5 * 1.35)}}}\selectfont "
            )
            subtitle_strut = self._strut(body_family, 14.5, 1.35)
            parts.append(
                node(
                    "subtitle",
                    below(3.2 * MM),
                    subtitle_style,
                    inline(cover.subtitle),
                    content * 0.9,
                    subtitle_strut,
                )
            )
            previous = ("subtitle", 0.0)
        if cover.summary:
            parts.append(rf"\coordinate (rule) at {below(7 * MM)};")
            parts.append(
                rf"\fill[folioaccent,rounded corners=0.8pt] (rule)"
                rf" rectangle ++({_pt(sign * 28 * MM)},-1.6pt);"
            )
            summary_strut = self._strut(body_family, 11.2, 1.6)
            paragraphs = (summary_strut + r"\par\vspace{2.5mm}" + summary_strut).join(
                inline(paragraph.replace("\n", " ")) for paragraph in cover.summary
            )
            parts.append(
                node(
                    "summary",
                    f"([yshift={_pt(-(6 * MM + 1.6))}]rule)",
                    rf"\color{{foliosummary}}\fontsize{{11.2pt}}{{{_pt(11.2 * 1.6)}}}\selectfont ",
                    paragraphs,
                    content * 0.86,
                    summary_strut,
                )
            )
        if cover.details:
            parts.append(self._details(cover.details, inline, content, direction))
        parts += [r"\end{tikzpicture}", r"\end{titlepage}"]
        return "\n".join(parts)

    def _details(
        self,
        details: list[tuple[str, list[str]]],
        inline: Callable[[str], str],
        content: float,
        direction: str,
    ) -> str:
        """The details grid, its last row on the bottom margin, under a hairline."""
        theme = self.theme
        rtl = self.base == "rtl"
        columns = 3 if len(details) > 4 else 2
        gutter = 6 * MM
        column = (content - gutter * (columns - 1)) / columns
        cells = []
        for label, values in details:
            # \newline: in a cell, \\ would end the row.
            value_lines = r"\newline ".join(inline(value) for value in values[:6])
            # The label ends its paragraph inside its own size, so it keeps its own leading; the
            # values end with the cell, which scopes their size (a \par before the cell's end
            # would leave the cell's closing strut a line of its own).
            cells.append(
                rf"{{\fontsize{{7.4pt}}{{9.62pt}}\selectfont\bfseries\color{{foliomuted}}"
                rf"{inline(label)}\par}}\vspace{{1.2pt}}"
                rf"\fontsize{{9.6pt}}{{12.96pt}}\selectfont\bfseries\color{{folioheading}}"
                rf"{value_lines}"
            )
        rows = [cells[index : index + columns] for index in range(0, len(cells), columns)]
        ragged = r"\raggedleft" if rtl else r"\raggedright"
        cell = rf">{{{ragged}\arraybackslash}}p{{{_pt(column)}}}"
        spec = "@{}" + rf"@{{\hspace{{{_pt(gutter)}}}}}".join([cell] * columns) + "@{}"
        # \noalign: an optional \\[gap] in a p column counts from the cell's first line.
        body = (rf"\\\noalign{{\vskip{_pt(3.2 * MM + 2.5 * MM)}}}" + "\n").join(
            " & ".join(row + [""] * (columns - len(row))) for row in rows
        )
        # Every row, the last too, keeps 3.2 mm under it, as the typesetter stacks them.
        margin = max(theme.margin_bottom, 16 * MM) + 3.2 * MM
        side = "east" if rtl else "west"
        start = theme.page_width - theme.margin_x if rtl else theme.margin_x
        sign = -1 if rtl else 1
        # No array struts and no paragraph skip: the cells keep the PDF's own line spacing.
        return (
            rf"\node[anchor=south {side},inner sep=0pt] (details) at"
            rf" ([xshift={_pt(start)},yshift={_pt(margin)}]current page.south west)"
            rf" {{{direction}\renewcommand{{\arraystretch}}{{0}}\setlength{{\parskip}}{{0pt}}"
            rf"\begin{{tabular}}{{{spec}}}{body}\end{{tabular}}}};"
            rf"\draw[folioline,line width=0.7pt] ([yshift={_pt(4 * MM)}]details.north {side})"
            rf" -- ++({_pt(sign * content)},0);"
        )

    # Watermark -------------------------------------------------------------------------
    def watermark(
        self,
        *,
        words: str,
        image: str | None,
        opacity: float,
        width_mm: float,
        relative_width: float | None = None,
    ) -> tuple[str, str]:
        """Return preamble resources and a background for content pages."""
        theme = self.theme
        if image is not None:
            width = f"{width_mm:g}mm"
            # Evaluate at shipout because a sheet may mix different paper sizes.
            if relative_width is not None:
                width = rf"{relative_width:g}\pdfpagewidth"
            mark = rf"\includegraphics[width={width}]{{{image}}}"
            angle = 0.0
        else:
            diagonal = math.hypot(theme.page_width, theme.page_height)
            mark = (
                rf"\resizebox{{{_pt(diagonal * 0.6)}}}{{!}}{{\folioheadingfont\bfseries"
                rf"\color{{folioheading}}{words}}}"
            )
            angle = math.degrees(math.atan2(theme.page_height, theme.page_width))
        # PGF's XeTeX driver must register opacity before the first page ships.
        resources = (
            r"\AtBeginDocument{\begingroup\sbox0{\begin{pgfpicture}"
            rf"\pgfsetstrokeopacity{{{opacity:g}}}\pgfsetfillopacity{{{opacity:g}}}"
            r"\end{pgfpicture}}\endgroup}"
        )
        background = (
            "% The watermark is a background, repeated on content pages.\n"
            r"\AddToShipoutPictureBG{\AtPageCenter{\makebox(0,0){"
            r"\begin{tikzpicture}"
            rf"\node[rotate={angle:.2f},opacity={opacity:g},inner sep=0pt] {{{mark}}};"
            r"\end{tikzpicture}}}}"
        )
        return resources, background


def logo_asset(path: Path | None, assets: AssetStore, diagrams: Any) -> str | None:
    """Stage the cover's brand logo as a file XeLaTeX can include."""
    if path is None:
        return None
    try:
        data = Path(path).read_bytes()
    except OSError:
        return None
    mime = mimetypes.guess_type(str(path))[0] or ""
    if mime == "image/svg+xml":
        drawing = diagrams.svg_image(data)
        return assets.add(drawing, "pdf", prefix="dgm") if drawing else None
    return assets.raster(mime, data)
