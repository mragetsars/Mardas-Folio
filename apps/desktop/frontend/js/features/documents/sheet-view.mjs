import {
  APPEARANCE_BOOLEANS,
  APPEARANCE_CHOICES,
  APPEARANCE_NUMBERS,
  APPEARANCE_PRESETS,
  MAX_CELL_MARKDOWN,
  MAX_SHEET_CELLS,
  MAX_SHEET_PAGES,
  canPlaceCell,
  cellPlacement,
  editableSheet,
  findCellPosition,
  gridTracks,
  inheritedAppearance,
  mergePlacement,
  neighbourCell,
  newSheetCell,
  newSheetPage,
  pageDimensionsMm,
  resetAppearance,
  resizedPlacement,
  serializeSheet,
  setAppearance,
  sheetLayout,
  shiftedPlacement,
} from "./sheet-source.mjs";

const ARROWS = {
  ArrowLeft: [0, -1, "left"],
  ArrowRight: [0, 1, "right"],
  ArrowUp: [-1, 0, "up"],
  ArrowDown: [1, 0, "down"],
};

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
  // A redraw replaces the live region, so a message waits here for the next one.
  let announcement = "";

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
    status.textContent = announcement;
    announcement = "";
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

    // Appearance is edited for the Sheet, the page or the selected cell; an empty field inherits.
    const scope =
      select.scope === "page" || (select.scope === "cell" && cell) ? select.scope : "sheet";
    const subject = scope === "cell" ? cell : scope === "page" ? page : sheet;
    const inherited = inheritedAppearance(sheet, page, scope);
    const own = subject.appearance || {};
    const appearance = node("details", "sheet-appearance");
    appearance.open = Boolean(select.appearanceOpen);
    appearance.addEventListener("toggle", () => {
      select.appearanceOpen = appearance.open;
    });
    const scopeChoice = node("select");
    scopeChoice.append(
      option("sheet", t("sheetScopeSheet")),
      option("page", t("sheetScopePage")),
      ...(cell ? [option("cell", t("sheetScopeCell"))] : []),
    );
    scopeChoice.value = scope;
    scopeChoice.dataset.sheetAction = "appearance-scope";
    controls.push(scopeChoice);
    scopeChoice.addEventListener("change", () => {
      select.scope = scopeChoice.value;
      select.appearanceOpen = true;
      render(model, locale, true);
    });
    const appearanceFields = node("div", "sheet-actions");
    for (const [key, range] of Object.entries(APPEARANCE_NUMBERS)) {
      const control = input("appearance_" + key, own[key] ?? "", "number");
      Object.assign(control, { min: range.min, max: range.max, step: range.step });
      control.placeholder = inherited[key] === undefined ? "" : String(inherited[key]);
      control.readOnly = !writable;
      control.addEventListener("change", () => {
        const value = control.value.trim() === "" ? undefined : control.valueAsNumber;
        if (value !== undefined && !(value >= range.min && value <= range.max)) {
          status.textContent = `${t("sheetAppearanceRange")} ${number.format(range.min)}–${number.format(range.max)}`;
          control.value = own[key] ?? "";
          return;
        }
        setAppearance(subject, key, value);
        publish();
      });
      appearanceFields.append(label("sheetField_" + key, control));
    }
    function choice(key, values) {
      const control = node("select");
      control.dataset.sheetAction = "appearance_" + key;
      controls.push(control);
      const shown = inherited[key] === undefined ? "" : ` (${t("sheetValue_" + inherited[key])})`;
      control.append(
        option("", t("sheetInherit") + shown),
        ...values.map((value) => option(String(value), t("sheetValue_" + value))),
      );
      control.value = own[key] === undefined ? "" : String(own[key]);
      control.disabled = !writable;
      control.addEventListener("change", () => {
        const value = control.value;
        setAppearance(subject, key, value === "true" ? true : value === "false" ? false : value);
        publish();
      });
      appearanceFields.append(label("sheetField_" + key, control));
    }
    for (const [key, values] of Object.entries(APPEARANCE_CHOICES)) choice(key, values);
    for (const key of APPEARANCE_BOOLEANS) choice(key, [true, false]);
    const presets = node("div", "sheet-actions");
    if (writable) {
      for (const name of Object.keys(APPEARANCE_PRESETS)) {
        presets.append(
          button("sheetPreset_" + name, () => {
            for (const [key, value] of Object.entries(APPEARANCE_PRESETS[name]))
              setAppearance(subject, key, value);
            publish();
          }),
        );
      }
      presets.append(
        button(
          "sheetResetAppearance",
          () => {
            resetAppearance(subject);
            publish();
          },
          !subject.appearance,
        ),
      );
    }
    appearance.append(
      node("summary", "", t("sheetAppearance")),
      label("sheetScope", scopeChoice),
      presets,
      appearanceFields,
    );

    const canvas = node("div", "sheet-grid-editor");
    canvas.style.gridTemplateRows = layout.rows.map((v) => `minmax(44px, ${v}fr)`).join(" ");
    canvas.style.gridTemplateColumns = layout.columns.map((v) => `minmax(32px, ${v}fr)`).join(" ");
    // The canvas keeps the page's own proportions so the grid reads like the printed sheet.
    const paper = pageDimensionsMm(layout.page_size);
    canvas.style.aspectRatio = `${paper.width} / ${paper.height}`;
    canvas.style.inlineSize = `min(100%, ${(44 * Math.min(1, paper.width / paper.height)).toFixed(2)}rem)`;
    canvas.setAttribute("role", "group");
    canvas.setAttribute("aria-label", t("sheetGrid"));
    for (let r = 0; r < layout.rows.length; r++) {
      for (let c = 0; c < layout.columns.length; c++) {
        const slot = node("div", "sheet-slot");
        slot.dataset.row = String(r);
        slot.dataset.column = String(c);
        slot.style.gridArea = `${r + 1} / ${c + 1}`;
        slot.setAttribute("aria-hidden", "true");
        canvas.append(slot);
      }
    }
    function slotAt(x, y) {
      const hit = document.elementFromPoint(x, y)?.closest?.(".sheet-slot");
      return hit && canvas.contains(hit)
        ? { row: Number(hit.dataset.row), column: Number(hit.dataset.column) }
        : null;
    }
    function area({ row, column, row_span, column_span }) {
      const r = Math.min(Math.max(row, 0), layout.rows.length - 1);
      const c = Math.min(Math.max(column, 0), layout.columns.length - 1);
      const rs = Math.min(Math.max(row_span, 1), layout.rows.length - r);
      const cs = Math.min(Math.max(column_span, 1), layout.columns.length - c);
      return `${r + 1} / ${c + 1} / span ${rs} / span ${cs}`;
    }
    // Dragging a tile moves it; dragging its corner handle resizes it. Both snap to grid slots
    // and refuse a result that would overlap another cell or leave the page.
    function track(event, item, mode) {
      if (!writable || event.button !== 0) return;
      const origin = cellPlacement(item);
      const start = { x: event.clientX, y: event.clientY };
      const grab = slotAt(start.x, start.y) || origin;
      const ghost = node("div", "sheet-drop-preview");
      ghost.setAttribute("aria-hidden", "true");
      let active = false;
      let candidate = null;
      const onMove = (move) => {
        if (!active) {
          if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < 5) return;
          active = true;
          canvas.dataset.dragging = mode;
          canvas.append(ghost);
        }
        const slot = slotAt(move.clientX, move.clientY);
        if (!slot) return;
        const next =
          mode === "move"
            ? {
                ...origin,
                row: origin.row + slot.row - grab.row,
                column: origin.column + slot.column - grab.column,
              }
            : {
                ...origin,
                row_span: Math.max(1, slot.row - origin.row + 1),
                column_span: Math.max(1, slot.column - origin.column + 1),
              };
        candidate = canPlaceCell({ ...item, ...next }, page.cells, layout) ? next : null;
        ghost.dataset.valid = String(Boolean(candidate));
        ghost.style.gridArea = area(next);
      };
      const finish = (up) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        canvas.removeAttribute("data-dragging");
        ghost.remove();
        if (active && up.type === "pointerup") {
          if (candidate && JSON.stringify(candidate) !== JSON.stringify(origin)) {
            Object.assign(item, candidate);
            select.cell = item.id;
            announcement = placementMessage(item);
            publish();
          } else if (!candidate) {
            status.textContent = t("sheetCellDoesNotFit");
          }
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    }
    function placementMessage(item) {
      const place = cellPlacement(item);
      return [
        `${t("sheetCell")} ${number.format(page.cells.indexOf(item) + 1)}`,
        `${t("sheet_row")} ${number.format(place.row + 1)}`,
        `${t("sheet_column")} ${number.format(place.column + 1)}`,
        `${t("sheet_row_span")} ${number.format(place.row_span)}`,
        `${t("sheet_column_span")} ${number.format(place.column_span)}`,
      ].join(" · ");
    }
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
      tile.addEventListener("pointerdown", (event) => track(event, item, "move"));
      tile.addEventListener("keydown", (event) => {
        const step = ARROWS[event.key];
        if (!step || event.ctrlKey || event.metaKey) return;
        if (event.altKey) {
          // Alt moves the cell by one slot and Alt+Shift resizes it: the pointer's keyboard twin.
          event.preventDefault();
          if (!writable) return;
          const next = (event.shiftKey ? resizedPlacement : shiftedPlacement)(
            item,
            page.cells,
            layout,
            step[0],
            step[1],
          );
          if (!next) {
            status.textContent = t("sheetCellDoesNotFit");
            return;
          }
          Object.assign(item, next);
          select.cell = item.id;
          announcement = placementMessage(item);
          publish();
        } else if (!event.shiftKey) {
          const other = neighbourCell(item, page.cells, step[2]);
          if (!other) return;
          event.preventDefault();
          select.cell = other.id;
          render(model, locale, true);
          host.querySelector(`[data-sheet-action="${other.id}"]`)?.focus({ preventScroll: true });
        }
      });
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
      if (writable && item === cell) {
        const handle = node("span", "sheet-resize-handle");
        handle.style.gridArea = tile.style.gridArea;
        handle.setAttribute("aria-hidden", "true");
        handle.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          track(event, item, "resize");
        });
        canvas.append(handle);
      }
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
    surface.append(toolbar, general, appearance, canvas, cellTools, status);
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
