import { authoringShortcutKey } from "../../core/keyboard-shortcuts.mjs";
import { anchorPopover } from "../../ui/anchored-popover.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import {
  MAX_CELL_MARKDOWN,
  MAX_SHEET_CELLS,
  MAX_SHEET_PAGES,
  MAX_SHEET_TRACKS,
  canPlaceCell,
  cellPlacement,
  duplicateSheetCell,
  duplicateSheetPage,
  editableSheet,
  findCellPosition,
  gridTracks,
  mergePlacement,
  neighbourCell,
  newSheetCell,
  newSheetPage,
  resizedPlacement,
  serializeSheet,
  sheetCellCaption,
  sheetLayout,
  shiftedPlacement,
} from "./sheet-source.mjs";
import { createSheetTableForm, editableTailTable } from "./sheet-table-form.mjs";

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
  sheetWritingView: "pencil",
  sheetDoneEditing: "check",
  sheetExpandWriter: "focus",
  sheetInlineWriter: "layout",
  sheetCellActions: "settings",
  sheetInsertBlock: "plus",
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
  sheetFormatBold: "format-bold",
  sheetFormatHeading: "format-heading",
  sheetFormatItalic: "format-italic",
  sheetFormatList: "outline",
  sheetFormatNumbered: "list-ordered",
  sheetFormatMath: "maths",
  sheetInsertLink: "link",
  insertImage: "image",
  codeBlock: "source",
  insertCallout: "alert",
  taskList: "list-task",
  sheetInsertFormulaBlock: "maths",
  sheetInsertDiagram: "layout",
};

function localNumber(text) {
  return text
    .replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - (digit >= "۰" ? 1776 : 1632)))
    .replaceAll("٫", ".");
}

function weightValues(text) {
  return gridTracks(
    localNumber(text)
      .trim()
      .split(/[,،\s]+/)
      .map(Number),
  );
}

function node(tag, name = "", text = "") {
  const element = document.createElement(tag);
  if (name) element.className = name;
  element.textContent = text;
  return element;
}

function move(items, index, step) {
  [items[index], items[index + step]] = [items[index + step], items[index]];
}

const RENDER_CACHE_LIMIT = 400;
// Comfortable minimum track sizes on the authoring canvas, in rem, for a track of average weight.
const ROW_COMFORT = 11;
const COLUMN_COMFORT = 12;

/**
 * Proportional tracks that never shrink below a size a person can read and point at. `minimum`
 * is their sum in rem: the grid is given it as its own minimum, so long content is clipped by
 * its tile instead of stretching the track it sits in.
 */
function comfortableTracks(weights, comfort) {
  const average = weights.reduce((sum, weight) => sum + weight, 0) / weights.length || 1;
  const minimums = weights.map((weight) =>
    Math.max(comfort * 0.6, Math.min(comfort * 2, (comfort * weight) / average)),
  );
  return {
    template: weights
      .map((weight, index) => `minmax(${minimums[index].toFixed(2)}rem, ${weight}fr)`)
      .join(" "),
    minimum: minimums.reduce((sum, value) => sum + value, 0),
  };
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
    renderSheet,
    renderContext = () => "",
    typeset,
    cellEditor,
    importImage,
    copyText,
    // The workspace's own toolbar row: the Sheet's tools sit where Markdown's formatting does.
    toolbar: toolbarHost = null,
    theme = () => document.documentElement.dataset.theme,
  },
) {
  const selections = new WeakMap();
  // Document render context and Markdown → the engine's HTML for a cell, shown in app type.
  const rendered = new Map();
  let clipboardCell = null;
  let engineQueue = Promise.resolve();
  let renderTimer = 0;
  let cellAdapter = null;
  let observer = null;
  let live = null; // the tiles of the view on screen, for in-place updates
  let previous;
  let endDrag;
  // A redraw replaces the live region, so a message waits here for the next one.
  let announcement = "";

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

  /** One engine request at a time from this view; the engine has a single job slot. */
  function enqueue(task) {
    const run = engineQueue.then(task, task);
    engineQueue = run.catch(() => {});
    return run;
  }

  function remember(markdown, element) {
    rendered.delete(markdown);
    rendered.set(markdown, element);
    while (rendered.size > RENDER_CACHE_LIMIT) rendered.delete(rendered.keys().next().value);
  }

  function scheduleRendering(model, delay = 250) {
    if (!renderSheet) return;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const source = model.content;
      const active = live;
      if (!active || active.model !== model || host.hidden || current() !== model) return;
      const { sheet, page, cacheKey, context } = active;
      const matching = () =>
        !host.hidden &&
        live === active &&
        current() === model &&
        model.content === source &&
        renderContext() === context;
      // The cell being written is shown by its editor; it is rendered once writing stops.
      const writing = active.writingId();
      const missing = page.cells.filter(
        (cell) =>
          cell.id !== writing && cell.markdown?.trim() && !rendered.has(cacheKey(cell.markdown)),
      );
      if (missing.length) {
        // All cells are composed independently with the same source path and document options.
        // Keep the original page layout and IDs, composing only visible, uncached content.
        const partial = serializeSheet({ ...sheet, pages: [{ ...page, cells: missing }] });
        void enqueue(async () => {
          if (!matching()) return;
          let fragment;
          try {
            fragment = await renderSheet(partial);
          } catch {
            return; // The captions stay; Preview and export report the error itself.
          }
          if (!matching()) return;
          for (const cell of missing) {
            const element = fragment?.querySelector(
              `[data-sheet-cell="${CSS.escape(String(cell.id))}"] > .folio-sheet-cell-content`,
            );
            if (element) {
              // Tiles are inert, with no duplicated IDs or editor-only heading anchors, and
              // they take the application's type: print sizes and spacing stay with the Studio.
              for (const named of element.querySelectorAll("[id]")) named.removeAttribute("id");
              for (const anchor of element.querySelectorAll(".heading-anchor")) anchor.remove();
              for (const styled of [element, ...element.querySelectorAll("[style]")])
                styled.removeAttribute("style");
              element.className = "sheet-cell-render";
              element.dataset.typeset = "false";
              remember(cacheKey(cell.markdown), element);
            }
          }
          active.paint();
        });
      }
    }, delay);
  }

  function render(model, locale, force = false) {
    let source = model.content;
    const writable = editable();
    const context = renderContext();
    if (
      !force &&
      previous?.model === model &&
      previous.source === source &&
      previous.writable === writable &&
      previous.context === context &&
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
    live?.suspendWriter?.();
    const action = owns(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale, context, path: model.path };
    cellAdapter?.destroy();
    cellAdapter = null;
    observer?.disconnect();
    observer = null;
    live = null;
    host.replaceChildren();
    toolbarHost?.replaceChildren();
    const controls = [];
    function titleContent(element, key, icon = ICONS[key]) {
      if (icon) element.append(spriteIcon(icon));
      element.append(node("span", "", t(key)));
    }
    function button(key, run, disabled = false, action = key) {
      const element = node("button", "button secondary compact");
      titleContent(element, key);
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
    previous.page = page.id;
    select.page = page.id;
    const cachePrefix = JSON.stringify([model.id, model.path, sheet.language, context]);
    const cacheKey = (markdown) => cachePrefix + markdown;
    const pageIndex = sheet.pages.indexOf(page);
    const layout = sheetLayout(sheet, page);
    const cell = page.cells.find(({ id }) => id === select.cell) || page.cells[0];
    select.cell = cell?.id;
    if (!cell || select.writing !== cell.id) select.writerPlacement = "";
    const cellIndex = page.cells.indexOf(cell);
    const total = sheet.pages.reduce((count, item) => count + item.cells.length, 0);
    const ready = () => current() === model && editable() && model.content === source;
    const status = node("p", "sheet-editor-status");
    status.setAttribute("role", "status");
    status.textContent = announcement;
    announcement = "";
    function publish(redraw = true, isolate = redraw) {
      return publishSheet(sheet, redraw, isolate);
    }
    function publishSheet(next, redraw = true, isolate = redraw) {
      if (!ready()) return false;
      const serialized = (source.startsWith("\uFEFF") ? "\uFEFF" : "") + serializeSheet(next);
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
    function label(key, control) {
      const element = node("label", "sheet-control");
      element.append(node("span", "", t(key)), control);
      return element;
    }
    function compactIcon(element) {
      const name = element.textContent;
      element.classList.add("sheet-compact-icon");
      element.setAttribute("aria-label", name);
      element.title = name;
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
      const summary = node("summary");
      titleContent(summary, key);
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
    const history = node("div", "sheet-actions sheet-history");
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
      history.append(
        compactIcon(button("undo", () => historyStep("undo"))),
        compactIcon(button("redo", () => historyStep("redo"))),
      );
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
    toolbar.append(pageSetup, cellGroup, history);
    const general = node("div", "sheet-form");
    const heading = node("header", "sheet-heading");
    heading.append(
      titleField("sheetTitle", sheet),
      titleField("sheetPageTitle", page, () => {
        navigator.options[pageIndex].textContent = pageLabel(page, pageIndex);
        paperTitle.textContent = page.title;
        paperTitle.hidden = !page.title.trim();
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
      Object.assign(count, { min: "1", max: String(MAX_SHEET_TRACKS), readOnly: !writable });
      const field = input(sizeKey, weights.join(" "));
      field.dir = "ltr";
      field.readOnly = !writable;
      const saved = [...weights];
      count.addEventListener("input", () => {
        const n = count.valueAsNumber;
        if (Number.isInteger(n) && n > 0 && n <= MAX_SHEET_TRACKS) {
          field.value = Array.from({ length: n }, (_, index) => saved[index] ?? 1).join(" ");
          field.setAttribute("aria-invalid", "false");
        }
        updatePlan();
      });
      field.addEventListener("input", () => {
        const values = weightValues(field.value);
        if (values) {
          saved.splice(0, values.length, ...values);
          count.value = String(values.length);
        }
        updatePlan();
      });
      return { count, field };
    }
    const row = axis("sheetRowCount", "sheetRows", layout.rows);
    const column = axis("sheetColumnCount", "sheetColumns", layout.columns);
    const sizes = node("div", "sheet-form");
    sizes.append(label("sheetRows", row.field), label("sheetColumns", column.field));
    const advanced = disclosure(
      "sheetTrackSizes",
      "sheet-disclosure sheet-track-sizes",
      node("p", "sheet-context", t("sheetTrackSizesHelp")),
      sizes,
    );
    function draft() {
      const rows = weightValues(row.field.value);
      const columns = weightValues(column.field.value);
      if (
        rows?.length !== row.count.valueAsNumber ||
        columns?.length !== column.count.valueAsNumber
      )
        return null;
      return { rows, columns };
    }
    function updatePlan() {
      const next = draft();
      plan.replaceChildren();
      if (!next) return;
      plan.style.gridTemplateRows = next.rows.map((v) => `minmax(0, ${v}fr)`).join(" ");
      plan.style.gridTemplateColumns = next.columns.map((v) => `minmax(0, ${v}fr)`).join(" ");
      for (let r = 0; r < next.rows.length; r++) {
        for (let c = 0; c < next.columns.length; c++) {
          plan.append(node("span", atSlot(r, c) ? "sheet-grid-plan-used" : ""));
        }
      }
      const fits = page.cells.every((item) => canPlaceCell(item, [], next));
      plan.dataset.valid = String(fits);
      gridError.textContent = fits ? "" : t("sheetGridWouldCrop");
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
          const next = draft();
          if (!next) {
            const invalid = [row, column].find(
              ({ count, field }) => weightValues(field.value)?.length !== count.valueAsNumber,
            );
            const target = invalid.count.validity.valid ? invalid.field : invalid.count;
            if (target === invalid.field) advanced.open = true;
            target.setAttribute("aria-invalid", "true");
            gridError.textContent = t(
              target === invalid.field ? "sheetInvalidTracks" : "sheetInvalidCounts",
            );
            target.focus();
            status.textContent = gridError.textContent;
            return;
          }
          if (!page.cells.every((item) => canPlaceCell(item, [], next))) {
            gridError.textContent = status.textContent = t("sheetGridWouldCrop");
            return;
          }
          // Only the logical grid changes here; page size and margins stay with the Studio.
          page.layout = { ...page.layout, ...next };
          announcement = t("sheetGridApplied");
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
    const paperTitle = node("p", "sheet-canvas-title", page.title);
    paperTitle.dir = "auto";
    paperTitle.hidden = !page.title?.trim();
    sheetCanvas.append(paperTitle, canvas);
    viewport.append(sheetCanvas);
    const rowTracks = comfortableTracks(layout.rows, ROW_COMFORT);
    canvas.style.gridTemplateRows = rowTracks.template;
    canvas.style.gridTemplateColumns = comfortableTracks(layout.columns, COLUMN_COMFORT).template;
    canvas.style.minBlockSize = `calc(${rowTracks.minimum.toFixed(2)}rem + ${layout.rows.length - 1} * var(--space-2, 8px))`;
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
    const origin = cell && cellPlacement(cell);
    function moveTarget(row, column) {
      return (
        (row !== origin.row || column !== origin.column) &&
        canPlaceCell({ ...cell, ...origin, row, column }, page.cells, layout)
      );
    }
    function stopChoosingPosition() {
      select.placing = false;
      render(model, locale, true);
      find('[data-sheet-action="sheetChoosePosition"]')?.focus();
    }
    function choosePosition() {
      if (!commitPendingDrafts()) return;
      if (
        !layout.rows.some((_, row) => layout.columns.some((_, column) => moveTarget(row, column)))
      ) {
        status.textContent = t("sheetNoMoveTargets");
        return;
      }
      select.writing = null;
      select.placing = true;
      render(model, locale, true);
      find(".sheet-slot[data-move-target]")?.focus();
    }
    function placeAt(row, column) {
      if (!placing || !ready() || !moveTarget(row, column)) return;
      Object.assign(cell, { row, column });
      select.placing = false;
      announcement = placementMessage(cell);
      if (publish()) find('.sheet-cell-tile[aria-pressed="true"]')?.focus();
    }
    function addCell(row, column) {
      if (!ready() || !commitPendingDrafts()) return;
      const added = newSheetCell(row, column);
      select.cell = added.id;
      page.cells.push(added);
      if (publish()) focusEditor();
    }
    function focusEditor(point) {
      if (live?.model === model) live.openWriter?.(point);
    }
    function focusSelectedTile() {
      find('.sheet-cell-tile[aria-pressed="true"]')?.focus();
    }
    /** Copy keeps the whole cell (content, size, appearance) for pasting into another slot. */
    function copyCell(item, cut = false) {
      const { id: _id, ...copy } = structuredClone(item);
      clipboardCell = copy;
      const paste = find('[data-sheet-action="sheetPasteCell"]');
      if (paste) paste.disabled = false;
      // The text also goes to the system clipboard for other apps; the cell copy does not need it.
      Promise.resolve(copyText?.(item.markdown || "")).catch(() => {});
      if (!cut) {
        status.textContent = t("sheetCellCopied");
        return;
      }
      if (!ready()) return;
      const index = page.cells.indexOf(item);
      page.cells.splice(index, 1);
      select.cell = page.cells[Math.min(index, page.cells.length - 1)]?.id;
      announcement = t("sheetCellCut");
      if (publish()) focusSelectedTile();
    }
    function pasteCell() {
      if (!clipboardCell) {
        status.textContent = t("sheetNothingToPaste");
        return;
      }
      if (!ready() || total >= MAX_SHEET_CELLS) {
        status.textContent = t("sheetNoSpace");
        return;
      }
      const spot =
        findCellPosition(page.cells, layout, clipboardCell) ||
        findCellPosition(page.cells, layout, {});
      if (!spot) {
        status.textContent = t("sheetNoSpace");
        return;
      }
      const sized = findCellPosition(page.cells, layout, clipboardCell)
        ? {}
        : { row_span: 1, column_span: 1 };
      const pasted = { ...structuredClone(clipboardCell), ...spot, ...sized };
      pasted.id = globalThis.crypto.randomUUID();
      page.cells.splice(cellIndex + 1, 0, pasted);
      select.cell = pasted.id;
      announcement = `${t("sheetCellPasted")} · ${placementMessage(pasted)}`;
      if (publish()) focusSelectedTile();
    }
    function duplicateCell(item) {
      const slot = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout, item);
      if (!slot || !ready()) {
        status.textContent = t("sheetNoSpace");
        return;
      }
      const copy = duplicateSheetCell(item, slot);
      page.cells.splice(page.cells.indexOf(item) + 1, 0, copy);
      select.cell = copy.id;
      announcement = placementMessage(copy);
      if (publish()) focusSelectedTile();
    }
    async function removeCell(item) {
      if (item.markdown && !(await confirm("sheetDeleteCell"))) return;
      if (!ready()) return;
      const index = page.cells.indexOf(item);
      page.cells.splice(index, 1);
      select.cell = page.cells[Math.min(index, page.cells.length - 1)]?.id;
      if (publish())
        (
          find(".sheet-cell-tile[aria-pressed=true]") || find('[data-sheet-action="sheetAddCell"]')
        )?.focus();
    }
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
      if (!next?.matches("button")) return false;
      next.focus();
      return true;
    }
    function focusCell(id) {
      if (!commitPendingDrafts()) return false;
      if (select.cell !== id) select.writing = null;
      select.cell = id;
      render(model, locale, true);
      [...host.querySelectorAll(".sheet-cell-tile")]
        .find((button) => button.dataset.sheetAction === id)
        ?.focus();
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
    let dragged = false;
    function track(event, item, mode) {
      dragged = false;
      if (!writable || placing || event.button !== 0 || !commitPendingDrafts()) return;
      endDrag?.();
      const origin = cellPlacement(item);
      const start = { x: event.clientX, y: event.clientY };
      const grab = slotAt(start.x, start.y) || origin;
      const ghost = node("div", "sheet-drop-preview");
      ghost.setAttribute("aria-hidden", "true");
      let active = false;
      let candidate = null;
      let pointer;
      let scrollFrame = 0;
      function updateCandidate() {
        const slot = slotAt(pointer.clientX, pointer.clientY);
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
      }
      function followPointer() {
        const bounds = viewport.getBoundingClientRect();
        const x = pointer.clientX;
        const y = pointer.clientY;
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
        const edge = 32;
        const speed = 13;
        const dx = x < bounds.left + edge ? -speed : x > bounds.right - edge ? speed : 0;
        const dy = y < bounds.top + edge ? -speed : y > bounds.bottom - edge ? speed : 0;
        if (!dx && !dy) return;
        const left = viewport.scrollLeft;
        const top = viewport.scrollTop;
        viewport.scrollBy(dx, dy);
        if (viewport.scrollLeft !== left || viewport.scrollTop !== top) {
          updateCandidate();
          scrollFrame = requestAnimationFrame(followPointer);
        }
      }
      const onMove = (move) => {
        if (move.pointerId !== event.pointerId) return;
        if (!active) {
          if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < 7) return;
          dragged = true;
          active = true;
          canvas.dataset.dragging = mode;
          canvas.append(ghost);
        }
        pointer = move;
        updateCandidate();
        cancelAnimationFrame(scrollFrame);
        scrollFrame = requestAnimationFrame(followPointer);
      };
      const cancel = () => {
        cancelAnimationFrame(scrollFrame);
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
            select.writing = null;
            announcement = placementMessage(item);
            if (publish()) focusSelectedTile();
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
      return sheetCellCaption(text) || t("sheetEmptyCell");
    }
    /** Put the engine's rendering of a cell in its tile, or a caption until it arrives. */
    function fillTile(item) {
      const tile = tiles.get(item.id);
      if (!tile) return;
      const markdown = item.markdown || "";
      const key = cacheKey(markdown);
      const cached = rendered.get(key);
      const state = tile.dataset.content;
      if (tile.markdown === markdown && (state === "empty" || state === "rendered" || !cached))
        return;
      let body;
      if (!markdown.trim()) {
        body = node("span", "sheet-cell-placeholder", t("sheetEmptyCell"));
        tile.dataset.content = "empty";
      } else if (cached) {
        body = cached.cloneNode(true);
        tile.dataset.content = "rendered";
      } else if (tile.dataset.content === "rendered" || tile.dataset.content === "updating") {
        // Keep the last rendering on screen while the new one is composed.
        tile.dataset.content = "updating";
        tile.markdown = markdown;
        return;
      } else {
        body = node("span", "sheet-cell-caption", caption(markdown));
        tile.dataset.content = "pending";
      }
      tile.markdown = markdown;
      const holder = node("div", "sheet-cell-content");
      holder.inert = true;
      holder.append(body);
      tile.querySelector(".sheet-cell-content")?.remove();
      tile.prepend(holder);
      markOverflow(item);
      if (body.dataset?.typeset === "false" && typeset && body.querySelector(".math")) {
        void Promise.resolve(typeset(holder, () => tile.isConnected && item.markdown === markdown))
          .then(() => {
            if (!tile.isConnected || item.markdown !== markdown) return;
            const settled = holder.firstElementChild.cloneNode(true);
            settled.dataset.typeset = "true";
            remember(key, settled);
            markOverflow(item);
          })
          .catch(() => {});
      }
    }
    /**
     * A tile clips long content and fades its last line to say there is more. This is a
     * reading aid on the canvas, not a print check: fitting belongs to the Studio.
     */
    function markOverflow(item) {
      const tile = tiles.get(item.id);
      if (!tile?.isConnected) return;
      const more = tile.scrollHeight > tile.clientHeight + 1;
      tile.dataset.more = String(more);
      if (more) tile.setAttribute("aria-description", t("sheetCellMoreHelp"));
      else tile.removeAttribute("aria-description");
    }
    for (const item of page.cells) {
      const { row, column, row_span, column_span } = cellPlacement(item);
      const tile = button(
        "sheetCell",
        (event) => {
          if (placing || (event.detail && dragged)) return;
          // The rendering is inert so its links cannot navigate away. Hit-test its
          // visible body before a change of selection replaces the old tile.
          const body = tile.querySelector(".sheet-cell-content")?.getBoundingClientRect();
          const point = { x: event.clientX, y: event.clientY };
          const onContent =
            event.detail &&
            body &&
            point.x >= body.left &&
            point.x <= body.right &&
            point.y >= body.top &&
            point.y <= body.bottom;
          if (item !== cell && !focusCell(item.id)) return;
          if (writable && (onContent || event.detail > 1)) focusEditor(point);
        },
        Boolean(placing),
        item.id,
      );
      tile.className = "sheet-cell-tile";
      tile.tabIndex = !placing && (item === cell || !cell) ? 0 : -1;
      tiles.set(item.id, tile);
      tile.style.gridArea = `${row + 1} / ${column + 1} / span ${row_span} / span ${column_span}`;
      tile.addEventListener("pointerdown", (event) => track(event, item, "move"));
      tile.addEventListener("contextmenu", (event) => {
        if (placing || !commitPendingDrafts()) return;
        event.preventDefault();
        select.sheetCellActions = true;
        if (item !== cell) focusCell(item.id);
        const context = find(".sheet-cell-actions");
        if (context) {
          context.open = true;
          context.querySelector("summary")?.focus();
        }
      });
      tile.addEventListener("keydown", (event) => {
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
      tile.dir = "auto";
      tile.replaceChildren();
      fillTile(item);
      canvas.append(tile);
      if (writable && !placing && item === cell) {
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
    const cellQuick = node("div", "sheet-actions sheet-cell-quick");
    const inspector = node("section", "sheet-inspector sheet-cell-writer");
    inspector.dir = locale === "fa" ? "rtl" : "ltr";
    const writerId = "sheet-cell-writer-title";
    inspector.setAttribute("aria-labelledby", writerId);
    const panelTitle = node("h2");
    panelTitle.id = writerId;
    panelTitle.textContent = cell
      ? `${t("sheetCell")} ${number.format(cellIndex + 1)}`
      : t("sheetCellEditor");
    const inspectorHeading = node("div", "sheet-writing-tools");
    const cellInfo = node(
      "p",
      "sheet-context",
      cell ? placementMessage(cell) : t("sheetEmptyPage"),
    );
    inspectorHeading.append(panelTitle);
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
    const edit =
      cell && writable && !placing ? button("sheetWritingView", () => focusEditor()) : null;
    if (edit) actions.prepend(edit, arrangement);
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
    surface.append(status, workspace, settings);
    toolbarHost?.append(toolbar);
    if (cell && writable && !placing) {
      const markdown = node("textarea", "sheet-cell-source");
      markdown.maxLength = MAX_CELL_MARKDOWN;
      markdown.dir = "auto";
      markdown.value = cell.markdown || "";
      markdown.readOnly = !writable;
      markdown.dataset.sheetAction = "cell-markdown";
      markdown.placeholder = t("sheetCellPlaceholder");
      markdown.setAttribute("aria-label", t("sheetCellMarkdown"));
      let editTable;
      controls.push(markdown);
      const field = node("div", "sheet-control sheet-cell-editor");
      field.append(markdown);
      // Escape returns to the cell's tile, unless it has something else to close first:
      // a completion list, or a selection to collapse.
      const handleWriterKey = (event) => {
        const key = authoringShortcutKey(event);
        const fieldIsInWidget =
          event.target !== markdown &&
          event.target.closest("input,textarea,select,.cm-md-table-editing");
        if (!fieldIsInWidget && (key === "z" || (key === "y" && !event.shiftKey))) {
          event.preventDefault();
          event.stopPropagation();
          historyStep(key === "y" || event.shiftKey ? "redo" : "undo");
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
      // The text the editor holds, whichever editor is showing it.
      const text = () => (cellAdapter ? cellAdapter.value : markdown.value);
      const setText = (value) => {
        if (cellAdapter) cellAdapter.value = value;
        else markdown.value = value;
      };
      function updateCell(value, isolate = false) {
        const old = cell.markdown;
        if (value.length > MAX_CELL_MARKDOWN) {
          status.textContent = t("sheetCellTooLong");
          return false;
        }
        cell.markdown = value;
        if (!publish(false, isolate)) {
          cell.markdown = old;
          return false;
        }
        cellInfo.textContent = placementMessage(cell);
        fillTile(cell);
        // While the writer is open the tile is behind it: typing renders nothing.
        if (!inspector.isConnected) scheduleRendering(model);
        if (editTable) editTable.hidden = !editableTailTable(value);
        return true;
      }
      let isolatedCommand = false;
      markdown.addEventListener("input", () => updateCell(markdown.value));
      inspector.append(field);
      function mountEditor() {
        if (!cellEditor) return;
        try {
          cellAdapter = cellEditor(markdown, {
            onChange: () => {
              const adapter = cellAdapter;
              if (!adapter || updateCell(adapter.value, isolatedCommand)) return;
              queueMicrotask(() => {
                if (cellAdapter === adapter) adapter.value = cell.markdown;
              });
            },
            label: t("sheetCellMarkdown"),
            placeholder: t("sheetCellPlaceholder"),
          });
          cellAdapter?.setReadOnly?.(!writable);
        } catch {
          cellAdapter = null;
        }
        field.classList.toggle("sheet-cell-editor-rich", Boolean(cellAdapter));
      }
      const done = button("sheetDoneEditing", () => writer.close());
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
      inspectorHeading.append(expand, inline, done);
      const tile = tiles.get(cell.id);
      select.carets ||= new Map();
      // Formatting shares the toolbar with page and cell settings. The writer
      // itself occupies exactly the original tracks until the user expands it.
      function repositionWriter() {
        const expanded = select.writerPlacement === "expanded";
        const parent = expanded ? workspace : canvas;
        if (inspector.parentElement !== parent) {
          const focused = document.activeElement;
          const preserveFocus = inspector.contains(focused);
          parent.append(inspector);
          if (preserveFocus) focused.focus({ preventScroll: true });
        }
        inspector.style.gridArea = expanded ? "" : tile.style.gridArea;
        inspector.dataset.placement = expanded ? "expanded" : "inline";
        expand.hidden = expanded;
        inline.hidden = !expanded;
        workspace.dataset.writer = expanded ? "expanded" : "inline";
      }
      function focusWriter() {
        if (cellAdapter) cellAdapter.focus({ preventScroll: true });
        else markdown.focus({ preventScroll: true });
      }
      function suspendWriter() {
        if (!inspector.isConnected) return;
        const builder = inspector.querySelector(".sheet-table-builder");
        if (builder?.dataset.restoreInline) select.writerPlacement = "";
        builder?.remove();
        for (const trigger of inspectorHeading.querySelectorAll(
          '[aria-controls="sheet-table-builder"]',
        )) {
          trigger.removeAttribute("aria-controls");
          trigger.setAttribute("aria-expanded", "false");
        }
        const active = cellAdapter || markdown;
        select.carets.set(cell.id, {
          from: active.selectionStart,
          to: active.selectionEnd,
          scroll: inspector.querySelector(".cm-scroller")?.scrollTop || markdown.scrollTop,
        });
        cellAdapter?.destroy();
        cellAdapter = null;
        inspector.remove();
        inspectorHeading.remove();
        toolbar.removeAttribute("data-writing");
        workspace.removeAttribute("data-writer");
        tile.removeAttribute("data-writing");
        tile.removeAttribute("aria-hidden");
        tile.tabIndex = 0;
        if (edit) edit.hidden = false;
      }
      writer = {
        open(focus = true, point = null) {
          if (!inspector.isConnected) {
            toolbar.dataset.writing = "true";
            toolbar.prepend(inspectorHeading);
            arrangement.open = false;
            select.writing = cell.id;
            tile.scrollIntoView({ block: "nearest", inline: "nearest" });
            repositionWriter();
            tile.dataset.writing = "true";
            tile.setAttribute("aria-hidden", "true");
            tile.tabIndex = -1;
            if (edit) edit.hidden = true;
            markdown.value = cell.markdown || "";
            mountEditor();
            cellAdapter?.setTheme?.(theme());
            const caret = select.carets.get(cell.id);
            if (point && cellAdapter && !select.writerPlacement) {
              cellAdapter.placeCaretAt?.(point);
            } else if (caret) {
              (cellAdapter || markdown).setSelectionRange(caret.from, caret.to);
              const scroller = inspector.querySelector(".cm-scroller") || markdown;
              scroller.scrollTop = caret.scroll || 0;
            }
          }
          if (focus) focusWriter();
        },
        close() {
          if (!commitPendingDrafts()) return;
          select.writing = null;
          select.writerPlacement = "";
          suspendWriter();
          tile.focus({ preventScroll: true });
          scheduleRendering(model, 0);
        },
        suspend: suspendWriter,
        layout() {
          if (inspector.isConnected) repositionWriter();
        },
        focus: focusWriter,
      };
      if (writable) {
        const contentActions = node("div", "sheet-actions sheet-content-tools");
        function format(command, prefix, suffix = "") {
          if (cellAdapter?.runCommand) {
            cellAdapter.focus();
            isolatedCommand = true;
            try {
              cellAdapter.runCommand(command);
            } finally {
              isolatedCommand = false;
            }
            return;
          }
          const end = markdown.selectionEnd;
          const selection = markdown.selectionStart;
          const start =
            suffix || !selection ? selection : markdown.value.lastIndexOf("\n", selection - 1) + 1;
          const content = markdown.value.slice(start, end);
          const next =
            markdown.value.slice(0, start) + prefix + content + suffix + markdown.value.slice(end);
          if (!updateCell(next, true)) return;
          markdown.value = next;
          markdown.focus();
          markdown.setSelectionRange(start + prefix.length, end + prefix.length);
        }
        contentActions.append(
          compactIcon(button("sheetFormatHeading", () => format("heading", "## "))),
          compactIcon(button("sheetFormatBold", () => format("bold", "**", "**"))),
          compactIcon(button("sheetFormatItalic", () => format("italic", "_", "_"))),
          compactIcon(button("sheetFormatList", () => format("bullet-list", "- "))),
          compactIcon(button("sheetFormatNumbered", () => format("ordered-list", "1. "))),
          compactIcon(button("sheetFormatMath", () => format("math-inline", "$", "$"))),
        );
        function closeTable(trigger, didInsert = false) {
          const builder = inspector.querySelector(".sheet-table-builder");
          builder?.remove();
          if (builder?.dataset.restoreInline) {
            select.writerPlacement = "";
            writer.layout();
          }
          trigger.setAttribute("aria-expanded", "false");
          trigger.removeAttribute("aria-controls");
          if (didInsert) focusEditor();
          else trigger.focus();
        }
        function openTable(trigger, existing) {
          if (inspector.querySelector(".sheet-table-builder")) {
            const active = contentActions.querySelector('[aria-expanded="true"]');
            closeTable(active);
            if (active !== trigger) openTable(trigger, existing);
            return;
          }
          const openingContent = text();
          const builder = createSheetTableForm({
            t,
            number,
            existing,
            onClose: () => closeTable(trigger),
            onInsert: (table) => {
              const content = text();
              if (existing && content !== openingContent) return "sheetTableDraftChanged";
              let next;
              if (existing) {
                next = content.slice(0, existing.start) + table + content.slice(existing.end);
              } else {
                const trailing = content.match(/\n*$/)[0].length;
                const gap = content ? "\n".repeat(Math.max(0, 2 - trailing)) : "";
                next = content + gap + table + "\n";
              }
              if (!updateCell(next, true)) return false;
              setText(next);
              (cellAdapter || markdown).setSelectionRange(next.length, next.length);
              closeTable(trigger, true);
              return true;
            },
          });
          builder.id = "sheet-table-builder";
          field.before(builder);
          if (inspector.dataset.placement === "inline") {
            builder.dataset.restoreInline = "true";
            select.writerPlacement = "expanded";
            writer.layout();
          }
          trigger.setAttribute("aria-controls", builder.id);
          trigger.setAttribute("aria-expanded", "true");
          builder.querySelector("th input")?.focus();
        }
        const createTable = button("sheetInsertTable", () => openTable(createTable));
        editTable = button("sheetEditTable", () => {
          const existing = editableTailTable(text());
          if (existing) openTable(editTable, existing);
        });
        editTable.hidden = !editableTailTable(text());
        editTable.setAttribute("aria-expanded", "false");
        createTable.setAttribute("aria-expanded", "false");
        contentActions.append(createTable, editTable);
        const inserts = node("div", "sheet-block-choices");
        const insertMenu = disclosure("sheetInsertBlock", "sheet-block-menu", inserts);
        for (const [key, command, prefix, suffix = ""] of [
          ["taskList", "task-list", "- [ ] "],
          ["sheetInsertLink", "link", "[", "](https://)"],
          ["codeBlock", "code-block", "\n\n```\n", "\n```\n"],
          ["sheetInsertFormulaBlock", "math-block", "\n\n$$\n", "\n$$\n"],
          ["sheetInsertDiagram", "mermaid", "\n\n```mermaid\ngraph TD\n  A --> B\n```\n"],
          ["insertCallout", "callout", "\n\n> [!NOTE]\n> "],
        ]) {
          inserts.append(
            button(key, () => {
              insertMenu.open = false;
              format(command, prefix, suffix);
            }),
          );
        }
        inserts.append(
          button("insertImage", async () => {
            insertMenu.open = false;
            if (!importImage || !model.path) {
              format("image", "![", "](assets/image.png)");
              return;
            }
            if (!commitPendingDrafts()) return;
            const adapter = cellAdapter || markdown;
            const original = text();
            const from = adapter.selectionStart;
            const to = adapter.selectionEnd;
            const revision = model.content;
            try {
              const asset = await importImage();
              if (
                !asset?.relative_path ||
                !inspector.isConnected ||
                !ready() ||
                revision !== model.content ||
                adapter.selectionStart !== from ||
                adapter.selectionEnd !== to
              )
                return;
              const alt = String(asset.name || "")
                .replaceAll(/[\\\[\]]/g, "\\$&")
                .replace(/\s+/gu, " ");
              const path = asset.relative_path.replace(/[<>\r\n]/g, encodeURIComponent);
              const image = `![${alt}](<${path}>)`;
              const next = original.slice(0, from) + image + original.slice(to);
              if (updateCell(next, true)) {
                setText(next);
                adapter.setSelectionRange(from + image.length);
                writer.focus();
              }
            } catch {
              if (ready()) status.textContent = t("sheetImageFailed");
            }
          }),
        );
        contentActions.append(insertMenu);
        inspectorHeading.insertBefore(contentActions, expand);
        for (const control of inspectorHeading.querySelectorAll("button, summary"))
          if (!control.title) control.title = control.textContent.trim();
        inspectorHeading.addEventListener("keydown", (event) => {
          if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
          event.stopPropagation();
          event.preventDefault();
          if (insertMenu.open) {
            insertMenu.open = false;
            insertMenu.querySelector("summary").focus();
          } else writer.focus();
        });
        const dismissInsert = (event) => {
          if (!insertMenu.contains(event.target)) insertMenu.open = false;
        };
        toolbar.addEventListener("pointerdown", dismissInsert);
        surface.addEventListener("pointerdown", dismissInsert);
      }
    }
    if (writable && cell && !placing) {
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
        if (inspector.isConnected) writer.close();
        else tiles.get(cell.id)?.focus();
      });
      const shortcuts = node("p", "sheet-context", t("sheetPlacementHelp"));
      cellQuick.append(
        button("copy", () => copyCell(cell)),
        button("sheetPasteCell", pasteCell, !clipboardCell),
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
    let overflowFrame = 0;
    const remeasureTiles = () => {
      cancelAnimationFrame(overflowFrame);
      overflowFrame = requestAnimationFrame(() => {
        if (live?.canvas !== canvas) return;
        for (const item of page.cells) markOverflow(item);
      });
    };
    live = {
      model,
      sheet,
      page,
      canvas,
      cacheKey,
      context,
      writingId: () => select.writing,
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
      openWriter: (point) => writer?.open(true, point),
      suspendWriter: () => writer?.suspend(),
      theme: (mode) => cellAdapter?.setTheme?.(mode),
      refreshAssets() {
        cellAdapter?.refreshAssets?.();
        let changed = false;
        for (const [key, element] of rendered) {
          if (key.startsWith(cachePrefix) && element.querySelector("img")) {
            rendered.delete(key);
            changed = true;
          }
        }
        if (!changed) return;
        for (const tile of tiles.values()) {
          if (tile.querySelector("img")) tile.dataset.content = "updating";
        }
        scheduleRendering(model, 0);
      },
      focus() {
        if (select.writing === cell?.id && writer) writer.open();
        else (tiles.get(cell?.id) || navigator).focus({ preventScroll: true });
      },
      paint() {
        for (const item of page.cells) fillTile(item);
        remeasureTiles();
      },
    };
    if (writer && select.writing === cell?.id) writer.open(restoreEditor);
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        writer?.layout();
        remeasureTiles();
      });
      observer.observe(viewport);
    }
    remeasureTiles();
    scheduleRendering(model, 0);
    if (action)
      controls
        .find((control) => control.dataset.sheetAction === action && !control.disabled)
        ?.focus({ preventScroll: true });
  }
  return {
    render,
    commitPendingDrafts,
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
      clearTimeout(renderTimer);
      live?.suspendWriter?.();
      previous = null;
      return true;
    },
    refreshAssets() {
      live?.refreshAssets();
    },
    /** Follow the workspace's light or dark theme in the open cell editor. */
    setTheme(mode) {
      live?.theme(mode);
    },
  };
}
