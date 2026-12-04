import { spriteIcon } from "../../ui/icons.mjs";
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
  sheetCheckFit: "quality",
  sheetContinueCell: "page",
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
const ZOOMS = ["fit", "0.5", "0.75", "1", "1.5"];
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
    typeset,
    measure,
    continueCell,
    cellEditor,
    supports = () => false,
    copyText,
  },
) {
  const selections = new WeakMap();
  // Markdown → the engine's rendering of it (typeset once, then cloned into tiles).
  const rendered = new Map();
  // Model → the last exact print measurement and the source it was taken from.
  const measurements = new WeakMap();
  let clipboardCell = null;
  let engineQueue = Promise.resolve();
  let renderTimer = 0;
  let measureTimer = 0;
  let cellAdapter = null;
  let observer = null;
  let live = null; // the tiles of the view on screen, for in-place updates
  let previous;
  let endDrag;
  // A redraw replaces the live region, so a message waits here for the next one.
  let announcement = "";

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
      const sheet = editableSheet(source);
      if (!sheet || current() !== model) return;
      const missing = sheet.pages.some((page) =>
        page.cells.some((cell) => cell.markdown?.trim() && !rendered.has(cell.markdown)),
      );
      if (missing) {
        void enqueue(async () => {
          if (current() !== model) return;
          let fragment;
          try {
            fragment = await renderSheet(source);
          } catch {
            return; // The captions stay; Preview and export report the error itself.
          }
          for (const page of sheet.pages) {
            for (const cell of page.cells) {
              const element = fragment?.querySelector(
                `[data-sheet-cell="${CSS.escape(String(cell.id))}"] > .folio-sheet-cell-content`,
              );
              if (element && cell.markdown?.trim()) {
                // Tiles are inert pictures of the cell: no IDs to collide, no live links.
                for (const named of element.querySelectorAll("[id]")) named.removeAttribute("id");
                // Heading permalinks are a screen affordance; print hides them, so does the tile.
                for (const anchor of element.querySelectorAll(".heading-anchor")) anchor.remove();
                element.className = "sheet-cell-render";
                element.dataset.typeset = "false";
                remember(cell.markdown, element);
              }
            }
          }
          if (live?.model === model) live.paint();
        });
      }
      scheduleMeasurement(model);
    }, delay);
  }

  function scheduleMeasurement(model, delay = 1200) {
    if (!measure || !supports("sheet.measure")) return;
    clearTimeout(measureTimer);
    measureTimer = setTimeout(() => {
      const source = model.content;
      if (measurements.get(model)?.source === source || current() !== model) return;
      void runMeasurement(model, source);
    }, delay);
  }

  function runMeasurement(model, source) {
    return enqueue(async () => {
      if (current() !== model || model.content !== source) return false;
      if (live?.model === model) live.setChecking(true);
      try {
        const report = await measure(source);
        const cells = new Map((report?.cells || []).map((item) => [item.cell, item]));
        measurements.set(model, { source, cells, report });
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
    const viewportScroll = host.querySelector(".sheet-grid-viewport");
    const viewportPosition = viewportScroll
      ? [viewportScroll.scrollLeft, viewportScroll.scrollTop]
      : null;
    const editing =
      cellAdapter && host.contains(document.activeElement) && document.activeElement.closest
        ? document.activeElement.closest(".codemirror-mount, .sheet-cell-source")
        : null;
    const restoreEditor = editing
      ? {
          cell: selections.get(model)?.cell,
          from: cellAdapter.selectionStart,
          to: cellAdapter.selectionEnd,
        }
      : null;
    const action =
      host.contains(document.activeElement) && document.activeElement.dataset.sheetAction;
    previous = { model, source, writable, locale };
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
    function publish(redraw = true, isolate = redraw) {
      if (!ready()) return false;
      const serialized = (source.startsWith("\uFEFF") ? "\uFEFF" : "") + serializeSheet(sheet);
      if (serialized !== source) {
        if (!apply(serialized, isolate)) return false;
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
      select.page = navigator.value;
      select.cell = null;
      select.placing = false;
      render(model, locale, true);
    });
    const toolbar = node("div", "sheet-toolbar");
    const history = node("div", "sheet-actions");
    const pageActions = node("div", "sheet-actions");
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
      pager.append(jump);
    }
    toolbar.append(pager);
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
            select.placing = false;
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
    const general = node("div", "sheet-form");
    const heading = node("header", "sheet-heading");
    heading.append(
      titleField("sheetTitle", sheet),
      titleField("sheetPageTitle", page, () => {
        navigator.options[pageIndex].textContent = pageLabel(page, pageIndex);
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
            status.textContent = t("sheetGridWouldCrop");
            return;
          }
          page.layout = { ...page.layout, page_size: size.value, ...next };
          select.sheetPageSetup = false;
          announcement = t("sheetGridApplied");
          publish();
          host.querySelector('[data-sheet-action="sheetPageSetup"]')?.focus();
        }),
      );
      gridActions.firstElementChild.classList.replace("secondary", "primary");
    }
    const settings = disclosure(
      "sheetPageSetup",
      "sheet-disclosure sheet-page-setup",
      setupGrid,
      gridError,
      advanced,
      gridActions,
      heading,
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
      if (!publish(false)) return;
      if (reset) reset.disabled = !subject.appearance;
      for (const item of page.cells) refreshCellAppearance(item);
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
    const zoom = ZOOMS.includes(select.zoom) ? select.zoom : "fit";
    paper.dataset.zoom = zoom;
    paper.style.aspectRatio = `${paperSize.width} / ${paperSize.height}`;
    paper.style.setProperty("--sheet-margin", String(layout.margin_mm ?? PRINT_DEFAULTS.margin));
    paper.style.setProperty("--sheet-gap", String(layout.gap_mm ?? PRINT_DEFAULTS.gap));
    if (zoom === "fit") {
      // Fit the width, but never draw a page larger than half again its printed size.
      paper.style.maxInlineSize = `${(paperSize.width * PX_PER_MM * 1.5).toFixed(0)}px`;
    } else {
      paper.style.inlineSize = `${(paperSize.width * PX_PER_MM * Number(zoom)).toFixed(0)}px`;
    }
    const measurePaper = () => {
      const width = paper.getBoundingClientRect().width;
      if (width > 0) paper.style.setProperty("--mm", `${(width / paperSize.width).toFixed(4)}px`);
    };
    if (page.title) {
      const pageTitle = node("p", "sheet-paper-title", page.title);
      pageTitle.dir = "auto";
      paper.append(pageTitle);
    }
    paper.append(canvas);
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
      if (
        !layout.rows.some((_, row) => layout.columns.some((_, column) => moveTarget(row, column)))
      ) {
        status.textContent = t("sheetNoMoveTargets");
        return;
      }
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
      if (!ready()) return;
      const added = newSheetCell(row, column);
      select.cell = added.id;
      page.cells.push(added);
      if (publish()) focusEditor();
    }
    function focusEditor() {
      if (cellAdapter) cellAdapter.focus();
      else host.querySelector(".sheet-cell-source")?.focus();
    }
    function focusSelectedTile() {
      host.querySelector('.sheet-cell-tile[aria-pressed="true"]')?.focus();
    }
    /** Copy keeps the whole cell (content, size, appearance) for pasting into another slot. */
    function copyCell(item, cut = false) {
      const { id: _id, ...copy } = structuredClone(item);
      clipboardCell = copy;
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
      select.cell = id;
      render(model, locale, true);
      [...host.querySelectorAll(".sheet-cell-tile")]
        .find((button) => button.dataset.sheetAction === id)
        ?.focus();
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
      if (!writable || placing || event.button !== 0) return;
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
      if (tile.markdown === markdown && tile.dataset.content !== "pending") return;
      let body;
      if (!markdown.trim()) {
        body = node("span", "sheet-cell-placeholder", t("sheetEmptyCell"));
        tile.dataset.content = "empty";
      } else if (rendered.has(markdown)) {
        body = rendered.get(markdown).cloneNode(true);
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
            remember(markdown, settled);
            assess(item);
          })
          .catch(() => {});
      }
    }
    function exactFit(item) {
      const measured = measurements.get(model);
      return measured && measured.source === model.content ? measured.cells.get(item.id) : null;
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
        () => {
          if (placing) return;
          if (item === cell) return;
          select.cell = item.id;
          render(model, locale, true);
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
        if (item !== cell) focusCell(item.id);
        focusEditor();
      });
      tile.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "F2") {
          event.preventDefault();
          if (item !== cell) focusCell(item.id);
          focusEditor();
          return;
        }
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && writable) {
          const key = event.key.toLowerCase();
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
    const inspector = node("section", "sheet-inspector");
    inspector.setAttribute("aria-label", t("sheetCellEditor"));
    const panelTitle = node("h2");
    titleContent(panelTitle, "sheetCellEditor", "pencil");
    const cellInfo = node(
      "p",
      "sheet-context",
      cell ? placementMessage(cell) : t("sheetEmptyPage"),
    );
    inspector.append(panelTitle, cellInfo);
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
      }
    });
    const board = node("section", "sheet-board");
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
          value === "fit" ? t("sheetZoomFit") : `${number.format(Number(value) * 100)}%`,
        ),
      ),
    );
    zoomChoice.value = zoom;
    zoomChoice.addEventListener("change", () => {
      select.zoom = zoomChoice.value;
      render(model, locale, true);
    });
    const checkFit = button("sheetCheckFit", () => {
      void runMeasurement(model, model.content);
    });
    checkFit.hidden = !(measure && supports("sheet.measure"));
    fitBar.append(fitSummary, checkFit, label("sheetZoom", zoomChoice));
    function updateFitSummary() {
      const measured = measurements.get(model);
      const fresh = measured && measured.source === model.content;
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
      board.append(boardHeader, boardHelp, settings, fitBar, viewport);
    }
    const sidebar = node("div", "sheet-sidebar");
    sidebar.append(inspector, appearance);
    const workspace = node("div", "sheet-workbench");
    workspace.append(board, sidebar);
    surface.append(toolbar, status, workspace);
    const fitPanel = node("div", "sheet-cell-fit");
    fitPanel.setAttribute("aria-live", "polite");
    if (cell) {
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
      const fieldLabel = node("span", "", t("sheetCellMarkdown"));
      field.append(fieldLabel, markdown);
      // Escape returns to the cell's tile, unless it has something else to close first:
      // a completion list, or a selection to collapse.
      const backToTile = (event) => {
        if (event.key !== "Escape" || event.altKey || event.ctrlKey || event.metaKey) return;
        const busy =
          document.querySelector(".cm-tooltip-autocomplete") ||
          (cellAdapter && cellAdapter.selectionStart !== cellAdapter.selectionEnd);
        if (busy) return;
        event.preventDefault();
        event.stopPropagation();
        tiles.get(cell.id)?.focus();
      };
      field.addEventListener("keydown", backToTile, true);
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
      markdown.addEventListener("input", () => updateCell(markdown.value));
      inspector.append(field);
      // The document editor itself, for one cell at a time: tiles stay cheap static renders.
      if (cellEditor) {
        try {
          cellAdapter = cellEditor(markdown, {
            onChange: () => {
              if (cellAdapter && !updateCell(cellAdapter.value)) cellAdapter.value = cell.markdown;
            },
            label: t("sheetCellMarkdown"),
            placeholder: t("sheetCellPlaceholder"),
          });
          cellAdapter?.setReadOnly?.(!writable);
        } catch {
          cellAdapter = null;
        }
        field.classList.toggle("sheet-cell-editor-rich", Boolean(cellAdapter));
        if (
          cellAdapter &&
          restoreEditor &&
          restoreEditor.cell === cell.id &&
          editableSheet(model.content)
        ) {
          cellAdapter.setSelectionRange(restoreEditor.from, restoreEditor.to);
          cellAdapter.focus({ preventScroll: true });
        }
      }
      if (writable) {
        const contentActions = node("div", "sheet-actions sheet-content-tools");
        function format(command, prefix, suffix = "") {
          if (cellAdapter?.runCommand) {
            cellAdapter.focus();
            cellAdapter.runCommand(command);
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
          button("sheetFormatHeading", () => format("heading", "## ")),
          button("sheetFormatBold", () => format("bold", "**", "**")),
          button("sheetFormatItalic", () => format("italic", "_", "_")),
          button("sheetFormatList", () => format("bullet-list", "- ")),
          button("sheetFormatNumbered", () => format("ordered-list", "1. ")),
          button("sheetFormatMath", () => format("math-inline", "$", "$")),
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
        inspector.append(contentActions);
      }
      inspector.append(fitPanel);
    }
    /** The selected cell's fit, with the way out when it does not fit its area. */
    function updateFitPanel() {
      if (!cell) return;
      const tile = tiles.get(cell.id);
      const state = tile?.dataset.fit;
      const exact = tile?.dataset.exact === "true";
      fitPanel.replaceChildren();
      fitPanel.dataset.state = state || "unknown";
      if (!state || state === "unknown" || state === "fits") {
        fitPanel.hidden = true;
        return;
      }
      fitPanel.hidden = false;
      const message = node("p", "sheet-context");
      message.append(
        node("strong", "", `${tile.querySelector(".sheet-fit-badge")?.textContent || ""}.`),
        ` ${t(state === "overflow" ? "sheetFitOverflowHelp" : "sheetFitShrunkHelp")}`,
      );
      fitPanel.append(message);
      if (writable && continueCell && supports("sheet.continue_cell") && !placing) {
        const next = button("sheetContinueCell", () => void continueSelected());
        if (state === "overflow") next.classList.replace("secondary", "primary");
        fitPanel.append(next);
      }
      if (!exact && measure && supports("sheet.measure")) {
        fitPanel.append(node("p", "sheet-context", t("sheetFitEstimate")));
      }
    }
    /**
     * Continue an overflowing cell on the pages after this one, cut at block boundaries.
     * The cuts and their fit come from the engine's print layout; the pieces are the cell's
     * own text, so joining them gives the original back, and the change is one undo step.
     */
    async function continueSelected() {
      const target = cell;
      const from = model.content;
      const original = target.markdown || "";
      status.textContent = t("sheetContinuing");
      let result;
      try {
        result = await enqueue(() => continueCell(from, page.id, target.id));
      } catch {
        status.textContent = t("sheetContinueFailed");
        return;
      }
      if (!ready() || model.content !== from || target.markdown !== original) {
        status.textContent = t("sheetChangedWhileMeasuring");
        return;
      }
      const pieces = Array.isArray(result?.pieces) ? result.pieces.map(String) : [];
      if (pieces.length < 2) {
        status.textContent = t("sheetContinueNotNeeded");
        return;
      }
      if (pieces.join("") !== original) {
        status.textContent = t("sheetContinueFailed");
        return;
      }
      const placement = cellPlacement(target);
      const ownLayout = JSON.stringify(page.layout ?? {});
      const ownAppearance = JSON.stringify(page.appearance ?? {});
      let at = pageIndex + 1;
      let added = 0;
      let cells = total;
      for (const piece of pieces.slice(1)) {
        let destination = sheet.pages[at];
        // A following untitled page with the same grid and a free slot takes the piece;
        // anything else gets a new page, so no other page's layout changes.
        const reusable =
          destination &&
          !destination.title &&
          JSON.stringify(destination.layout ?? {}) === ownLayout &&
          JSON.stringify(destination.appearance ?? {}) === ownAppearance &&
          canPlaceCell(placement, destination.cells, sheetLayout(sheet, destination));
        if (!reusable) {
          if (sheet.pages.length >= MAX_SHEET_PAGES) {
            render(model, locale, true);
            status.textContent = t("sheetContinueLimit");
            return;
          }
          destination = newSheetPage([]);
          if (page.layout) destination.layout = structuredClone(page.layout);
          if (page.appearance) destination.appearance = structuredClone(page.appearance);
          sheet.pages.splice(at, 0, destination);
          added += 1;
        }
        if (++cells > MAX_SHEET_CELLS) {
          render(model, locale, true);
          status.textContent = t("sheetContinueLimit");
          return;
        }
        destination.cells.push(
          newSheetCell(placement.row, placement.column, {
            row_span: placement.row_span,
            column_span: placement.column_span,
            markdown: piece,
            ...(target.appearance ? { appearance: structuredClone(target.appearance) } : {}),
          }),
        );
        at += 1;
      }
      target.markdown = pieces[0];
      measurements.delete(model);
      announcement = t("sheetContinued")
        .replace("%s", number.format(pieces.length - 1))
        .replace("%n", number.format(added));
      if (result.oversized?.length) announcement += ` ${t("sheetContinueOversized")}`;
      publish();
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
      const returnToCell = button("sheetReturnToCell", () => tiles.get(cell.id)?.focus());
      const shortcuts = node("p", "sheet-context", t("sheetPlacementHelp"));
      inspector.append(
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
    host.scrollTop = scroll;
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
      paper,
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
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        measurePaper();
        reassess();
      });
      observer.observe(paper);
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
    /** Follow the workspace's light or dark theme in the open cell editor. */
    setTheme(mode) {
      cellAdapter?.setTheme?.(mode);
    },
  };
}
