"""A parser for the TeX math vocabulary Folio documents use."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_TOKEN = re.compile(r"\\[A-Za-z]+\*?|\\.|[{}^_&']|\s+|.", re.DOTALL)
MAX_DEPTH = 64


class MathSyntaxError(ValueError):
    """The formula cannot be parsed."""


@dataclass(slots=True)
class Sym:
    char: str
    kind: str = "ord"
    variant: str = "italic"
    color: tuple[float, float, float] | None = None


@dataclass(slots=True)
class Group:
    items: list
    kind: str = "ord"


@dataclass(slots=True)
class Scripts:
    base: object
    sup: list | None = None
    sub: list | None = None
    limits: bool | None = None


@dataclass(slots=True)
class Frac:
    num: list
    den: list
    bar: bool = True
    style: str | None = None
    left: str = ""
    right: str = ""


@dataclass(slots=True)
class Root:
    body: list
    index: list | None = None


@dataclass(slots=True)
class Fenced:
    left: str
    body: list
    right: str


@dataclass(slots=True)
class Middle:
    char: str


@dataclass(slots=True)
class BigOp:
    char: str
    limits: bool | None = None
    integral: bool = False


@dataclass(slots=True)
class OpName:
    text: str
    limits: bool = False


@dataclass(slots=True)
class Accent:
    char: str
    body: list
    stretchy: bool = False


@dataclass(slots=True)
class Bar:
    body: list
    over: bool = True


@dataclass(slots=True)
class Brace:
    body: list
    over: bool
    label: list | None = None


@dataclass(slots=True)
class Stack:
    base: list
    over: list | None = None
    under: list | None = None


@dataclass(slots=True)
class Text:
    text: str
    bold: bool = False
    italic: bool = False


@dataclass(slots=True)
class Space:
    mu: float


@dataclass(slots=True)
class Array:
    rows: list[list[list]]
    kind: str
    columns: str = ""


@dataclass(slots=True)
class StyleChange:
    style: int


@dataclass(slots=True)
class SizedDelim:
    char: str
    size: int
    kind: str = "ord"


@dataclass(slots=True)
class Boxed:
    body: list


@dataclass(slots=True)
class Phantom:
    body: list
    horizontal: bool = True
    vertical: bool = True


@dataclass(slots=True)
class Negated:
    body: object


@dataclass(slots=True)
class Colored:
    color: tuple[float, float, float]
    body: list


@dataclass(slots=True)
class ParseResult:
    items: list
    tag: str | None = None
    unknown: set[str] = field(default_factory=set)


GREEK = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ϵ", "varepsilon": "ε",
    "zeta": "ζ", "eta": "η", "theta": "θ", "vartheta": "ϑ", "iota": "ι", "kappa": "κ",
    "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "pi": "π", "varpi": "ϖ", "rho": "ρ",
    "varrho": "ϱ", "sigma": "σ", "varsigma": "ς", "tau": "τ", "upsilon": "υ", "phi": "ϕ",
    "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω", "digamma": "ϝ",
}  # fmt: skip
GREEK_UPPER = {
    "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ", "Pi": "Π",
    "Sigma": "Σ", "Upsilon": "Υ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
}  # fmt: skip
SYMBOLS: dict[str, tuple[str, str]] = {
    # ordinary
    "infty": ("∞", "ord"), "partial": ("∂", "ord"), "nabla": ("∇", "ord"), "forall": ("∀", "ord"),
    "exists": ("∃", "ord"), "nexists": ("∄", "ord"), "emptyset": ("∅", "ord"),
    "varnothing": ("∅", "ord"), "hbar": ("ℏ", "ord"), "ell": ("ℓ", "ord"), "Re": ("ℜ", "ord"),
    "Im": ("ℑ", "ord"), "aleph": ("ℵ", "ord"), "prime": ("′", "ord"), "angle": ("∠", "ord"),
    "triangle": ("△", "ord"), "neg": ("¬", "ord"), "lnot": ("¬", "ord"), "top": ("⊤", "ord"),
    "bot": ("⊥", "ord"), "dagger": ("†", "bin"), "ddagger": ("‡", "bin"), "S": ("§", "ord"),
    "P": ("¶", "ord"), "backslash": ("\\", "ord"), "therefore": ("∴", "rel"),
    "because": ("∵", "rel"), "checkmark": ("✓", "ord"), "degree": ("°", "ord"),
    "colon": (":", "punct"), "surd": ("√", "ord"), "wp": ("℘", "ord"), "imath": ("ı", "ord"),
    "jmath": ("ȷ", "ord"), "Box": ("□", "ord"), "Diamond": ("◇", "ord"), "clubsuit": ("♣", "ord"),
    "diamondsuit": ("♢", "ord"), "heartsuit": ("♡", "ord"), "spadesuit": ("♠", "ord"),
    # binary
    "cdot": ("⋅", "bin"), "times": ("×", "bin"), "div": ("÷", "bin"), "pm": ("±", "bin"),
    "mp": ("∓", "bin"), "ast": ("∗", "bin"), "star": ("⋆", "bin"), "circ": ("∘", "bin"),
    "bullet": ("∙", "bin"), "oplus": ("⊕", "bin"), "ominus": ("⊖", "bin"), "otimes": ("⊗", "bin"),
    "odot": ("⊙", "bin"), "cup": ("∪", "bin"), "cap": ("∩", "bin"), "setminus": ("∖", "bin"),
    "wedge": ("∧", "bin"), "vee": ("∨", "bin"), "land": ("∧", "bin"), "lor": ("∨", "bin"),
    "sqcup": ("⊔", "bin"), "sqcap": ("⊓", "bin"), "uplus": ("⊎", "bin"), "amalg": ("⨿", "bin"),
    "wr": ("≀", "bin"),
    # relations
    "leq": ("≤", "rel"), "le": ("≤", "rel"), "geq": ("≥", "rel"), "ge": ("≥", "rel"),
    "neq": ("≠", "rel"), "ne": ("≠", "rel"), "approx": ("≈", "rel"), "equiv": ("≡", "rel"),
    "sim": ("∼", "rel"), "simeq": ("≃", "rel"), "cong": ("≅", "rel"), "propto": ("∝", "rel"),
    "in": ("∈", "rel"), "notin": ("∉", "rel"), "ni": ("∋", "rel"), "subset": ("⊂", "rel"),
    "supset": ("⊃", "rel"), "subseteq": ("⊆", "rel"), "supseteq": ("⊇", "rel"),
    "subsetneq": ("⊊", "rel"), "supsetneq": ("⊋", "rel"), "to": ("→", "rel"),
    "rightarrow": ("→", "rel"), "leftarrow": ("←", "rel"), "gets": ("←", "rel"),
    "Rightarrow": ("⇒", "rel"), "Leftarrow": ("⇐", "rel"), "Leftrightarrow": ("⇔", "rel"),
    "leftrightarrow": ("↔", "rel"), "implies": ("⟹", "rel"), "iff": ("⟺", "rel"),
    "impliedby": ("⟸", "rel"), "mapsto": ("↦", "rel"), "longmapsto": ("⟼", "rel"),
    "longrightarrow": ("⟶", "rel"), "longleftarrow": ("⟵", "rel"),
    "Longrightarrow": ("⟹", "rel"), "Longleftarrow": ("⟸", "rel"),
    "longleftrightarrow": ("⟷", "rel"), "uparrow": ("↑", "rel"), "downarrow": ("↓", "rel"),
    "updownarrow": ("↕", "rel"), "Uparrow": ("⇑", "rel"), "Downarrow": ("⇓", "rel"),
    "nearrow": ("↗", "rel"), "searrow": ("↘", "rel"), "hookrightarrow": ("↪", "rel"),
    "leftrightharpoons": ("⇋", "rel"), "rightleftharpoons": ("⇌", "rel"), "ll": ("≪", "rel"),
    "gg": ("≫", "rel"), "perp": ("⊥", "rel"), "parallel": ("∥", "rel"), "mid": ("∣", "rel"),
    "nmid": ("∤", "rel"), "models": ("⊨", "rel"), "vdash": ("⊢", "rel"), "dashv": ("⊣", "rel"),
    "prec": ("≺", "rel"), "succ": ("≻", "rel"), "preceq": ("⪯", "rel"), "succeq": ("⪰", "rel"),
    "asymp": ("≍", "rel"), "doteq": ("≐", "rel"), "lesssim": ("≲", "rel"),
    "gtrsim": ("≳", "rel"), "leqslant": ("⩽", "rel"), "geqslant": ("⩾", "rel"),
    "coloneqq": ("≔", "rel"), "triangleq": ("≜", "rel"), "sqsubseteq": ("⊑", "rel"),
    # punctuation and dots
    "ldots": ("…", "inner"), "dots": ("…", "inner"), "dotsc": ("…", "inner"),
    "dotsb": ("⋯", "inner"), "cdots": ("⋯", "inner"), "vdots": ("⋮", "ord"),
    "ddots": ("⋱", "inner"),
    # delimiters as symbols
    "langle": ("⟨", "open"), "rangle": ("⟩", "close"), "lfloor": ("⌊", "open"),
    "rfloor": ("⌋", "close"), "lceil": ("⌈", "open"), "rceil": ("⌉", "close"),
    "lbrace": ("{", "open"), "rbrace": ("}", "close"), "lvert": ("|", "open"),
    "rvert": ("|", "close"), "lVert": ("‖", "open"), "rVert": ("‖", "close"),
    "vert": ("|", "ord"), "Vert": ("‖", "ord"), "|": ("‖", "ord"), "{": ("{", "open"),
    "}": ("}", "close"), "lbrack": ("[", "open"), "rbrack": ("]", "close"),
}  # fmt: skip
BIG_OPS = {
    "sum": "∑", "prod": "∏", "coprod": "∐", "int": "∫", "iint": "∬", "iiint": "∭", "oint": "∮",
    "oiint": "∯", "bigcup": "⋃", "bigcap": "⋂", "bigoplus": "⨁", "bigotimes": "⨂",
    "bigodot": "⨀", "bigvee": "⋁", "bigwedge": "⋀", "bigsqcup": "⨆", "biguplus": "⨄",
}  # fmt: skip
INTEGRALS = frozenset({"∫", "∬", "∭", "∮", "∯"})
FUNCTIONS = frozenset(
    "sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp deg dim ker "
    "hom arg".split()
)
LIMIT_FUNCTIONS = frozenset("lim limsup liminf max min sup inf det gcd Pr".split())
ACCENTS = {
    "hat": ("\u0302", False), "widehat": ("\u0302", True), "tilde": ("\u0303", False),
    "widetilde": ("\u0303", True), "bar": ("\u0304", False), "vec": ("\u20d7", False),
    "dot": ("\u0307", False), "ddot": ("\u0308", False), "acute": ("\u0301", False),
    "grave": ("\u0300", False), "check": ("\u030c", False), "breve": ("\u0306", False),
    "mathring": ("\u030a", False), "overrightarrow": ("\u2192", True),
    "overleftarrow": ("\u2190", True), "overleftrightarrow": ("\u2194", True),
}  # fmt: skip
FONTS = {
    "mathbf": "bold", "boldsymbol": "bolditalic", "bm": "bolditalic", "mathrm": "upright",
    "mathit": "italic", "mathsf": "sans", "mathtt": "mono", "mathbb": "double",
    "mathcal": "script", "mathscr": "script", "mathfrak": "fraktur", "mathnormal": "italic",
    "operatorname": "upright",
}  # fmt: skip
SPACES = {
    ",": 3.0, "thinspace": 3.0, ":": 4.0, ">": 4.0, "medspace": 4.0, ";": 5.0,
    "thickspace": 5.0, "!": -3.0, "negthinspace": -3.0, "quad": 18.0, "qquad": 36.0,
    " ": 6.0, "enspace": 9.0,
}  # fmt: skip
SIZES = {"big": 1, "Big": 2, "bigg": 3, "Bigg": 4}
DELIMITERS = {
    "(": "(", ")": ")", "[": "[", "]": "]", "\\{": "{", "\\}": "}", "\\lbrace": "{",
    "\\rbrace": "}", "|": "|", "\\|": "‖", "\\vert": "|", "\\Vert": "‖", "\\lvert": "|",
    "\\rvert": "|", "\\lVert": "‖", "\\rVert": "‖", "\\langle": "⟨", "\\rangle": "⟩",
    "<": "⟨", ">": "⟩", "\\lfloor": "⌊", "\\rfloor": "⌋", "\\lceil": "⌈", "\\rceil": "⌉",
    "/": "/", "\\backslash": "\\", ".": "", "\\uparrow": "↑", "\\downarrow": "↓",
    "\\updownarrow": "↕", "\\Uparrow": "⇑", "\\Downarrow": "⇓", "\\lbrack": "[", "\\rbrack": "]",
}  # fmt: skip
NAMED_COLORS = {
    "red": (0.8, 0.1, 0.1), "blue": (0.1, 0.25, 0.75), "green": (0.1, 0.55, 0.2),
    "black": (0.0, 0.0, 0.0), "gray": (0.45, 0.45, 0.45), "grey": (0.45, 0.45, 0.45),
    "orange": (0.9, 0.5, 0.05), "purple": (0.5, 0.15, 0.6), "teal": (0.0, 0.5, 0.5),
    "magenta": (0.8, 0.1, 0.6), "cyan": (0.0, 0.6, 0.75), "brown": (0.55, 0.3, 0.1),
}  # fmt: skip
_RELATIONS = "=<>≤≥≠≈≡∼∝∈∉⊂⊃⊆⊇→←⇒⇔↔:"
_BINARIES = "+-*±∓×÷⋅∘∪∩\u2212\u2217"
_ASCII_MATH = {"-": "\u2212", "*": "\u2217"}
_OPENING = "([{⟨⌊⌈"
_CLOSING = ")]}⟩⌋⌉!"


def _char_kind(char: str) -> str:
    if char in _RELATIONS:
        return "rel"
    if char in _BINARIES:
        return "bin"
    if char in _OPENING:
        return "open"
    if char in _CLOSING:
        return "close"
    if char in ",;":
        return "punct"
    return "ord"


def strip_delimiters(source: str) -> str:
    """Remove ``$$``, ``\\(``, ``\\[`` and ``$`` delimiters around a formula."""
    text = source.strip()
    for opening, closing in (("$$", "$$"), ("\\[", "\\]"), ("\\(", "\\)"), ("$", "$")):
        if text.startswith(opening) and text.endswith(closing) and len(text) >= len(opening) * 2:
            return text[len(opening) : len(text) - len(closing)].strip()
    return text


class Parser:
    def __init__(self, source: str) -> None:
        self.tokens = [token for token in _TOKEN.findall(source)]
        self.position = 0
        self.unknown: set[str] = set()
        self.tag: str | None = None
        self.depth = 0

    # Token stream ---------------------------------------------------------
    def peek(self, skip_space: bool = True) -> str | None:
        position = self.position
        while skip_space and position < len(self.tokens) and self.tokens[position].isspace():
            position += 1
        return self.tokens[position] if position < len(self.tokens) else None

    def next(self) -> str | None:
        while self.position < len(self.tokens) and self.tokens[self.position].isspace():
            self.position += 1
        if self.position >= len(self.tokens):
            return None
        token = self.tokens[self.position]
        self.position += 1
        return token

    def expect(self, token: str) -> None:
        if self.next() != token:
            raise MathSyntaxError(f"Expected {token}")

    def raw_group(self) -> str:
        """The literal text of a braced argument (for \\text and environment names)."""
        while self.position < len(self.tokens) and self.tokens[self.position].isspace():
            self.position += 1
        if self.position >= len(self.tokens):
            return ""
        token = self.tokens[self.position]
        self.position += 1
        if token != "{":
            return token
        depth = 1
        out: list[str] = []
        while self.position < len(self.tokens):
            token = self.tokens[self.position]
            self.position += 1
            if token == "{":
                depth += 1
            elif token == "}":
                depth -= 1
                if depth == 0:
                    break
            out.append(token)
        return "".join(out)

    def optional(self) -> list | None:
        if self.peek() != "[":
            return None
        self.next()
        items = self.expression(stop={"]"})
        self.expect("]")
        return items

    def argument(self) -> list:
        token = self.peek()
        if token == "{":
            self.next()
            items = self.expression(stop={"}"})
            self.expect("}")
            return items
        if token is None:
            return []
        atom = self.atom()
        return [atom] if atom is not None else []

    # Grammar --------------------------------------------------------------
    def parse(self) -> ParseResult:
        items = self.expression(stop=set())
        if self.peek() is not None:
            raise MathSyntaxError("Unbalanced braces")
        return ParseResult(items, self.tag, self.unknown)

    def expression(self, stop: set[str]) -> list:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise MathSyntaxError("The formula is nested too deeply")
        items: list = []
        try:
            while True:
                token = self.peek()
                if token is None or token in stop or token == "}":
                    break
                if token in ("&", "\\\\") or token == "\\cr":
                    break
                if token in ("\\right", "\\middle", "\\end"):
                    break
                if token in ("^", "_", "'"):
                    self._scripts(items)
                    continue
                if token in ("\\limits", "\\nolimits"):
                    self.next()
                    if items:
                        last = items[-1]
                        target = last if not isinstance(last, Scripts) else last
                        if isinstance(target, Scripts):
                            target.limits = token == "\\limits"
                        elif isinstance(target, (BigOp, OpName)):
                            items[-1] = Scripts(target, limits=token == "\\limits")
                    continue
                if token in ("\\over", "\\choose"):
                    self.next()
                    rest = self.expression(stop)
                    left = items
                    if token == "\\over":
                        items = [Frac(left, rest)]
                    else:
                        items = [Frac(left, rest, bar=False, left="(", right=")")]
                    continue
                atom = self.atom()
                if atom is not None:
                    items.append(atom)
        finally:
            self.depth -= 1
        return items

    def _scripts(self, items: list) -> None:
        token = self.next()
        if items and isinstance(items[-1], Scripts):
            target = items[-1]
        else:
            base = items.pop() if items else Group([])
            target = Scripts(base)
            items.append(target)
        if token == "'":
            primes = "′"
            while self.peek(skip_space=False) == "'":
                self.next()
                primes += "′"
            prime_items: list = [Sym(primes, "ord", "upright")]
            if self.peek(skip_space=False) == "^":
                self.next()
                prime_items += self.argument()
            target.sup = (target.sup or []) + prime_items
            return
        argument = self.argument()
        if token == "^":
            target.sup = (target.sup or []) + argument if target.sup else argument
        else:
            target.sub = (target.sub or []) + argument if target.sub else argument

    def atom(self) -> object | None:
        token = self.next()
        if token is None:
            return None
        if token == "{":
            items = self.expression(stop={"}"})
            self.expect("}")
            return Group(items)
        if token.startswith("\\"):
            return self.command(token)
        if token == "~":
            return Space(6.0)
        if token.isdigit() or token == ".":
            return Sym(token, "ord", "upright")
        if token.isalpha() and token.isascii():
            return Sym(token, "ord", "italic")
        if token.isalpha():
            return Sym(token, "ord", "italic" if token in GREEK.values() else "upright")
        token = _ASCII_MATH.get(token, token)
        return Sym(token, _char_kind(token), "upright")

    def _delimiter(self) -> str:
        token = self.next() or "."
        if token in DELIMITERS:
            return DELIMITERS[token]
        if len(token) == 1:
            return token
        self.unknown.add(token)
        return ""

    def command(self, token: str) -> object | None:
        name = token[1:]
        if name in GREEK:
            return Sym(GREEK[name], "ord", "italic")
        if name in GREEK_UPPER:
            return Sym(GREEK_UPPER[name], "ord", "upright")
        if name in SYMBOLS:
            char, kind = SYMBOLS[name]
            return Sym(char, kind, "upright")
        if name in BIG_OPS:
            char = BIG_OPS[name]
            return BigOp(char, None, char in INTEGRALS)
        if name in FUNCTIONS:
            return OpName(name, False)
        if name in LIMIT_FUNCTIONS:
            return OpName(name, True)
        if name in SPACES:
            return Space(SPACES[name])
        if name in ("frac", "dfrac", "tfrac", "cfrac"):
            num = self.argument()
            den = self.argument()
            style = {"dfrac": "display", "tfrac": "text", "cfrac": "display"}.get(name)
            return Frac(num, den, True, style)
        if name in ("binom", "dbinom", "tbinom"):
            num = self.argument()
            den = self.argument()
            style = {"dbinom": "display", "tbinom": "text"}.get(name)
            return Frac(num, den, False, style, "(", ")")
        if name == "sqrt":
            index = self.optional()
            return Root(self.argument(), index)
        if name == "left":
            left = self._delimiter()
            body = self.expression(stop=set())
            while self.peek() == "\\middle":
                self.next()
                body.append(Middle(self._delimiter()))
                body += self.expression(stop=set())
            if self.next() != "\\right":
                raise MathSyntaxError("\\left without \\right")
            return Fenced(left, body, self._delimiter())
        if name in ("right", "middle"):
            raise MathSyntaxError(f"Unexpected {token}")
        if name.rstrip("lrm") in SIZES:
            base = name.rstrip("lrm")
            suffix = name[len(base) :]
            char = self._delimiter()
            kind = {"l": "open", "r": "close", "m": "rel"}.get(suffix, "ord")
            if kind == "ord" and char in "([{⟨⌊⌈":
                kind = "open"
            elif kind == "ord" and char in ")]}⟩⌋⌉":
                kind = "close"
            return SizedDelim(char, SIZES[base], kind)
        if name in ACCENTS:
            char, stretchy = ACCENTS[name]
            return Accent(char, self.argument(), stretchy)
        if name in ("overline", "underline"):
            return Bar(self.argument(), name == "overline")
        if name in ("overbrace", "underbrace"):
            body = self.argument()
            label = None
            marker = "^" if name == "overbrace" else "_"
            if self.peek() == marker:
                self.next()
                label = self.argument()
            return Brace(body, name == "overbrace", label)
        if name in ("overset", "stackrel"):
            over = self.argument()
            return Stack(self.argument(), over=over)
        if name == "underset":
            under = self.argument()
            return Stack(self.argument(), under=under)
        if name in FONTS:
            if name == "operatorname":
                star = self.peek(skip_space=False) == "*"
                if star:
                    self.next()
                return OpName(self.raw_group().replace("\\,", " ").strip(), star)
            variant = FONTS[name]
            return Group(_restyle(self.argument(), variant))
        if name in ("operatorname*",):
            return OpName(self.raw_group().strip(), True)
        if name in (
            "text",
            "textrm",
            "textnormal",
            "mbox",
            "textbf",
            "textit",
            "textsf",
            "texttt",
            "hbox",
        ):
            return Text(self.raw_group(), bold=name == "textbf", italic=name == "textit")
        if name in ("displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle"):
            return StyleChange(
                {"displaystyle": 0, "textstyle": 1, "scriptstyle": 2, "scriptscriptstyle": 3}[name]
            )
        if name == "begin":
            return self.environment(self.raw_group().strip())
        if name == "boxed":
            return Boxed(self.argument())
        if name in ("phantom", "hphantom", "vphantom"):
            return Phantom(self.argument(), name != "vphantom", name != "hphantom")
        if name == "not":
            following = self.atom()
            return Negated(following)
        if name in ("color", "textcolor"):
            color = _color(self.raw_group())
            if name == "textcolor":
                return Colored(color, self.argument())
            rest = self.expression(stop=set())
            return Colored(color, rest)
        if name in ("tag", "tag*"):
            self.tag = self.raw_group().strip()
            return None
        if name in ("label", "nonumber", "notag", "nolimits", "limits", "displaylimits"):
            if name == "label":
                self.raw_group()
            return None
        if name in ("mod", "bmod"):
            return Group([Space(4.0), OpName("mod"), Space(4.0)], "bin")
        if name == "pmod":
            body = self.argument()
            return Group([Space(12.0), Sym("(", "open", "upright"), OpName("mod"), Space(6.0), *body,
                          Sym(")", "close", "upright")])  # fmt: skip
        if name in ("#", "%", "&", "_", "$"):
            return Sym(name, "ord", "upright")
        if name == "\\":
            return None
        self.unknown.add(token)
        return Text(name)

    def environment(self, name: str) -> object:
        columns = ""
        if name in ("array", "alignedat"):
            columns = self.raw_group().strip()
        rows: list[list[list]] = [[]]
        while True:
            cell = self.expression(stop=set())
            rows[-1].append(cell)
            token = self.next()
            if token == "&":
                continue
            if token in ("\\\\", "\\cr"):
                if self.peek() == "[":
                    self.raw_bracket()
                rows.append([])
                continue
            if token == "\\end":
                closing = self.raw_group().strip()
                if closing != name:
                    raise MathSyntaxError(f"\\begin{{{name}}} ended by \\end{{{closing}}}")
                break
            raise MathSyntaxError(f"Unterminated environment {name}")
        if rows and all(not cell for cell in rows[-1]) and len(rows) > 1:
            rows.pop()
        return Array(rows, name.rstrip("*"), columns)

    def raw_bracket(self) -> None:
        self.next()
        while self.peek() not in (None, "]"):
            self.next()
        self.next()


def _restyle(items: list, variant: str) -> list:
    out = []
    for item in items:
        if isinstance(item, Sym) and (item.char.isalnum() or item.char in GREEK.values()):
            out.append(Sym(item.char, item.kind, variant, item.color))
        elif isinstance(item, Group):
            out.append(Group(_restyle(item.items, variant), item.kind))
        elif isinstance(item, Scripts):
            base = _restyle([item.base], variant)[0] if item.base is not None else None
            out.append(Scripts(base, item.sup, item.sub, item.limits))
        else:
            out.append(item)
    return out


def _color(value: str) -> tuple[float, float, float]:
    text = value.strip().lower()
    if text in NAMED_COLORS:
        return NAMED_COLORS[text]
    match = re.fullmatch(r"#?([0-9a-f]{6})", text)
    if match:
        digits = match[1]
        return tuple(int(digits[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]
    return (0.0, 0.0, 0.0)


def parse(source: str) -> ParseResult:
    return Parser(source).parse()
