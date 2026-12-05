"""XeLaTeX preamble pieces: fonts, languages and the macros the writer emits."""

from __future__ import annotations

import re

from ..render_contracts import PdfOptions
from .latex_text import Direction

_FONT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._+-]{0,63}\Z")
_THEME_FONTS = {"", "theme", "auto", "default", "sans", "serif"}
_NAMED_FONTS = {"vazirmatn": "Vazirmatn"}
_RTL_FONTS = ("Vazirmatn", "Amiri", "Noto Naskh Arabic", "Noto Sans Arabic", "DejaVu Sans")
_MONO_FONTS = ("DejaVu Sans Mono", "Cousine", "Liberation Mono")

PREAMBLE_MACROS = r"""
\setlength{\parindent}{0pt}\setlength{\parskip}{0.55em plus 0.15em}
\setlength{\emergencystretch}{3em}\setcounter{secnumdepth}{0}
\setlist{itemsep=0.2em,topsep=0.3em,parsep=0.3em}
% Western digits for counters: a language may localise \arabic, which then needs its own font.
\renewcommand{\thepage}{\number\value{page}}\renewcommand{\thefootnote}{\number\value{footnote}}
\setlist[enumerate,1]{label=\arabic*.}
\renewcommand{\theFancyVerbLine}{\small\number\value{FancyVerbLine}}
\definecolor{foliocalloutnote}{HTML}{2563EB}\definecolor{foliocalloutimportant}{HTML}{7C3AED}
\definecolor{foliocalloutwarning}{HTML}{B45309}\definecolor{foliocalloutcaution}{HTML}{DC2626}
\definecolor{foliocallouttip}{HTML}{15803D}
\definecolor{foliodiffadd}{HTML}{15803D}\definecolor{foliodiffdel}{HTML}{B91C1C}
\colorlet{shadecolor}{black!5}
\fvset{commandchars=\\\{\},breaklines=true,breakanywhere=true,fontsize=\small,tabsize=4,
  breaksymbolleft={},breakindent=0pt}
\newlength{\foliotabw}
\newlength{\foliotabflex}
\newlength{\foliotabmin}
\newcommand{\foliotabhead}[3]{%
  \settowidth{\foliotabmin}{\textbf{#3}}%
  \ifdim\foliotabmin>#2\foliotabw\setlength{\foliotabmin}{#2\foliotabw}\fi
  \addtolength{\foliotabflex}{-\foliotabmin}%
  \expandafter\edef\csname foliotabmin@#1\endcsname{\the\foliotabmin}}
\newcommand{\foliotarget}[1]{\ifvmode\nointerlineskip\vbox to 0pt{\vss\hypertarget{#1}{}}\nointerlineskip
  \else\hypertarget{#1}{}\fi}
\makeatletter
\newsavebox{\foliobox}
\newcommand*{\foliofit}[1]{\sbox{\foliobox}{#1}%
  \Gscale@div\@tempa{0.78\textheight}{\dimexpr\ht\foliobox+\dp\foliobox\relax}%
  \Gscale@div\@tempb{\linewidth}{\wd\foliobox}%
  \ifdim\@tempb\p@<\@tempa\p@\let\@tempa\@tempb\fi
  \ifdim\@tempa\p@<\p@\scalebox{\@tempa}{\usebox{\foliobox}}\else\usebox{\foliobox}\fi}
\makeatother
\newenvironment{foliofigure}%
  {\par\bigskip\noindent\begin{minipage}{\linewidth}\centering}%
  {\end{minipage}\par\bigskip}
\newcommand{\foliocaption}[2]{\par\begingroup\small\centering
  \ifx\relax#1\relax\else\textbf{#1}\ \fi #2\par\endgroup\smallskip}
\newcommand{\foliocodelabel}[1]{\par\medskip\noindent{\footnotesize\color{black!65}\ttfamily #1}\par\nopagebreak\vspace{-0.15em}}
\newenvironment{foliocallout}[2]%
  {\par\medskip\def\FrameCommand{{\color{#1}\vrule width 3pt}\hspace{0.8em}}%
   \MakeFramed{\advance\hsize-\width\FrameRestore}%
   \ifx\relax#2\relax\else{\color{#1}\bfseries #2}\par\smallskip\fi}%
  {\endMakeFramed\par\medskip}
\newenvironment{foliobib}%
  {\begin{list}{}{\setlength{\leftmargin}{1.5em}\setlength{\itemindent}{-1.5em}%
    \setlength{\itemsep}{0.45em}\setlength{\parsep}{0pt}}\sloppy}{\end{list}}
\newenvironment{foliolisting}%
  {\par\begingroup\ttfamily\small\raggedright\setlength{\parindent}{0pt}}{\par\endgroup\medskip}
\newcommand{\foliocode}[1]{\texttt{#1}}
\newcommand{\foliomark}[1]{{\setlength{\fboxsep}{1pt}\colorbox{yellow!35}{#1}}}
\newcommand{\foliokbd}[1]{\fbox{\foliocode{#1}}}
\newcommand{\foliochecked}{\ensuremath{\boxtimes}\ }
\newcommand{\foliounchecked}{\ensuremath{\square}\ }
""".strip()


def _safe_name(value: str | None) -> str | None:
    name = _NAMED_FONTS.get((value or "").strip().casefold(), (value or "").strip())
    return name if name.casefold() not in _THEME_FONTS and _FONT_NAME.fullmatch(name) else None


def _first_available(names: tuple[str, ...], template: str) -> str:
    """Nest ``\\IfFontExistsTF`` so the first installed family wins; otherwise do nothing."""
    result = ""
    for name in reversed(names):
        result = rf"\IfFontExistsTF{{{name}}}{{{template.replace('NAME', name)}}}{{{result}}}"
    return result


def font_setup(options: PdfOptions, *, base: Direction, rtl_text: bool) -> list[str]:
    """Fonts and languages: Latin in the main family, Arabic script in an installed face."""
    latin = _safe_name(options.body_font)
    mono = _first_available(_MONO_FONTS, r"\setmonofont[Scale=MatchLowercase]{NAME}")
    if (options.body_font or "").casefold() == "sans":
        mono += r"\renewcommand{\familydefault}{\sfdefault}"
    if not rtl_text:
        main = [_first_available((latin,), r"\setmainfont{NAME}")] if latin else []
        return [*main, mono]
    arabic = "[Script=Arabic,Scale=MatchUppercase]"
    lines = [r"\usepackage{polyglossia}"]
    if base == "ltr":
        lines += [r"\setmainlanguage{english}", r"\setotherlanguage[numerals=western]{persian}"]
        if latin:
            lines.append(_first_available((latin,), r"\setmainfont{NAME}"))
        lines.append(
            _first_available(_RTL_FONTS, r"\newfontfamily\persianfont" + arabic + "{NAME}")
        )
    else:
        lines += [r"\setmainlanguage[numerals=western]{persian}", r"\setotherlanguage{english}"]
        lines.append(_first_available(_RTL_FONTS, r"\setmainfont" + arabic + "{NAME}"))
        lines.append(
            _first_available((latin or "Latin Modern Roman",), r"\newfontfamily\englishfont{NAME}")
        )
    # A Persian-digit number left to right, so ۳.۱۴ is not split at its point, in the Persian face.
    lines += [
        _first_available(_RTL_FONTS, r"\newfontfamily\foliopersianface" + arabic + "{NAME}"),
        r"\newcommand{\foliopersiannumber}[1]{\textenglish{{%",
        r"  \ifdefined\foliopersianface\foliopersianface\fi#1}}}",
    ]
    return [*lines, mono]
