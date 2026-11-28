import { fenceOptions, mathAtoms, mathCalls, mathGrids } from "./math-catalog.mjs";

export const mathSourceLimit = 16_384;
export const mathGridLimit = 12;
const depthLimit = 20;
const nodeLimit = 450;
const literals = new Map([
  ["\\#", "#"],
  ["\\%", "%"],
  ["\\&", "&"],
  ["\\_", "_"],
  ["\\$", "$"],
]);
const escapes = new Map([...literals].map(([source, value]) => [value, source]));
const textEscape = (value) => value.replace(/[#%&_$]/g, (char) => escapes.get(char));
const invalidText = /[\\{}^~\r\n\u0000-\u001f]/u;
const plainSlot = (name) => ["text", "color", "length"].includes(name);
const colorPattern = /^(?:[a-z]+|#[0-9a-f]{3}(?:[0-9a-f]{3})?)$/i;
const lengthPattern = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:em|ex|mu|pt|px|in|cm|mm)$/;
const controlPattern = /^\\(?:[a-zA-Z]+[ \t\r\n]*|[^\n])/;
const arrayPreamble = /^(?:[lcr|]*[lcr][lcr|]*)$/;
const environmentPattern = /^\\begin\s*\{([A-Za-z]+)\}/;

export const mathText = (value = "") => ({ kind: "text", value });
const empty = () => [mathText()];
const group = (nodes, expansions) => "{" + writeMath(nodes, expansions) + "}";

export function formulaInput(value) {
  const text = value.trim();
  for (const fence of [
    /^\$\$([\s\S]*?)\$\$$/,
    /^\\\[([\s\S]*?)\\\]$/,
    /^\$([^$][\s\S]*?)\$$/,
    /^\\\(([\s\S]*?)\\\)$/,
  ]) {
    const match = fence.exec(text);
    if (match) return match[1].trim();
  }
  return text;
}

export function formulaSyntax(source, display) {
  if (source.length > mathSourceLimit || /[\u0000-\u0008\u000b-\u001f]/.test(source)) return false;
  if (!display && /[\r\n]/.test(source)) return false;
  if (display && /\r?\n[ \t]*\r?\n|^\s*\$\$/m.test(source)) return false;
  // A dollar preceded by an even number of backslashes is a delimiter.
  return !/(^|[^\\])(?:\\\\)*\$/.test(source);
}

export function mathStructure(tool, initial = []) {
  const first = initial.length ? initial : empty();
  switch (tool.kind) {
    case "call": {
      const firstExpression = tool.slots.findIndex((slot) => !plainSlot(slot));
      const args = tool.slots.map((slot, index) => {
        if (slot === "color") return "blue";
        if (slot === "length") return "1em";
        if (slot === "text")
          return first.length === 1 && first[0].kind === "text" ? first[0].value : "";
        return index === firstExpression ? first : empty();
      });
      return { kind: "call", key: tool.key, args, optional: tool.withOptional ? empty() : null };
    }
    case "grid": {
      const columns = ["gathered", "substack"].includes(tool.key) ? 1 : 2;
      const rows = Array.from({ length: 2 }, () => Array.from({ length: columns }, empty));
      rows[0][0] = first;
      return {
        kind: "grid",
        key: tool.key,
        rows,
        ...(tool.key === "array" ? { alignment: "cc" } : {}),
      };
    }
    case "fence":
      return { kind: "fence", left: tool.left, right: tool.right, body: first };
    case "script":
      return { kind: "script", key: tool.key, body: empty() };
    default:
      return { kind: "atom", source: tool.source };
  }
}

function writeNode(node, expansions) {
  switch (node.kind) {
    case "text":
      return textEscape(node.value);
    case "atom":
      return node.source;
    case "macro-use":
      return expansions?.get(node.name) ?? "\\" + node.name;
    case "script":
      return node.key + group(node.body, expansions);
    case "group":
      return group(node.body, expansions);
    case "fence":
      return (
        "\\left" +
        node.left +
        " " +
        writeMath(node.body, expansions).trimStart() +
        "\\right" +
        node.right
      );
    case "grid": {
      const content = node.rows
        .map((row) => row.map((cell) => writeMath(cell, expansions).trim()).join(" & "))
        .join(" \\\\ ");
      if (node.key === "substack") return "\\substack{" + content + "}";
      const preamble = node.key === "array" ? "{" + node.alignment + "}" : "";
      return "\\begin{" + node.key + "}" + preamble + " " + content + " \\end{" + node.key + "}";
    }
    case "call":
      return (
        "\\" +
        node.key +
        (node.optional ? "[" + writeMath(node.optional, expansions) + "]" : "") +
        node.args
          .map((arg, i) => {
            if (typeof arg !== "string") return group(arg, expansions);
            return (
              "{" + (mathCalls.get(node.key).slots[i] === "text" ? textEscape(arg) : arg) + "}"
            );
          })
          .join("")
      );
  }
}

export function writeMath(nodes, expansions) {
  let result = "";
  for (const node of nodes) {
    const next = writeNode(node, expansions);
    if (/\\[A-Za-z]+$/.test(result) && /^[A-Za-z]/.test(next)) result += " ";
    result += next;
    if (expansions && result.length > mathSourceLimit)
      throw new RangeError("Expanded equation too long");
  }
  return result;
}

export function validMathDraft(nodes) {
  let count = 0;
  function visit(sequence, depth) {
    if (depth > depthLimit) return false;
    return sequence.every((node) => {
      if (++count > nodeLimit) return false;
      switch (node.kind) {
        case "text":
          return !invalidText.test(node.value);
        case "atom":
        case "macro-use":
          return true;
        case "grid": {
          const width =
            node.key === "array" ? node.alignment?.replaceAll("|", "").length : mathGridLimit;
          if (
            node.key === "array" &&
            (!arrayPreamble.test(node.alignment || "") || width > mathGridLimit)
          )
            return false;
          return node.rows.every(
            (row) => row.length <= width && row.every((cell) => visit(cell, depth + 1)),
          );
        }
        case "call":
          return (
            (!node.optional ||
              (visit(node.optional, depth + 1) && !writeMath(node.optional).includes("]"))) &&
            node.args.every((arg, index) => {
              if (typeof arg !== "string") return visit(arg, depth + 1);
              const slot = mathCalls.get(node.key).slots[index];
              if (slot === "color") return colorPattern.test(arg);
              if (slot === "length") return lengthPattern.test(arg);
              return !invalidText.test(arg);
            })
          );
        default:
          return visit(node.body, depth + 1);
      }
    });
  }
  return visit(nodes, 0);
}

/** A conservative reader for the structures exposed by the editor. Unknown
 * tokens may consume arguments or change scope, so fall back to source mode
 * for the whole expression instead of guessing their effects. */
export function readMath(source, macros = new Set()) {
  if (source.length > mathSourceLimit) return null;
  let position = 0;
  let count = 0;
  const fail = () => {
    throw new SyntaxError("Outside the visual equation grammar");
  };
  const consume = (token) => {
    if (!source.startsWith(token, position)) return false;
    position += token.length;
    return true;
  };
  const spaces = () => {
    while (/\s/.test(source[position] || "")) position++;
  };
  const control = () => {
    const match = controlPattern.exec(source.slice(position));
    if (!match) fail();
    position += match[0].length;
    return match[0].trimEnd();
  };

  function sequence(depth, stops = []) {
    if (depth > depthLimit) fail();
    const nodes = empty();
    const add = (node) => {
      if (node.kind === "text") nodes.at(-1).value += node.value;
      else nodes.push(node, mathText());
    };
    while (position < source.length && !stops.some((stop) => source.startsWith(stop, position))) {
      const start = position;
      const char = source[position];
      if (char === "\\") {
        const environment = environmentPattern.exec(source.slice(position));
        if (environment) {
          position += environment[0].length;
          const key = environment[1];
          if (!mathGrids.has(key) || key === "substack") fail();
          if (key === "array") {
            const preamble = literal("layout").trim();
            if (!arrayPreamble.test(preamble) || preamble.length > 36) fail();
            const array = grid(key, "\\end{array}", depth + 1);
            array.alignment = preamble;
            add(array);
          } else add(grid(key, "\\end{" + key + "}", depth + 1));
        } else {
          const command = control();
          const name = command.slice(1);
          if (mathCalls.has(name)) {
            const { slots, optional } = mathCalls.get(name);
            const option = optional && consume("[") ? enclosed("]", depth + 1) : null;
            const args = slots.map((slot) =>
              plainSlot(slot) ? literal(slot) : argument(depth + 1),
            );
            add({ kind: "call", key: name, args, optional: option });
          } else if (command === "\\left") {
            const left = delimiter();
            const body = sequence(depth + 1, ["\\right"]);
            if (control() !== "\\right") fail();
            const right = delimiter();
            if (
              !fenceOptions.some(([open]) => left === open) ||
              !fenceOptions.some(([, close]) => right === close)
            )
              fail();
            add({ kind: "fence", left, right, body });
          } else if (command === "\\substack" && consume("{")) {
            add(grid(name, "}", depth + 1));
          } else if (literals.has(command)) {
            add(mathText(literals.get(command)));
          } else if (macros.has(name)) {
            add({ kind: "macro-use", name });
          } else if (mathAtoms.has(command)) {
            add({ kind: "atom", source: command });
          } else fail();
        }
      } else if (consume("{")) {
        add({ kind: "group", body: enclosed("}", depth + 1) });
      } else if (char === "^" || char === "_") {
        position++;
        add({ kind: "script", key: char, body: argument(depth + 1) });
      } else {
        if (/[&#%$}~\u0000-\u0008\u000b-\u001f]/.test(char)) fail();
        position++;
        add(mathText(char === "\n" ? " " : char));
      }
      if (position <= start || (nodes.length > 1 && ++count > nodeLimit * 4)) fail();
    }
    return nodes;
  }

  function enclosed(end, depth) {
    const nodes = sequence(depth, [end]);
    if (!consume(end)) fail();
    return nodes;
  }

  function argument(depth) {
    spaces();
    if (consume("{")) return enclosed("}", depth);
    if (source[position] === "\\") {
      const command = control();
      if (macros.has(command.slice(1)))
        return [mathText(), { kind: "macro-use", name: command.slice(1) }, mathText()];
      if (mathAtoms.has(command))
        return [mathText(), { kind: "atom", source: command }, mathText()];
      if (literals.has(command)) return [mathText(literals.get(command))];
      fail();
    }
    const char = Array.from(source.slice(position, position + 2))[0];
    if (!char || /[&#%$}~^_]/.test(char)) fail();
    position += char.length;
    return [mathText(char)];
  }

  function literal(slot) {
    spaces();
    if (!consume("{")) fail();
    let value = "";
    while (position < source.length && source[position] !== "}") {
      if (source[position] === "\\" && slot === "text") {
        const char = literals.get(control());
        if (!char) fail();
        value += char;
      } else {
        const char = source[position++];
        if (invalidText.test(char) || (slot === "text" && /[%$#&_]/.test(char))) fail();
        value += char;
      }
    }
    if (!consume("}")) fail();
    return value;
  }

  function delimiter() {
    spaces();
    if (source[position] === "\\") return control();
    return source[position++];
  }

  function grid(key, end, depth) {
    const rows = [];
    let row = [];
    for (;;) {
      row.push(sequence(depth, [end, "\\\\", "&"]));
      if (row.length > mathGridLimit) fail();
      if (consume("&")) {
        if (["gathered", "substack"].includes(key)) fail();
        continue;
      }
      rows.push(row);
      if (rows.length > mathGridLimit) fail();
      row = [];
      if (consume(end)) break;
      if (!consume("\\\\")) fail();
      if (/^\s*\[/.test(source.slice(position))) fail();
    }
    return { kind: "grid", key, rows };
  }

  try {
    const nodes = sequence(0);
    return validMathDraft(nodes) ? nodes : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}
