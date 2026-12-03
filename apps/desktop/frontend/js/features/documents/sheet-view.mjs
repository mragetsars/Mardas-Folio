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
  duplicateSheetCell,
  duplicateSheetPage,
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
  let endDrag;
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
    endDrag?.();
    const scroll = host.scrollTop;
    const action =
      host.contains(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale };
    host.replaceChildren();
    const controls = [];
    function button(key, run, disabled = false, action = key) {
      const element = node("button", "button secondary compact", t(key));
      element.type = "button";
      element.disabled = disabled;
      element.dataset.sheetAction = action;
      element.addEventListener("click", run);
      controls.push(element);
      return element;
    }
    const sheet = editableSheet(source);
    if (!sheet) {
      host.append(node("p", "", t("sheetInvalidSource")), button("viewSource", sourceMode));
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
      const label = `${t("sheetPage")} ${number.format(index + 1)}`;
      return page.title ? `${label} · ${page.title}` : label;
    }
    function disclosure(key, name, ...children) {
      const details = node("details", name);
      details.open = Boolean(select[key]);
      const summary = node("summary", "", t(key));
      summary.dataset.sheetAction = key;
      controls.push(summary);
      details.append(summary, ...children);
      details.addEventListener("toggle", () => {
        if (details.isConnected) select[key] = details.open;
      });
      return details;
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
    const toolbar = node("div", "sheet-toolbar");
    const history = node("div", "sheet-actions");
    const pageActions = node("div", "sheet-actions");
    toolbar.append(label("sheetPage", navigator));
    if (writable) {
      history.append(
        button("undo", () => {
          if (undo("undo")) render(model, locale, true);
        }),
        button("redo", () => {
          if (undo("redo")) render(model, locale, true);
        }),
      );
      toolbar.append(
        button(
          "sheetAddPage",
          () => {
            const next = newSheetPage([]);
            sheet.pages.push(next);
            select.page = next.id;
            select.cell = null;
            publish();
          },
          sheet.pages.length >= MAX_SHEET_PAGES,
        ),
        history,
      );
      pageActions.append(
        button(
          "sheetDuplicatePage",
          () => {
            const next = duplicateSheetPage(page);
            sheet.pages.splice(pageIndex + 1, 0, next);
            select.page = next.id;
            select.cell = next.cells[cellIndex]?.id;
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
            if (!ready()) return;
            sheet.pages.splice(pageIndex, 1);
            if (publish()) host.querySelector('[data-sheet-action="page-picker"]')?.focus();
          },
          sheet.pages.length === 1,
        ),
      );
      pageActions.lastElementChild.classList.replace("secondary", "danger");
    }
    const general = node("div", "sheet-form");
    const heading = node("header", "sheet-heading");
    heading.append(
      titleField("sheetTitle", sheet),
      titleField("sheetPageTitle", page, () => {
        navigator.options[pageIndex].textContent = pageLabel(page, pageIndex);
      }),
    );
    const rowWeights = input("sheetRows", layout.rows.join(" "));
    const columnWeights = input("sheetColumns", layout.columns.join(" "));
    rowWeights.dir = columnWeights.dir = "ltr";
    const size = node("select");
    size.dataset.sheetAction = "sheetPageSize";
    controls.push(size);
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
          rowWeights.setAttribute("aria-invalid", String(!rows));
          columnWeights.setAttribute("aria-invalid", String(!columns));
          if (!rows || !columns) {
            status.textContent = t("sheetInvalidTracks");
            (rows ? columnWeights : rowWeights).focus();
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
    const settings = disclosure(
      "sheetPageSetup",
      "sheet-disclosure",
      heading,
      general,
      pageActions,
    );

    // Appearance is edited for the Sheet, the page or the selected cell; an empty field inherits.
    const scope =
      select.scope === "page" || (select.scope === "cell" && cell) ? select.scope : "sheet";
    const subject = scope === "cell" ? cell : scope === "page" ? page : sheet;
    const inherited = inheritedAppearance(sheet, page, scope);
    const own = subject.appearance || {};
    const appearanceFields = node("div", "sheet-form");
    const presets = node("div", "sheet-actions");
    let reset;
    function publishAppearance() {
      if (publish(false) && reset) reset.disabled = !subject.appearance;
    }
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
      select.sheetAppearance = true;
      render(model, locale, true);
    });
    for (const [key, range] of Object.entries(APPEARANCE_NUMBERS)) {
      const control = input("appearance_" + key, own[key] ?? "", "number");
      Object.assign(control, { min: range.min, max: range.max, step: range.step });
      control.placeholder = inherited[key] === undefined ? "" : String(inherited[key]);
      control.readOnly = !writable;
      control.addEventListener("change", () => {
        const value = control.value.trim() === "" ? undefined : control.valueAsNumber;
        if (
          control.validity.badInput ||
          (value !== undefined && !(value >= range.min && value <= range.max))
        ) {
          status.textContent = `${t("sheetAppearanceRange")} ${number.format(range.min)}–${number.format(range.max)}`;
          control.value = subject.appearance?.[key] ?? "";
          return;
        }
        setAppearance(subject, key, value);
        status.textContent = "";
        publishAppearance();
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
        publishAppearance();
      });
      appearanceFields.append(label("sheetField_" + key, control));
    }
    for (const [key, values] of Object.entries(APPEARANCE_CHOICES)) choice(key, values);
    for (const key of APPEARANCE_BOOLEANS) choice(key, [true, false]);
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
      reset = button(
        "sheetResetAppearance",
        () => {
          resetAppearance(subject);
          publish();
        },
        !subject.appearance,
      );
      presets.append(reset);
    }
    const appearance = disclosure(
      "sheetAppearance",
      "sheet-disclosure sheet-appearance",
      label("sheetScope", scopeChoice),
      presets,
      appearanceFields,
    );

    const canvas = node("div", "sheet-grid-editor");
    const viewport = node("div", "sheet-grid-viewport");
    viewport.append(canvas);
    canvas.style.gridTemplateRows = layout.rows.map((v) => `minmax(44px, ${v}fr)`).join(" ");
    canvas.style.gridTemplateColumns = layout.columns.map((v) => `minmax(36px, ${v}fr)`).join(" ");
    // The canvas keeps the page's own proportions so the grid reads like the printed sheet.
    const paper = pageDimensionsMm(layout.page_size);
    canvas.style.aspectRatio = `${paper.width} / ${paper.height}`;
    canvas.style.setProperty(
      "--sheet-paper-width",
      `${(32 * (paper.width / paper.height)).toFixed(2)}rem`,
    );
    canvas.style.setProperty("--sheet-grid-min-width", `${layout.columns.length * 42 + 24}px`);
    canvas.setAttribute("role", "group");
    canvas.setAttribute("aria-label", t("sheetGrid"));
    const tiles = new Map();
    const positions = page.cells.map((item) => [item.id, cellPlacement(item)]);
    function atSlot(row, column) {
      return positions.find(
        ([, place]) =>
          row >= place.row &&
          row < place.row + place.row_span &&
          column >= place.column &&
          column < place.column + place.column_span,
      )?.[0];
    }
    const free = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout);
    function addCell(row, column) {
      if (!ready()) return;
      const added = newSheetCell(row, column);
      select.cell = added.id;
      page.cells.push(added);
      if (publish()) host.querySelector("textarea")?.focus();
    }
    const slots = [];
    function focusSlot(row, column) {
      const id = atSlot(row, column);
      if (id && id !== cell?.id) {
        focusCell(id);
        return true;
      }
      const next = id ? tiles.get(id) : slots[row]?.[column];
      if (!next?.matches("button")) return false;
      next.focus();
      return true;
    }
    function focusCell(id) {
      select.cell = id;
      render(model, locale, true);
      [...host.querySelectorAll(".sheet-cell-tile")]
        .find((button) => button.dataset.sheetAction === id)
        ?.focus();
    }
    for (let r = 0; r < layout.rows.length; r++) {
      slots[r] = [];
      for (let c = 0; c < layout.columns.length; c++) {
        const available = writable && free && !atSlot(r, c);
        const slot = node(available ? "button" : "div", "sheet-slot");
        slots[r][c] = slot;
        slot.dataset.row = String(r);
        slot.dataset.column = String(c);
        slot.style.gridArea = `${r + 1} / ${c + 1}`;
        if (available) {
          slot.type = "button";
          slot.tabIndex = r === free.row && c === free.column ? 0 : -1;
          slot.setAttribute(
            "aria-label",
            `${t("sheetAddCell")} · ${t("sheet_row")} ${number.format(r + 1)} · ${t("sheet_column")} ${number.format(c + 1)}`,
          );
          slot.addEventListener("click", () => addCell(r, c));
          slot.addEventListener("keydown", (event) => {
            const step = ARROWS[event.key];
            if (
              step &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey &&
              focusSlot(r + step[0], c + step[1])
            )
              event.preventDefault();
          });
        } else {
          slot.setAttribute("aria-hidden", "true");
        }
        canvas.append(slot);
      }
    }
    function slotAt(x, y) {
      const elements = document.elementsFromPoint(x, y);
      if (!canvas.contains(elements[0])) return null;
      const hit = elements.find((element) => element.classList.contains("sheet-slot"));
      return hit ? { row: Number(hit.dataset.row), column: Number(hit.dataset.column) } : null;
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
      endDrag?.();
      const origin = cellPlacement(item);
      const start = { x: event.clientX, y: event.clientY };
      const grab = slotAt(start.x, start.y) || origin;
      const ghost = node("div", "sheet-drop-preview");
      ghost.setAttribute("aria-hidden", "true");
      let active = false;
      let candidate = null;
      const onMove = (move) => {
        if (move.pointerId !== event.pointerId) return;
        if (!active) {
          if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < 5) return;
          active = true;
          canvas.dataset.dragging = mode;
          canvas.append(ghost);
        }
        const slot = slotAt(move.clientX, move.clientY);
        if (!slot) {
          candidate = null;
          ghost.hidden = true;
          return;
        }
        ghost.hidden = false;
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
      const cancel = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("keydown", escape);
        canvas.removeAttribute("data-dragging");
        ghost.remove();
        endDrag = null;
      };
      const escape = (key) => {
        if (key.key === "Escape") cancel();
      };
      const finish = (up) => {
        if (up.pointerId !== event.pointerId) return;
        if (active && up.type === "pointerup") onMove(up);
        cancel();
        if (active && up.type === "pointerup" && ready()) {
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
      window.addEventListener("blur", cancel);
      window.addEventListener("keydown", escape);
      endDrag = cancel;
    }
    function placementMessage(item) {
      const place = cellPlacement(item);
      return [
        `${t("sheetCell")} ${number.format(page.cells.indexOf(item) + 1)}`,
        `${t("sheet_row")} ${number.format(place.row + 1)}`,
        `${t("sheet_column")} ${number.format(place.column + 1)}`,
        place.row_span > 1 && `${t("sheet_row_span")} ${number.format(place.row_span)}`,
        place.column_span > 1 && `${t("sheet_column_span")} ${number.format(place.column_span)}`,
      ]
        .filter(Boolean)
        .join(" · ");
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
          if (item === cell) return;
          select.cell = item.id;
          render(model, locale, true);
        },
        false,
        item.id,
      );
      tile.className = "sheet-cell-tile";
      tile.tabIndex = item === cell || !cell ? 0 : -1;
      tiles.set(item.id, tile);
      tile.style.gridArea = `${row + 1} / ${column + 1} / span ${row_span} / span ${column_span}`;
      tile.addEventListener("pointerdown", (event) => track(event, item, "move"));
      tile.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "F2") {
          event.preventDefault();
          if (item !== cell) focusCell(item.id);
          host.querySelector("textarea")?.focus();
          return;
        }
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
          if (!other) {
            const nextRow = row + (step[0] > 0 ? row_span : step[0]);
            const nextColumn = column + (step[1] > 0 ? column_span : step[1]);
            if (focusSlot(nextRow, nextColumn)) event.preventDefault();
            return;
          }
          event.preventDefault();
          focusCell(other.id);
        }
      });
      tile.setAttribute("aria-pressed", String(item === cell));
      tile.setAttribute("aria-label", placementMessage(item));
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
    const actions = node("div", "sheet-actions");
    const cellTools = node("div", "sheet-actions");
    const inspector = node("section", "sheet-inspector");
    inspector.setAttribute("aria-label", t("sheetCellEditor"));
    const panelTitle = node("h2", "", t("sheetCellEditor"));
    const cellInfo = node(
      "p",
      "sheet-context",
      cell ? placementMessage(cell) : t("sheetEmptyPage"),
    );
    inspector.append(panelTitle, cellInfo);
    if (writable) {
      actions.append(button("sheetAddCell", () => addCell(free.row, free.column), !free));
      actions.firstElementChild.classList.replace("secondary", "primary");
      if (!free) actions.append(node("span", "sheet-context", t("sheetNoSpace")));
    }
    const surface = node("div", "sheet-editor");
    const board = node("section", "sheet-board");
    const boardHeader = node("div", "sheet-board-heading");
    const captionGroup = node("div", "sheet-board-caption");
    captionGroup.append(
      node("h2", "", t("sheetGrid")),
      node(
        "p",
        "sheet-context",
        `${currentSize} · ${number.format(layout.rows.length)} × ${number.format(layout.columns.length)}`,
      ),
    );
    boardHeader.append(captionGroup, actions);
    board.append(boardHeader, viewport);
    const sidebar = node("div", "sheet-sidebar");
    sidebar.append(inspector, settings, appearance);
    const workspace = node("div", "sheet-workbench");
    workspace.append(board, sidebar);
    surface.append(toolbar, status, workspace);
    if (cell) {
      const markdown = node("textarea");
      markdown.maxLength = MAX_CELL_MARKDOWN;
      markdown.dir = "auto";
      markdown.value = cell.markdown || "";
      markdown.readOnly = !writable;
      markdown.dataset.sheetAction = "cell-markdown";
      controls.push(markdown);
      markdown.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          tiles.get(cell.id)?.focus();
        }
      });
      markdown.addEventListener("input", () => {
        cell.markdown = markdown.value;
        if (publish(false)) selectedCaption.textContent = caption(cell.markdown);
      });
      inspector.append(label("sheetCellMarkdown", markdown));
      if (writable) {
        const contentActions = node("div", "sheet-actions");
        contentActions.append(
          button("sheetInsertTable", () => {
            const start = markdown.selectionEnd;
            const before = markdown.value.slice(0, start);
            const after = markdown.value.slice(start);
            const prefix = before
              ? "\n".repeat(Math.max(0, 2 - (before.match(/\n*$/)?.[0].length || 0)))
              : "";
            const suffix = after
              ? "\n".repeat(Math.max(0, 2 - (after.match(/^\n*/)?.[0].length || 0)))
              : "\n";
            const heading = t("sheetTableHeader");
            const table = `| ${heading} | ${heading} |\n| --- | --- |\n|     |     |`;
            const next = before + prefix + table + suffix + after;
            if (next.length > MAX_CELL_MARKDOWN) {
              status.textContent = t("sheetCellLengthLimit");
              return;
            }
            const old = cell.markdown;
            cell.markdown = next;
            if (publish(false)) {
              selectedCaption.textContent = caption(next);
              markdown.value = next;
              markdown.focus();
              markdown.setSelectionRange(
                start + prefix.length + 2,
                start + prefix.length + 2 + heading.length,
              );
            } else {
              cell.markdown = old;
            }
          }),
        );
        inspector.append(contentActions);
      }
    }
    if (writable && cell) {
      const position = node("div", "sheet-form");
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
          announcement = placementMessage(cell);
          publish();
        }),
      );
      const { row, column, row_span, column_span } = cellPlacement(cell);
      const copySlot = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout, cell);
      cellTools.append(
        button(
          "sheetDuplicateCell",
          () => {
            const copy = duplicateSheetCell(cell, copySlot);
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
          if (!ready()) return;
          page.cells.splice(cellIndex, 1);
          if (publish())
            (
              host.querySelector(".sheet-cell-tile[aria-pressed=true]") ||
              host.querySelector('[data-sheet-action="sheetAddCell"]')
            )?.focus();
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
      cellTools
        .querySelector('[data-sheet-action="sheetDeleteCell"]')
        .classList.replace("secondary", "danger");
      const neighbors = page.cells.filter((item) => item !== cell && mergePlacement(cell, item));
      if (neighbors.length) {
        const neighbor = node("select");
        neighbor.append(
          ...neighbors.map((item) =>
            option(item.id, t("sheetCell") + " " + number.format(page.cells.indexOf(item) + 1)),
          ),
        );
        cellTools.append(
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
        cellTools.append(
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
      inspector.append(disclosure("sheetCellLayout", "sheet-disclosure", position, cellTools));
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
