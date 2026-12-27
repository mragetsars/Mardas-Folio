import { createSheetCellActions } from "./sheet-cell-actions.mjs";
import { fitsCell, fitsSource, sourceBudget } from "./source-limits.mjs";
import { bindCellCommands } from "./sheet-cell-commands.mjs";
import { createSheetControls } from "./sheet-controls.mjs";
import { createSheetDrag } from "./sheet-drag.mjs";
import { createDisclosureState } from "../../ui/disclosure-state.mjs";
import { authoringShortcutKey, historyShortcut } from "../../core/keyboard-shortcuts.mjs";
import { anchorPopover } from "../../ui/anchored-popover.mjs";

import { renderFieldError } from "../../ui/field-error.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import {
  MAX_SHEET_CELLS,
  MAX_SHEET_PAGES,
  canPlaceCell,
  cellPlacement,
  duplicateSheetPage,
  editableSheet,
  findCellPosition,
  mergePlacement,
  neighbourCell,
  newSheetCell,
  newSheetPage,
  resizedPlacement,
  serializeSheet,
  sheetLayout,
  shiftedPlacement,
} from "./sheet-source.mjs";
import { createSheetEditors } from "./sheet-cell-editors.mjs";
import { createSheetGridDraft } from "./sheet-grid-draft.mjs";
import { editableTailTable } from "./sheet-table-form.mjs";

const ARROWS = {
  ArrowLeft: [0, -1, "left"],
  ArrowRight: [0, 1, "right"],
  ArrowUp: [-1, 0, "up"],
  ArrowDown: [1, 0, "down"],
};
const ICONS = {
  undo: "undo",
  redo: "redo",
  sheetAddPage: "plus",
  sheetDuplicatePage: "duplicate",
  sheetEarlierPage: "chevron-up",
  sheetLaterPage: "chevron-down",
  sheetDeletePage: "trash",
  sheetPageSetup: "layout",
  sheetCanvasView: "table",
  sheetFocusGrid: "table",
  sheetExpandWriter: "focus",
  sheetInlineWriter: "layout",
  sheetCellActions: "cell-settings",
  sheetApplyGrid: "check",
  sheetTrackSizes: "margins",
  sheetAddCell: "plus",
  sheetDuplicateCell: "duplicate",
  sheetEarlierCell: "chevron-up",
  sheetLaterCell: "chevron-down",
  sheetDeleteCell: "trash",
  sheetSplitCell: "layout",
  sheetMergeCell: "table",
  sheetCellLayout: "settings",
  sheetMoveCell: "file",
  sheetPlaceCell: "check",
  sheetChoosePosition: "grip",
  sheetReturnToCell: "focus",
  sheetInsertTable: "table",
  sheetEditTable: "pencil",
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

// Comfortable minimum track sizes on the authoring canvas, in rem, for a track of average weight.
const ROW_COMFORT = 11;
const COLUMN_COMFORT = 12;

// The column weights share the available width. Row weights set a comfortable
// starting height, then content can grow each row independently.
function comfortableTracks(weights, comfort, grow = false) {
  const average = weights.reduce((sum, weight) => sum + weight, 0) / weights.length || 1;
  const minimums = weights.map((weight) =>
    Math.max(comfort * 0.6, Math.min(comfort * 2, (comfort * weight) / average)),
  );
  return weights
    .map(
      (weight, index) =>
        `minmax(${minimums[index].toFixed(2)}rem, ${grow ? "auto" : weight + "fr"})`,
    )
    .join(" ");
}

/**
 * The Sheet editor: an authoring canvas, not the printed page.
 *
 * It keeps the Sheet's logical structure (pages, the grid, its proportions, every cell's place
 * and span) and shows it in the application's own theme and type, with each track wide enough
 * to read and write in. Paper size, margins, print type, fitting and pagination belong to the
 * Publishing Studio: nothing here measures, rasterises or prints, and nothing here rewrites the
 * grid to make content fit.
 */
export function createSheetView(
  host,
  {
    t,
    current,
    editable,
    apply,
    undo,
    sourceMode,
    confirm,
    cellEditor,
    onWriterChange,
    importImage,
    copyText,
    // The workspace's own toolbar row: the Sheet's tools sit where Markdown's formatting does.
    toolbar: toolbarHost = null,
    status,
  },
) {
  const selections = new WeakMap();
  const clipboard = { cell: null, announcement: "" };
  let cellAdapter = null;
  let live = null; // the tiles of the view on screen, for in-place updates
  let previous;
  let endDrag;
  // Keep feedback in the workspace footer so a drag never changes the grid height.

  function commitPendingDrafts() {
    return cellAdapter?.commitPendingDrafts?.() !== false;
  }

  /** The view's own nodes: its canvas, and the tools it puts in the shared toolbar row. */
  function owns(element) {
    return Boolean(element && (host.contains(element) || toolbarHost?.contains(element)));
  }

  function find(selector) {
    return host.querySelector(selector) || toolbarHost?.querySelector(selector) || null;
  }

  function render(model, locale, force = false) {
    let source = model.content;
    const writable = editable();
    if (
      !force &&
      previous?.model === model &&
      previous.source === source &&
      previous.writable === writable &&
      previous.path === model.path &&
      previous.locale === locale
    )
      return;
    endDrag?.();
    const viewportScroll = find(".sheet-grid-viewport");
    const savedView = previous && selections.get(previous.model);
    if (viewportScroll && previous?.page && savedView) {
      savedView.scrolls ||= new Map();
      // A hidden canvas is still mounted but has no measurable viewport.
      if (viewportScroll.clientWidth)
        savedView.scrolls.set(previous.page, [viewportScroll.scrollLeft, viewportScroll.scrollTop]);
    }
    const restoreEditor =
      live?.model === model &&
      owns(document.activeElement) &&
      Boolean(document.activeElement.closest?.(".sheet-cell-writer"));
    const restoreTile =
      owns(document.activeElement) && document.activeElement.matches(".sheet-cell-tile");
    live?.dispose();
    const action = owns(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale, path: model.path };
    cellAdapter = null;
    live = null;
    host.replaceChildren();
    toolbarHost?.replaceChildren();
    const controls = [];

    const number = new Intl.NumberFormat(locale);
    const select = selections.get(model) || {};
    selections.set(model, select);
    select.disclosures ||= new Map();
    const disclosures = createDisclosureState(select.disclosures);
    const { button, label, compactIcon, input, titleField, option, pageLabel, disclosure } =
      createSheetControls({ ICONS, node, t, controls, writable, publish, number, disclosures });
    const sheet = editableSheet(source);
    if (!sheet) {
      status.textContent = "";
      host.append(node("p", "", t("sheetInvalidSource")), button("viewSource", sourceMode));
      return;
    }
    const page = sheet.pages.find(({ id }) => id === select.page) || sheet.pages[0];
    previous.page = page.id;
    select.page = page.id;
    const pageIndex = sheet.pages.indexOf(page);
    const layout = sheetLayout(sheet, page);
    let cell = page.cells.find(({ id }) => id === select.cell) || page.cells[0];
    select.cell = cell?.id;
    if (!cell || select.writing !== cell.id) select.writerPlacement = "";
    let cellIndex = page.cells.indexOf(cell);
    const total = sheet.pages.reduce((count, item) => count + item.cells.length, 0);
    const ready = () => current() === model && editable() && model.content === source;
    status.textContent = clipboard.announcement || (cell ? placementMessage(cell) : "");
    clipboard.announcement = "";
    function publish(redraw = true, isolate = redraw) {
      return publishSheet(sheet, redraw, isolate);
    }
    function publishSheet(next, redraw = true, isolate = redraw) {
      if (!ready()) return false;
      const serialized = (source.startsWith("\uFEFF") ? "\uFEFF" : "") + serializeSheet(next);
      if (!fitsSource(serialized, sourceBudget("sheet", model))) {
        if (redraw) {
          clipboard.announcement = t("sheetSourceTooLarge");
          render(model, locale, true);
        } else status.textContent = t("sheetSourceTooLarge");
        return false;
      }
      if (serialized !== source) {
        if (!apply(serialized, isolate)) return false;
        source = previous.source = model.content;
      }
      if (redraw) render(model, locale, true);
      return true;
    }
    function historyStep(command) {
      if (commitPendingDrafts() && undo(command)) render(model, locale);
    }

    const navigator = node("select");
    navigator.append(...sheet.pages.map((item, index) => option(item.id, pageLabel(item, index))));
    navigator.value = page.id;
    navigator.dataset.sheetAction = "page-picker";
    controls.push(navigator);
    navigator.addEventListener("change", () => {
      if (!commitPendingDrafts()) {
        navigator.value = page.id;
        return;
      }
      select.page = navigator.value;
      select.cell = null;
      select.placing = false;
      select.writing = null;
      render(model, locale, true);
    });
    const toolbar = node("div", "sheet-toolbar");
    const pageActions = node("div", "sheet-actions sheet-page-operations");
    toolbar.append(label("sheetPage", navigator));
    const pager = node("div", "sheet-actions sheet-pager");
    for (const [step, key] of [
      [-1, "sheetPreviousPage"],
      [1, "sheetNextPage"],
    ]) {
      const jump = button(
        key,
        () => {
          navigator.value = sheet.pages[pageIndex + step].id;
          navigator.dispatchEvent(new Event("change"));
          find('[data-sheet-action="page-picker"]')?.focus();
        },
        !sheet.pages[pageIndex + step],
      );
      const previousIcon = locale === "fa" ? "chevron-right" : "chevron-left";
      const nextIcon = locale === "fa" ? "chevron-left" : "chevron-right";
      jump.prepend(spriteIcon(step < 0 ? previousIcon : nextIcon));
      jump.classList.add("sheet-page-step");
      pager.append(compactIcon(jump));
    }
    toolbar.append(pager);
    // One row of tools: the page, then the selected cell, then history.
    const cellGroup = node("div", "sheet-actions sheet-cell-group");
    function addPage() {
      if (!commitPendingDrafts()) return;
      const next = newSheetPage([]);
      sheet.pages.push(next);
      select.page = next.id;
      select.cell = null;
      select.placing = false;
      select.writing = null;
      if (publish())
        (find("button.sheet-slot") || find('[data-sheet-action="page-picker"]'))?.focus();
    }
    if (writable) {
      toolbar.append(button("sheetAddPage", addPage, sheet.pages.length >= MAX_SHEET_PAGES));
      pageActions.append(
        button(
          "sheetDuplicatePage",
          () => {
            const next = duplicateSheetPage(page);
            sheet.pages.splice(pageIndex + 1, 0, next);
            select.page = next.id;
            select.cell = next.cells[cellIndex]?.id;
            select.placing = false;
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
            if (publish()) find('[data-sheet-action="page-picker"]')?.focus();
          },
          sheet.pages.length === 1,
        ),
      );
      pageActions.lastElementChild.classList.replace("secondary", "danger");
    }
    const pageSetup = button("sheetPageSetup", () => {
      if (settings.open) settings.close();
      else if (commitPendingDrafts()) anchorPopover(settings, pageSetup);
    });
    pageSetup.setAttribute("aria-haspopup", "dialog");
    toolbar.append(pageSetup, cellGroup);
    const addPageButton = toolbar.querySelector('[data-sheet-action="sheetAddPage"]');
    if (addPageButton) addPageButton.dataset.tool = "add-page";
    pageSetup.dataset.tool = "grid-settings";
    const general = node("div", "sheet-form");
    const heading = node("header", "sheet-heading");
    heading.append(
      titleField("sheetTitle", sheet),
      titleField("sheetPageTitle", page, () => {
        navigator.options[pageIndex].textContent = pageLabel(page, pageIndex);
      }),
    );
    const plan = node("div", "sheet-grid-plan");
    plan.setAttribute("aria-hidden", "true");
    const gridHint = node("p", "sheet-context sheet-grid-hint", t("sheetGridSetupHelp"));
    const gridError = node("p", "sheet-context sheet-form-error");
    gridError.id = "sheet-layout-error";
    gridError.setAttribute("aria-live", "polite");
    function axis(countKey, sizeKey, weights) {
      const count = input(countKey, weights.length, "number");
      count.readOnly = !writable;
      const field = input(sizeKey, weights.join(" "));
      field.dir = "ltr";
      field.readOnly = !writable;
      return { count, field, weights };
    }
    const row = axis("sheetRowCount", "sheetRows", layout.rows);
    const column = axis("sheetColumnCount", "sheetColumns", layout.columns);
    const readGridDraft = createSheetGridDraft(row, column, page.cells, updatePlan);
    let submitted = false;
    let invalidControl = null;
    const sizes = node("div", "sheet-form");
    sizes.append(label("sheetRows", row.field), label("sheetColumns", column.field));
    const advanced = disclosure(
      "sheetTrackSizes",
      "sheet-disclosure sheet-track-sizes",
      node("p", "sheet-context", t("sheetTrackSizesHelp")),
      sizes,
    );
    function updatePlan() {
      const draft = readGridDraft();
      const { layout, problem } = draft;
      const control = submitted ? (problem?.control ?? null) : null;
      const showProblem = problem && (submitted || !problem.control);
      const message = showProblem ? t(problem.message) : "";
      if (invalidControl && invalidControl !== control)
        invalidControl.removeAttribute("aria-invalid");
      invalidControl = control;
      if (control) {
        if (gridError.textContent !== message || control.getAttribute("aria-invalid") !== "true")
          renderFieldError(control, gridError, message);
      } else if (gridError.textContent !== message) {
        gridError.textContent = message;
      }
      plan.replaceChildren();
      plan.dataset.valid = String(!problem);
      plan.style.gridTemplateRows = layout?.rows.map((v) => `minmax(0, ${v}fr)`).join(" ") || "";
      plan.style.gridTemplateColumns =
        layout?.columns.map((v) => `minmax(0, ${v}fr)`).join(" ") || "";
      if (layout) {
        for (let r = 0; r < layout.rows.length; r++) {
          for (let c = 0; c < layout.columns.length; c++) {
            plan.append(node("span", atSlot(r, c) ? "sheet-grid-plan-used" : ""));
          }
        }
      }
      return draft;
    }
    for (const field of [row.count, column.count, row.field, column.field]) {
      field.setAttribute("aria-describedby", gridError.id);
    }
    general.append(label("sheetRowCount", row.count), label("sheetColumnCount", column.count));
    const setupGrid = node("div", "sheet-grid-setup");
    const layoutHelp = node("div", "sheet-grid-setup-aside");
    layoutHelp.append(plan, gridHint);
    setupGrid.append(general, layoutHelp);
    const gridActions = node("div", "sheet-actions");
    if (writable) {
      gridActions.append(
        button("sheetApplyGrid", () => {
          submitted = true;
          const { layout, problem } = updatePlan();
          if (problem) {
            if (problem.control === row.field || problem.control === column.field)
              advanced.open = true;
            problem.control?.focus();
            return;
          }
          // Only the logical grid changes here; page size and margins stay with the Studio.
          page.layout = { ...page.layout, ...layout };
          clipboard.announcement = t("sheetGridApplied");
          publish();
          find('[data-sheet-action="sheetPageSetup"]')?.focus();
        }),
      );
      gridActions.firstElementChild.classList.replace("secondary", "primary");
    }
    const settings = node("dialog", "sheet-page-setup");
    const settingsHeading = node("h2", "", t("sheetPageSetup"));
    settingsHeading.id = "sheet-page-setup-heading";
    settings.setAttribute("aria-labelledby", settingsHeading.id);
    const settingsHeader = node("header");
    settingsHeader.append(
      settingsHeading,
      button("close", () => settings.close()),
    );
    const settingsBody = node("div", "sheet-settings-body");
    settingsBody.append(heading, setupGrid, gridError, advanced, gridActions, pageActions);
    settings.append(settingsHeader, settingsBody);

    const canvas = node("div", "sheet-grid-editor");
    const viewport = node("div", "sheet-grid-viewport");
    // The authoring surface: the logical grid in the application's theme, its tracks kept in
    // proportion and never narrower than a comfortable minimum. Not paper, not to scale.
    const sheetCanvas = node("div", "sheet-canvas");
    sheetCanvas.append(canvas);
    viewport.append(sheetCanvas);
    canvas.style.gridTemplateRows = comfortableTracks(layout.rows, ROW_COMFORT, true);
    canvas.style.gridTemplateColumns = comfortableTracks(layout.columns, COLUMN_COMFORT);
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
    updatePlan();
    const free = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout);
    const placing = writable && cell && select.placing;
    const {
      moveTarget,
      choosePosition,
      placeAt,
      stopChoosingPosition,
      addCell,
      copyCell,
      pasteCell,
      duplicateCell,
      removeCell,
    } = createSheetCellActions({
      page,
      layout,
      commitPendingDrafts,
      status,
      t,
      select,
      render,
      model,
      locale,
      find,
      placing,
      ready,
      publish,
      focusEditor,
      clipboard,
      copyText,
      focusSelectedTile,
      total,
      placementMessage,
      confirm,
      getCell: () => cell,
      getCellIndex: () => cellIndex,
    });

    function focusEditor() {
      if (live?.model === model) live.openWriter?.();
    }
    function focusSelectedTile() {
      find('.sheet-cell-tile[aria-current="true"]')?.focus();
    }
    /** Copy keeps the whole cell (content, size, appearance) for pasting into another slot. */

    const slots = [];
    function focusSlot(row, column) {
      if (placing) {
        const target = slots[row]?.[column];
        if (!target?.matches("button")) return false;
        target.focus();
        return true;
      }
      const id = atSlot(row, column);
      if (id && id !== cell?.id) {
        focusCell(id);
        return true;
      }
      const next = id ? tiles.get(id) : slots[row]?.[column];
      if (!next?.matches("button, .sheet-cell-tile")) return false;
      next.focus();
      return true;
    }
    function selectCell(item) {
      if (item === cell) return true;
      if (placing || !commitPendingDrafts()) return false;
      writer?.detach();
      select.writing = null;
      select.writerPlacement = "";
      const previous = tiles.get(cell.id);
      previous.setAttribute("aria-current", "false");
      previous.tabIndex = -1;
      cell = item;
      cellIndex = page.cells.indexOf(item);
      select.cell = item.id;
      const tile = tiles.get(item.id);
      tile.setAttribute("aria-current", "true");
      tile.tabIndex = 0;
      status.textContent = placementMessage(item);
      configureCell();
      return true;
    }
    function focusCell(id) {
      const item = page.cells.find((item) => item.id === id);
      if (!item || !selectCell(item)) return false;
      tiles.get(id).focus();
      return true;
    }
    let firstMoveTarget = true;
    for (let r = 0; r < layout.rows.length; r++) {
      slots[r] = [];
      for (let c = 0; c < layout.columns.length; c++) {
        const available = placing ? moveTarget(r, c) : writable && free && !atSlot(r, c);
        const slot = node(available ? "button" : "div", "sheet-slot");
        slots[r][c] = slot;
        slot.dataset.row = String(r);
        slot.dataset.column = String(c);
        slot.style.gridArea = `${r + 1} / ${c + 1}`;
        if (available) {
          slot.type = "button";
          if (placing) {
            slot.dataset.moveTarget = "";
            slot.tabIndex = firstMoveTarget ? 0 : -1;
            firstMoveTarget = false;
          } else {
            slot.tabIndex = r === free.row && c === free.column ? 0 : -1;
          }
          slot.setAttribute(
            "aria-label",
            `${t(placing ? "sheetMoveHere" : "sheetAddCell")} · ${t("sheet_row")} ${number.format(r + 1)} · ${t("sheet_column")} ${number.format(c + 1)}`,
          );
          slot.addEventListener("click", () => (placing ? placeAt(r, c) : addCell(r, c)));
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

    const gesture = createSheetDrag({
      canvas,
      layout,
      tiles,
      page,
      viewport,
      host,
      node,
      canStart: () => writable && !placing && commitPendingDrafts(),
      ready,
      accept(item, candidate) {
        Object.assign(item, candidate);
        select.cell = item.id;
        select.writing = null;
        if (publish()) focusSelectedTile();
      },
      reject() {
        status.textContent = t("sheetCellDoesNotFit");
      },
    });
    endDrag = gesture.cancel;
    const { track } = gesture;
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
    // Keep each visible cell mounted. Moving the caret only rebinds the shared
    // toolbar and placement commands, leaving the text, DOM and scroll intact.
    function updateCell(item, value, isolate = false) {
      const old = item.markdown;
      if (!fitsCell(value)) {
        status.textContent = t("sheetCellTooLong");
        return false;
      }
      item.markdown = value;
      if (!publish(false, isolate)) {
        item.markdown = old;
        return false;
      }
      if (item === cell) writer?.refresh(value);
      return true;
    }
    select.carets ||= new Map();
    const surfaces = createSheetEditors({
      viewport,
      cellEditor,
      writable,
      placing,
      t,
      locale,
      carets: select.carets,
      update: updateCell,
      activate(item) {
        if (!selectCell(item)) return false;
        writer?.open(false);
        return true;
      },
    });
    for (const item of page.cells) {
      const { row, column, row_span, column_span } = cellPlacement(item);
      const tile = node("div", "sheet-cell-tile");
      tile.setAttribute("role", "group");
      tile.dataset.sheetAction = item.id;
      tile.dir = locale === "fa" ? "rtl" : "ltr";
      tile.tabIndex = !placing && item === cell ? 0 : -1;
      tiles.set(item.id, tile);
      tile.style.gridArea = `${row + 1} / ${column + 1} / span ${row_span} / span ${column_span}`;
      if (writable && !placing) {
        const grip = node("button", "document-block-grip sheet-cell-grip");
        grip.type = "button";
        grip.title = t("sheetChoosePosition");
        grip.setAttribute("aria-label", grip.title);
        grip.append(spriteIcon("grip"));
        grip.addEventListener("pointerdown", (event) => track(event, item));
        grip.addEventListener("click", (event) => {
          if ((!event.detail || !gesture.dragged) && focusCell(item.id)) choosePosition();
        });
        tile.append(grip);
        for (const edge of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
          const hit = node("span", "sheet-cell-edge");
          hit.dataset.edge = edge;
          hit.setAttribute("aria-hidden", "true");
          hit.style.setProperty("--resize-cursor", edge + "-resize");
          hit.addEventListener("pointerdown", (event) => track(event, item, edge));
          hit.addEventListener("click", () => {
            if (!gesture.dragged) focusCell(item.id);
          });
          tile.append(hit);
        }
      }
      tile.addEventListener("focus", () => {
        if (!placing && selectCell(item)) writer?.suspend();
      });
      tile.addEventListener("click", (event) => {
        if (placing || event.target !== tile) return;
        if (focusCell(item.id) && event.detail > 1) focusEditor();
      });
      tile.addEventListener("contextmenu", (event) => {
        if (event.target !== tile && !event.target.closest(".sheet-cell-edge, .sheet-cell-grip"))
          return;
        if (placing || !commitPendingDrafts()) return;
        event.preventDefault();
        if (item !== cell) focusCell(item.id);
        const context = find(".sheet-cell-actions");
        if (context) {
          context.open = true;
          context.querySelector("summary")?.focus();
        }
      });
      tile.addEventListener("keydown", (event) => {
        if (event.target !== tile || placing) return;
        const command = historyShortcut(event);
        if (command && writable) {
          event.preventDefault();
          historyStep(command);
          return;
        }
        if (event.key === "Enter" || event.key === "F2") {
          event.preventDefault();
          if (item !== cell && !focusCell(item.id)) return;
          focusEditor();
          return;
        }
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && writable) {
          const key = authoringShortcutKey(event);
          if (key === "c" || key === "x") {
            event.preventDefault();
            copyCell(item, key === "x");
            return;
          }
          if (key === "v") {
            event.preventDefault();
            pasteCell();
            return;
          }
          if (key === "d") {
            event.preventDefault();
            duplicateCell(item);
            return;
          }
        }
        if ((event.key === "Delete" || event.key === "Backspace") && writable && !placing) {
          event.preventDefault();
          void removeCell(item);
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
      tile.setAttribute("aria-current", String(item === cell));
      tile.setAttribute("aria-label", placementMessage(item));
      canvas.append(tile);
      surfaces.register(item, tile, placementMessage(item));
    }
    const actions = node("div", "sheet-actions");
    const cellInfo = node(
      "p",
      "sheet-context",
      cell ? placementMessage(cell) : t("sheetEmptyPage"),
    );
    if (writable && !placing) {
      const add = button("sheetAddCell", () => {
        if (free) addCell(free.row, free.column);
        else if (commitPendingDrafts()) anchorPopover(settings, add);
      });
      if (!free) {
        const capped = total >= MAX_SHEET_CELLS;
        const reason = t(capped ? "sheetCellLimit" : "sheetNoSpace");
        add.title = reason;
        add.setAttribute("aria-haspopup", "dialog");
        add.setAttribute("aria-description", reason);
        add.dataset.full = "true";
        const notice = node("div", "sheet-space-notice");
        notice.append(node("p", "", reason));
        if (!capped && sheet.pages.length < MAX_SHEET_PAGES)
          notice.append(button("sheetAddPage", addPage, false, "add-page-for-cell"));
        settingsBody.prepend(notice);
      }
      actions.append(add);
    }
    const surface = node("div", "sheet-editor");
    const closeOnEscape = (event) => {
      if (placing && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        stopChoosingPosition();
      } else if (event.key === "Escape" && arrangement.open) {
        event.preventDefault();
        event.stopPropagation();
        arrangement.open = false;
        arrangement.querySelector("summary")?.focus({ preventScroll: true });
      }
    };
    // The cell menu lives in the toolbar row and its tiles on the canvas: both close it.
    surface.addEventListener("keydown", closeOnEscape);
    toolbar.addEventListener("keydown", closeOnEscape);
    const board = node("section", "sheet-board");
    board.setAttribute("aria-label", t("sheetCanvasView"));
    board.dataset.placing = String(Boolean(placing));
    canvas.setAttribute(
      "aria-label",
      `${t("sheetGrid")} · ${number.format(layout.rows.length)} × ${number.format(layout.columns.length)}`,
    );
    const arrangeBody = node("div", "sheet-arrange-body");
    const arrangement = disclosure("sheetCellActions", "sheet-cell-actions", arrangeBody);
    arrangeBody.append(cellInfo);
    // The menu drops from its button; near the window's edge it slides back inside it.
    arrangement.addEventListener("toggle", () => {
      arrangeBody.style.translate = "";
      if (!arrangement.open || !arrangement.isConnected) return;
      const box = arrangeBody.getBoundingClientRect();
      const limit = document.documentElement.clientWidth - 8;
      const shift = Math.max(8 - box.left, Math.min(0, limit - box.right));
      if (shift) arrangeBody.style.translate = `${Math.round(shift)}px 0`;
    });
    arrangement.addEventListener(
      "click",
      (event) => {
        if (!commitPendingDrafts()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      true,
    );
    const closeOutside = (event) => {
      if (arrangement.open && !arrangement.contains(event.target)) arrangement.open = false;
    };
    surface.addEventListener("pointerdown", closeOutside, true);
    toolbar.addEventListener("pointerdown", closeOutside, true);
    if (cell && writable && !placing) actions.prepend(arrangement);
    const addCellButton = actions.querySelector('[data-sheet-action="sheetAddCell"]');
    if (addCellButton) addCellButton.dataset.tool = "add-cell";
    cellGroup.append(...actions.childNodes);
    // A narrow toolbar row shows icons only; the name stays as tooltip and accessible name.
    for (const control of toolbar.querySelectorAll("button, summary"))
      if (!control.title) control.title = control.textContent.trim();
    if (placing) {
      const instruction = node("div", "sheet-placement-help");
      instruction.append(
        node("p", "", t("sheetChoosePositionHelp")),
        button("cancel", stopChoosingPosition),
      );
      board.append(viewport, instruction);
    } else {
      const boardHelp = node("p", "sr-only", t(writable ? "sheetBoardHelp" : "sheetReadOnlyHelp"));
      boardHelp.id = "sheet-board-help";
      canvas.setAttribute("aria-describedby", boardHelp.id);
      board.append(boardHelp, viewport);
    }
    const workspace = node("div", "sheet-workbench");
    workspace.append(board);
    let writer = null;
    surface.append(workspace, settings);
    toolbarHost?.append(toolbar);
    const baseControlCount = controls.length;
    function configureCell() {
      if (!cell || !writable || placing) return;
      controls.length = baseControlCount;
      const tile = tiles.get(cell.id);
      const record = surfaces.get(tile);
      const { inspector, field, markdown } = record;
      cellAdapter = record.adapter;
      const inspectorHeading = node("div", "sheet-writing-tools");
      const cellTools = node("div", "sheet-actions");
      const cellQuick = node("div", "sheet-actions sheet-cell-quick");
      cellInfo.textContent = placementMessage(cell);
      arrangeBody.replaceChildren(cellInfo);
      // Escape returns to the cell's tile, unless it has something else to close first:
      // a completion list, or a selection to collapse.
      const handleWriterKey = (event) => {
        const command = historyShortcut(event);
        const fieldIsInWidget =
          event.target !== markdown &&
          event.target.closest("input,textarea,select,.cm-md-table-editing");
        if (!fieldIsInWidget && command) {
          event.preventDefault();
          event.stopPropagation();
          historyStep(command);
          return;
        }
        if (
          event.key !== "Escape" ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          fieldIsInWidget ||
          inspector.querySelector(".sheet-table-builder")
        )
          return;
        const busy =
          document.querySelector(".cm-tooltip-autocomplete") ||
          (cellAdapter && cellAdapter.selectionStart !== cellAdapter.selectionEnd);
        if (busy) return;
        event.preventDefault();
        event.stopPropagation();
        writer.close();
      };
      field.addEventListener("keydown", handleWriterKey, true);
      const grid = compactIcon(button("sheetFocusGrid", () => writer.close()));
      const expand = compactIcon(
        button("sheetExpandWriter", () => {
          select.writerPlacement = "expanded";
          writer.layout();
          writer.focus();
        }),
      );
      const inline = compactIcon(
        button("sheetInlineWriter", () => {
          select.writerPlacement = "";
          writer.layout();
          writer.focus();
        }),
      );
      inspectorHeading.append(expand, inline, grid);
      function repositionWriter() {
        const expanded = select.writerPlacement === "expanded";
        const parent = expanded ? workspace : tile;
        if (inspector.parentElement !== parent) {
          const focused = document.activeElement;
          const preserveFocus = inspector.contains(focused);
          parent.append(inspector);
          if (preserveFocus) focused.focus({ preventScroll: true });
        }
        inspector.dataset.placement = expanded ? "expanded" : "inline";
        expand.hidden = expanded;
        inline.hidden = !expanded;
      }
      function focusWriter() {
        if (cellAdapter) cellAdapter.focus({ preventScroll: true });
        else markdown.focus({ preventScroll: true });
      }
      // Only keyboard focus and the commands change between grid and text.
      // Esc never swaps out the document or asks the publishing engine to draw it.
      function suspendWriter() {
        if (!inspectorHeading.isConnected) return;
        dismissTable();
        select.writerPlacement = "";
        select.writing = null;
        repositionWriter();
        inspectorHeading.remove();
        toolbar.removeAttribute("data-writing");
        tile.removeAttribute("data-writing");
        status.textContent = placementMessage(cell);
        onWriterChange();
      }
      writer = {
        editor: cellAdapter || markdown,
        open(focus = true) {
          if (!inspectorHeading.isConnected) {
            toolbar.dataset.writing = "true";
            toolbar.prepend(inspectorHeading);
            arrangement.open = false;
            select.writing = cell.id;
            repositionWriter();
            tile.dataset.writing = "true";
            status.textContent = "";
            onWriterChange();
          }
          if (focus) {
            tile.scrollIntoView({ block: "nearest", inline: "nearest" });
            focusWriter();
          }
        },
        close() {
          if (!commitPendingDrafts()) return;
          suspendWriter();
          tile.focus({ preventScroll: true });
        },
        suspend: suspendWriter,
        detach() {
          suspendWriter();
          field.removeEventListener("keydown", handleWriterKey, true);
        },
        refresh(value) {
          editTable.hidden = !editableTailTable(value);
        },
        layout: repositionWriter,
        focus: focusWriter,
      };
      const activeCell = cell;
      const { editTable, dismissTable } = bindCellCommands({
        writer,
        record,
        select,
        model,
        number,
        t,
        status,
        button,
        focusEditor,
        commitPendingDrafts,
        importImage,
        ready: () => inspectorHeading.isConnected && cell === activeCell && ready(),
        commit: (next) => cell === activeCell && updateCell(activeCell, next, true),
      });
      inspectorHeading.insertBefore(compactIcon(editTable), expand);
      for (const control of inspectorHeading.querySelectorAll("button, summary"))
        if (!control.title) control.title = control.textContent.trim();
      inspectorHeading.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
        event.stopPropagation();
        event.preventDefault();
        writer.focus();
      });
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
          publish();
        }),
      );
      const { row, column, row_span, column_span } = cellPlacement(cell);
      const copySlot = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout, cell);
      cellQuick.append(
        button("sheetChoosePosition", choosePosition),
        button("sheetDuplicateCell", () => duplicateCell(cell), !copySlot),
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
      cellTools.append(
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
        button("sheetDeleteCell", () => void removeCell(cell)),
      );
      cellTools
        .querySelector('[data-sheet-action="sheetDeleteCell"]')
        .classList.replace("secondary", "danger");
      const neighbors = page.cells.filter((item) => item !== cell && mergePlacement(cell, item));
      if (neighbors.length) {
        const neighbor = node("select");
        neighbor.dataset.sheetAction = "sheetMergeTarget";
        controls.push(neighbor);
        neighbor.append(...neighbors.map((item) => option(item.id, placementMessage(item))));
        const mergeTools = node("div", "sheet-actions sheet-related-actions");
        mergeTools.append(
          label("sheetMergeTarget", neighbor),
          button("sheetMergeCell", () => {
            const target = page.cells.find((item) => item.id === neighbor.value);
            const pair = page.cells.filter((item) => item === target || item === cell);
            const markdown = pair
              .map((item) => item.markdown)
              .filter(Boolean)
              .join("\n\n");
            if (!fitsCell(markdown)) {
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
        cellQuick.append(mergeTools);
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
        target.dataset.sheetAction = "sheetMoveTarget";
        controls.push(target);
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
      const returnToCell = button("sheetReturnToCell", () => {
        arrangement.open = false;
        writer.close();
      });
      const shortcuts = node("p", "sheet-context", t("sheetPlacementHelp"));
      cellQuick.append(
        button("copy", () => copyCell(cell)),
        button("sheetPasteCell", pasteCell, !clipboard.cell),
      );
      arrangeBody.append(
        cellQuick,
        disclosure(
          "sheetCellLayout",
          "sheet-disclosure",
          position,
          cellTools,
          shortcuts,
          returnToCell,
        ),
      );
    }
    host.append(surface);
    const viewportPosition = select.scrolls?.get(page.id);
    if (viewportPosition) [viewport.scrollLeft, viewport.scrollTop] = viewportPosition;
    surfaces.start();
    configureCell();
    live = {
      model,
      sheet,
      historyStep,
      activeWriter: () => (toolbar.hasAttribute("data-writing") ? writer : null),
      dispose() {
        disclosures.save();
        surfaces.destroy();
        cellAdapter = null;
      },
      revealMatch(target, from, to) {
        if (!commitPendingDrafts()) return;
        if (page.id !== target.page || cell?.id !== target.cell || placing) {
          select.page = target.page;
          select.cell = target.cell;
          select.placing = false;
          select.writing = null;
          select.writerPlacement = "";
          render(model, locale, true);
          return live?.revealMatch(target, from, to);
        }
        const tile = tiles.get(cell.id);
        const { inspector } = surfaces.get(tile);
        tile.scrollIntoView({ block: "center", inline: "nearest" });
        writer?.open(false);
        if (cellAdapter) {
          cellAdapter.selectSearchMatch(from, to);
          cellAdapter.setSearchMatches([{ start: from, end: to }], 0);
        } else inspector.querySelector("textarea")?.setSelectionRange(from, to);
        return {
          element: writer ? inspector : tile,
          clear: () => cellAdapter?.setSearchMatches(),
          focus: () => live?.focus(),
        };
      },
      openWriter: () => writer?.open(),
      theme: surfaces.theme,
      refreshAssets: surfaces.refreshAssets,
      focus() {
        if (select.writing === cell?.id && writer) writer.open();
        else (tiles.get(cell?.id) || navigator).focus({ preventScroll: true });
      },
    };
    if (writer && select.writing === cell?.id) writer.open(restoreEditor);
    onWriterChange();
    if (restoreTile && !placing) focusSelectedTile();
    else if (action)
      controls
        .find((control) => control.dataset.sheetAction === action && !control.disabled)
        ?.focus({ preventScroll: true });
  }
  return {
    render,
    commitPendingDrafts,
    changeHistory: (command) => live?.historyStep(command),
    activeWriter: () => live?.activeWriter(),
    findFields() {
      return (
        live?.sheet.pages.flatMap((page) =>
          page.cells.map((cell) => ({ page: page.id, cell: cell.id, text: cell.markdown || "" })),
        ) || []
      );
    },
    revealMatch: (field, from, to) => live?.revealMatch(field, from, to),
    focus() {
      live?.focus();
    },
    deactivate() {
      endDrag?.();
      status.textContent = clipboard.announcement = "";
      live?.dispose();
      live = null;
      previous = null;
      return true;
    },
    refreshAssets() {
      live?.refreshAssets();
    },
    setTheme(mode) {
      live?.theme(mode);
    },
  };
}
