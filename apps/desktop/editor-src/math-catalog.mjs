export const mathSections = {
  essentials: ["Essentials", "پایه"],
  calculus: ["Calculus", "حسابان"],
  grids: ["Matrices and lines", "ماتریس و سطرها"],
  greek: ["Greek", "یونانی"],
  relations: ["Relations and sets", "روابط و مجموعه‌ها"],
  arrows: ["Arrows", "پیکان‌ها"],
  format: ["Formatting", "قالب‌بندی"],
};

export const slotNames = {
  expression: ["Expression", "عبارت"],
  numerator: ["Numerator", "صورت"],
  denominator: ["Denominator", "مخرج"],
  radicand: ["Radicand", "عبارت زیر ریشه"],
  degree: ["Root index", "درجهٔ ریشه"],
  exponent: ["Exponent", "توان"],
  subscript: ["Subscript", "زیروند"],
  lower: ["Lower label", "برچسب پایین"],
  upper: ["Upper label", "برچسب بالا"],
  text: ["Text", "متن"],
  color: ["Color", "رنگ"],
  length: ["Length", "اندازه"],
};

const catalog = [];
const tool = (section, glyph, en, fa, value) =>
  catalog.push({ section, glyph, name: [en, fa], ...value });
const call = (section, key, glyph, en, fa, slots, optional) =>
  tool(section, glyph, en, fa, { kind: "call", key, slots, optional });
for (const [key, glyph, en, fa] of [
  ["frac", "½", "Fraction", "کسر"],
  ["dfrac", "¾", "Display fraction", "کسر با اندازهٔ مستقل"],
  ["tfrac", "¼", "Text-size fraction", "کسر هم‌اندازهٔ متن"],
  ["binom", "(ⁿₖ)", "Binomial coefficient", "ضریب دوجمله‌ای"],
  ["dbinom", "(ᴺₖ)", "Display binomial", "ضریب دوجمله‌ای مستقل"],
  ["tbinom", "(ⁿᵏ)", "Text-size binomial", "ضریب دوجمله‌ای هم‌اندازهٔ متن"],
])
  call("essentials", key, glyph, en, fa, ["numerator", "denominator"]);
call("essentials", "sqrt", "√", "Square root", "ریشهٔ دوم", ["radicand"], "degree");
tool("essentials", "ⁿ√", "Indexed root", "ریشهٔ درجهٔ دلخواه", {
  kind: "call",
  key: "sqrt",
  slots: ["radicand"],
  optional: "degree",
  withOptional: true,
});
tool("essentials", "x²", "Power", "توان", { kind: "script", key: "^" });
tool("essentials", "x₁", "Subscript", "زیروند", { kind: "script", key: "_" });

export const fences = [
  ["(", ")", "Parentheses", "پرانتز"],
  ["[", "]", "Brackets", "کروشه"],
  ["\\{", "\\}", "Braces", "آکولاد"],
  ["\\langle", "\\rangle", "Angle brackets", "زاویه‌دار"],
  ["|", "|", "Absolute value", "قدر مطلق"],
  ["\\lVert", "\\rVert", "Norm", "نُرم"],
  ["\\lfloor", "\\rfloor", "Floor", "جزء صحیح پایین"],
  ["\\lceil", "\\rceil", "Ceiling", "جزء صحیح بالا"],
];
export const fenceOptions = [
  ...fences.map(([left, right, ...names]) => [left, right, ...names]),
  [".", ".", "Invisible", "نامرئی"],
];
for (const [left, right, en, fa] of fences)
  tool(
    "essentials",
    left === "\\{" ? "{…}" : left.length === 1 ? left + "…" + right : "⟨…⟩",
    en,
    fa,
    {
      kind: "fence",
      left,
      right,
    },
  );

for (const [key, glyph, en, fa] of [
  ["pmatrix", "(▦)", "Parenthesized matrix", "ماتریس پرانتزی"],
  ["bmatrix", "[▦]", "Bracketed matrix", "ماتریس کروشه‌ای"],
  ["Bmatrix", "{▦}", "Braced matrix", "ماتریس آکولادی"],
  ["vmatrix", "|▦|", "Determinant", "دترمینان"],
  ["Vmatrix", "‖▦‖", "Double-bar matrix", "ماتریس با دو خط"],
  ["matrix", "▦", "Plain matrix", "ماتریس ساده"],
  ["array", "▤", "Array with column alignment", "آرایه با تراز ستون"],
  ["smallmatrix", "▪", "Compact matrix", "ماتریس فشرده"],
  ["cases", "{⋮", "Cases", "تابع چندضابطه‌ای"],
  ["aligned", "≐", "Aligned equations", "معادلات هم‌تراز"],
  ["gathered", "⋮", "Centered lines", "سطرهای وسط‌چین"],
  ["split", "≑", "Split equation", "معادلهٔ چندسطری"],
  ["dcases", "{⋮", "Display-style cases", "تابع چندضابطه‌ای با اندازهٔ مستقل"],
  ["rcases", "⋮}", "Right-braced cases", "تابع چندضابطه‌ای با آکولاد راست"],
  ["drcases", "⋮}", "Display-style right-braced cases", "چندضابطه‌ای راست با اندازهٔ مستقل"],
  ["substack", "ₓᵧ", "Stacked limits", "حدهای چندسطری"],
])
  tool("grids", glyph, en, fa, { kind: "grid", key });

for (const [key, glyph, en, fa] of [
  ["overline", "x̅", "Overline", "خط بالا"],
  ["underline", "x̲", "Underline", "خط زیر"],
  ["vec", "x⃗", "Vector accent", "بردار"],
  ["hat", "x̂", "Hat", "کلاه"],
  ["widehat", "x̂", "Wide hat", "کلاه کشیده"],
  ["tilde", "x̃", "Tilde", "مد"],
  ["widetilde", "x̃", "Wide tilde", "مد کشیده"],
  ["bar", "x̄", "Bar", "خط کوتاه"],
  ["dot", "ẋ", "Dot", "نقطه"],
  ["ddot", "ẍ", "Double dot", "دونقطه"],
  ["dddot", "⋯", "Triple dot", "سه‌نقطه"],
  ["acute", "x́", "Acute accent", "تکیهٔ تیز"],
  ["grave", "x̀", "Grave accent", "تکیهٔ سنگین"],
  ["breve", "x̆", "Breve", "نشانهٔ کوتاه"],
  ["check", "x̌", "Caron", "کارون"],
  ["mathring", "x̊", "Ring", "حلقه"],
  ["overbrace", "⏞", "Overbrace", "آکولاد بالا"],
  ["underbrace", "⏟", "Underbrace", "آکولاد پایین"],
  ["boxed", "▣", "Box", "کادر"],
  ["cancel", "╱", "Cancel", "خط حذف"],
  ["bcancel", "╲", "Reverse cancel", "خط حذف معکوس"],
  ["xcancel", "╳", "Cross out", "حذف ضربدری"],
  ["mathbf", "𝐱", "Bold", "پررنگ"],
  ["boldsymbol", "𝜶", "Bold symbol", "نماد پررنگ"],
  ["mathrm", "x", "Upright", "قلم ایستاده"],
  ["mathit", "𝑥", "Italic", "قلم مورب"],
  ["mathcal", "𝒜", "Calligraphic", "قلم خوشنویسی"],
  ["mathbb", "ℝ", "Blackboard bold", "قلم دوتایی"],
  ["mathfrak", "𝔄", "Fraktur", "قلم فراکتور"],
  ["mathsf", "𝖺", "Sans serif", "قلم بی‌سریف"],
  ["mathtt", "𝚊", "Monospace", "قلم تک‌فاصله"],
  ["phantom", "□", "Invisible space", "فضای نامرئی"],
  ["vphantom", "↕", "Invisible vertical space", "فضای عمودی نامرئی"],
  ["hphantom", "↔", "Invisible horizontal space", "فضای افقی نامرئی"],
  ["mathstrut", "↕", "Math strut", "فاصلهٔ عمودی استاندارد"],
  ["smash", "⋮", "Ignore height and depth", "نادیده گرفتن ارتفاع و عمق"],
]) {
  if (key === "mathstrut") tool("format", glyph, en, fa, { kind: "atom", source: "\\mathstrut" });
  else call("format", key, glyph, en, fa, ["expression"]);
}
for (const [key, glyph, en, fa] of [
  ["mathllap", "←x", "Left overlap", "هم‌پوشانی چپ"],
  ["mathrlap", "x→", "Right overlap", "هم‌پوشانی راست"],
  ["mathclap", "↔x", "Centered overlap", "هم‌پوشانی مرکزی"],
  ["bra", "⟨x|", "Bra", "برا"],
  ["ket", "|x⟩", "Ket", "کت"],
  ["braket", "⟨x|y⟩", "Bra-ket", "برا-کت"],
  ["set", "{x|y}", "Set builder", "تعریف مجموعه"],
  ["Braket", "⟨x|y⟩", "Expandable bra-ket", "برا-کت کشسان"],
  ["Set", "{x|y}", "Expandable set builder", "تعریف مجموعهٔ کشسان"],
])
  call("format", key, glyph, en, fa, ["expression"]);
call("format", "cancelto", "x↗", "Cancel to value", "حذف و جایگزینی با مقدار", [
  "upper",
  "expression",
]);
call("format", "prescript", "ₐᵇx", "Left scripts", "توان و زیروند چپ", [
  "upper",
  "lower",
  "expression",
]);
call("format", "text", "Aa", "Text", "متن", ["text"]);
call("format", "operatorname", "op", "Named operator", "عملگر نام‌دار", ["text"]);
call("format", "textcolor", "◉", "Text color", "رنگ عبارت", ["color", "expression"]);
call("format", "colorbox", "▣", "Background color", "رنگ زمینه", ["color", "text"]);
call("format", "hspace", "↔", "Custom space", "فاصلهٔ سفارشی", ["length"]);
call("arrows", "overset", "a⃛", "Label above", "برچسب بالا", ["upper", "expression"]);
call("arrows", "underset", "a̤", "Label below", "برچسب پایین", ["lower", "expression"]);
call(
  "arrows",
  "xrightarrow",
  "⟶",
  "Labelled right arrow",
  "پیکان راست برچسب‌دار",
  ["upper"],
  "lower",
);
call("arrows", "xleftarrow", "⟵", "Labelled left arrow", "پیکان چپ برچسب‌دار", ["upper"], "lower");

function atoms(section, items) {
  for (const [key, glyph, en, fa] of items)
    tool(section, glyph, en ?? key, fa ?? glyph, { kind: "atom", source: "\\" + key });
}

atoms("calculus", [
  ["int", "∫", "Integral", "انتگرال"],
  ["iint", "∬", "Double integral", "انتگرال دوگانه"],
  ["iiint", "∭", "Triple integral", "انتگرال سه‌گانه"],
  ["oint", "∮", "Contour integral", "انتگرال مسیر بسته"],
  ["sum", "∑", "Sum", "مجموع"],
  ["prod", "∏", "Product", "حاصل‌ضرب"],
  ["coprod", "∐", "Coproduct", "هم‌ضرب"],
  ["lim", "lim", "Limit", "حد"],
  ["limsup", "lim sup", "Upper limit", "حد بالا"],
  ["liminf", "lim inf", "Lower limit", "حد پایین"],
  ["partial", "∂", "Partial derivative", "مشتق جزئی"],
  ["nabla", "∇", "Nabla", "نابلا"],
  ["infty", "∞", "Infinity", "بی‌نهایت"],
  ["prime", "′", "Prime", "پریم"],
  ["min", "min", "Minimum", "کمینه"],
  ["max", "max", "Maximum", "بیشینه"],
  ["sup", "sup", "Supremum", "سوپریمم"],
  ["inf", "inf", "Infimum", "اینفیمم"],
  ["gcd", "gcd", "Greatest common divisor", "بزرگ‌ترین مقسوم‌علیه مشترک"],
  ["det", "det", "Determinant operator", "عملگر دترمینان"],
  ["Pr", "Pr", "Probability", "احتمال"],
  ["bmod", "mod", "Modulo", "باقی‌مانده"],
  ...[
    "sin",
    "cos",
    "tan",
    "sec",
    "csc",
    "cot",
    "arcsin",
    "arccos",
    "arctan",
    "sinh",
    "cosh",
    "tanh",
    "log",
    "ln",
    "lg",
    "exp",
    "arg",
    "deg",
    "dim",
    "hom",
    "ker",
  ].map((key) => [key, key]),
]);
atoms("greek", [
  ["alpha", "α", "Alpha", "آلفا"],
  ["beta", "β", "Beta", "بتا"],
  ["gamma", "γ", "Gamma", "گاما"],
  ["delta", "δ", "Delta", "دلتا"],
  ["epsilon", "ϵ", "Epsilon", "اپسیلون"],
  ["varepsilon", "ε", "Open epsilon", "اپسیلون باز"],
  ["zeta", "ζ", "Zeta", "زتا"],
  ["eta", "η", "Eta", "اتا"],
  ["theta", "θ", "Theta", "تتا"],
  ["vartheta", "ϑ", "Script theta", "تتای پیوسته"],
  ["iota", "ι", "Iota", "یوتا"],
  ["kappa", "κ", "Kappa", "کاپا"],
  ["varkappa", "ϰ", "Script kappa", "کاپای پیوسته"],
  ["lambda", "λ", "Lambda", "لامبدا"],
  ["mu", "μ", "Mu", "مو"],
  ["nu", "ν", "Nu", "نو"],
  ["xi", "ξ", "Xi", "خی"],
  ["pi", "π", "Pi", "پی"],
  ["varpi", "ϖ", "Script pi", "پی پیوسته"],
  ["rho", "ρ", "Rho", "رو"],
  ["varrho", "ϱ", "Script rho", "روی پیوسته"],
  ["sigma", "σ", "Sigma", "سیگما"],
  ["varsigma", "ς", "Final sigma", "سیگمای پایانی"],
  ["tau", "τ", "Tau", "تاو"],
  ["upsilon", "υ", "Upsilon", "اوپسیلون"],
  ["phi", "ϕ", "Phi", "فی"],
  ["varphi", "φ", "Open phi", "فی باز"],
  ["chi", "χ", "Chi", "کای"],
  ["psi", "ψ", "Psi", "پسی"],
  ["omega", "ω", "Omega", "امگا"],
  ...Array.from("ΓΔΘΛΞΠΣΥΦΨΩ", (glyph, i) => [
    ["Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega"][i],
    glyph,
  ]),
]);
tool("greek", "ο", "Omicron", "اومیکرون", { kind: "atom", source: "ο" });

atoms("relations", [
  ["times", "×", "Multiply", "ضرب"],
  ["cdot", "⋅", "Dot product", "ضرب نقطه‌ای"],
  ["div", "÷", "Divide", "تقسیم"],
  ["pm", "±", "Plus or minus", "مثبت یا منفی"],
  ["mp", "∓"],
  ["le", "≤", "Less than or equal", "کوچک‌تر یا مساوی"],
  ["ge", "≥", "Greater than or equal", "بزرگ‌تر یا مساوی"],
  ["ne", "≠", "Not equal", "نامساوی"],
  ["approx", "≈", "Approximately equal", "تقریباً مساوی"],
  ["sim", "∼"],
  ["simeq", "≃"],
  ["cong", "≅"],
  ["equiv", "≡", "Equivalent", "هم‌ارز"],
  ["propto", "∝", "Proportional", "متناسب"],
  ["ll", "≪"],
  ["gg", "≫"],
  ["in", "∈", "Element of", "عضوِ"],
  ["notin", "∉", "Not an element of", "عضو نیست"],
  ["ni", "∋"],
  ["subset", "⊂", "Subset", "زیرمجموعه"],
  ["subseteq", "⊆"],
  ["supset", "⊃"],
  ["supseteq", "⊇"],
  ["subsetneq", "⊊"],
  ["supsetneq", "⊋"],
  ["cup", "∪", "Union", "اجتماع"],
  ["cap", "∩", "Intersection", "اشتراک"],
  ["bigcup", "⋃"],
  ["bigcap", "⋂"],
  ["setminus", "∖", "Set difference", "تفاضل مجموعه"],
  ["emptyset", "∅", "Empty set", "مجموعهٔ تهی"],
  ["varnothing", "∅"],
  ["forall", "∀", "For all", "به‌ازای همه"],
  ["exists", "∃", "There exists", "وجود دارد"],
  ["nexists", "∄", "Does not exist", "وجود ندارد"],
  ["neg", "¬", "Negation", "نقیض"],
  ["land", "∧", "And", "و"],
  ["lor", "∨", "Or", "یا"],
  ["therefore", "∴"],
  ["because", "∵"],
  ["oplus", "⊕"],
  ["otimes", "⊗"],
  ["odot", "⊙"],
  ["circ", "∘"],
  ["bullet", "•"],
  ["ast", "∗"],
  ["star", "⋆"],
  ["angle", "∠"],
  ["perp", "⊥"],
  ["parallel", "∥"],
  ["mid", "∣"],
  ["nmid", "∤"],
  ["top", "⊤"],
  ["bot", "⊥"],
  ["vdash", "⊢"],
  ["models", "⊨"],
  ["aleph", "ℵ"],
  ["hbar", "ℏ"],
  ["ell", "ℓ"],
  ["Re", "ℜ"],
  ["Im", "ℑ"],
  ["ldots", "…"],
  ["cdots", "⋯"],
  ["vdots", "⋮"],
  ["ddots", "⋱"],
]);
atoms("arrows", [
  ["to", "→", "Right arrow", "پیکان راست"],
  ["leftarrow", "←", "Left arrow", "پیکان چپ"],
  ["leftrightarrow", "↔"],
  ["uparrow", "↑"],
  ["downarrow", "↓"],
  ["updownarrow", "↕"],
  ["Rightarrow", "⇒"],
  ["Leftarrow", "⇐"],
  ["Leftrightarrow", "⇔"],
  ["longrightarrow", "⟶"],
  ["longleftarrow", "⟵"],
  ["longleftrightarrow", "⟷"],
  ["mapsto", "↦", "Maps to", "نگاشت به"],
  ["longmapsto", "⟼"],
  ["hookrightarrow", "↪"],
  ["hookleftarrow", "↩"],
  ["nearrow", "↗"],
  ["searrow", "↘"],
  ["swarrow", "↙"],
  ["nwarrow", "↖"],
  ["rightleftharpoons", "⇌"],
  ["leftrightharpoons", "⇋"],
  ["implies", "⟹"],
  ["iff", "⟺"],
]);
atoms("format", [
  [",", " ", "Thin space", "فاصلهٔ باریک"],
  [":", " ", "Medium space", "فاصلهٔ متوسط"],
  [";", " ", "Thick space", "فاصلهٔ پهن"],
  ["!", "−↔", "Negative thin space", "فاصلهٔ باریک منفی"],
  ["quad", "↔", "Quad space", "فاصلهٔ مربع"],
  ["qquad", "⟷", "Double quad space", "فاصلهٔ دو مربع"],
  ["displaystyle", "D", "Display style", "اندازهٔ مستقل"],
  ["textstyle", "T", "Text style", "اندازهٔ متن"],
  ["scriptstyle", "S", "Script style", "اندازهٔ زیروند"],
  ["scriptscriptstyle", "SS", "Small script style", "اندازهٔ زیروند کوچک"],
]);

export const mathTools = catalog;
export const mathCalls = new Map(
  catalog
    .filter((entry) => entry.kind === "call" && !entry.withOptional)
    .map((entry) => [entry.key, entry]),
);
export const mathGrids = new Map(
  catalog.filter((entry) => entry.kind === "grid").map((entry) => [entry.key, entry]),
);
export const mathAtoms = new Map(
  catalog.filter((entry) => entry.kind === "atom").map((entry) => [entry.source, entry]),
);
for (const [alias, main] of [
  ["leq", "le"],
  ["geq", "ge"],
  ["neq", "ne"],
  ["rightarrow", "to"],
  ["gets", "leftarrow"],
  ["wedge", "land"],
  ["vee", "lor"],
  ["lnot", "neg"],
  ["dots", "ldots"],
])
  mathAtoms.set("\\" + alias, mathAtoms.get("\\" + main));

export const limitModes = [
  ["", "Automatic limits", "جایگاه خودکار حدها"],
  ["\\limits", "Limits above and below", "حدها در بالا و پایین"],
  ["\\nolimits", "Limits to the side", "حدها در کنار عملگر"],
];
for (const [source, en, fa] of limitModes.slice(1))
  mathAtoms.set(source, { glyph: "↕", name: [en, fa] });
