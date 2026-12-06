import { applySheetContinuations } from "./sheet-continuation.mjs";
import {
  APPEARANCE_BOOLEANS,
  APPEARANCE_CHOICES,
  APPEARANCE_NUMBERS,
  APPEARANCE_PRESETS,
  cellPlacement,
  editableSheet,
  inheritedAppearance,
  resetAppearance,
  serializeSheet,
  setAppearance,
  sheetCellCaption,
  sheetLayout,
} from "./sheet-source.mjs";

const PAGE_SIZES = ["A4", "A4 landscape", "A5", "A5 landscape", "Letter", "Letter landscape"];

function node(tag, name = "", text = "") {
  const element = document.createElement(tag);
  if (name) element.className = name;
  element.textContent = text;
  return element;
}

function option(value, text) {
  const element = node("option", "", text);
  element.value = value;
  return element;
}

/**
 * How a Sheet is published, edited in the Publishing Studio.
 *
 * The Editor owns the Sheet's content and logical structure; this panel owns its presentation:
 * page size, print type, alignment, borders and fitting, for the whole Sheet, one page or one
 * cell (an empty field inherits). It also checks the print fit and, on request, continues
 * overflowing cells onto following cells or pages. Every change goes through `apply`, so it
 * lands in the same document, history and file the Editor uses.
 */
export function createSheetDesign(host, { t, measure, continueCell, supports = () => false }) {
  const choices = new WeakMap();
  // Model → the last print measurement and the source it was taken from.
  const reports = new WeakMap();
  let queue = Promise.resolve();
  let mounted = null;

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function render({ model, apply, locale, editable = true, context = "" }) {
    mounted = { model, apply, locale, editable, context };
    const view = mounted;
    host.replaceChildren();
    const sheet = editableSheet(model.content);
    if (!sheet) {
      host.append(node("p", "studio-design-note", t("sheetInvalidSource")));
      return;
    }
    const number = new Intl.NumberFormat(locale);
    const select = choices.get(model) || {};
    choices.set(model, select);
    const page = sheet.pages.find(({ id }) => id === select.page) || sheet.pages[0];
    select.page = page.id;
    const cell = page.cells.find(({ id }) => id === select.cell) || page.cells[0];
    select.cell = cell?.id;
    const scope =
      select.scope === "page" || (select.scope === "cell" && cell) ? select.scope : "sheet";
    const status = node("p", "studio-design-status");
    status.setAttribute("role", "status");
    const isCurrent = () => mounted === view;
    const source = model.content;

    function publish(redraw = true) {
      if (!view.editable || mounted !== view) return false;
      const serialized = (source.startsWith("﻿") ? "﻿" : "") + serializeSheet(sheet);
      if (serialized !== model.content && apply(serialized, true) === false) return false;
      if (redraw) render(view);
      return true;
    }
    function field(key, control) {
      const element = node("label", "studio-design-field");
      element.append(node("span", "", t(key)), control);
      return element;
    }
    function pageLabel(item, index) {
      const label = `${t("sheetPage")} ${number.format(index + 1)}`;
      return item.title ? `${label} · ${item.title}` : label;
    }
    function cellLabel(item, index) {
      const place = cellPlacement(item);
      const caption = sheetCellCaption(item.markdown || "", 40) || t("sheetEmptyCell");
      return `${t("sheetCell")} ${number.format(index + 1)} · ${number.format(place.row + 1)}, ${number.format(place.column + 1)} · ${caption}`;
    }
    function group(titleKey, helpKey) {
      const section = node("section", "studio-design-group");
      section.append(node("h4", "", t(titleKey)));
      if (helpKey) section.append(node("p", "studio-design-help", t(helpKey)));
      return section;
    }

    // Which page, and which part of it, the settings below are for.
    const target = group("sheetDesignTarget");
    const pages = node("select");
    pages.dataset.designAction = "sheet-design-page";
    pages.append(...sheet.pages.map((item, index) => option(item.id, pageLabel(item, index))));
    pages.value = page.id;
    pages.addEventListener("change", () => {
      select.page = pages.value;
      select.cell = null;
      render(view);
    });
    const scopes = node("select");
    scopes.dataset.designAction = "sheet-design-scope";
    scopes.append(
      option("sheet", t("sheetScopeSheet")),
      option("page", t("sheetScopePage")),
      ...(cell ? [option("cell", t("sheetScopeCell"))] : []),
    );
    scopes.value = scope;
    scopes.addEventListener("change", () => {
      select.scope = scopes.value;
      render(view);
    });
    target.append(field("sheetPage", pages), field("sheetScope", scopes));
    if (scope === "cell") {
      const cells = node("select");
      cells.dataset.designAction = "sheet-design-cell";
      cells.append(...page.cells.map((item, index) => option(item.id, cellLabel(item, index))));
      cells.value = cell.id;
      cells.addEventListener("change", () => {
        select.cell = cells.value;
        render(view);
      });
      target.append(field("sheetCell", cells));
    }
    host.append(target);

    // Paper: the size the selected page is printed on.
    const paper = group("sheetDesignPaper");
    const size = node("select");
    size.dataset.designAction = "sheet-design-page-size";
    const layout = sheetLayout(sheet, page);
    const currentSize = layout.page_size || "A4";
    const sizes = PAGE_SIZES.includes(currentSize) ? PAGE_SIZES : [...PAGE_SIZES, currentSize];
    const sizeLabel = (value) => value.replace(/ landscape$/i, " · " + t("sheetLandscape"));
    size.append(...sizes.map((value) => option(value, sizeLabel(value))));
    size.value = currentSize;
    size.disabled = !view.editable;
    size.addEventListener("change", () => {
      page.layout = { ...page.layout, page_size: size.value };
      publish();
    });
    paper.append(field("sheetPageSize", size));
    if (view.editable && sheet.pages.length > 1) {
      const every = node("button", "button secondary compact", t("sheetPageSizeEverywhere"));
      every.type = "button";
      every.dataset.designAction = "sheet-design-size-everywhere";
      every.addEventListener("click", () => {
        for (const item of sheet.pages) item.layout = { ...item.layout, page_size: size.value };
        status.textContent = t("sheetPageSizeApplied");
        publish(false);
      });
      paper.append(every);
    }
    host.append(paper);

    // Type and cell styling for the chosen scope; an empty field inherits.
    const subject = scope === "cell" ? cell : scope === "page" ? page : sheet;
    const inherited = inheritedAppearance(sheet, page, scope);
    const own = subject.appearance || {};
    const styling = group("sheetAppearance", "sheetAppearanceHelp");
    const presets = node("div", "studio-design-actions");
    const fields = node("div", "studio-design-fields");
    let reset;
    function changed() {
      if (!publish(false)) return;
      if (reset) reset.disabled = !subject.appearance;
    }
    for (const [key, range] of Object.entries(APPEARANCE_NUMBERS)) {
      const control = node("input");
      control.type = "number";
      control.dir = "ltr";
      control.dataset.designAction = "appearance_" + key;
      Object.assign(control, { min: range.min, max: range.max, step: range.step });
      control.value = own[key] ?? "";
      control.placeholder = inherited[key] === undefined ? "" : String(inherited[key]);
      control.readOnly = !view.editable;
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
        changed();
      });
      fields.append(field("sheetField_" + key, control));
    }
    function choice(key, values) {
      const control = node("select");
      control.dataset.designAction = "appearance_" + key;
      const shown = inherited[key] === undefined ? "" : ` (${t("sheetValue_" + inherited[key])})`;
      control.append(
        option("", t("sheetInherit") + shown),
        ...values.map((value) => option(String(value), t("sheetValue_" + value))),
      );
      control.value = own[key] === undefined ? "" : String(own[key]);
      control.disabled = !view.editable;
      control.addEventListener("change", () => {
        const value = control.value;
        setAppearance(subject, key, value === "true" ? true : value === "false" ? false : value);
        changed();
      });
      fields.append(field("sheetField_" + key, control));
    }
    for (const [key, values] of Object.entries(APPEARANCE_CHOICES)) choice(key, values);
    for (const key of APPEARANCE_BOOLEANS) choice(key, [true, false]);
    if (view.editable) {
      for (const name of Object.keys(APPEARANCE_PRESETS)) {
        const preset = node("button", "button secondary compact", t("sheetPreset_" + name));
        preset.type = "button";
        preset.dataset.designAction = "sheetPreset_" + name;
        preset.addEventListener("click", () => {
          for (const [key, value] of Object.entries(APPEARANCE_PRESETS[name]))
            setAppearance(subject, key, value);
          publish();
        });
        presets.append(preset);
      }
      reset = node("button", "button secondary compact", t("sheetResetAppearance"));
      reset.type = "button";
      reset.dataset.designAction = "sheetResetAppearance";
      reset.disabled = !subject.appearance;
      reset.addEventListener("click", () => {
        resetAppearance(subject);
        publish();
      });
      presets.append(reset);
    }
    styling.append(presets, fields);
    host.append(styling);

    // Print fit: measured on request, as the PDF will lay the Sheet out.
    if (measure && supports("sheet.measure")) {
      const fit = group("sheetFitTitle", "sheetFitStudioHelp");
      const summary = node("div", "studio-design-fit");
      summary.setAttribute("aria-live", "polite");
      const check = node("button", "button secondary compact", t("sheetCheckFit"));
      check.type = "button";
      check.dataset.designAction = "sheetCheckFit";
      const actions = node("div", "studio-design-actions");
      actions.append(check);
      fit.append(actions, summary);
      host.append(fit);
      const showReport = () => {
        const measured = reports.get(model);
        summary.replaceChildren();
        if (measured?.source !== model.content || measured.context !== view.context) return;
        const report = measured.report || {};
        const overflowing = (report.cells || []).filter((item) => item.fits === false);
        const shrunk = (report.cells || []).filter(
          (item) => item.fits !== false && item.fitted_pt < item.base_pt - 0.01,
        );
        const message = overflowing.length
          ? t("sheetFitPrintOverflow").replace("%s", number.format(overflowing.length))
          : shrunk.length
            ? t("sheetFitPrintShrunk").replace("%s", number.format(shrunk.length))
            : t("sheetFitPrintOk");
        const line = node("p", "", message);
        summary.dataset.state = overflowing.length ? "overflow" : "ok";
        summary.append(line);
        if (!overflowing.length) return;
        const list = node("ul", "studio-design-fit-list");
        for (const item of overflowing) {
          const at = sheet.pages.findIndex(({ id }) => id === item.page_id);
          const owner = sheet.pages[at];
          const index = owner?.cells.findIndex(({ id }) => id === item.cell) ?? -1;
          if (!owner || index < 0) continue;
          const entry = node(
            "li",
            "",
            `${pageLabel(owner, at)} · ${cellLabel(owner.cells[index], index)}`,
          );
          entry.dataset.page = owner.id;
          entry.dataset.cell = item.cell;
          list.append(entry);
        }
        summary.append(list);
        const here = overflowing.some((item) => item.page_id === page.id);
        if (here && view.editable && continueCell && supports("sheet.continue_cell")) {
          const continuePage = node("button", "button primary compact", t("sheetContinuePage"));
          continuePage.type = "button";
          continuePage.dataset.designAction = "sheetContinuePage";
          continuePage.addEventListener("click", () => void continueOverflow(continuePage));
          summary.append(
            node("p", "studio-design-help", t("sheetContinueStudioHelp")),
            continuePage,
          );
        }
      };
      async function runCheck() {
        const from = model.content;
        check.disabled = true;
        summary.replaceChildren(node("p", "", t("sheetFitChecking")));
        try {
          const report = await enqueue(() => measure(from));
          if (!isCurrent() || model.content !== from) return;
          reports.set(model, { source: from, context: view.context, report });
          showReport();
        } catch {
          if (isCurrent()) summary.replaceChildren(node("p", "", t("sheetContinueFailed")));
        } finally {
          check.disabled = false;
        }
      }
      async function continueOverflow(trigger) {
        const from = model.content;
        const measured = reports.get(model);
        if (measured?.source !== from) return;
        trigger.disabled = true;
        status.textContent = t("sheetPlanningContinuation");
        try {
          const plans = [];
          const overflowing = page.cells.filter((item) =>
            measured.report.cells?.some((entry) => entry.cell === item.id && entry.fits === false),
          );
          for (const item of overflowing) {
            const result = await enqueue(() => continueCell(from, page.id, item.id));
            if (!isCurrent() || model.content !== from) {
              status.textContent = t("sheetChangedWhileMeasuring");
              return;
            }
            plans.push({ cellId: item.id, pieces: result?.pieces, oversized: result?.oversized });
          }
          const draft = applySheetContinuations(sheet, page.id, plans);
          if (!draft) status.textContent = t("sheetContinueLimit");
          else if (!draft.continued)
            status.textContent = t(
              draft.oversized ? "sheetContinueOversized" : "sheetPageAlreadyFits",
            );
          else {
            const serialized = (source.startsWith("﻿") ? "﻿" : "") + serializeSheet(draft.sheet);
            if (apply(serialized, true) === false) return;
            reports.delete(model);
            render(view);
            mounted.announce(
              t("sheetContinuationResult")
                .replace("%s", number.format(draft.continued))
                .replace("%n", number.format(draft.added)) +
                (draft.oversized ? ` ${t("sheetContinueOversized")}` : ""),
            );
          }
        } catch {
          if (isCurrent()) status.textContent = t("sheetContinueFailed");
        } finally {
          trigger.disabled = false;
        }
      }
      check.addEventListener("click", () => void runCheck());
      showReport();
    }
    host.append(status);
    view.announce = (message) => {
      status.textContent = message;
    };
  }

  return {
    render,
    /** The panel's model changed outside it (undo in the Editor, another file). */
    forget(model) {
      reports.delete(model);
    },
  };
}
