"""XeLaTeX preamble pieces every publication shares, whatever its design.

The design itself (typefaces, colours, headings, callouts, code, tables, the footer and the
cover) is drawn from the document's theme in ``latex_design``; these are the structural macros
the writer emits around it.
"""

from __future__ import annotations

PREAMBLE_MACROS = r"""
\setlength{\parindent}{0pt}\setlength{\parskip}{0.55em plus 0.15em}
\setlength{\emergencystretch}{3em}\setcounter{secnumdepth}{0}
% Western digits for counters: a language may localise \arabic, which then needs its own font.
\renewcommand{\thepage}{\number\value{page}}\renewcommand{\thefootnote}{\number\value{footnote}}
\newlength{\foliotabw}
\newlength{\foliotabflex}
\newlength{\foliotabmin}
\newcommand{\foliotabhead}[3]{%
  \settowidth{\foliotabmin}{\textbf{#3}}%
  \ifdim\foliotabmin>#2\foliotabw\setlength{\foliotabmin}{#2\foliotabw}\fi
  \addtolength{\foliotabflex}{-\foliotabmin}%
  \expandafter\edef\csname foliotabmin@#1\endcsname{\the\foliotabmin}}
\makeatletter
% A link target between blocks: a box of no height that the spacing does not see. The skip
% above it is lifted over the box and set again under it, so the next block's \addvspace
% still keeps the larger of the two gaps, as the PDF does; the line above keeps its depth, so
% the next line is still set a baseline skip from it.
\newskip\folio@targetskip
\newdimen\folio@targetdepth
\newcommand{\foliotarget}[1]{\ifvmode\folio@targetskip=\lastskip\folio@targetdepth=\prevdepth
  \ifdim\folio@targetskip=\z@\else\vskip-\folio@targetskip\fi
  \nointerlineskip\vbox to\z@{\vss\hypertarget{#1}{}}\prevdepth=\folio@targetdepth
  \ifdim\folio@targetskip=\z@\else\vskip\folio@targetskip\fi
  \else\hypertarget{#1}{}\fi}
\newsavebox{\foliobox}
\newcommand*{\foliofit}[1]{\sbox{\foliobox}{#1}%
  \Gscale@div\@tempa{0.78\textheight}{\dimexpr\ht\foliobox+\dp\foliobox\relax}%
  \Gscale@div\@tempb{\linewidth}{\wd\foliobox}%
  \ifdim\@tempb\p@<\@tempa\p@\let\@tempa\@tempb\fi
  \ifdim\@tempa\p@<\p@\scalebox{\@tempa}{\usebox{\foliobox}}\else\usebox{\foliobox}\fi}
\makeatother
""".strip()
