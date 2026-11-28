const fractions = new Set(["frac", "dfrac", "tfrac", "binom", "dbinom", "tbinom"]);

export function mathToolArt(tool) {
  const art = document.createElement("span");
  art.className = "cm-math-tool-art";
  art.setAttribute("aria-hidden", "true");
  const part = (className, text) => {
    const span = document.createElement("span");
    span.className = className;
    if (text) span.textContent = text;
    return span;
  };
  const hole = () => part("cm-template-hole");
  if (fractions.has(tool.key)) {
    const stack = part("cm-template-fraction");
    stack.append(hole(), hole());
    if (tool.key.endsWith("binom")) {
      stack.classList.add("cm-template-binomial");
      art.append("(", stack, ")");
    } else art.append(stack);
  } else if (tool.key === "sqrt") {
    if (tool.withOptional) art.append(part("cm-template-index", "n"));
    const radicand = part("cm-template-radicand");
    radicand.append(hole());
    art.append("√", radicand);
  } else if (tool.kind === "script") {
    const exponent = part(tool.key === "^" ? "cm-template-index" : "cm-template-sub");
    exponent.append(hole());
    art.append("x", exponent);
  } else if (tool.kind === "grid") {
    const matrix = part("cm-template-matrix");
    matrix.append(hole(), hole(), hole(), hole());
    art.append("(", matrix, ")");
  } else if (tool.limits) {
    const bounds = part("cm-template-limits");
    bounds.append(hole(), hole());
    art.append(tool.glyph, bounds);
  } else art.textContent = tool.glyph;
  return art;
}
