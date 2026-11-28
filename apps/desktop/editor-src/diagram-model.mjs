export const shapes = {
  subroutine: ["[[", "]]", "Subroutine", "زیرفرایند"],
  hexagon: ["{{", "}}", "Hexagon", "شش‌ضلعی"],
  circle: ["((", "))", "Circle", "دایره"],
  database: ["[(", ")]", "Database", "پایگاه داده"],
  stadium: ["([", "])", "Stadium", "کپسولی"],
  parallelogram: ["[/", "/]", "Parallelogram", "متوازی‌الاضلاع"],
  reverseParallelogram: ["[\\", "\\]", "Backslash parallelogram", "متوازی‌الاضلاع با خط معکوس"],
  rect: ["[", "]", "Rectangle", "مستطیل"],
  round: ["(", ")", "Rounded", "گوشه‌گرد"],
  diamond: ["{", "}", "Diamond", "لوزی"],
};

export const directions = [
  ["TD", "Top to bottom", "بالا به پایین"],
  ["LR", "Left to right", "چپ به راست"],
  ["RL", "Right to left", "راست به چپ"],
  ["BT", "Bottom to top", "پایین به بالا"],
];
export const diagramSourceLimit = 16_384;
export const diagramItemLimit = 160;
const nodeId = /^[A-Za-z_](?:[\w]|[.-](?![.->]))*$/;
const controls =
  /^(?:classDef\b|class\b|style\b|click\b|direction\b|end|subgraph\b|linkStyle\b|accTitle|accDescr)/i;
const unsafeLabel = /[\";\r\n\u0000-\u001f]|%%/;
const kinds = new Set(["-->", "---", "-.->", "==>"]);

function readNode(source) {
  const match = /^([A-Za-z_](?:[\w]|[.-](?![.->]))*)/.exec(source.trimStart());
  if (!match || !nodeId.test(match[1])) return null;
  const id = match[1];
  const rest = source.trimStart().slice(id.length).trimStart();
  for (const [shape, [opening, closing]] of Object.entries(shapes)) {
    if (!rest.startsWith(opening)) continue;
    const end = rest.indexOf(closing, opening.length);
    if (end < 0) return null;
    const value = rest.slice(opening.length, end).trim();
    const label =
      value
        .replace(/^(["'])([\s\S]*)\1$/, "$2")
        .trim()
        .replace(/\s+/g, " ") || "node";
    if (unsafeLabel.test(label)) return null;
    return {
      node: { id, label, shape },
      rest: rest.slice(end + closing.length).trimStart(),
    };
  }
  return { node: { id, label: id, shape: "rect" }, rest };
}

function readEdge(source) {
  const plain = /^(-->|---|-\.->|==>)(?:\|([^|]+)\|)?\s*/.exec(source);
  if (plain && !(plain[1] === "---" && plain[2])) {
    return { kind: plain[1], label: (plain[2] || "").trim(), rest: source.slice(plain[0].length) };
  }
  const solid = /^--\s*([^-]+?)\s*-->\s*/.exec(source);
  const dotted = /^-\.\s*([^.]+?)\s*\.->\s*/.exec(source);
  const labeled = solid || dotted;
  return labeled
    ? {
        kind: solid ? "-->" : "-.->",
        label: labeled[1].trim(),
        rest: source.slice(labeled[0].length),
      }
    : null;
}

/** Parse only statements that round-trip through the offline SVG engine.
 * The engine treats percent comments and semicolons as statement boundaries. */
export function diagramModel(source) {
  if (source.length > diagramSourceLimit || /%%\s*\{/.test(source)) return null;
  const statements = [];
  const comments = [];
  for (const rawLine of source.split(/\r?\n/)) {
    const comment = rawLine.indexOf("%%");
    const line = comment < 0 ? rawLine : rawLine.slice(0, comment);
    if (comment >= 0) comments.push(rawLine.slice(comment).trimEnd());
    statements.push(
      ...line
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean),
    );
  }
  const header = /^(graph|flowchart)\s+(TD|TB|LR|RL|BT)$/i.exec(statements.shift() || "");
  if (!header) return null;
  const nodes = new Map();
  const edges = [];
  function add(part) {
    const node = part.node;
    const previous = nodes.get(node.id);
    if (!previous) {
      nodes.set(node.id, node);
      return;
    }
    if (node.label !== node.id) previous.label = node.label;
    if (node.shape !== "rect") previous.shape = node.shape;
  }
  for (const line of statements) {
    if (controls.test(line)) return null;
    let current = readNode(line);
    if (!current) return null;
    add(current);
    const firstEdge = edges.length;
    while (current.rest) {
      const edge = readEdge(current.rest);
      const next = edge && readNode(edge.rest);
      if (!next || controls.test(next.node.id)) return null;
      edges.push({ from: current.node.id, to: next.node.id, kind: edge.kind, label: edge.label });
      add(next);
      current = next;
      if (nodes.size + edges.length > diagramItemLimit) return null;
    }
    if (edges.length - firstEdge > 1) {
      // The renderer expands whitespace-delimited plain chains. Labelled or
      // compact chains currently have different parser semantics.
      const separators = line.split(/\s+(-->|---|-\.->|==>)\s+/).length;
      if (
        separators !== (edges.length - firstEdge) * 2 + 1 ||
        edges.slice(firstEdge).some((edge) => edge.label)
      )
        return null;
    }
  }
  if (nodes.size + edges.length > diagramItemLimit) return null;
  const model = {
    declaration: header[1],
    direction: header[2].toUpperCase(),
    nodes: [...nodes.values()],
    edges,
    comments,
  };
  return model.nodes.length && !validDiagramModel(model) ? null : model;
}

export function validDiagramModel(model) {
  if (!model.nodes.length || model.nodes.length + model.edges.length > diagramItemLimit)
    return false;
  const ids = new Set();
  for (const { id, label, shape } of model.nodes) {
    if (!nodeId.test(id) || controls.test(id) || ids.has(id) || !Object.hasOwn(shapes, shape))
      return false;
    if (!label.trim() || unsafeLabel.test(label) || label.includes(shapes[shape][1])) return false;
    ids.add(id);
  }
  return model.edges.every(
    ({ from, to, kind, label }) =>
      ids.has(from) &&
      ids.has(to) &&
      kinds.has(kind) &&
      !unsafeLabel.test(label) &&
      !label.includes("|") &&
      (kind !== "---" || !label),
  );
}

export function diagramSource(model) {
  const nodes = model.nodes.map(({ id, label, shape }) => {
    const [left, right] = shapes[shape];
    return "  " + id + left + '"' + label.trim().replace(/\s+/g, " ") + '"' + right;
  });
  const edges = model.edges.map(
    ({ from, to, kind, label }) =>
      "  " + from + " " + kind + (label.trim() ? "|" + label.trim() + "|" : "") + " " + to,
  );
  return [
    (model.declaration || "flowchart") + " " + model.direction,
    ...model.comments,
    ...nodes,
    ...edges,
  ].join("\n");
}

export function diagramTemplate(template, direction, fa) {
  const header = "flowchart " + direction;
  if (template === "blank") return header;
  const start = fa ? "آغاز" : "Start";
  const end = fa ? "پایان" : "End";
  if (template === "basic") return header + "\n  A[" + start + "] --> B[" + end + "]";
  const ready = fa ? "آماده است؟" : "Ready?";
  const retry = fa ? "تلاش دوباره" : "Try again";
  const yes = fa ? "بله" : "Yes";
  const no = fa ? "خیر" : "No";
  return (
    header +
    "\n  A[" +
    start +
    "] --> B{" +
    ready +
    "}\n  B -->|" +
    yes +
    "| C[" +
    end +
    "]\n  B -.->|" +
    no +
    "| D(" +
    retry +
    ")"
  );
}

export function newDiagramNode(model, label, shape = "rect") {
  let ordinal = model.nodes.length + 1;
  const ids = new Set(model.nodes.map(({ id }) => id));
  while (ids.has("node" + ordinal)) ordinal += 1;
  return { id: "node" + ordinal, label, shape };
}
