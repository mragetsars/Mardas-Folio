import { authoringShortcutKey } from "../../core/keyboard-shortcuts.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { applySheetContinuations } from "./sheet-continuation.mjs";
import {
  APPEARANCE_BOOLEANS,
  APPEARANCE_CHOICES,
  APPEARANCE_NUMBERS,
  APPEARANCE_PRESETS,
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
  sheetAppearance: "appearance",
  sheetResetAppearance: "refresh",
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
  sheetCheckFit: "quality",
  sheetContinueCell: "page",
  sheetContinuePage: "page",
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

// CSS pixels per printed millimetre at 100% zoom (the stylesheet turns points into mm itself).
const PX_PER_MM = 96 / 25.4;
// What the engine uses when neither the Sheet nor the export settings say otherwise.
const PRINT_DEFAULTS = { font: 11, leading: 1.6, padding: 1.5, margin: 10, gap: 3, minimum: 7 };
const ZOOMS = ["fit", "fit-page", "0.5", "0.75", "1", "1.25", "1.5", "2"];
const RENDER_CACHE_LIMIT = 400;

/**
 * The Sheet editor.
 *
 * The canvas is the page at its real proportions: margins, gaps, padding and type are drawn in
 * millimetres and points, and every cell shows the engine's own rendering of its Markdown. It is
 * an authoring view, not the print: the overflow it shows is measured in the browser, and the
 * exact answer comes from `measure`, which asks the engine to lay the Sheet out as the PDF will.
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
    measure,
    continueCell,
    cellEditor,
    importImage,
    supports = () => false,
    copyText,
  },
) {
  const selections = new WeakMap();
  // Document render context and Markdown → the engine's typeset cell fragment.
  const rendered = new Map();
  // Model → the last exact print measurement and the source it was taken from.
  const measurements = new WeakMap();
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
      const missing = page.cells.filter(
        (cell) => cell.markdown?.trim() && !rendered.has(cacheKey(cell.markdown)),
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
              // Tiles are inert, with no duplicated IDs or editor-only heading anchors.
              for (const named of element.querySelectorAll("[id]")) named.removeAttribute("id");
              for (const anchor of element.querySelectorAll(".heading-anchor")) anchor.remove();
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

  function runMeasurement(model, source) {
    const context = renderContext();
    const currentRevision = () =>
      !host.hidden &&
      current() === model &&
      model.content === source &&
      renderContext() === context;
    return enqueue(async () => {
      if (!currentRevision()) return false;
      const previous = measurements.get(model);
      if (previous?.source === source && previous.context === context) return true;
      if (live?.model === model) live.setChecking(true);
      try {
        const report = await measure(source);
        if (!currentRevision()) return false;
        const cells = new Map((report?.cells || []).map((item) => [item.cell, item]));
        measurements.set(model, { source, context, cells, report });
        return true;
      } catch {
        measurements.delete(model);
        return false;
      } finally {
        if (live?.model === model) {
          live.setChecking(false);
          live.applyFit();
        }
      }
    });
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
    const viewportScroll = host.querySelector(".sheet-grid-viewport");
    const savedView = previous && selections.get(previous.model);
    if (viewportScroll && previous?.page && savedView) {
      savedView.scrolls ||= new Map();
      // Narrow writing mode leaves the canvas in the DOM but unmeasured.
      if (viewportScroll.clientWidth)
        savedView.scrolls.set(previous.page, [viewportScroll.scrollLeft, viewportScroll.scrollTop]);
    }
    const restoreEditor =
      live?.model === model &&
      host.contains(document.activeElement) &&
      Boolean(document.activeElement.closest?.(".sheet-cell-writer"));
    live?.suspendWriter?.();
    const action =
      host.contains(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale, context, path: model.path };
    cellAdapter?.destroy();
    cellAdapter = null;
    observer?.disconnect();
    observer = null;
    live = null;
    host.replaceChildren();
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
          host.querySelector('[data-sheet-action="page-picker"]')?.focus();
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
    if (writable) {
      history.append(
        button("undo", () => historyStep("undo")),
        button("redo", () => historyStep("redo")),
      );
      toolbar.append(
        button(
          "sheetAddPage",
          () => {
            if (!commitPendingDrafts()) return;
            const next = newSheetPage([]);
            sheet.pages.push(next);
            select.page = next.id;
            select.cell = null;
            select.placing = false;
            select.writing = null;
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
            if (publish()) host.querySelector('[data-sheet-action="page-picker"]')?.focus();
          },
          sheet.pages.length === 1,
        ),
      );
      pageActions.lastElementChild.classList.replace("secondary", "danger");
    }
    const pageSetup = button("sheetPageSetup", () => {
      if (commitPendingDrafts()) settings.showModal();
    });
    pageSetup.setAttribute("aria-haspopup", "dialog");
    toolbar.append(pageSetup);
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
    const size = node("select");
    size.dataset.sheetAction = "sheetPageSize";
    controls.push(size);
    const pageSizes = ["A4", "A4 landscape", "A5", "A5 landscape", "Letter", "Letter landscape"];
    const currentSize = layout.page_size || "A4";
    if (!pageSizes.includes(currentSize)) pageSizes.push(currentSize);
    const paperLabel = (value) => value.replace(/ landscape$/i, " · " + t("sheetLandscape"));
    size.append(...pageSizes.map((value) => option(value, paperLabel(value))));
    size.value = currentSize;
    size.disabled = !writable;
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
    general.append(
      label("sheetPageSize", size),
      label("sheetRowCount", row.count),
      label("sheetColumnCount", column.count),
    );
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
          page.layout = { ...page.layout, page_size: size.value, ...next };
          announcement = t("sheetGridApplied");
          publish();
          host.querySelector('[data-sheet-action="sheetPageSetup"]')?.focus();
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
    const paginationPreview = node("section", "sheet-pagination-preview");
    paginationPreview.setAttribute("aria-live", "polite");
    let paginate;
    if (
      writable &&
      page.cells.length &&
      continueCell &&
      measure &&
      supports("sheet.continue_cell") &&
      supports("sheet.measure")
    ) {
      paginate = button("sheetContinuePage", () => void previewContinuation());
      pageActions.prepend(paginate);
    }
    settingsBody.append(
      heading,
      setupGrid,
      gridError,
      advanced,
      gridActions,
      pageActions,
      paginationPreview,
    );
    settings.append(settingsHeader, settingsBody);
    settings.addEventListener("close", () => {
      if (settings.isConnected) pageSetup.focus({ preventScroll: true });
    });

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
      if (!publish(false)) return;
      if (reset) reset.disabled = !subject.appearance;
      for (const item of page.cells) refreshCellAppearance(item);
      reassess();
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
      node("p", "sheet-context", t("sheetAppearanceHelp")),
      presets,
      appearanceFields,
    );

    const canvas = node("div", "sheet-grid-editor");
    const viewport = node("div", "sheet-grid-viewport");
    // The page itself: real proportions, margins and gaps in millimetres. `--mm` is the number
    // of screen pixels one printed millimetre takes at the current zoom.
    const paperSize = pageDimensionsMm(layout.page_size);
    const paper = node("div", "sheet-paper");
    let zoom = ZOOMS.includes(select.zoom) ? select.zoom : "fit";
    paper.style.aspectRatio = `${paperSize.width} / ${paperSize.height}`;
    paper.style.setProperty("--sheet-margin", String(layout.margin_mm ?? PRINT_DEFAULTS.margin));
    paper.style.setProperty("--sheet-gap", String(layout.gap_mm ?? PRINT_DEFAULTS.gap));
    function measurePaper() {
      const style = getComputedStyle(viewport);
      paper.dataset.zoom = zoom;
      if (zoom.startsWith("fit")) {
        const available =
          viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        const fitPage = (Math.max(12, available) * paperSize.width) / paperSize.height;
        const capWidth = paperSize.width * PX_PER_MM * 1.5;
        paper.style.inlineSize = "100%";
        paper.style.maxInlineSize = `${Math.floor(zoom === "fit-page" ? Math.min(fitPage, capWidth) : capWidth)}px`;
      } else {
        paper.style.maxInlineSize = "none";
        paper.style.inlineSize = `${Math.round(paperSize.width * PX_PER_MM * Number(zoom))}px`;
      }
      const width = paper.getBoundingClientRect().width;
      if (width > 0) paper.style.setProperty("--mm", `${(width / paperSize.width).toFixed(4)}px`);
    }
    const paperTitle = node("p", "sheet-paper-title", page.title);
    paperTitle.dir = "auto";
    paperTitle.hidden = !page.title?.trim();
    paper.append(paperTitle, canvas);
    viewport.append(paper);
    canvas.style.gridTemplateRows = layout.rows.map((v) => `minmax(0, ${v}fr)`).join(" ");
    canvas.style.gridTemplateColumns = layout.columns.map((v) => `minmax(0, ${v}fr)`).join(" ");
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
      host.querySelector('[data-sheet-action="sheetChoosePosition"]')?.focus();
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
      host.querySelector(".sheet-slot[data-move-target]")?.focus();
    }
    function placeAt(row, column) {
      if (!placing || !ready() || !moveTarget(row, column)) return;
      Object.assign(cell, { row, column });
      select.placing = false;
      announcement = placementMessage(cell);
      if (publish()) host.querySelector('.sheet-cell-tile[aria-pressed="true"]')?.focus();
    }
    function addCell(row, column) {
      if (!ready() || !commitPendingDrafts()) return;
      const added = newSheetCell(row, column);
      select.cell = added.id;
      page.cells.push(added);
      if (publish()) focusEditor();
    }
    function focusEditor() {
      if (live?.model === model) live.openWriter?.();
    }
    function focusSelectedTile() {
      host.querySelector('.sheet-cell-tile[aria-pressed="true"]')?.focus();
    }
    /** Copy keeps the whole cell (content, size, appearance) for pasting into another slot. */
    function copyCell(item, cut = false) {
      const { id: _id, ...copy } = structuredClone(item);
      clipboardCell = copy;
      const paste = host.querySelector('[data-sheet-action="sheetPasteCell"]');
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
          host.querySelector(".sheet-cell-tile[aria-pressed=true]") ||
          host.querySelector('[data-sheet-action="sheetAddCell"]')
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
    function track(event, item, mode) {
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
    function refreshCellAppearance(item) {
      const tile = tiles.get(item.id);
      const effective = { ...inheritedAppearance(sheet, page, "cell"), ...item.appearance };
      tile.dir = effective.direction || "auto";
      const values = {
        "--cell-pt": effective.font_size_pt ?? PRINT_DEFAULTS.font,
        "--cell-leading": effective.line_height ?? PRINT_DEFAULTS.leading,
        "--cell-pad": effective.padding_mm ?? PRINT_DEFAULTS.padding,
        "--cell-align": effective.align || "justify",
        "--cell-valign": effective.vertical_align || "start",
      };
      for (const [name, value] of Object.entries(values)) tile.style.setProperty(name, value);
      // A printed border is drawn in ink; without one the tile keeps a faint guide line.
      tile.dataset.border = String(effective.border === true);
      tile.dataset.policy = effective.fit || "shrink";
      tile.dataset.minimum = String(effective.min_font_size_pt ?? PRINT_DEFAULTS.minimum);
      tile.dataset.base = String(values["--cell-pt"]);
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
      if (body.dataset?.typeset === "false" && typeset && body.querySelector(".math")) {
        void Promise.resolve(typeset(holder, () => tile.isConnected && item.markdown === markdown))
          .then(() => {
            if (!tile.isConnected || item.markdown !== markdown) return;
            const settled = holder.firstElementChild.cloneNode(true);
            settled.dataset.typeset = "true";
            remember(key, settled);
            assess(item);
          })
          .catch(() => {});
      }
    }
    function exactFit(item) {
      const measured = measurements.get(model);
      return measured?.source === model.content && measured.context === context
        ? measured.cells.get(item.id)
        : null;
    }
    /**
     * Mark how a cell sits in its area. The exact answer from the print measurement is used
     * while it matches the source; until then the browser's own layout gives an estimate.
     */
    function assess(item) {
      const tile = tiles.get(item.id);
      const holder = tile?.querySelector(".sheet-cell-content");
      if (!holder || !tile.isConnected) return;
      const exact = exactFit(item);
      const base = Number(tile.dataset.base) || PRINT_DEFAULTS.font;
      let state = "fits";
      let size = base;
      tile.style.removeProperty("--cell-scale");
      if (exact) {
        size = Number(exact.fitted_pt) || base;
        state = !exact.fits ? "overflow" : size < Number(exact.base_pt) - 0.01 ? "shrunk" : "fits";
        if (size < base) tile.style.setProperty("--cell-scale", String(size / base));
      } else if (tile.dataset.content === "rendered" || tile.dataset.content === "updating") {
        const style = getComputedStyle(tile);
        const room =
          tile.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        const exceeds = () =>
          holder.getBoundingClientRect().height > room + 1 ||
          holder.scrollWidth > holder.clientWidth + 1;
        if (room > 0 && exceeds()) {
          state = "overflow";
          if (tile.dataset.policy === "shrink") {
            const floor = Math.min(1, (Number(tile.dataset.minimum) || 7) / base);
            const scale = (value) => tile.style.setProperty("--cell-scale", String(value));
            scale(floor);
            if (!exceeds()) {
              let low = floor;
              let high = 1;
              for (let step = 0; step < 7; step += 1) {
                const middle = (low + high) / 2;
                scale(middle);
                if (exceeds()) high = middle;
                else low = middle;
              }
              scale(low);
              size = base * low;
              state = "shrunk";
            } else {
              size = base * floor;
            }
          }
        }
      } else {
        state = "unknown";
      }
      tile.dataset.fit = state;
      tile.dataset.exact = String(Boolean(exact));
      const badge = tile.querySelector(".sheet-fit-badge");
      const label =
        state === "overflow"
          ? t("sheetFitOverflow")
          : state === "shrunk"
            ? t("sheetFitShrunk").replace("%s", number.format(Math.round(size * 10) / 10))
            : "";
      badge.textContent = label;
      badge.hidden = !label;
      tile.title = label ? `${label}${exact ? "" : ` · ${t("sheetFitEstimate")}`}` : "";
      tile.setAttribute("aria-label", [placementMessage(item), label].filter(Boolean).join(" · "));
      return { state, size, exact: Boolean(exact) };
    }
    for (const item of page.cells) {
      const { row, column, row_span, column_span } = cellPlacement(item);
      const tile = button(
        "sheetCell",
        (event) => {
          if (placing) return;
          if (item !== cell && !focusCell(item.id)) return;
          if (event.detail > 1) focusEditor();
        },
        Boolean(placing),
        item.id,
      );
      tile.className = "sheet-cell-tile";
      tile.tabIndex = !placing && (item === cell || !cell) ? 0 : -1;
      tiles.set(item.id, tile);
      tile.style.gridArea = `${row + 1} / ${column + 1} / span ${row_span} / span ${column_span}`;
      tile.addEventListener("pointerdown", (event) => track(event, item, "move"));
      tile.addEventListener("dblclick", () => {
        if (placing) return;
        if (item !== cell && !focusCell(item.id)) return;
        focusEditor();
      });
      tile.addEventListener("contextmenu", (event) => {
        if (placing || !commitPendingDrafts()) return;
        event.preventDefault();
        select.sheetCellActions = true;
        if (item !== cell) focusCell(item.id);
        const context = host.querySelector(".sheet-cell-actions");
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
      const badge = node("span", "sheet-fit-badge");
      badge.hidden = true;
      badge.setAttribute("aria-hidden", "true");
      tile.replaceChildren(badge);
      refreshCellAppearance(item);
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
    const inspectorHeading = node("header", "sheet-inspector-heading");
    const cellInfo = node(
      "p",
      "sheet-context",
      cell ? placementMessage(cell) : t("sheetEmptyPage"),
    );
    inspectorHeading.append(panelTitle);
    inspector.append(inspectorHeading);
    if (writable && !placing) {
      actions.append(button("sheetAddCell", () => addCell(free.row, free.column), !free));
      actions.firstElementChild.classList.replace("secondary", "primary");
      if (!free) actions.append(node("span", "sheet-context", t("sheetNoSpace")));
    }
    const surface = node("div", "sheet-editor");
    surface.addEventListener("keydown", (event) => {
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
    });
    const board = node("section", "sheet-board");
    board.setAttribute("aria-label", t("sheetCanvasView"));
    board.dataset.placing = String(Boolean(placing));
    const boardHeader = node("div", "sheet-board-heading");
    const captionGroup = node("div", "sheet-board-caption");
    const boardTitle = node("h2");
    titleContent(boardTitle, "sheetGrid", "table");
    captionGroup.append(
      boardTitle,
      node(
        "p",
        "sheet-context",
        `${paperLabel(currentSize)} · ${number.format(layout.rows.length)} × ${number.format(layout.columns.length)}`,
      ),
    );
    const arrangeBody = node("div", "sheet-arrange-body");
    const arrangement = disclosure("sheetCellActions", "sheet-cell-actions", arrangeBody);
    arrangeBody.append(cellInfo);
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
    surface.addEventListener(
      "pointerdown",
      (event) => {
        if (arrangement.open && !arrangement.contains(event.target)) arrangement.open = false;
      },
      true,
    );
    const edit =
      cell && writable && !placing ? button("sheetWritingView", () => focusEditor()) : null;
    if (edit) actions.prepend(edit, arrangement);
    else if (!cell) settingsBody.append(appearance);
    boardHeader.append(captionGroup, actions);
    // The canvas is an estimate; this line says so, and reports the exact print check.
    const fitBar = node("div", "sheet-fit-bar");
    const fitSummary = node("p", "sheet-context sheet-fit-summary");
    fitSummary.setAttribute("aria-live", "polite");
    const zoomChoice = node("select");
    zoomChoice.dataset.sheetAction = "sheet-zoom";
    controls.push(zoomChoice);
    zoomChoice.append(
      ...ZOOMS.map((value) =>
        option(
          value,
          value === "fit"
            ? t("sheetZoomFit")
            : value === "fit-page"
              ? t("sheetZoomPage")
              : `${number.format(Number(value) * 100)}%`,
        ),
      ),
    );
    zoomChoice.value = zoom;
    zoomChoice.addEventListener("change", () => {
      zoom = select.zoom = zoomChoice.value;
      measurePaper();
      reassess();
      if (zoom === "fit-page") viewport.scrollTo(0, 0);
      else if (cell && !select.writing)
        tiles.get(cell.id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    const checkFit = button("sheetCheckFit", () => {
      if (commitPendingDrafts()) void runMeasurement(model, model.content);
    });
    checkFit.hidden = !(measure && supports("sheet.measure"));
    fitBar.append(fitSummary, checkFit, label("sheetZoom", zoomChoice));
    function updateFitSummary() {
      const measured = measurements.get(model);
      const fresh = measured?.source === model.content && measured.context === context;
      const states = page.cells.map((item) => tiles.get(item.id)?.dataset.fit);
      const overflowing = states.filter((state) => state === "overflow").length;
      const shrunk = states.filter((state) => state === "shrunk").length;
      let message;
      if (board.dataset.checking === "true") message = t("sheetFitChecking");
      else if (fresh) {
        const all = measured.report?.overflowing ?? 0;
        message =
          all > 0
            ? t("sheetFitPrintOverflow").replace("%s", number.format(all))
            : shrunk
              ? t("sheetFitPrintShrunk").replace("%s", number.format(shrunk))
              : t("sheetFitPrintOk");
      } else {
        message = overflowing
          ? t("sheetFitEstimateOverflow").replace("%s", number.format(overflowing))
          : t("sheetFitEstimateNote");
      }
      fitSummary.textContent = message;
      fitBar.dataset.state = fresh
        ? measured.report?.overflowing
          ? "overflow"
          : "ok"
        : "estimate";
      checkFit.disabled = board.dataset.checking === "true" || Boolean(fresh);
    }
    if (placing) {
      const instruction = node("div", "sheet-placement-help");
      instruction.append(
        node("p", "", t("sheetChoosePositionHelp")),
        button("cancel", stopChoosingPosition),
      );
      board.append(boardHeader, instruction, fitBar, viewport);
    } else {
      const boardHelp = node("p", "sheet-context sheet-board-help");
      boardHelp.textContent = t(writable ? "sheetBoardHelp" : "sheetReadOnlyHelp");
      boardHeader.title = boardHelp.textContent;
      board.append(boardHeader, fitBar, viewport);
      if (!cell) fitBar.before(boardHelp);
    }
    const workspace = node("div", "sheet-workbench");
    workspace.append(board);
    let writer = null;
    surface.append(toolbar, status, workspace, settings);
    const fitPanel = node("div", "sheet-cell-fit");
    fitPanel.setAttribute("aria-live", "polite");
    const continueButton =
      writable && continueCell && supports("sheet.continue_cell") && !placing
        ? button("sheetContinueCell", () => void continueSelected())
        : null;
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
        requestAnimationFrame(() => {
          assess(cell);
          updateFitSummary();
          updateFitPanel();
        });
        scheduleRendering(model);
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
      function repositionWriter() {
        const bounds = tile.getBoundingClientRect();
        const expanded =
          select.writerPlacement === "expanded" ||
          bounds.width < 345 ||
          bounds.height < 186 ||
          viewport.clientWidth < 445;
        const parent = expanded ? workspace : canvas;
        if (inspector.parentElement !== parent) {
          const focused = document.activeElement;
          const preserveFocus = inspector.contains(focused);
          parent.append(inspector);
          if (preserveFocus) focused.focus({ preventScroll: true });
        }
        inspector.style.gridArea = expanded ? "" : tile.style.gridArea;
        inspector.dataset.placement = expanded ? "expanded" : "inline";
        cellAdapter?.setTheme?.(expanded ? document.documentElement.dataset.theme : "light");
        expand.hidden = expanded;
        inline.hidden =
          !expanded || bounds.width < 345 || bounds.height < 186 || viewport.clientWidth < 445;
        workspace.dataset.writer = expanded ? "expanded" : "inline";
      }
      function focusWriter() {
        if (cellAdapter) cellAdapter.focus({ preventScroll: true });
        else markdown.focus({ preventScroll: true });
      }
      function suspendWriter() {
        if (!inspector.isConnected) return;
        const active = cellAdapter || markdown;
        select.carets.set(cell.id, {
          from: active.selectionStart,
          to: active.selectionEnd,
          scroll: inspector.querySelector(".cm-scroller")?.scrollTop || markdown.scrollTop,
        });
        cellAdapter?.destroy();
        cellAdapter = null;
        inspector.remove();
        workspace.removeAttribute("data-writer");
        tile.removeAttribute("data-writing");
        tile.removeAttribute("aria-hidden");
        tile.tabIndex = 0;
        if (edit) edit.hidden = false;
      }
      writer = {
        open(focus = true) {
          if (!inspector.isConnected) {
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
            cellAdapter?.setTheme?.(
              inspector.dataset.placement === "inline"
                ? "light"
                : document.documentElement.dataset.theme,
            );
            const caret = select.carets.get(cell.id);
            if (caret) {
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
          suspendWriter();
          tile.focus({ preventScroll: true });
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
          inspector.querySelector(".sheet-table-builder")?.remove();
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
          contentActions.after(builder);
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
        field.before(contentActions);
      }
    }
    if (cell && !placing) viewport.before(fitPanel);
    /** The selected cell's fit, with the way out when it does not fit its area. */
    function updateFitPanel() {
      if (!cell) return;
      const tile = tiles.get(cell.id);
      const state = tile?.dataset.fit;
      const exact = tile?.dataset.exact === "true";
      const fitLabel = tile?.querySelector(".sheet-fit-badge")?.textContent || "";
      const next = JSON.stringify([state, exact, fitLabel]);
      if (fitPanel.dataset.content === next) return;
      fitPanel.dataset.content = next;
      fitPanel.replaceChildren();
      fitPanel.dataset.state = state || "unknown";
      if (!state || state === "unknown" || state === "fits") {
        fitPanel.hidden = true;
        return;
      }
      fitPanel.hidden = false;
      const message = node("p", "sheet-context");
      message.append(
        node("strong", "", `${fitLabel}.`),
        ` ${t(state === "overflow" ? "sheetFitOverflowHelp" : "sheetFitShrunkHelp")}`,
      );
      fitPanel.append(message);
      if (continueButton) {
        continueButton.classList.toggle("secondary", state !== "overflow");
        continueButton.classList.toggle("primary", state === "overflow");
        fitPanel.append(continueButton);
      }
      if (!exact && measure && supports("sheet.measure")) {
        fitPanel.append(node("p", "sheet-context", t("sheetFitEstimate")));
      }
    }
    function continuationPlan(target, result) {
      return { cellId: target.id, pieces: result?.pieces, oversized: result?.oversized };
    }

    function continuationMessage(result) {
      return t("sheetContinuationResult")
        .replace("%s", number.format(result.continued))
        .replace("%n", number.format(result.added));
    }

    /** Split the selected cell at engine-measured Markdown boundaries. */
    async function continueSelected() {
      if (!commitPendingDrafts()) return;
      const target = cell;
      const from = model.content;
      status.textContent = t("sheetContinuing");
      let result;
      try {
        result = await enqueue(() => continueCell(from, page.id, target.id));
      } catch {
        status.textContent = t("sheetContinueFailed");
        return;
      }
      if (!ready() || model.content !== from) {
        status.textContent = t("sheetChangedWhileMeasuring");
        return;
      }
      const draft = applySheetContinuations(sheet, page.id, [continuationPlan(target, result)]);
      if (!draft) {
        status.textContent = t("sheetContinueLimit");
        return;
      }
      if (!draft.continued) {
        status.textContent = t(
          draft.oversized ? "sheetContinueOversized" : "sheetContinueNotNeeded",
        );
        return;
      }
      measurements.delete(model);
      announcement = continuationMessage(draft);
      if (draft.oversized) announcement += ` ${t("sheetContinueOversized")}`;
      publishSheet(draft.sheet);
    }

    /** Use exact fit to select only overflowing cells, preserving the manual page grid. */
    async function previewContinuation() {
      const from = model.content;
      const stillCurrent = () =>
        ready() &&
        model.content === from &&
        settings.isConnected &&
        settings.open &&
        renderContext() === context;
      const show = (key) => paginationPreview.replaceChildren(node("p", "sheet-context", t(key)));
      show("sheetPlanningContinuation");
      paginate.disabled = true;
      try {
        let measured = measurements.get(model);
        if (measured?.source !== from || measured.context !== context) {
          if (!(await runMeasurement(model, from))) {
            if (stillCurrent()) show("sheetContinueFailed");
            return;
          }
          measured = measurements.get(model);
        }
        if (!stillCurrent()) return;
        const overflowing = page.cells.filter(
          (item) => measured.cells.get(item.id)?.fits === false,
        );
        if (!overflowing.length) {
          show("sheetPageAlreadyFits");
          return;
        }
        const plans = [];
        for (const target of overflowing) {
          const result = await enqueue(() =>
            stillCurrent() ? continueCell(from, page.id, target.id) : null,
          );
          if (!stillCurrent()) return;
          plans.push(continuationPlan(target, result));
        }
        const draft = applySheetContinuations(sheet, page.id, plans);
        if (!draft) show("sheetContinueLimit");
        else if (!draft.continued)
          show(draft.oversized ? "sheetContinueOversized" : "sheetPageAlreadyFits");
        else {
          const message = continuationMessage(draft);
          const apply = button("sheetApplyContinuation", () => {
            if (!stillCurrent()) {
              show("sheetChangedWhileMeasuring");
              return;
            }
            measurements.delete(model);
            announcement = message;
            if (draft.oversized) announcement += ` ${t("sheetContinueOversized")}`;
            publishSheet(draft.sheet);
            host.querySelector('[data-sheet-action="sheetPageSetup"]')?.focus();
          });
          apply.classList.replace("secondary", "primary");
          paginationPreview.replaceChildren(node("p", "sheet-context", message));
          if (draft.oversized)
            paginationPreview.append(node("p", "sheet-context", t("sheetContinueOversized")));
          paginationPreview.append(apply);
        }
      } catch {
        if (stillCurrent()) show("sheetContinueFailed");
      } finally {
        paginate.disabled = false;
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
        appearance,
      );
    }
    host.append(surface);
    const viewportPosition = select.scrolls?.get(page.id);
    if (viewportPosition) [viewport.scrollLeft, viewport.scrollTop] = viewportPosition;
    function assessAll() {
      for (const item of page.cells) assess(item);
      updateFitSummary();
      updateFitPanel();
    }
    let assessFrame = 0;
    const reassess = () => {
      cancelAnimationFrame(assessFrame);
      assessFrame = requestAnimationFrame(() => {
        if (live?.paper === paper) assessAll();
      });
    };
    live = {
      model,
      sheet,
      page,
      paper,
      cacheKey,
      context,
      openWriter: () => writer?.open(),
      suspendWriter: () => writer?.suspend(),
      theme: (mode) =>
        cellAdapter?.setTheme?.(inspector.dataset.placement === "inline" ? "light" : mode),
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
        measurements.delete(model);
        scheduleRendering(model, 0);
      },
      focus() {
        if (select.writing === cell?.id && writer) writer.open();
        else (tiles.get(cell?.id) || navigator).focus({ preventScroll: true });
      },
      paint() {
        for (const item of page.cells) fillTile(item);
        reassess();
      },
      applyFit: reassess,
      setChecking(on) {
        board.dataset.checking = String(on);
        updateFitSummary();
      },
    };
    measurePaper();
    if (writer && select.writing === cell?.id) writer.open(restoreEditor);
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        measurePaper();
        writer?.layout();
        reassess();
      });
      observer.observe(viewport);
      observer.observe(host);
    }
    reassess();
    scheduleRendering(model, 0);
    if (action)
      controls
        .find((control) => control.dataset.sheetAction === action && !control.disabled)
        ?.focus({ preventScroll: true });
  }
  return {
    render,
    commitPendingDrafts,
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
