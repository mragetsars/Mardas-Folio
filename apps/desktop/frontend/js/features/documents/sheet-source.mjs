import { jsonTree } from "./json-source.mjs";

export const SHEET_TYPE = "mardas-folio-sheet";
export const MAX_SHEET_PAGES = 128;
export const MAX_SHEET_CELLS = 1024;
export const MAX_SHEET_TRACKS = 24;
export const MAX_CELL_MARKDOWN = 256 * 1024;

export function newSheetCell(row = 0, column = 0, extra = {}) {
  return {
    markdown: "",
    row,
    column,
    row_span: 1,
    column_span: 1,
    ...extra,
    id: globalThis.crypto.randomUUID(),
  };
}

export function newSheetPage(cells = [newSheetCell()]) {
  return { id: globalThis.crypto.randomUUID(), title: "", cells };
}

export function duplicateSheetCell(cell, position = {}) {
  return { ...structuredClone(cell), ...position, id: globalThis.crypto.randomUUID() };
}

export function duplicateSheetPage(page) {
  const { cells, ...properties } = page;
  return {
    ...structuredClone(properties),
    id: globalThis.crypto.randomUUID(),
    cells: cells.map((cell) => duplicateSheetCell(cell)),
  };
}

export function newSheetSource() {
  return serializeSheet({
    type: SHEET_TYPE,
    version: 1,
    id: globalThis.crypto.randomUUID(),
    title: "",
    layout: {},
    pages: [newSheetPage()],
  });
}

export function sheetData(source) {
  if (typeof source !== "string" || source.length > 4 * 1024 * 1024) return null;
  try {
    const data = JSON.parse(source.replace(/^\uFEFF/, ""));
    return data?.type === SHEET_TYPE ? data : null;
  } catch {
    return null;
  }
}

export function serializeSheet(data) {
  return JSON.stringify(data, null, 2) + "\n";
}

export function sheetLayout(sheet, page) {
  return { rows: [1], columns: [1, 1], ...sheet.layout, ...page.layout };
}

export function cellPlacement(cell) {
  return {
    row: cell.row ?? 0,
    column: cell.column ?? 0,
    row_span: cell.row_span ?? 1,
    column_span: cell.column_span ?? 1,
  };
}

export function gridTracks(value) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_SHEET_TRACKS ||
    value.some((weight) => !Number.isFinite(weight) || weight < 0.1 || weight > 100)
  )
    return null;
  return value;
}

function rectangle(cell) {
  const { row, column, row_span, column_span } = cellPlacement(cell);
  return { top: row, left: column, bottom: row + row_span, right: column + column_span };
}

function intersects(a, b) {
  return a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;
}

export function canPlaceCell(cell, cells, layout) {
  if (Object.values(cellPlacement(cell)).some((value) => !Number.isInteger(value))) return false;
  const rect = rectangle(cell);
  return (
    rect.top >= 0 &&
    rect.left >= 0 &&
    rect.bottom > rect.top &&
    rect.right > rect.left &&
    rect.bottom <= layout.rows.length &&
    rect.right <= layout.columns.length &&
    cells.every(
      (other) => (cell.id != null && other.id === cell.id) || !intersects(rect, rectangle(other)),
    )
  );
}

export function findCellPosition(cells, layout, cell = {}) {
  const { row_span, column_span } = cellPlacement(cell);
  for (let row = 0; row < layout.rows.length; row++) {
    for (let column = 0; column < layout.columns.length; column++) {
      if (canPlaceCell({ row, column, row_span, column_span }, cells, layout))
        return { row, column };
    }
  }
  return null;
}

export function mergePlacement(first, second) {
  const a = rectangle(first);
  const b = rectangle(second);
  const sharesRow =
    a.top === b.top && a.bottom === b.bottom && (a.left === b.right || b.left === a.right);
  const sharesColumn =
    a.left === b.left && a.right === b.right && (a.top === b.bottom || b.top === a.bottom);
  if (!sharesRow && !sharesColumn) return null;
  const row = Math.min(a.top, b.top);
  const column = Math.min(a.left, b.left);
  return {
    row,
    column,
    row_span: Math.max(a.bottom, b.bottom) - row,
    column_span: Math.max(a.right, b.right) - column,
  };
}

const NAMED_PAGE_SIZES = {
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
  tabloid: [279.4, 431.8],
  ledger: [431.8, 279.4],
  a0: [841, 1189],
  a1: [594, 841],
  a2: [420, 594],
  a3: [297, 420],
  a4: [210, 297],
  a5: [148, 210],
  a6: [105, 148],
  b0: [1000, 1414],
  b1: [707, 1000],
  b2: [500, 707],
  b3: [353, 500],
  b4: [250, 353],
  b5: [176, 250],
  b6: [125, 176],
};
const LENGTH_MM = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96, pt: 25.4 / 72 };

/** Physical size of a page in millimetres, with the same reading of names as the engine. */
export function pageDimensionsMm(pageSize = "A4") {
  const text = String(pageSize || "A4")
    .trim()
    .toLowerCase();
  const named = /^([a-z][a-z0-9-]*)(?:\s+(portrait|landscape))?$/.exec(text);
  if (named && NAMED_PAGE_SIZES[named[1]]) {
    const [width, height] = NAMED_PAGE_SIZES[named[1]];
    return named[2] === "landscape" ? { width: height, height: width } : { width, height };
  }
  const length = String.raw`(\d+(?:\.\d+)?)(mm|cm|in|px|pt)`;
  const custom = new RegExp(`^${length}\\s+${length}$`).exec(text);
  if (custom)
    return {
      width: Number(custom[1]) * LENGTH_MM[custom[2]],
      height: Number(custom[3]) * LENGTH_MM[custom[4]],
    };
  return { width: 210, height: 297 };
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/u;

function plainInline(line) {
  return line
    .replace(/^(?:#{1,6}\s+|>\s*|[-+*]\s+(?:\[[xX ]\]\s+)?|\d+[.)]\s+)/u, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/(\*\*|__|`+)(.+?)\1/gu, "$2")
    .replace(/(^|[^\p{L}\p{N}*_])([*_])(?!\s)(.+?)(?<!\s)\2(?![\p{L}\p{N}])/gu, "$1$3")
    .trim();
}

/**
 * The line a sheet tile shows for its cell: the first thing a reader would see.
 *
 * Markdown syntax is not content. A cell that starts with a code fence shows
 * its first line of code, a display formula its first line of TeX, a table
 * its first row; fence, rule and delimiter lines are skipped. Returns "" for a
 * cell with nothing to show.
 */
export function sheetCellCaption(markdown, limit = 100) {
  let fence = null;
  let language = "";
  let math = false;
  for (const raw of String(markdown || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (fence) {
      if (line.startsWith(fence)) {
        if (language) return language.slice(0, limit);
        fence = null;
        continue;
      }
      if (line) return line.slice(0, limit);
      continue;
    }
    if (math) {
      if (line === "$$") {
        math = false;
        continue;
      }
      if (line) return line.replace(/\$\$$/u, "").trim().slice(0, limit);
      continue;
    }
    const opening = FENCE.exec(raw);
    if (opening) {
      fence = opening[1];
      language = opening[2] || "";
      continue;
    }
    if (line === "$$") {
      math = true;
      continue;
    }
    if (!line || /^<!--.*-->$/u.test(line) || /^(?:[-*_]\s*){3,}$/u.test(line)) continue;
    if (/^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?$/u.test(line)) continue;
    if (line.startsWith("|")) {
      const cells = line
        .replace(/^\||\|$/gu, "")
        .split("|")
        .map((cell) => plainInline(cell.trim()))
        .filter(Boolean);
      if (cells.length) return cells.join(" · ").slice(0, limit);
      continue;
    }
    const text = plainInline(line.replace(/^\$\$(.*)\$\$$/u, "$1"));
    if (text) return text.slice(0, limit);
  }
  return language.slice(0, limit);
}

/** What a Library card draws: the first page's real proportions, tracks and cell placement. */
export function sheetThumbnail(sheet) {
  const page = sheet?.pages?.[0];
  if (!page) return null;
  const layout = sheetLayout(sheet, page);
  if (!gridTracks(layout.rows) || !gridTracks(layout.columns)) return null;
  const { width, height } = pageDimensionsMm(layout.page_size);
  return {
    aspect: Number((width / height).toFixed(4)),
    // Rounded so the stored drawing stays within the Library's size bound for any weights.
    rows: layout.rows.map((weight) => Number(weight.toFixed(3))),
    columns: layout.columns.map((weight) => Number(weight.toFixed(3))),
    cells: (Array.isArray(page.cells) ? page.cells : []).slice(0, 48).map((cell) => {
      const { row, column, row_span, column_span } = cellPlacement(cell);
      return [row, column, row_span, column_span];
    }),
  };
}

/** A stored thumbnail is untrusted text; accept only a well-formed, bounded drawing. */
export function parseThumbnail(text) {
  try {
    const picture = JSON.parse(String(text || ""));
    const track = (value) => Array.isArray(value) && gridTracks(value) !== null;
    const small = (value) => Number.isInteger(value) && value >= 0 && value < MAX_SHEET_TRACKS;
    if (
      !(picture.aspect >= 0.1 && picture.aspect <= 10) ||
      !track(picture.rows) ||
      !track(picture.columns) ||
      !Array.isArray(picture.cells) ||
      picture.cells.length > 48
    )
      return null;
    const cells = picture.cells.filter(
      (cell) =>
        Array.isArray(cell) &&
        cell.length === 4 &&
        cell.every(small) &&
        cell[2] >= 1 &&
        cell[3] >= 1 &&
        cell[0] + cell[2] <= picture.rows.length &&
        cell[1] + cell[3] <= picture.columns.length,
    );
    return { aspect: picture.aspect, rows: picture.rows, columns: picture.columns, cells };
  } catch {
    return null;
  }
}

export const APPEARANCE_NUMBERS = {
  font_size_pt: { min: 7, max: 36, step: 0.5 },
  line_height: { min: 1, max: 2.5, step: 0.05 },
  padding_mm: { min: 0, max: 25, step: 0.5 },
  min_font_size_pt: { min: 5, max: 36, step: 0.5 },
};
export const APPEARANCE_CHOICES = {
  direction: ["auto", "ltr", "rtl"],
  align: ["start", "center", "end", "justify"],
  vertical_align: ["start", "center", "end"],
  fit: ["shrink", "none"],
};
export const APPEARANCE_BOOLEANS = ["border"];
export const APPEARANCE_KEYS = [
  ...Object.keys(APPEARANCE_NUMBERS),
  ...Object.keys(APPEARANCE_CHOICES),
  ...APPEARANCE_BOOLEANS,
];
export const APPEARANCE_PRESETS = {
  compact: { font_size_pt: 8.5, line_height: 1.3, padding_mm: 1 },
  comfortable: { font_size_pt: 10, line_height: 1.5, padding_mm: 2 },
  large: { font_size_pt: 14, line_height: 1.6, padding_mm: 3 },
  reference: { font_size_pt: 9, line_height: 1.35, padding_mm: 1.5, border: true },
};

/** Set one appearance value on a Sheet, page or cell; an empty value inherits again. */
export function setAppearance(target, key, value) {
  const next = { ...target.appearance };
  if (value === undefined || value === null || value === "" || Number.isNaN(value))
    delete next[key];
  else next[key] = value;
  if (Object.keys(next).length) target.appearance = next;
  else delete target.appearance;
}

/** Drop every override so the level inherits again. */
export function resetAppearance(target) {
  delete target.appearance;
}

/** What a level inherits from the levels above it. */
export function inheritedAppearance(sheet, page, scope) {
  if (scope === "sheet") return {};
  return scope === "page"
    ? { ...sheet.appearance }
    : { ...sheet.appearance, ...(page?.appearance || {}) };
}

/** Where a cell would land one slot over, or null when that is outside the grid or taken. */
export function shiftedPlacement(cell, cells, layout, rows, columns) {
  const place = cellPlacement(cell);
  const next = { ...place, row: place.row + rows, column: place.column + columns };
  return canPlaceCell({ ...cell, ...next }, cells, layout) ? next : null;
}

/** Drag one or two physical edges. The opposite edges stay anchored. */
export function resizeToSlot(cell, edge, slot) {
  const { top, left, bottom, right } = rectangle(cell);
  const row = edge.includes("n") ? Math.min(slot.row, bottom - 1) : top;
  const column = edge.includes("w") ? Math.min(slot.column, right - 1) : left;
  return {
    row,
    column,
    row_span: edge.includes("s") ? Math.max(1, slot.row + 1 - row) : bottom - row,
    column_span: edge.includes("e") ? Math.max(1, slot.column + 1 - column) : right - column,
  };
}

/** The cell's spans changed by a step, or null when that no longer fits. */
export function resizedPlacement(cell, cells, layout, rows, columns) {
  const place = cellPlacement(cell);
  const next = {
    ...place,
    row_span: place.row_span + rows,
    column_span: place.column_span + columns,
  };
  return next.row_span >= 1 &&
    next.column_span >= 1 &&
    canPlaceCell({ ...cell, ...next }, cells, layout)
    ? next
    : null;
}

/** The neighbouring cell reached by an arrow key, judged by where the cells sit on the page. */
export function neighbourCell(cell, cells, direction) {
  const origin = rectangle(cell);
  const forward = { left: -1, up: -1, right: 1, down: 1 }[direction];
  const horizontal = direction === "left" || direction === "right";
  let best = null;
  for (const other of cells) {
    if (other === cell) continue;
    const rect = rectangle(other);
    const gap = horizontal
      ? forward > 0
        ? rect.left - origin.right
        : origin.left - rect.right
      : forward > 0
        ? rect.top - origin.bottom
        : origin.top - rect.bottom;
    if (gap < 0) continue;
    const overlap = horizontal
      ? Math.min(origin.bottom, rect.bottom) - Math.max(origin.top, rect.top)
      : Math.min(origin.right, rect.right) - Math.max(origin.left, rect.left);
    const offset = horizontal ? Math.abs(rect.top - origin.top) : Math.abs(rect.left - origin.left);
    const score = gap * 100 + (overlap > 0 ? 0 : 1000) + offset;
    if (!best || score < best.score) best = { other, score };
  }
  return best?.other ?? null;
}

function safeToReserialize(source, node) {
  if (node.type === "number") {
    const value = Number(source.slice(node.from, node.to));
    return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  }
  if (!node.children) return true;
  if (
    node.type === "object" &&
    new Set(node.children.map(({ key }) => key)).size !== node.children.length
  )
    return false;
  return node.children.every(({ node: child }) => safeToReserialize(source, child));
}

export function editableSheet(source) {
  try {
    const text = source.replace(/^\uFEFF/, "");
    const sheet = sheetData(source);
    if (
      sheet?.version !== 1 ||
      !Array.isArray(sheet.pages) ||
      !sheet.pages.length ||
      sheet.pages.length > MAX_SHEET_PAGES ||
      !safeToReserialize(text, jsonTree(text))
    )
      return null;
    const pageIds = new Set();
    const cellIds = new Set();
    const identifier = /^[a-zA-Z0-9_-]{1,64}$/;
    const validID = (value) => typeof value === "string" && identifier.test(value);
    if (!validID(sheet.id)) return null;
    for (const page of sheet.pages) {
      if (!validID(page?.id) || pageIds.has(page.id) || !Array.isArray(page.cells)) return null;
      pageIds.add(page.id);
      const layout = sheetLayout(sheet, page);
      if (!gridTracks(layout.rows) || !gridTracks(layout.columns)) return null;
      const placed = [];
      for (const cell of page.cells) {
        if (
          !validID(cell?.id) ||
          cellIds.has(cell.id) ||
          (cell.markdown !== undefined && typeof cell.markdown !== "string") ||
          !canPlaceCell(cell, placed, layout)
        )
          return null;
        placed.push(cell);
        cellIds.add(cell.id);
      }
    }
    return cellIds.size <= MAX_SHEET_CELLS ? sheet : null;
  } catch {
    return null;
  }
}
