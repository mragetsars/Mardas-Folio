const delimiterGlyphs = {
  "\\{": "{",
  "\\}": "}",
  "\\langle": "⟨",
  "\\rangle": "⟩",
  "\\lfloor": "⌊",
  "\\rfloor": "⌋",
  "\\lceil": "⌈",
  "\\rceil": "⌉",
  "\\lVert": "‖",
  "\\rVert": "‖",
  "\\lvert": "|",
  "\\rvert": "|",
};
const matrixDelimiters = {
  pmatrix: ["(", ")"],
  bmatrix: ["[", "]"],
  Bmatrix: ["{", "}"],
  vmatrix: ["|", "|"],
  Vmatrix: ["‖", "‖"],
  cases: ["{"],
  dcases: ["{"],
  rcases: ["", "}"],
  drcases: ["", "}"],
};
const accents = {
  hat: "ˆ",
  widehat: "ˆ",
  tilde: "˜",
  widetilde: "˜",
  vec: "→",
  overrightarrow: "→",
  overleftarrow: "←",
  dot: "˙",
  ddot: "¨",
  dddot: "⃛",
  acute: "´",
  grave: "ˋ",
  check: "ˇ",
  breve: "˘",
  mathring: "˚",
  overbrace: "⏞",
  underbrace: "⏟",
};
const upright = new Set(["mathrm", "text", "operatorname", "mathsf", "textbf", "textsf"]);
const bold = new Set(["boldsymbol", "mathbf", "textbf"]);
const cantShowDirectly = new Set(["vphantom", "hphantom", "phantom"]);

/** Place editable HTML slots into mathematical notation while keeping the AST
 * and the MathJax check independent. Only this projection owns visual layout. */
export function mathNotation(node, args, optional, { create, caption }) {
  const glyph = (text, cls = "") => {
    const mark = create("span", "cm-notation-glyph " + cls, text);
    mark.setAttribute("aria-hidden", "true");
    return mark;
  };
  const enclosure = (left, right, content, rows = 1) => {
    const surrounding = create("span", "cm-notation-enclosure");
    surrounding.style.setProperty("--math-rows", String(Math.min(8, rows)));
    if (left && left !== ".")
      surrounding.append(glyph(delimiterGlyphs[left] || left, "cm-notation-delimiter"));
    surrounding.append(content);
    if (right && right !== ".")
      surrounding.append(glyph(delimiterGlyphs[right] || right, "cm-notation-delimiter"));
    return surrounding;
  };
  if (node.kind === "atom" || node.kind === "macro-use") return glyph(caption);
  if (node.kind === "grid") {
    const [left, right] = matrixDelimiters[node.key] || [];
    return enclosure(left, right, args[0], node.rows.length);
  }
  if (node.kind === "fence") return enclosure(node.left, node.right, args[0]);
  if (node.kind === "group" || node.kind === "script") return args[0];
  if (["frac", "dfrac", "tfrac", "binom", "dbinom", "tbinom"].includes(node.key)) {
    const fraction = create("span", "cm-notation-fraction");
    fraction.append(...args);
    if (!node.key.endsWith("binom")) return fraction;
    fraction.classList.add("cm-notation-binomial");
    return enclosure("(", ")", fraction, 2);
  }
  if (node.key === "sqrt") {
    const root = create("span", "cm-notation-root");
    if (optional) {
      optional.classList.add("cm-notation-index");
      root.append(optional);
    }
    root.append(glyph("√", "cm-notation-radical"), args[0]);
    args[0].classList.add("cm-notation-radicand");
    return root;
  }
  if (
    Object.hasOwn(accents, node.key) ||
    ["overset", "underset", "overline", "underline", "bar"].includes(node.key)
  ) {
    const below = ["underline", "underbrace", "underset"].includes(node.key);
    const stack = create("span", "cm-notation-stack");
    const accent = Object.hasOwn(accents, node.key)
      ? glyph(accents[node.key], "cm-notation-accent")
      : args.length > 1
        ? args[0]
        : glyph("", "cm-notation-overline");
    const body = args.at(-1);
    stack.append(...(below ? [body, accent] : [accent, body]));
    return stack;
  }
  if (["xrightarrow", "xleftarrow"].includes(node.key)) {
    const stack = create("span", "cm-notation-stack");
    stack.append(args[0], glyph(node.key === "xleftarrow" ? "⟵" : "⟶"));
    if (optional) stack.append(optional);
    return stack;
  }
  if (node.key === "prescript") {
    const script = create("span", "cm-notation-scripts");
    const cluster = create("span", "cm-notation-call");
    args[0].classList.add("cm-notation-sup");
    args[1].classList.add("cm-notation-sub");
    script.append(args[0], args[1]);
    cluster.append(script, args[2]);
    return cluster;
  }
  const spaces = { hspace: "↔", vspace: "↕" };
  if (Object.hasOwn(spaces, node.key)) return glyph(spaces[node.key], "cm-notation-space");
  const inline = create("span", "cm-notation-call");
  if (upright.has(node.key)) inline.classList.add("cm-notation-upright");
  if (bold.has(node.key)) inline.classList.add("cm-notation-bold");
  if (node.key === "mathit") inline.classList.add("cm-notation-italic");
  if (node.key === "mathtt") inline.classList.add("cm-notation-mono");
  if (node.key === "boxed" || node.key === "fbox") inline.classList.add("cm-notation-boxed");
  if (node.key.includes("cancel")) inline.classList.add("cm-notation-crossed");
  if (cantShowDirectly.has(node.key)) inline.classList.add("cm-notation-phantom");
  const argumentsOnly = args.filter(Boolean);
  if (["textcolor", "colorbox"].includes(node.key)) {
    const property = node.key === "textcolor" ? "color" : "backgroundColor";
    const color = node.args[0];
    if (/^(?:[a-z]+|#[0-9a-f]{3}(?:[0-9a-f]{3})?)$/i.test(color)) inline.style[property] = color;
  }
  if (node.key === "bra") return enclosure("⟨", "|", argumentsOnly[0]);
  if (node.key === "ket") return enclosure("|", "⟩", argumentsOnly[0]);
  if (["braket", "Braket"].includes(node.key)) return enclosure("⟨", "⟩", argumentsOnly[0]);
  if (["set", "Set"].includes(node.key)) return enclosure("{", "}", argumentsOnly[0]);
  if (!argumentsOnly.length) inline.append(glyph(caption));
  else if (argumentsOnly.length === 1) inline.append(...argumentsOnly);
  else inline.append(glyph(caption), ...argumentsOnly);
  return inline;
}
