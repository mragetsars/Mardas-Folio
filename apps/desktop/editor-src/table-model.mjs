import { tableInlineText } from "./table-inline.mjs";
// Lezer omits empty TableCell nodes. Physical pipe boundaries preserve their
// column positions, including an empty header and a newly inserted column.
export function tableRowCells(raw, from = 0) {
  const separators = [];
  let slashes = 0;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === "|" && slashes % 2 === 0) separators.push(index);
    slashes = char === "\\" ? slashes + 1 : 0;
  }
  const boundaries = [-1, ...separators, raw.length];
  const result = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index] + 1,
      end = boundaries[index + 1];
    if (
      (index === 0 && separators[0] === raw.search(/\S/)) ||
      (index === boundaries.length - 2 && separators.at(-1) === raw.trimEnd().length - 1)
    )
      continue;
    const value = raw.slice(start, end),
      text = value.trim();
    const leading = text ? value.length - value.trimStart().length : Math.floor(value.length / 2);
    result.push({
      from: from + start + leading,
      to: from + start + leading + text.length,
      raw: text,
    });
  }
  return result;
}

export function tableModel(markup, from, syntax) {
  const offset = syntax.from;
  const model = { from, to: from + markup.length, rows: [], delimiter: null };
  for (let row = syntax.firstChild; row; row = row.nextSibling) {
    if (!["TableHeader", "TableRow", "TableDelimiter"].includes(row.name)) continue;
    const record = {
      from: from + row.from - offset,
      to: from + row.to - offset,
      raw: markup.slice(row.from - offset, row.to - offset),
      cells: tableRowCells(
        markup.slice(row.from - offset, row.to - offset),
        from + row.from - offset,
      ),
    };
    if (row.name === "TableDelimiter") model.delimiter = record;
    else model.rows.push(record);
  }
  model.columns = model.rows[0]?.cells.length || 0;
  return model;
}

/** Preserve existing escapes; a newly typed pipe must remain inside its cell. */
export function tableCellSource(value) {
  let result = "",
    slashes = 0;
  for (const char of String(value).replace(/\r?\n/g, "<br>")) {
    if (char === "|" && slashes % 2 === 0) result += "\\";
    result += char;
    slashes = char === "\\" ? slashes + 1 : 0;
  }
  return result;
}

function delimiterCells(raw) {
  return raw
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((value) => value.trim());
}

const alignments = ["auto", "left", "center", "right"];
const metadataMarker =
  /^(?:<!--folio-(align:(auto|left|center|right)|width:([1-9][0-9]?|100))-->)\s*/;

export function tableCellMetadata(raw = "") {
  let alignment = null;
  let width = null;
  let prefix = 0;
  for (
    let match = metadataMarker.exec(raw);
    match;
    match = metadataMarker.exec(raw.slice(prefix))
  ) {
    if (match[2] && alignment === null) alignment = match[2];
    if (match[3] && width === null) width = Number(match[3]);
    prefix += match[0].length;
  }
  return { alignment, width, prefix };
}

export function tableCellAlignment(model, row, column) {
  const info = tableCellMetadata(model?.rows[row]?.cells[column]?.raw);
  return { ...info, alignment: info.alignment || "auto" };
}

function writeCellMetadata(text, { alignment, width }) {
  const marks = [];
  if (alignment) marks.push("<!--folio-align:" + alignment + "-->");
  if (width) marks.push("<!--folio-width:" + width + "-->");
  return [...marks, text].filter(Boolean).join(" ");
}

export function autoColumnAlignment(cells, draft = null) {
  return cells.length &&
    cells.every((cell, index) => {
      const text = index === draft?.row ? draft.text : cell ? tableInlineText(cell) : "";
      return /^\S+$/u.test(text.trim());
    })
    ? "center"
    : "start";
}

function selectedCells(model, row, column, selection) {
  if (selection.kind === "row") return Array.from({ length: model.columns }, (_, c) => [row, c]);
  if (selection.kind === "column") return model.rows.map((_, r) => [r, column]);
  return selection.cells || [[row, column]];
}

/** Folio stores only explicit per-cell alignment as metadata. */
export function tableCellChanges(model, coordinates, alignment, content) {
  const rows = new Map();
  for (const [row, column] of coordinates) {
    const record = model.rows[row];
    if (!record || column < 0 || column >= model.columns) continue;
    const raw = record.cells[column]?.raw || "";
    const parsed = tableCellAlignment(model, row, column);
    const text = content ?? raw.slice(parsed.prefix);
    const insert =
      alignment == null
        ? raw.slice(0, parsed.prefix) + text
        : writeCellMetadata(text, {
            alignment: alignment === "auto" ? null : alignment,
            width: parsed.width,
          });
    if (insert === raw) continue;
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(column, insert);
  }
  const changes = [];
  for (const [row, updates] of rows) {
    const record = model.rows[row];
    if ([...updates.keys()].some((column) => !record.cells[column])) {
      const cells = Array.from(
        { length: Math.max(model.columns, record.cells.length) },
        (_, column) => updates.get(column) ?? record.cells[column]?.raw ?? "",
      );
      changes.push({ from: record.from, to: record.to, insert: serializeRow(cells) });
    } else {
      for (const [column, insert] of updates) {
        const { from, to } = record.cells[column];
        changes.push({ from, to, insert });
      }
    }
  }
  return changes.sort((a, b) => a.from - b.from);
}

const serializeRow = (cells) => `| ${cells.join(" | ")} |`;

/** Structural edits touch only table rows, preserving surrounding block/list prefixes. */
export function tableStructureChanges(model, document, action, rowIndex, columnIndex) {
  const rows = model.rows;
  if (!rows.length || !model.delimiter) return [];
  if (action === "add-row" || action === "add-row-before") {
    if (action === "add-row-before" && rowIndex === 0) return [];
    const preceding = action === "add-row-before" ? rowIndex - 1 : rowIndex;
    const row = preceding === 0 ? model.delimiter : rows[preceding];
    const reference = document.lineAt(model.delimiter.from);
    const prefix = reference.text.slice(0, model.delimiter.from - reference.from);
    return [{ from: row.to, insert: `\n${prefix}${serializeRow(Array(model.columns).fill(""))}` }];
  }
  if (action === "delete-row") {
    if (rowIndex === 0) return [];
    const line = document.lineAt(rows[rowIndex].from);
    return [{ from: line.from, to: Math.min(document.length, line.to + 1), insert: "" }];
  }
  if (action === "move-row-before" || action === "move-row-after") {
    const other = rowIndex + (action.endsWith("before") ? -1 : 1);
    if (rowIndex === 0 || other < 1 || other >= rows.length) return [];
    const row = rows[rowIndex];
    const target = rows[other];
    return [
      { from: row.from, to: row.to, insert: target.raw },
      { from: target.from, to: target.to, insert: row.raw },
    ].sort((left, right) => left.from - right.from);
  }
  if (action === "delete-column" && model.columns <= 1) return [];
  const moving = action === "move-column-before" || action === "move-column-after";
  const inserting = action === "add-column" || action === "add-column-before";
  if (!moving && !inserting && action !== "delete-column") return [];
  const target = columnIndex + (action.endsWith("before") ? -1 : 1);
  if (moving && (target < 0 || target >= model.columns)) return [];
  const change = (row, cells) => {
    const values = Array.from(
      { length: Math.max(model.columns, cells.length) },
      (_, index) => cells[index] || "",
    );
    if (moving) {
      [values[columnIndex], values[target]] = [values[target], values[columnIndex]];
    } else if (inserting) {
      const index = action === "add-column-before" ? columnIndex : columnIndex + 1;
      values.splice(index, 0, row === model.delimiter ? "---" : "");
    } else values.splice(columnIndex, 1);
    return { from: row.from, to: row.to, insert: serializeRow(values) };
  };
  return [
    ...rows.map((row) =>
      change(
        row,
        row.cells.map((cell) => cell.raw),
      ),
    ),
    change(model.delimiter, delimiterCells(model.delimiter.raw)),
  ].sort((a, b) => a.from - b.from);
}

export function columnWidthChanges(model, widths) {
  return widths
    .flatMap(([column, width]) => {
      const cell = model.rows[0]?.cells[column];
      if (!cell) return [];
      const metadata = tableCellMetadata(cell.raw);
      const insert = writeCellMetadata(cell.raw.slice(metadata.prefix), { ...metadata, width });
      return insert === cell.raw ? [] : [{ from: cell.from, to: cell.to, insert }];
    })
    .sort((a, b) => a.from - b.from);
}

export { alignments, selectedCells, serializeRow };
