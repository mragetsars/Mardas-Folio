"""Allow-list TeX math so a document can never inject commands into LaTeX output."""

from __future__ import annotations

import re

_COMMAND = re.compile(r"\\([A-Za-z]+|[^A-Za-z])")
_ENV = re.compile(r"\\(begin|end)\s*\{([A-Za-z*]+)\}")
_ENVIRONMENTS = frozenset(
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
_COMMANDS = frozenset(
    r"""alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi
    pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda
    Xi Pi Sigma Upsilon Phi Psi Omega frac dfrac tfrac sqrt sum prod coprod int iint iiint oint lim
    inf sup min max det log ln exp sin cos tan cot arcsin arccos arctan sec csc sinh cosh tanh mod pmod
    left right middle big Big bigg Bigg bigl bigr Bigl Bigr cdot times div pm mp neq ne le ge leq geq
    approx sim simeq equiv propto in notin ni subset supset subseteq supseteq cup cap varnothing
    emptyset forall exists not nabla partial infty to gets mapsto longmapsto rightarrow leftarrow
    leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow implies iff
    therefore because ldots cdots dots vdots ddots vert Vert lvert rvert lVert rVert langle rangle
    lceil rceil lfloor rfloor overline underline hat widehat bar vec dot ddot tilde widetilde
    overbrace underbrace binom dbinom tbinom limits nolimits mathbf mathrm mathit mathsf mathbb
    mathcal mathfrak boldsymbol operatorname quad qquad text textbf textit phantom
    displaystyle textstyle scriptstyle overset underset begin end lbrace rbrace backslash
    { } , ; : ! | _ & # %""".split()
) | {"\\"}

_FORMULA = re.compile(r"(?:\$\$(.*)\$\$|\\+\((.*)\\+\)|\\+\[(.*)\\+\])", re.DOTALL)


def is_safe_math(value: str) -> bool:
    if not value or len(value) > 16000 or "^^" in value:
        return False
    if any(match[1] not in _COMMANDS for match in _COMMAND.finditer(value)):
        return False
    if re.search(r"\\(?:begin|end)\b", _ENV.sub("", value)):
        return False
    depth = 0
    environments: list[str] = []
    for match in _ENV.finditer(value):
        if match[2] not in _ENVIRONMENTS:
            return False
        if match[1] == "begin":
            environments.append(match[2])
        elif not environments or environments.pop() != match[2]:
            return False
    plain = _COMMAND.sub("", value)
    if re.search(r"[^\x20-\x7e\n\t]|[$%#~\\]", plain) or ("&" in plain and not _ENV.search(value)):
        return False
    for char in plain:
        depth += (char == "{") - (char == "}")
        if not 0 <= depth <= 48:
            return False
    return depth == 0 and not environments


def extract_formula(source: str) -> str | None:
    """Return the expression inside a delimited formula when it only uses allowed TeX."""
    match = _FORMULA.fullmatch(source.strip())
    if not match:
        return None
    expression = next((group for group in match.groups() if group is not None), "")
    return expression.strip() if is_safe_math(expression) else None
