import {
  MAX_CELL_MARKDOWN,
  MAX_SHEET_CELLS,
  MAX_SHEET_PAGES,
  canPlaceCell,
  cellPlacement,
  editableSheet,
  findCellPosition,
  gridTracks,
  mergePlacement,
  newSheetCell,
  newSheetPage,
  serializeSheet,
  sheetLayout,
} from "./sheet-source.mjs";

function node(tag, name = "", text = "") {
  const element = document.createElement(tag);
  if (name) element.className = name;
  element.textContent = text;
  return element;
}

function move(items, index, step) {
  [items[index], items[index + step]] = [items[index + step], items[index]];
}

export function createSheetView(host, { t, current, editable, apply, undo, sourceMode, confirm }) {
  const selections = new WeakMap();
  let previous;

  function render(model, locale, force = false) {
    let source = model.content;
    const writable = editable();
    if (
      !force &&
      previous?.model === model &&
      previous.source === source &&
      previous.writable === writable &&
      previous.locale === locale
    )
      return;
    const scroll = host.scrollTop;
    const action =
      host.contains(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale };
    host.replaceChildren();
    const controls = [];
    function button(key, run, disabled = false, action = key) {
      const element = node("button", "button secondary", t(key));
      element.type = "button";
      element.disabled = disabled;
      element.dataset.sheetAction = action;
      element.addEventListener("click", run);
      controls.push(element);
      return element;
    }
    const goToSource = button("viewSource", sourceMode);
    const sheet = editableSheet(source);
    if (!sheet) {
      host.append(node("p", "", t("sheetInvalidSource")), goToSource);
      return;
    }
    const number = new Intl.NumberFormat(locale);
    const select = selections.get(model) || {};
    selections.set(model, select);
    const page = sheet.pages.find(({ id }) => id === select.page) || sheet.pages[0];
    select.page = page.id;
    const pageIndex = sheet.pages.indexOf(page);
    const layout = sheetLayout(sheet, page);
    const cell = page.cells.find(({ id }) => id === select.cell) || page.cells[0];
    select.cell = cell?.id;
    const cellIndex = page.cells.indexOf(cell);
    const total = sheet.pages.reduce((count, item) => count + item.cells.length, 0);
    const ready = () => current() === model && editable() && model.content === source;
    const status = node("p", "sheet-editor-status");
    status.setAttribute("role", "status");
    function publish(redraw = true) {
      if (!ready()) return false;
      const serialized = (source.startsWith("\uFEFF") ? "\uFEFF" : "") + serializeSheet(sheet);
      if (serialized !== source) {
        if (!apply(serialized, redraw)) return false;
        source = previous.source = model.content;
      }
      if (redraw) render(model, locale, true);
      return true;
    }
    function label(key, control) {
      const element = node("label", "sheet-control");
      element.append(node("span", "", t(key)), control);
      return element;
    }
    function input(key, value, type = "text") {
      const control = node("input");
      control.type = type;
      control.value = value;
      control.dir = type === "number" ? "ltr" : "auto";
      control.dataset.sheetAction = key;
      controls.push(control);
      return control;
    }
    function titleField(key, target, onChange = () => {}) {
      const title = input(key, target.title || "");
      title.maxLength = 256;
      title.readOnly = !writable;
      title.addEventListener("input", () => {
        target.title = title.value;
        if (publish(false)) onChange();
      });
      return label(key, title);
    }
    function option(value, text) {
      const element = node("option", "", text);
      element.value = value;
      return element;
    }
    function pageLabel(page, index) {
      return (page.title || t("sheetPage")) + " " + number.format(index + 1);
    }
    const navigator = node("select");
    navigator.append(...sheet.pages.map((item, index) => option(item.id, pageLabel(item, index))));
    navigator.value = page.id;
    navigator.dataset.sheetAction = "page-picker";
    controls.push(navigator);
    navigator.addEventListener("change", () => {
      select.page = navigator.value;
      select.cell = null;
      render(model, locale, true);
    });
    const toolbar = node("div", "sheet-actions");
    toolbar.append(label("sheetPage", navigator), goToSource);
    if (writable) {
      toolbar.append(
        button("undo", () => {
          if (undo("undo")) render(model, locale, true);
        }),
        button("redo", () => {
          if (undo("redo")) render(model, locale, true);
        }),
        button(
          "sheetAddPage",
          () => {
            const next = newSheetPage([]);
            sheet.pages.push(next);
            select.page = next.id;
            publish();
          },
          sheet.pages.length >= MAX_SHEET_PAGES,
        ),
        button(
          "sheetDuplicatePage",
          () => {
            const next = newSheetPage(
              page.cells.map(({ row, column, ...item }) => newSheetCell(row, column, item)),
            );
            next.title = page.title || "";
            if (page.layout) next.layout = { ...page.layout };
            sheet.pages.splice(pageIndex + 1, 0, next);
            select.page = next.id;
            publish();
          },
          sheet.pages.length >= MAX_SHEET_PAGES || total + page.cells.length > MAX_SHEET_CELLS,
        ),
        button(
          "sheetEarlierPage",
          () => {
            move(sheet.pages, pageIndex, -1);
            publish();
          },
          pageIndex === 0,
        ),
        button(
          "sheetLaterPage",
          () => {
            move(sheet.pages, pageIndex, 1);
            publish();
          },
          pageIndex === sheet.pages.length - 1,
        ),
        button(
          "sheetDeletePage",
          async () => {
            if (page.cells.length && !(await confirm("sheetDeletePage"))) return;
            sheet.pages.splice(pageIndex, 1);
            if (publish() && action === "sheetDeletePage")
              host.querySelector("select")?.focus({ preventScroll: true });
          },
          sheet.pages.length === 1,
        ),
      );
    }
    const general = node("div", "sheet-actions");
    general.append(
      titleField("sheetTitle", sheet),
      titleField("sheetPageTitle", page, () => {
        navigator.options[pageIndex].textContent = pageLabel(page, pageIndex);
      }),
    );
    const rowWeights = input("sheetRows", layout.rows.join(" "));
    const columnWeights = input("sheetColumns", layout.columns.join(" "));
    rowWeights.dir = columnWeights.dir = "ltr";
    const size = node("select");
    const pageSizes = ["A4", "A4 landscape", "A5", "A5 landscape", "Letter", "Letter landscape"];
    const currentSize = layout.page_size || "A4";
    if (!pageSizes.includes(currentSize)) pageSizes.push(currentSize);
    size.append(...pageSizes.map((value) => option(value, value)));
    size.value = currentSize;
    size.dir = "ltr";
    size.disabled = rowWeights.readOnly = columnWeights.readOnly = !writable;
    general.append(
      label("sheetPageSize", size),
      label("sheetRows", rowWeights),
      label("sheetColumns", columnWeights),
    );
    if (writable) {
      general.append(
        button("sheetApplyGrid", () => {
          const numeric = (text) =>
            text
              .replace(/[۰-۹٠-٩]/gu, (digit) =>
                String(digit.charCodeAt(0) - (digit >= "۰" ? 1776 : 1632)),
              )
              .replaceAll("٫", ".")
              .trim()
              .split(/[,،\s]+/)
              .map(Number);
          const weights = (text) => gridTracks(numeric(text));
          const rows = weights(rowWeights.value);
          const columns = weights(columnWeights.value);
          if (!rows || !columns) {
            status.textContent = t("sheetInvalidTracks");
            return;
          }
          if (!page.cells.every((item) => canPlaceCell(item, [], { rows, columns }))) {
            status.textContent = t("sheetCellDoesNotFit");
            return;
          }
          page.layout = { ...page.layout, page_size: size.value, rows, columns };
          publish();
        }),
      );
    }

    const canvas = node("div", "sheet-grid-editor");
    canvas.style.gridTemplateRows = layout.rows.map((v) => `minmax(44px, ${v}fr)`).join(" ");
    canvas.style.gridTemplateColumns = layout.columns.map((v) => `minmax(32px, ${v}fr)`).join(" ");
    canvas.setAttribute("role", "group");
    canvas.setAttribute("aria-label", t("sheetGrid"));
    function caption(text) {
      return (
        String(text || "")
          .split(/\r?\n/, 1)[0]
          .slice(0, 100) || t("sheetEmptyCell")
      );
    }
    let selectedCaption;
    for (const item of page.cells) {
      const { row, column, row_span, column_span } = cellPlacement(item);
      const tile = button(
        "sheetCell",
        () => {
          select.cell = item.id;
          render(model, locale, true);
        },
        false,
        item.id,
      );
      tile.className = "sheet-cell-tile";
      tile.style.gridArea = `${row + 1} / ${column + 1} / span ${row_span} / span ${column_span}`;
      tile.setAttribute("aria-pressed", String(item === cell));
      tile.setAttribute(
        "aria-label",
        t("sheetCell") + " " + number.format(page.cells.indexOf(item) + 1),
      );
      const text = node("span", "", caption(item.markdown));
      text.dir = "auto";
      if (item === cell) selectedCaption = text;
      tile.replaceChildren(text);
      canvas.append(tile);
    }
    const cellTools = node("div", "sheet-actions");
    const free = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout);
    if (writable) {
      cellTools.append(
        button(
          "sheetAddCell",
          () => {
            const added = newSheetCell(free.row, free.column);
            select.cell = added.id;
            page.cells.push(added);
            if (publish()) host.querySelector("textarea")?.focus();
          },
          !free,
        ),
      );
    }
    const surface = node("div", "sheet-editor");
    surface.append(toolbar, general, canvas, cellTools, status);
    if (cell) {
      const markdown = node("textarea");
      markdown.maxLength = MAX_CELL_MARKDOWN;
      markdown.dir = "auto";
      markdown.value = cell.markdown || "";
      markdown.readOnly = !writable;
      markdown.addEventListener("input", () => {
        cell.markdown = markdown.value;
        if (publish(false)) selectedCaption.textContent = caption(cell.markdown);
      });
      surface.append(label("sheetCellMarkdown", markdown));
    }
    if (writable && cell) {
      const position = node("div", "sheet-actions");
      const fields = Object.entries(cellPlacement(cell)).map(([key, value]) => {
        const oneBased = key === "row" || key === "column" ? 1 : 0;
        const control = input(key, value + oneBased, "number");
        control.min = "1";
        control.max = String(key.startsWith("row") ? layout.rows.length : layout.columns.length);
        position.append(label("sheet_" + key, control));
        return [key, () => control.valueAsNumber - oneBased];
      });
      position.append(
        button("sheetPlaceCell", () => {
          const next = Object.fromEntries(fields.map(([key, value]) => [key, value()]));
          if (!canPlaceCell({ ...cell, ...next }, page.cells, layout)) {
            status.textContent = t("sheetCellDoesNotFit");
            return;
          }
          Object.assign(cell, next);
          publish();
        }),
      );
      surface.append(position);
      const { row, column, row_span, column_span } = cellPlacement(cell);
      const copySlot =
        total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout, { row_span, column_span });
      cellTools.append(
        button(
          "sheetDuplicateCell",
          () => {
            const copy = newSheetCell(copySlot.row, copySlot.column, {
              row_span,
              column_span,
              markdown: cell.markdown || "",
              ...(cell.appearance && { appearance: cell.appearance }),
            });
            page.cells.splice(cellIndex + 1, 0, copy);
            select.cell = copy.id;
            publish();
          },
          !copySlot,
        ),
        button(
          "sheetEarlierCell",
          () => {
            move(page.cells, cellIndex, -1);
            publish();
          },
          cellIndex === 0,
        ),
        button(
          "sheetLaterCell",
          () => {
            move(page.cells, cellIndex, 1);
            publish();
          },
          cellIndex === page.cells.length - 1,
        ),
        button("sheetDeleteCell", async () => {
          if (cell.markdown && !(await confirm("sheetDeleteCell"))) return;
          page.cells.splice(cellIndex, 1);
          if (publish()) host.querySelector(".sheet-cell-tile[aria-pressed=true], button")?.focus();
        }),
        button(
          "sheetSplitCell",
          () => {
            const inserts = [];
            for (let r = row; r < row + row_span; r++) {
              for (let c = column; c < column + column_span; c++) {
                if (r !== row || c !== column) inserts.push(newSheetCell(r, c));
              }
            }
            cell.row_span = cell.column_span = 1;
            page.cells.splice(cellIndex + 1, 0, ...inserts);
            publish();
          },
          row_span * column_span === 1 || total + row_span * column_span - 1 > MAX_SHEET_CELLS,
        ),
      );
      const neighbors = page.cells.filter((item) => item !== cell && mergePlacement(cell, item));
      if (neighbors.length) {
        const neighbor = node("select");
        neighbor.append(
          ...neighbors.map((item) =>
            option(item.id, t("sheetCell") + " " + number.format(page.cells.indexOf(item) + 1)),
          ),
        );
        position.append(
          label("sheetMergeTarget", neighbor),
          button("sheetMergeCell", () => {
            const target = page.cells.find((item) => item.id === neighbor.value);
            const pair = page.cells.filter((item) => item === target || item === cell);
            const markdown = pair
              .map((item) => item.markdown)
              .filter(Boolean)
              .join("\n\n");
            if (markdown.length > MAX_CELL_MARKDOWN) {
              status.textContent = t("sheetCellTooLong");
              return;
            }
            const placement = mergePlacement(pair[0], pair[1]);
            Object.assign(pair[0], placement, { markdown });
            page.cells.splice(page.cells.indexOf(pair[1]), 1);
            select.cell = pair[0].id;
            publish();
          }),
        );
      }
      const destinations = sheet.pages
        .map((item, index) => ({
          item,
          index,
          slot: item === page ? null : findCellPosition(item.cells, sheetLayout(sheet, item), cell),
        }))
        .filter(({ slot }) => slot);
      if (destinations.length) {
        const target = node("select");
        target.append(
          ...destinations.map(({ item, index }) => option(item.id, pageLabel(item, index))),
        );
        position.append(
          label("sheetMoveTarget", target),
          button("sheetMoveCell", () => {
            const destination = destinations.find(({ item }) => item.id === target.value);
            Object.assign(cell, destination.slot);
            page.cells.splice(cellIndex, 1);
            destination.item.cells.push(cell);
            select.page = destination.item.id;
            publish();
          }),
        );
      }
    }
    host.append(surface);
    host.scrollTop = scroll;
    if (action)
      controls
        .find((control) => control.dataset.sheetAction === action && !control.disabled)
        ?.focus({ preventScroll: true });
  }
  return { render };
}
