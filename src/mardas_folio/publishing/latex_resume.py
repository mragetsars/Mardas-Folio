"""Résumé layouts for the XeLaTeX publication.

The composed résumé is ordinary semantic HTML (h1 name, h2 sections, h3 entries and a few
``folio-resume-*`` lines). The LaTeX writer turns those into ``\\section``, ``\\subsection``,
``\\subsubsection`` and four line macros; this module redefines those macros per template, so the
``.tex`` file reads as a small résumé class a person can edit, not as generated formatting.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from ..typeset.resume import MIN_TEXT_PT as MIN_FONT_PT
from ..typeset.resume import Palette
from ..typeset.theme import css_hex

# Paragraph classes the writer wraps in a macro of the same meaning.
RESUME_LINES = {
    "folio-resume-role": "folioresumerole",
    "folio-resume-contacts": "folioresumecontacts",
    "folio-resume-detail": "folioresumedetail",
    "folio-resume-keywords": "folioresumekeywords",
    "folio-resume-period": "folioresumekeywords",
    "folio-resume-headline": "folioresumekeywords",
}


@dataclass(frozen=True, slots=True)
class _Layout:
    name: str  # size and weight of the name heading
    section: str  # style of section titles
    wrap: str = ""  # macro that receives the section title (rule, capitals, bar)
    entry: str = r"\bfseries"
    centered: bool = False
    muted: str = "foliomuted"
    size: float = 1.0  # relative to the export's body size
    leading: float = 1.4
    gap: str = "1em plus 0.2em"  # space above a section title


_LAYOUTS = {
    "minimal": _Layout(name=r"\huge\bfseries", section=r"\large\bfseries"),
    "professional": _Layout(
        name=r"\huge\bfseries",
        section=r"\large\bfseries\color{folioaccent}",
        wrap=r"\FolioRule",
    ),
    "classic": _Layout(
        name=r"\huge\bfseries",
        section=r"\normalsize\bfseries",
        wrap=r"\FolioInkRule",
        centered=True,
    ),
    "modern": _Layout(
        name=r"\Huge\bfseries\color{folioaccent}",
        section=r"\large\bfseries",
        wrap=r"\FolioBar",
        gap="1.1em plus 0.2em",
    ),
    "compact": _Layout(
        name=r"\LARGE\bfseries",
        section=r"\normalsize\bfseries",
        wrap=r"\FolioRule",
        size=0.9,
        leading=1.3,
        gap="0.7em plus 0.1em",
    ),
    "academic": _Layout(
        name=r"\huge\bfseries\color{folioaccent}",
        section=r"\large\bfseries\color{folioaccent}",
        leading=1.42,
        gap="0.85em plus 0.15em",
    ),
    "ats": _Layout(
        name=r"\LARGE\bfseries",
        section=r"\large\bfseries",
        muted="black",
    ),
}


# What the article class sets \small at for each class size. \small is the smallest line a
# résumé prints (contacts, dates, keywords and the page number), so it is what must stay legible.
_SMALL_PT = {10: 9.0, 11: 10.0, 12: 10.95}

# Typesetting a résumé more than once needs a body that is ordinary tokens: verbatim material
# changes category codes and a long table cannot sit in a box.
_UNBOXABLE = (r"\begin{Verbatim", r"\begin{longtable", r"\verb", r"\Verb")

_FIT_PREAMBLE = r"""
% One-page fitting. While it compiles, XeLaTeX sets the résumé at full size and, when that runs
% onto a second page, at smaller sizes, and keeps the largest at which it fits on one page. Type
% and spacing shrink together; the margins stay. The smallest line stops at @MIN@ pt (scale
% @FLOOR@/1000): a résumé that still needs more pages there keeps that size and runs on. The log
% reports the scale chosen. To typeset at full size, replace \FolioFitOnePage{...} with its body.
\makeatletter
\newbox\Folio@trial
\newcount\Folio@scale \newcount\Folio@low \newcount\Folio@high \newcount\Folio@mid
\newif\ifFolio@fits
\def\Folio@floor{@FLOOR@}
\def\Folio@keep#1#2{\begingroup#1%
  \expandafter\xdef\csname Folio@size@#2\endcsname{{\f@size}{\f@baselineskip}}\endgroup}
\Folio@keep\normalsize{normalsize}\Folio@keep\small{small}\Folio@keep\large{large}%
\Folio@keep\Large{Large}\Folio@keep\LARGE{LARGE}\Folio@keep\huge{huge}\Folio@keep\Huge{Huge}%
\def\Folio@scaled#1#2{\expandafter\expandafter\expandafter\Folio@scaled@
  \csname Folio@size@#2\endcsname#1}
\def\Folio@scaled@#1#2#3{\edef#3{\noexpand\@setfontsize\noexpand#3%
  {\strip@pt\dimexpr#1pt*\Folio@scale/1000\relax}%
  {\strip@pt\dimexpr#2*\Folio@scale/1000\relax}}}
\def\Folio@set#1{\Folio@scale=#1\relax
  \Folio@scaled\normalsize{normalsize}\Folio@scaled\small{small}\Folio@scaled\large{large}%
  \Folio@scaled\Large{Large}\Folio@scaled\LARGE{LARGE}\Folio@scaled\huge{huge}%
  \Folio@scaled\Huge{Huge}}
\def\Folio@reset{%
  \global\c@section\z@\global\c@subsection\z@\global\c@subsubsection\z@\global\@nobreakfalse}
% Typeset the body in a box at scale #1, as the page would, and note whether it fits the page.
\long\def\Folio@measure#1#2{\Folio@set{#1}%
  \Folio@reset
  \setbox\Folio@trial\vbox{\hsize\textwidth\linewidth\hsize\normalsize#2\par}%
  \ifdim\dimexpr\ht\Folio@trial+\dp\Folio@trial\relax>\dimexpr\textheight-\topskip\relax
    \global\Folio@fitsfalse\else\global\Folio@fitstrue\fi}
\long\def\Folio@search#1{%
  \ifnum\numexpr\Folio@high-\Folio@low\relax>2
    \Folio@mid=\numexpr(\Folio@low+\Folio@high)/2\relax
    \Folio@measure{\Folio@mid}{#1}%
    \ifFolio@fits\Folio@low=\Folio@mid\else\Folio@high=\Folio@mid\fi
    \expandafter\Folio@search
  \else\expandafter\@gobble\fi{#1}}
\long\def\FolioFitOnePage#1{%
  \Folio@measure{1000}{#1}%
  \ifFolio@fits\Folio@low=1000\relax\else
    \Folio@low=\Folio@floor\relax
    \Folio@measure{\Folio@floor}{#1}%
    \ifFolio@fits\Folio@high=1000\relax\Folio@search{#1}\fi
  \fi
  \Folio@measure{\Folio@low}{#1}%
  \ifFolio@fits
    \typeout{Mardas Folio: the resume fits one page at scale \the\Folio@low/1000.}%
    \unvbox\Folio@trial
  \else
    \@latex@warning@no@line{Mardas Folio: the resume needs more than one page even at
      its @MIN@ pt minimum (scale \the\Folio@low/1000)}%
    % Boxed multicolumn material cannot split inside a page. Typeset the real multi-page flow.
    \Folio@reset\normalsize#1\par
  \fi}
% The box and the page are measured differently; say so if the page disagreed.
\AtEndDocument{\ifFolio@fits\ifnum\c@page>\@ne\@latex@warning@no@line{Mardas Folio: the
  resume was measured to fit one page but printed on more than one page}\fi\fi}
\makeatother
"""


def fit_floor(class_size: int) -> int:
    """The scale, in thousandths, at which the smallest line reaches the readable minimum."""
    return min(1000, math.ceil(MIN_FONT_PT / _SMALL_PT.get(class_size, 10.0) * 1000))


def can_fit(body: str) -> bool:
    """Whether the compiler can typeset ``body`` at trial sizes to fit it on one page."""
    return not any(marker in body for marker in _UNBOXABLE)


def one_page_fit(body: str, class_size: int) -> tuple[str, str]:
    """The preamble and the wrapped body that make XeLaTeX fit a résumé on one page."""
    preamble = (
        _FIT_PREAMBLE.replace("@FLOOR@", str(fit_floor(class_size)))
        .replace("@MIN@", f"{MIN_FONT_PT:g}")
        .strip()
    )
    return preamble, "\\FolioFitOnePage{%\n" + body + "\n}"


def size_factor(template: str) -> float:
    return _LAYOUTS.get(template, _LAYOUTS["minimal"]).size


def leading(template: str) -> float:
    return _LAYOUTS.get(template, _LAYOUTS["minimal"]).leading


def resume_preamble(template: str, palette: Palette) -> str:
    """Section and line macros with the colours of the rendered résumé."""
    layout = _LAYOUTS.get(template, _LAYOUTS["minimal"])
    center = r"\centering" if layout.centered else ""
    contacts_rule = r"\hrule height 0.4pt\nobreak\vskip 0.3em" if template == "academic" else ""
    colors = "\n".join(
        rf"\definecolor{{{name}}}{{HTML}}{{{css_hex(color)[1:].upper()}}}"
        for name, color in (
            ("folioaccent", palette.accent),
            ("foliomuted", palette.muted),
            ("folioresumelink", palette.link),
        )
    )
    return rf"""
% Résumé layout "{template}": edit these macros to restyle the whole document.
\makeatletter
{colors}
\hypersetup{{linkcolor=folioresumelink,urlcolor=folioresumelink,citecolor=folioresumelink}}
\setlength{{\parskip}}{{0.25em plus 0.1em}}
\setlist{{itemsep=0.1em,topsep=0.15em,parsep=0.1em}}
\newcommand{{\FolioRule}}[1]{{#1\nobreak\vskip 0.2em{{\color{{black!25}}\hrule height 0.4pt}}}}
\newcommand{{\FolioInkRule}}[1]{{\FolioRule{{\MakeUppercase{{#1}}}}}}
\newcommand{{\FolioBar}}[1]{{#1\nobreak\nointerlineskip\vskip 0.2em
  \noindent{{\color{{folioaccent}}\rule{{2.4em}}{{1.4pt}}}}\par}}
% Titles stay ragged at their end, as on screen: a justified title with a long address in it
% could find no break and ran past the margin. bidi's version follows the paragraph direction.
\newcommand{{\FolioRagged}}{{\ifdefined\bidi@raggedright\bidi@raggedright\else\raggedright\fi}}
\newcommand{{\folioresumerole}}[1]{{{{{center}{{\bfseries #1}}\par}}}}
\newcommand{{\folioresumecontacts}}[1]{{{contacts_rule}{{{center}{{\small\color{{{layout.muted}}}#1}}\par}}}}
\newcommand{{\folioresumedetail}}[1]{{{{\small\color{{{layout.muted}}}#1}}\par\nopagebreak}}
\newcommand{{\folioresumekeywords}}[1]{{{{\small\color{{{layout.muted}}}#1}}\par}}
\renewcommand\section{{\@startsection{{section}}{{1}}{{\z@}}{{0pt}}{{0.15em}}%
  {{\normalfont{layout.name}{center}}}}}
\renewcommand\subsection{{\@startsection{{subsection}}{{2}}{{\z@}}{{{layout.gap}}}{{0.3em}}%
  {{\normalfont\FolioRagged{layout.section}{layout.wrap}}}}}
\renewcommand\subsubsection{{\@startsection{{subsubsection}}{{3}}{{\z@}}{{0.6em plus 0.1em}}{{0.05em}}%
  {{\normalfont\FolioRagged\normalsize{layout.entry}}}}}
\makeatother
""".strip()


PHOTO_PREAMBLE = r"""
% The portrait is cropped with its aspect ratio intact; its box follows the masthead direction.
\newcommand{\FolioResumePhoto}[4]{%
  \begin{tikzpicture}[x=#2mm,y=#2mm]
    \path[use as bounding box] (0,0) rectangle (1,1);
    \clip #4;
    \node[inner sep=0pt] at (0.5,0.5) {\includegraphics[#3=#2mm]{#1}};
  \end{tikzpicture}}
\newcommand{\FolioResumeMasthead}[4]{%
  \par\noindent
  \ifnum#2=1 \begin{minipage}[t]{#1mm}\vspace{0pt}#4\end{minipage}\hfill\fi
  \begin{minipage}[t]{\dimexpr\linewidth-#1mm-1.2em\relax}
  \vspace{0pt}#3\end{minipage}%
  \ifnum#2=0 \hfill\begin{minipage}[t]{#1mm}\vspace{0pt}#4\end{minipage}\fi
  \par}
""".strip()


COLUMNS_PREAMBLE = r"""
% Ordinary LaTeX columns balance the final page. Narrow page geometry can use fewer columns.
\makeatletter
\newenvironment{FolioResumeColumns}[3]{%
  \def\Folio@cols{#1}%
  \ifnum#1=3 \ifdim\linewidth<38.8em \def\Folio@cols{2}\fi\fi
  \ifdim\linewidth<25.4em \def\Folio@cols{1}\fi
  \ifnum\Folio@cols=1
    \def\Folio@begin{#3}\let\Folio@end\relax
  \else
    \setlength{\columnsep}{1.4em}%
    \setlength{\multicolsep}{0.25em plus 0.1em}%
    \raggedcolumns
    \ifdefined\RTLmulticolcolumns
      \ifnum#2=1 \RTLmulticolcolumns\else\LTRmulticolcolumns\fi
    \else
      \ifnum#2=1 \RLmulticolcolumns\else\LRmulticolcolumns\fi
    \fi
    \def\Folio@begin{\begin{multicols}{\Folio@cols}[#3][3\baselineskip]}%
    \def\Folio@end{\end{multicols}}%
  \fi
  \Folio@begin
}{\Folio@end}
\makeatother
""".strip()


TIMELINE_PREAMBLE = r"""
% Positions are measured at shipout. The second pass joins consecutive markers on the
% same page, with short continuation strokes at a page boundary.
\makeatletter
\zref@addprop{savepos}{abspage}
\newcommand{\FolioTimelineMarker}[3]{%
  \makebox[0.7em]{\raisebox{0.25em}[0pt][0pt]{%
    \zsavepos{folio-time-#1}%
    \begin{tikzpicture}[overlay]
      \ifnum#2>0
        \ifnum\zref@extractdefault{folio-time-#1}{abspage}{0}>0
          \ifnum\zref@extractdefault{folio-time-#2}{abspage}{0}=\zref@extractdefault{folio-time-#1}{abspage}{0}
            \draw[folioaccent,line width=0.6pt] (0,0) --
              (0,\the\dimexpr\zposy{folio-time-#2}sp-\zposy{folio-time-#1}sp\relax);
          \else
            \draw[folioaccent,line width=0.6pt] (0,0) -- (0,0.85em);
          \fi
        \fi
      \fi
      \ifnum#3>0
        \ifnum\zref@extractdefault{folio-time-#3}{abspage}{0}>\zref@extractdefault{folio-time-#1}{abspage}{0}
          \draw[folioaccent,line width=0.6pt] (0,0) -- (0,-0.85em);
        \fi
      \fi
      \fill[folioaccent] (0,0) circle[radius=1.65pt];
    \end{tikzpicture}}}}
\newcommand{\FolioTimelineLabel}[4]{%
  \begin{minipage}[t]{\dimexpr\labelwidth-0.8em\relax}%
    \FolioRagged\small\color{foliomuted}#1\strut
  \end{minipage}\hfill\FolioTimelineMarker{#2}{#3}{#4}}
\newcommand{\FolioTimelineTitle}[1]{%
  \noindent{\FolioRagged\bfseries#1\par}\nobreak\@afterheading}
\newenvironment{FolioResumeTimeline}[4]{%
  \par\ifinner\else\Needspace*{3.5\baselineskip}\fi
  \begin{list}{}{%
     \setlength{\leftmargin}{0.24\linewidth}%
     \setlength{\labelsep}{0.55em}%
     \setlength{\labelwidth}{\dimexpr\leftmargin-\labelsep\relax}%
     \setlength{\topsep}{0.25em}%
     \setlength{\partopsep}{0pt}%
     \setlength{\parsep}{\parskip}%
     \renewcommand{\makelabel}[1]{##1}%
  }%
  \item[\FolioTimelineLabel{#1}{#2}{#3}{#4}]%
}{\end{list}}
\makeatother
""".strip()
