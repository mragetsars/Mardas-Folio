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
    cells.every((other) => other.id === cell.id || !intersects(rect, rectangle(other)))
  );
}

export function findCellPosition(cells, layout, cell = {}) {
  for (let row = 0; row < layout.rows.length; row++) {
    for (let column = 0; column < layout.columns.length; column++) {
      if (canPlaceCell({ ...cell, row, column }, cells, layout)) return { row, column };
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
