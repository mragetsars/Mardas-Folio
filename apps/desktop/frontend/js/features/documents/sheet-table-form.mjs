import { spriteIcon } from "../../ui/icons.mjs";

const MAX_ROWS = 8;
const MAX_COLUMNS = 6;

function rowValues(text) {
  const cells = [];
  let value = "";
  const line = text.trim();
  for (let index = 1; index < line.length - 1; index++) {
    const character = line[index];
    if (character === "|") {
      cells.push(value.trim());
      value = "";
    } else if (character === "\\" && ["|", "\\"].includes(line[index + 1])) {
      value += line[++index];
    } else if (character === "\\") {
      // These escape sequences are intentional Markdown outside the builder's text fields.
      return null;
    } else {
      value += character;
    }
  }
  cells.push(value.trim());
  return cells;
}

function endsInsideFence(markdown) {
  let open;
  for (const [, delimiter, info] of markdown.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)$/gm)) {
    if (!open) open = delimiter;
    else if (delimiter.startsWith(open) && !info.trim()) open = null;
  }
  return Boolean(open);
}

/** Match only an independent, rectangular table that the builder can edit without losing options. */
export function editableTailTable(markdown) {
  const end = markdown.trimEnd().length;
  const content = markdown.slice(0, end);
  const boundary = content.lastIndexOf("\n\n");
  const offset = boundary < 0 ? 0 : boundary + 2;
  const block = content.slice(offset).split("\n");
  if (
    block.length < 3 ||
    block.length > MAX_ROWS + 2 ||
    block.some((line) => !/^\|.*\|\s*$/u.test(line)) ||
    endsInsideFence(content.slice(0, offset)) ||
    /<(?:pre|script|style|textarea)\b|<!--/iu.test(content.slice(0, offset))
  )
    return null;
  const entries = block.map(rowValues);
  const columns = entries[0]?.length;
  if (
    !columns ||
    columns > MAX_COLUMNS ||
    entries.some((row) => row?.length !== columns) ||
    entries[1].some((value) => !/^(?:---+|:---+:?|---+:)$/.test(value))
  )
    return null;
  return { start: offset, end, rows: [entries[0], ...entries.slice(2)], alignment: entries[1] };
}

/** Build a Markdown table with native fields before inserting it in the current cell. */
export function createSheetTableForm({ t, number, onInsert, onClose, existing }) {
  const form = document.createElement("form");
  form.className = "sheet-table-builder";
  form.setAttribute("aria-label", t("sheetTableBuilder"));
  const toolbar = document.createElement("div");
  toolbar.className = "sheet-table-toolbar";
  const work = document.createElement("div");
  work.className = "sheet-table-work";
  const table = document.createElement("table");
  const drafts = existing ? existing.rows.map((row) => [...row]) : [];

  function dimension(key, value, max) {
    const label = document.createElement("label");
    label.className = "sheet-control";
    const select = document.createElement("select");
    for (let index = 1; index <= max; index++) {
      select.add(new Option(number.format(index), index));
    }
    select.value = String(value);
    label.append(t(key), select);
    toolbar.append(label);
    return select;
  }
  const rows = dimension("sheetTableRows", existing ? drafts.length - 1 : 2, MAX_ROWS);
  const columns = dimension("sheetColumnCount", drafts[0]?.length ?? 2, MAX_COLUMNS);

  function renderFields() {
    table.replaceChildren();
    const head = table.createTHead();
    const body = table.createTBody();
    for (let row = 0; row <= Number(rows.value); row++) {
      drafts[row] ??= [];
      const tr = (row ? body : head).insertRow();
      for (let column = 0; column < Number(columns.value); column++) {
        const area = document.createElement(row ? "td" : "th");
        const field = document.createElement("input");
        field.type = "text";
        field.dir = "auto";
        field.maxLength = 4000;
        const index = number.format(column + 1);
        const name = row
          ? `${t("sheet_row")} ${number.format(row)} · ${t("sheet_column")} ${index}`
          : `${t("sheetTableHeader")} ${index}`;
        field.setAttribute("aria-label", name);
        field.placeholder = row ? "…" : name;
        field.value = drafts[row][column] || "";
        field.addEventListener("input", () => (drafts[row][column] = field.value));
        area.append(field);
        tr.append(area);
      }
    }
  }
  rows.addEventListener("change", renderFields);
  columns.addEventListener("change", renderFields);
  renderFields();
  const controls = document.createElement("div");
  controls.className = "sheet-actions";
  const insert = document.createElement("button");
  insert.type = "submit";
  insert.className = "button primary compact";
  insert.append(spriteIcon("table"), t(existing ? "sheetUpdateTable" : "sheetInsertBuiltTable"));
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button secondary compact";
  cancel.textContent = t("cancel");
  cancel.addEventListener("click", onClose);
  controls.append(insert, cancel);
  const error = document.createElement("p");
  error.className = "sheet-context sheet-form-error";
  error.setAttribute("aria-live", "polite");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const markdown = [];
    for (let row = 0; row <= Number(rows.value); row++) {
      const fields = [];
      for (let column = 0; column < Number(columns.value); column++) {
        const content =
          drafts[row][column]?.trim() || (row || existing ? "" : t("sheetTableHeader"));
        fields.push(content.replace(/[\\|]/g, "\\$&"));
      }
      if (row === 1)
        markdown.push(
          `| ${fields.map((_, column) => existing?.alignment[column] || "---").join(" | ")} |`,
        );
      markdown.push(`| ${fields.join(" | ")} |`);
    }
    const result = onInsert(markdown.join("\n"));
    if (result !== true) error.textContent = t(result || "sheetCellLengthLimit");
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  });
  const helper = document.createElement("p");
  helper.className = "sheet-context";
  helper.textContent = t(existing ? "sheetEditTableHelp" : "sheetTableHelp");
  work.append(table);
  form.append(helper, toolbar, work, controls, error);
  return form;
}
