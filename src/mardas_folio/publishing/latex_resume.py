"""Résumé layouts for the XeLaTeX publication.

The composed résumé is ordinary semantic HTML (h1 name, h2 sections, h3 entries and a few
``folio-resume-*`` lines). The LaTeX writer turns those into ``\\section``, ``\\subsection``,
``\\subsubsection`` and four line macros; this module redefines those macros per template, so the
``.tex`` file reads as a small résumé class a person can edit, not as generated formatting.
"""

from __future__ import annotations

from dataclasses import dataclass

# Paragraph classes the writer wraps in a macro of the same meaning.
RESUME_LINES = {
    "folio-resume-role": "folioresumerole",
    "folio-resume-contacts": "folioresumecontacts",
    "folio-resume-detail": "folioresumedetail",
    "folio-resume-keywords": "folioresumekeywords",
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
    "ats": _Layout(
        name=r"\LARGE\bfseries",
        section=r"\large\bfseries",
        muted="black",
    ),
}


def size_factor(template: str) -> float:
    return _LAYOUTS.get(template, _LAYOUTS["minimal"]).size


def leading(template: str) -> float:
    return _LAYOUTS.get(template, _LAYOUTS["minimal"]).leading


def resume_preamble(template: str, accent: str) -> str:
    """Section and line macros for one template; ``accent`` is a six-digit hex colour."""
    layout = _LAYOUTS.get(template, _LAYOUTS["minimal"])
    center = r"\centering" if layout.centered else ""
    return rf"""
% Résumé layout "{template}": edit these macros to restyle the whole document.
\makeatletter
\definecolor{{folioaccent}}{{HTML}}{{{accent}}}
\definecolor{{foliomuted}}{{gray}}{{0.38}}
\setlength{{\parskip}}{{0.25em plus 0.1em}}
\setlist{{itemsep=0.1em,topsep=0.15em,parsep=0.1em}}
\newcommand{{\FolioRule}}[1]{{#1\nobreak\vskip 0.2em{{\color{{black!25}}\hrule height 0.4pt}}}}
\newcommand{{\FolioInkRule}}[1]{{\FolioRule{{\MakeUppercase{{#1}}}}}}
\newcommand{{\FolioBar}}[1]{{#1\nobreak\nointerlineskip\vskip 0.2em
  \noindent{{\color{{folioaccent}}\rule{{2.4em}}{{1.4pt}}}}\par}}
\newcommand{{\folioresumerole}}[1]{{{{{center}{{\bfseries #1}}\par}}}}
\newcommand{{\folioresumecontacts}}[1]{{{{{center}{{\small\color{{{layout.muted}}}#1}}\par}}}}
\newcommand{{\folioresumedetail}}[1]{{{{\small\color{{{layout.muted}}}#1}}\par\nopagebreak}}
\newcommand{{\folioresumekeywords}}[1]{{{{\small\color{{{layout.muted}}}#1}}\par}}
\renewcommand\section{{\@startsection{{section}}{{1}}{{\z@}}{{0pt}}{{0.15em}}%
  {{\normalfont{layout.name}{center}}}}}
\renewcommand\subsection{{\@startsection{{subsection}}{{2}}{{\z@}}{{{layout.gap}}}{{0.3em}}%
  {{\normalfont{layout.section}{layout.wrap}}}}}
\renewcommand\subsubsection{{\@startsection{{subsubsection}}{{3}}{{\z@}}{{0.6em plus 0.1em}}{{0.05em}}%
  {{\normalfont\normalsize{layout.entry}}}}}
\makeatother
""".strip()
