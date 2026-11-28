import { mathSourceLimit, readMath, validMathDraft, writeMath } from "./math-model.mjs";

// MathJax 3.2 retains macro definitions across texReset(). The editor expands
// its bounded definitions for preview and emits actual TeX definitions only
// on Apply. Arbitrary definitions belong to the document, not the draft.
const definition = /^\\newcommand\s*\{\\(folio[A-Za-z]{1,24})\}\s*\{/;
const macroName = /^folio[A-Za-z]{1,24}$/;
const mutatingCommand =
  /\\(?:[egx]?def|let|futurelet|newcommand|renewcommand|providecommand|newenvironment|renewenvironment|DeclareMathOperator|definecolor|global|require)(?![A-Za-z])/;
export const mathMacroLimit = 12;

export function loadFormula(source) {
  const definitions = [];
  const names = new Set();
  let remainder = source.trimStart();
  while (true) {
    const match = definition.exec(remainder);
    if (!match) break;
    const name = match[1];
    if (names.has(name) || names.size >= mathMacroLimit) break;
    let end = match[0].length;
    let depth = 1;
    while (end < remainder.length && depth) {
      const char = remainder[end++];
      if (char === "\\") end++;
      else if (char === "{") depth++;
      else if (char === "}") depth--;
    }
    if (depth) break;
    const body = readMath(remainder.slice(match[0].length, end - 1), names);
    if (!body) break;
    definitions.push({ name, body });
    names.add(name);
    remainder = remainder.slice(end).trimStart();
  }
  const nodes = readMath(remainder, names);
  const draft = { nodes, definitions: nodes ? definitions : [], source, baseline: null };
  if (nodes) draft.baseline = serializeFormula(draft);
  return draft;
}

function serializeFormula({ nodes, definitions }) {
  const prefix = definitions
    .map(({ name, body }) => "\\newcommand{\\" + name + "}{" + writeMath(body) + "}")
    .join("");
  return prefix + writeMath(nodes);
}

export function formulaSource(draft) {
  if (!draft.nodes) return draft.source;
  const result = serializeFormula(draft);
  return result === draft.baseline ? draft.source : result;
}

export function formulaPreview(draft) {
  if (!draft.nodes) return mutatingCommand.test(draft.source) ? null : draft.source;
  if (!validMathDraft(draft.nodes)) return null;
  try {
    const expansions = new Map();
    for (const { name, body } of draft.definitions) {
      if (!validMathDraft(body) || expansions.has(name) || !macroName.test(name)) return null;
      if (usesUnknownMacro(body, expansions)) return null;
      expansions.set(name, writeMath(body, expansions));
    }
    if (usesUnknownMacro(draft.nodes, expansions)) return null;
    return writeMath(draft.nodes, expansions);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export function* mathNodes(sequence) {
  for (const node of sequence) {
    yield node;
    if (node.body) yield* mathNodes(node.body);
    if (node.optional) yield* mathNodes(node.optional);
    for (const arg of node.args || []) if (Array.isArray(arg)) yield* mathNodes(arg);
    for (const row of node.rows || []) for (const cell of row) yield* mathNodes(cell);
  }
}

function usesUnknownMacro(nodes, expansions) {
  for (const node of mathNodes(nodes)) {
    if (node.kind === "macro-use" && !expansions.has(node.name)) return true;
  }
  return false;
}

export function macroUses(draft, name) {
  const sequences = [draft.nodes, ...draft.definitions.map(({ body }) => body)];
  const matches = [];
  for (const sequence of sequences) {
    for (const node of mathNodes(sequence)) {
      if (node.kind === "macro-use" && node.name === name) matches.push(node);
    }
  }
  return matches;
}

export function renameMacro(draft, macro, name) {
  if (!macroName.test(name) || draft.definitions.some((entry) => entry.name === name)) return false;
  for (const node of macroUses(draft, macro.name)) node.name = name;
  macro.name = name;
  return true;
}

export function nextMacroName(definitions) {
  for (const prefix of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    const name = "folio" + prefix;
    if (!definitions.some((definition) => definition.name === name)) return name;
  }
  return null;
}

export function validFormulaSize(draft) {
  return formulaSource(draft).length <= mathSourceLimit;
}
