import { Facet, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
import { editorDialog } from "./editor-dialog.mjs";
import { mathNotation } from "./math-notation.mjs";
import { mathToolArt } from "./math-tool-art.mjs";
import {
  fenceOptions,
  fences,
  limitModes,
  mathAtoms,
  mathCalls,
  mathGrids,
  mathSections,
  mathTools,
  slotNames,
} from "./math-catalog.mjs";
import {
  formulaInput,
  formulaSyntax,
  mathGridLimit,
  mathSourceLimit,
  mathStructure,
  mathText,
  readMath,
  writeMath,
} from "./math-model.mjs";

import {
  formulaPreview,
  formulaSource,
  loadFormula,
  macroUses,
  mathMacroLimit,
  renameMacro,
  reusableLabel,
  reusableName,
  validFormulaSize,
} from "./math-formula.mjs";

const limitOperators = new Set([
  "int",
  "iint",
  "iiint",
  "oint",
  "sum",
  "prod",
  "coprod",
  "lim",
  "limsup",
  "liminf",
  "bigcup",
  "bigcap",
  "max",
  "min",
  "sup",
  "inf",
]);

export const mathRenderer = Facet.define({ combine: (values) => values[0] || null });

export function mathMarkup(expression, display) {
  return display ? "$$\n" + expression + "\n$$" : "$" + expression + "$";
}

export function openMathEditor(
  view,
  { display, expression, originalMarkup, trigger, apply: commit },
) {
  if (view.state.readOnly) return false;
  const renderer = view.state.facet(mathRenderer);
  const fa = document.documentElement.lang.startsWith("fa");
  const t = (en, persian) => (fa ? persian : en);
  const panel = editorDialog(
    view,
    display ? t("Display equation", "فرمول مستقل") : t("Inline equation", "فرمول درون‌متنی"),
    {
      returnFocus: trigger,
      hasDraft: () => formulaSource(draft) !== initial || sourceDirty || Boolean(definitionEdit),
    },
  );
  panel.dialog.classList.add("cm-editor-workspace", "cm-math-dialog");

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, action, glyph = label) {
    const control = element("button", "button secondary", glyph);
    control.type = "button";
    control.title = control.ariaLabel = label;
    control.addEventListener("click", action);
    return control;
  }

  let draft = loadFormula(expression.trim());
  const history = draftHistory(draft);
  const focusFields = new WeakMap();
  const initial = formulaSource(draft);
  let active;
  let equationAnchor;
  let definitionEdit = null;
  let viewScale = 1;
  let selected = null;
  let revision = 0;
  let timer;
  let sourceDirty = false;
  let sourceRevision = 0;

  const actions = element("div", "cm-formula-actions");
  const undo = button(t("Undo", "واگردانی"), () => travel(false));
  const redo = button(t("Redo", "انجام دوباره"), () => travel(true));
  actions.append(undo, redo);

  const editor = element("div", "cm-formula-workspace");
  const palette = element("section", "cm-formula-palette");
  const filters = element("div", "cm-formula-filters");
  const search = element("input");
  search.type = "search";
  search.placeholder = search.ariaLabel = t(
    "Find symbols and structures",
    "جست‌وجوی نماد و ساختار",
  );
  let category = "essentials";
  const categories = element("div", "cm-math-categories");
  categories.setAttribute("role", "group");
  categories.ariaLabel = t("Tool category", "دستهٔ ابزار");
  for (const [id, label] of Object.entries(mathSections)) {
    const toolGroup = button(t(...label), () => {
      category = id;
      search.value = "";
      showTools();
    });
    toolGroup.dataset.category = id;
    categories.append(toolGroup);
  }
  filters.append(search, categories);
  const quick = element("div", "cm-math-templates cm-math-quick");
  quick.setAttribute("role", "group");
  quick.ariaLabel = t("Common equation tools", "ابزارهای پرکاربرد فرمول");
  const tools = element("div", "cm-math-templates");
  tools.setAttribute("role", "group");
  tools.ariaLabel = t("Formula tools", "ابزارهای فرمول");
  const library = element("details", "cm-editor-source cm-math-library");
  library.append(
    element("summary", "", t("Find symbols and structures", "یافتن نماد و ساختار")),
    filters,
    tools,
  );
  const toolsBar = element("div", "cm-math-toolbar");
  toolsBar.append(quick, actions);
  palette.append(toolsBar, library);

  const work = element("section", "cm-formula-parts");
  work.dir = "ltr";
  work.setAttribute("role", "region");
  work.ariaLabel = t("Editable equation", "فرمول قابل ویرایش");
  const viewTools = element("div", "cm-math-view-tools");
  const zoomStatus = element("output", "", "100%");
  zoomStatus.ariaLabel = t("Equation editing zoom", "بزرگ‌نمایی ویرایش فرمول");
  const smaller = button(
    t("Zoom out equation", "کوچک‌نمایی فرمول"),
    () => scaleView(viewScale / 1.25),
    "−",
  );
  const larger = button(
    t("Zoom in equation", "بزرگ‌نمایی فرمول"),
    () => scaleView(viewScale * 1.25),
    "+",
  );
  const resetScale = button(
    t("Reset equation zoom", "بازنشانی بزرگ‌نمایی فرمول"),
    () => scaleView(1),
    "1:1",
  );
  viewTools.append(smaller, zoomStatus, larger, resetScale);
  function scaleView(scale) {
    viewScale = Math.max(0.5, Math.min(2, scale));
    work.style.setProperty("--math-view-scale", String(viewScale));
    zoomStatus.value = Math.round(viewScale * 100) + "%";
    smaller.disabled = viewScale <= 0.5;
    larger.disabled = viewScale >= 2;
  }
  const context = element("section", "cm-formula-context");
  context.setAttribute("aria-label", t("Selection properties", "ویژگی‌های بخش انتخاب‌شده"));
  const compare = element("details", "cm-editor-source cm-formula-compare");
  compare.append(element("summary", "", t("Compare MathJax output", "مقایسهٔ خروجی MathJax")));
  const preview = element("div", "cm-math-dialog-preview");
  preview.ariaLabel = t("Equation preview", "پیش‌نمایش فرمول");
  const notice = element(
    "p",
    "cm-formula-source-note",
    t(
      "This equation uses TeX that the visual editor cannot represent. Its source is preserved.",
      "این فرمول شامل دستورهایی است که در ویرایشگر بصری قابل نمایش نیستند. کد آن حفظ شده است.",
    ),
  );
  const macros = element("details", "cm-editor-source cm-formula-macros");
  const macroSummary = element(
    "summary",
    "",
    t("Reusable expressions", "عبارت‌های قابل استفادهٔ مجدد"),
  );
  const macroFields = element("div", "cm-formula-macro-fields");
  macros.append(macroSummary, macroFields);
  compare.append(preview);
  const extras = element("div", "cm-math-extras");
  const fieldBar = element("div", "cm-math-field-bar");
  fieldBar.append(context, viewTools);
  editor.append(work, fieldBar, notice, extras);

  const code = element("details", "cm-editor-source cm-math-source");
  code.append(element("summary", "", t("Import or view TeX", "ورود یا مشاهدهٔ TeX")));
  const currentCode = element("textarea", "cm-source-current");
  currentCode.rows = 2;
  currentCode.dir = "ltr";
  currentCode.readOnly = true;
  const currentLabel = element("label", "", t("Current TeX", "TeX فعلی"));
  currentLabel.append(currentCode);
  const input = element("textarea", "cm-source-import");
  input.rows = 3;
  input.dir = "ltr";
  input.maxLength = mathSourceLimit;
  input.spellcheck = false;
  const importLabel = element("label", "", t("TeX to import", "TeX برای ورود"));
  importLabel.append(input);
  input.placeholder = t("Paste TeX here", "کد TeX را اینجا بچسبانید");
  const codeStatus = element("p");
  codeStatus.setAttribute("role", "status");
  const importSource = button(t("Import TeX", "ورود TeX"), async () => {
    const candidate = formulaInput(input.value);
    if (!candidate || !formulaSyntax(candidate, display)) {
      codeStatus.textContent = t(
        "Enter valid TeX for this equation format.",
        "کد معتبر TeX را مطابق نوع فرمول وارد کنید.",
      );
      return;
    }
    const candidateDraft = loadFormula(candidate);
    const candidatePreview = formulaPreview(candidateDraft);
    if (!candidatePreview) {
      codeStatus.textContent = t(
        "This TeX needs document-level processing. The previous equation is intact.",
        "این کد TeX به پردازش در سطح سند نیاز دارد. فرمول قبلی حفظ شد.",
      );
      return;
    }
    const inputRevision = sourceRevision;
    const version = ++revision;
    clearTimeout(timer);
    importSource.disabled = true;
    panel.apply.disabled = true;
    const rendered = await render(candidatePreview, version);
    importSource.disabled = false;
    if (version !== revision || !panel.dialog.open) return;
    if (inputRevision !== sourceRevision) {
      updatePreview();
      return;
    }
    if (!rendered) {
      codeStatus.textContent = t(
        "TeX could not be rendered. The previous equation is intact.",
        "امکان نمایش TeX نبود. فرمول قبلی حفظ شد.",
      );
      updatePreview();
      return;
    }
    draft = candidateDraft;
    definitionEdit = null;
    input.value = "";
    sourceDirty = false;
    importSource.disabled = true;
    codeStatus.textContent = t("TeX imported.", "کد TeX وارد شد.");
    redraw();
    changed();
  });
  const copy = button(t("Copy current TeX", "کپی TeX فعلی"), async () => {
    const value = formulaSource(draft);
    try {
      await navigator.clipboard.writeText(value);
      codeStatus.textContent = t("Copied.", "کپی شد.");
    } catch {
      currentCode.select();
      codeStatus.textContent = t(
        "Clipboard unavailable. You can select and copy the source.",
        "دسترسی به کلیپ‌بورد ممکن نیست. می‌توانید کد را انتخاب و کپی کنید.",
      );
    }
  });
  const codeActions = element("div", "cm-formula-actions");
  codeActions.append(importSource, copy);
  importSource.disabled = true;
  code.append(currentLabel, importLabel, codeActions, codeStatus);
  const optionalPanels = [macros, compare, code];
  extras.append(...optionalPanels);
  for (const detail of optionalPanels) {
    detail.addEventListener("toggle", () => {
      if (!detail.open) return;
      for (const other of optionalPanels) if (other !== detail) other.open = false;
      if (detail === macros) drawMacros();
    });
  }
  input.addEventListener("input", () => {
    sourceDirty = Boolean(input.value.trim());
    sourceRevision += 1;
    codeStatus.textContent = "";
    importSource.disabled = !input.value.trim();
  });

  async function render(
    source,
    version,
    isCurrent = () => version === revision,
    asDisplay = display,
  ) {
    const staging = element("div");
    const formula = element(
      "span",
      "math " + (asDisplay ? "display" : "inline"),
      mathMarkup(source, asDisplay),
    );
    staging.append(formula);
    try {
      const result = await renderer?.(staging, {
        isCurrent: () => panel.dialog.open && isCurrent(),
      });
      if (result?.failed || formula.dataset.mathError === "true") return null;
      return formula;
    } catch {
      return null;
    }
  }

  function updatePreview() {
    clearTimeout(timer);
    const version = ++revision;
    const source = formulaSource(draft).trim();
    panel.apply.disabled = true;
    panel.message.textContent = "";
    if (definitionEdit) {
      undo.disabled = redo.disabled = true;
      panel.message.textContent = t(
        "Save or cancel the expression edit.",
        "ویرایش عبارت را ذخیره یا لغو کنید.",
      );
      return;
    }
    if (!source) {
      preview.replaceChildren();
      return;
    }
    const renderSource = formulaPreview(draft)?.trim();
    if (!renderSource || !formulaSyntax(source, display) || !formulaSyntax(renderSource, display)) {
      panel.message.textContent = draft.nodes
        ? t("Check the formula fields and size.", "مقادیر و اندازهٔ فرمول را بررسی کنید.")
        : t(
            "This TeX needs document-level processing. Its source is preserved.",
            "این کد TeX به پردازش در سطح سند نیاز دارد. کد آن حفظ شده است.",
          );
      return;
    }
    timer = setTimeout(async () => {
      const rendered = await render(renderSource, version);
      if (!panel.dialog.open || version !== revision) return;
      if (!rendered) {
        panel.message.textContent = t(
          "Check the formula before applying.",
          "پیش از اعمال، فرمول را بررسی کنید.",
        );
        return;
      }
      preview.replaceChildren(rendered);
      panel.apply.disabled = false;
    }, 90);
  }

  function changed(group) {
    history.record(draft, group);
    panel.dirty.hidden = formulaSource(draft) === initial;
    undo.disabled = !history.canUndo;
    redo.disabled = !history.canRedo;
    currentCode.value = formulaSource(draft);
    updatePreview();
  }

  function travel(forward) {
    if (definitionEdit) return;
    const value = history.step(forward);
    if (!value) return;
    const fields = [...work.querySelectorAll(".cm-formula-input")];
    const position = Math.max(0, fields.indexOf(equationAnchor?.field));
    const offset = equationAnchor?.field.selectionStart;
    draft = value;
    redraw();
    changed();
    const next =
      work.querySelectorAll(".cm-formula-input")[position] || work.querySelector("input");
    (next || input).focus();
    if (next && offset !== null && offset !== undefined)
      next.setSelectionRange(
        Math.min(offset, next.value.length),
        Math.min(offset, next.value.length),
      );
  }

  function changeContext(target) {
    if (
      selected?.node === target?.node &&
      selected?.row === target?.row &&
      selected?.col === target?.col
    )
      return;
    selected?.surface.classList.remove("cm-notation-selected");
    selected = target;
    selected?.surface.classList.add("cm-notation-selected");
    drawContext();
  }

  function setActive(field, sequence, item, owner) {
    active?.field.classList.remove("cm-formula-active");
    active = { field, sequence, item };
    if (work.contains(field)) equationAnchor = active;
    field.classList.add("cm-formula-active");
    changeContext(owner);
  }

  function plainField(value, title, change, notation = false) {
    const field = element("input", notation ? "cm-formula-input" : "");
    field.ariaLabel = title;
    field.spellcheck = false;
    field.dir = notation ? "ltr" : "auto";
    field.value = value;
    const size = () => {
      field.size = Math.min(80, Math.max(1, field.value.length));
      field.toggleAttribute("data-empty", !field.value.trim());
    };
    size();
    field.maxLength = mathSourceLimit;
    field.addEventListener("input", () => {
      change(field.value, field);
      size();
    });
    field.addEventListener("blur", () => history.endGroup());
    return field;
  }

  function slot(title, nodes, owner) {
    const region = element("span", "cm-formula-slot");
    region.append(sequenceView(nodes, title, owner));
    return region;
  }

  function nodeName(item) {
    const entry =
      item.kind === "call"
        ? mathCalls.get(item.key)
        : item.kind === "grid"
          ? mathGrids.get(item.key)
          : item.kind === "atom"
            ? mathAtoms.get(item.source)
            : null;
    if (item.kind === "call" && item.key === "sqrt" && item.optional)
      return t("Indexed root", "ریشهٔ درجهٔ دلخواه");
    if (entry) return t(...entry.name);
    if (item.kind === "fence") {
      const pair = fences.find(([left, right]) => left === item.left && right === item.right);
      return pair ? t(...pair.slice(2)) : t("Delimiters", "جداکننده‌ها");
    }
    if (item.kind === "script") return t(...slotNames[item.key === "^" ? "exponent" : "subscript"]);
    return item.kind === "macro-use" ? reusableLabel(item.name) : t("Group", "گروه");
  }

  function sequenceView(sequence, title, owner) {
    const row = element("span", "cm-formula-sequence");
    const label = (key) => t(...slotNames[key]);
    function fieldOf(item, boundary = sequence.length > 1) {
      const field = plainField(
        item.value,
        title,
        (value, input) => {
          const previous = item.value;
          item.value = value;
          if (!validFormulaSize(draft)) {
            input.value = item.value = previous;
            return;
          }
          changed(input);
        },
        true,
      );
      if (boundary) field.classList.add("cm-formula-boundary");
      field.addEventListener("focus", () => setActive(field, sequence, item, owner));
      focusFields.set(item, field);
      return field;
    }
    for (let i = 0; i < sequence.length; i++) {
      const item = sequence[i];
      if (item.kind === "text") {
        row.append(fieldOf(item));
        continue;
      }
      if (item.kind === "script") {
        const scripts = element("span", "cm-notation-scripts");
        scripts.append(structureOf(item));
        const next = sequence[i + 2];
        if (!sequence[i + 1]?.value.trim() && next?.kind === "script" && next.key !== item.key) {
          const boundary = fieldOf(sequence[i + 1]);
          boundary.classList.add("cm-notation-between-scripts");
          scripts.append(boundary, structureOf(next));
          i += 2;
        }
        row.append(scripts);
        continue;
      }
      row.append(structureOf(item));
    }
    return row;

    function structureOf(item) {
      const structure = element("span", "cm-notation-structure");
      const name = nodeName(item);
      structure.ariaLabel = structure.title = name;
      const target = { sequence, node: item, surface: structure };
      const isSymbol = item.kind === "atom" || item.kind === "macro-use";
      structure.tabIndex =
        isSymbol && !limitModes.slice(1).some(([key]) => key === item.source) ? 0 : -1;
      structure.setAttribute("role", isSymbol ? "button" : "group");
      structure.addEventListener("pointerdown", (event) => {
        if (
          event.button !== 0 ||
          event.target.closest("input") ||
          event.target.closest(".cm-notation-structure") !== structure
        )
          return;
        event.preventDefault();
        structure.focus({ preventScroll: true });
        changeContext(target);
      });
      structure.addEventListener("focus", () => changeContext(target));
      structure.addEventListener("keydown", (event) => {
        if (event.target !== structure) return;
        if (["Backspace", "Delete"].includes(event.key)) {
          event.preventDefault();
          removeStructure(target);
        }
      });

      let args = [];
      let optional;
      let caption = name;
      if (item.kind === "call") {
        const entry = mathCalls.get(item.key);
        caption = entry.glyph;
        args = item.args.map((arg, index) => {
          const key = entry.slots[index];
          if (Array.isArray(arg)) return slot(label(key), arg, target);
          if (key !== "text") return null;
          const field = plainField(
            arg,
            label(key),
            (value, input) => {
              const previous = item.args[index];
              item.args[index] = value;
              if (!validFormulaSize(draft)) {
                input.value = item.args[index] = previous;
                return;
              }
              changed(input);
            },
            true,
          );
          field.addEventListener("focus", () => changeContext(target));
          return field;
        });
        if (item.optional) optional = slot(label(entry.optional), item.optional, target);
      } else if (item.kind === "grid") args = [gridView(item, target)];
      else if (item.kind === "atom") {
        caption = mathAtoms.get(item.source)?.glyph || item.source;
        if (limitOperators.has(item.source.slice(1)))
          structure.classList.add("cm-notation-operator");
        if (limitModes.slice(1).some(([key]) => item.source === key))
          structure.classList.add("cm-notation-modifier");
      } else if (item.body) {
        args = [
          slot(
            item.kind === "script"
              ? label(item.key === "^" ? "exponent" : "subscript")
              : label("expression"),
            item.body,
            target,
          ),
        ];
        if (item.kind === "script")
          structure.classList.add(item.key === "^" ? "cm-notation-sup" : "cm-notation-sub");
      }
      const notation = mathNotation(item, args, optional, { create: element, caption });
      structure.append(notation);
      if (item.kind === "macro-use") {
        structure.classList.add("cm-notation-reference");
        const expanded = formulaPreview({ nodes: [item], definitions: draft.definitions })?.trim();
        if (expanded) {
          queueMicrotask(async () => {
            if (!structure.isConnected || !panel.dialog.open) return;
            const formula = await render(expanded, revision, () => structure.isConnected, false);
            if (formula?.querySelector("mjx-container") && structure.isConnected)
              notation.replaceChildren(formula);
          });
        }
      }
      return structure;
    }
  }

  function gridView(node, target) {
    const rows = element("span", "cm-formula-grid-rows");
    const columnStyles = node.alignment && [...node.alignment.matchAll(/(\|*)([lcr])/g)];
    const width = columnStyles?.length || Math.max(...node.rows.map((row) => row.length));
    rows.style.setProperty("--math-columns", String(width));
    node.rows.forEach((row, rowIndex) => {
      const line = element("span", "cm-formula-grid-row");
      row.forEach((cell, colIndex) => {
        const content = slot(
          t(
            "Row " + (rowIndex + 1) + ", column " + (colIndex + 1),
            "سطر " + (rowIndex + 1) + "، ستون " + (colIndex + 1),
          ),
          cell,
          { ...target, row: rowIndex, col: colIndex },
        );
        if (columnStyles) {
          content.dataset.alignment = columnStyles[colIndex]?.[2];
          if (columnStyles[colIndex]?.[1]) content.dataset.divider = "";
          if (colIndex === width - 1 && node.alignment.endsWith("|"))
            content.dataset.lastDivider = "";
        }
        line.append(content);
      });
      for (let i = row.length; i < width; i++) line.append(element("span"));
      rows.append(line);
    });
    return rows;
  }

  function removeStructure({ sequence, node }) {
    const index = sequence.indexOf(node);
    if (index < 1) return;
    const previous = sequence[index - 1];
    const next = sequence[index + 1];
    previous.value += next.value;
    sequence.splice(index, 2);
    redraw(previous);
    changed();
  }

  function drawContext() {
    context.replaceChildren();
    context.toggleAttribute("data-empty", !selected);
    if (!selected) return;
    const target = selected;
    const { sequence, node } = target;
    const index = sequence.indexOf(node);
    const controls = element("div", "cm-formula-actions");
    context.append(element("strong", "", nodeName(node)), controls);
    function rerender(focus = sequence[index + 1]) {
      redraw(focus);
      changed();
    }
    if (node.kind === "call") {
      const entry = mathCalls.get(node.key);
      if (entry.optional) {
        const label = t(...slotNames[entry.optional]);
        controls.append(
          button(
            node.optional
              ? t("Remove " + label, "حذف " + label)
              : t("Add " + label, "افزودن " + label),
            () => {
              node.optional = node.optional ? null : [mathText()];
              rerender(node.optional?.[0] || node.args.find(Array.isArray)?.[0]);
            },
          ),
        );
      }
      entry.slots.forEach((key, i) => {
        if (!["color", "length"].includes(key)) return;
        const title = t(...slotNames[key]);
        const wrapper = element("label", "", title);
        const applyValue = (value, field) => {
          node.args[i] = value;
          const mark = target.surface.querySelector(".cm-notation-call");
          if (mark && key === "color")
            mark.style[node.key === "textcolor" ? "color" : "backgroundColor"] =
              /^(?:[a-z]+|#[0-9a-f]{3}(?:[0-9a-f]{3})?)$/i.test(value) ? value : "";
          changed(field);
        };
        if (key === "color") {
          const values = ["black", "white", "red", "blue", "green", "orange", "purple", "gray"];
          const descriptions = ["سیاه", "سفید", "قرمز", "آبی", "سبز", "نارنجی", "بنفش", "خاکستری"];
          const select = element("select");
          select.ariaLabel = title;
          values.forEach((value, index) =>
            select.add(new Option(fa ? descriptions[index] : value, value)),
          );
          if (!values.includes(node.args[i])) select.add(new Option(node.args[i], node.args[i]));
          select.value = node.args[i];
          select.addEventListener("change", () => applyValue(select.value, select));
          wrapper.append(select);
        } else {
          const match = /^([+-]?[0-9.]+)([a-z]+)$/.exec(node.args[i]);
          const amount = element("input");
          amount.type = "number";
          amount.step = "any";
          amount.value = match?.[1] || 1;
          amount.ariaLabel = title;
          const units = element("select");
          units.ariaLabel = t("Unit", "واحد");
          for (const unit of ["em", "ex", "mu", "pt", "px", "in", "cm", "mm"])
            units.add(new Option(unit, unit));
          units.value = match?.[2] || "em";
          const update = () => applyValue(amount.value + units.value, amount);
          amount.addEventListener("change", update);
          units.addEventListener("change", update);
          wrapper.append(amount, units);
        }
        controls.append(wrapper);
      });
    }
    if (node.kind === "fence") {
      for (const [side, label, index] of [
        ["left", t("Left delimiter", "جداکنندهٔ چپ"), 0],
        ["right", t("Right delimiter", "جداکنندهٔ راست"), 1],
      ]) {
        const select = element("select");
        select.ariaLabel = label;
        for (const pair of fenceOptions) select.add(new Option(t(...pair.slice(2)), pair[index]));
        select.value = node[side];
        select.addEventListener("change", () => {
          node[side] = select.value;
          rerender(node.body[0]);
        });
        controls.append(select);
      }
    }
    if (node.kind === "grid") {
      const columns =
        node.alignment?.replaceAll("|", "").length ||
        Math.max(...node.rows.map((row) => row.length));
      if (node.alignment && target.col !== undefined) {
        const token = [...node.alignment.matchAll(/[lcr]/g)][target.col];
        const alignment = element("select");
        alignment.ariaLabel = t("Column alignment", "تراز ستون");
        for (const [key, en, fa] of [
          ["l", "Left", "چپ"],
          ["c", "Center", "وسط"],
          ["r", "Right", "راست"],
        ])
          alignment.add(new Option(t(en, fa), key));
        alignment.value = token[0];
        alignment.addEventListener("change", () => {
          node.alignment =
            node.alignment.slice(0, token.index) +
            alignment.value +
            node.alignment.slice(token.index + 1);
          rerender(node.rows[target.row][target.col][0]);
        });
        const divider = element("input");
        divider.type = "checkbox";
        divider.checked = node.alignment[token.index - 1] === "|";
        divider.addEventListener("change", () => {
          const left = node.alignment.slice(0, token.index).replace(/\|+$/, "");
          node.alignment = left + (divider.checked ? "|" : "") + node.alignment.slice(token.index);
          rerender(node.rows[target.row][target.col][0]);
        });
        const dividerLabel = element("label", "", t("Column divider", "خط جداکنندهٔ ستون"));
        dividerLabel.append(divider);
        controls.append(alignment, dividerLabel);
      }
      const fixed = ["gathered", "substack", "cases", "dcases", "rcases", "drcases"].includes(
        node.key,
      );
      const addRow = button(t("Add row", "افزودن سطر"), () => {
        const row = Array.from({ length: columns }, () => [mathText()]);
        node.rows.push(row);
        rerender(row[0][0]);
      });
      addRow.disabled = node.rows.length >= mathGridLimit;
      controls.append(addRow);
      if (target.row !== undefined) {
        const remove = button(t("Remove selected row", "حذف سطر انتخاب‌شده"), () => {
          node.rows.splice(target.row, 1);
          rerender(node.rows[Math.min(target.row, node.rows.length - 1)][0][0]);
        });
        remove.disabled = node.rows.length === 1;
        controls.append(remove);
      }
      if (!fixed) {
        const addColumn = button(t("Add column", "افزودن ستون"), () => {
          for (const row of node.rows) {
            while (node.alignment && row.length < columns) row.push([mathText()]);
            row.push([mathText()]);
          }
          if (node.alignment) node.alignment += "c";
          rerender(node.rows[0].at(-1)[0]);
        });
        addColumn.disabled = columns >= mathGridLimit;
        const removeColumn = button(t("Remove last column", "حذف ستون آخر"), () => {
          for (const row of node.rows) if (row.length === columns) row.pop();
          if (node.alignment) node.alignment = node.alignment.replace(/\|*[lcr]\|*$/, "");
          rerender(node.rows[0].at(-1)[0]);
        });
        removeColumn.disabled = columns === 1;
        controls.append(addColumn, removeColumn);
      }
    }
    if (node.kind === "atom" && limitOperators.has(node.source.slice(1))) {
      const adjacent = sequence[index + 2];
      const hasMode =
        !sequence[index + 1].value.trim() &&
        limitModes.slice(1).some(([key]) => key === adjacent?.source);
      const placement = element("select");
      placement.ariaLabel = t("Limit placement", "جایگاه حدها");
      for (const [key, en, persian] of limitModes) placement.add(new Option(t(en, persian), key));
      placement.value = hasMode ? adjacent.source : "";
      placement.addEventListener("change", () => {
        if (hasMode) {
          if (placement.value) adjacent.source = placement.value;
          else {
            sequence[index + 1].value += sequence[index + 3].value;
            sequence.splice(index + 2, 2);
          }
        } else if (placement.value)
          sequence.splice(index + 1, 0, mathText(), { kind: "atom", source: placement.value });
        rerender(sequence[index + (placement.value ? 3 : 1)]);
      });
      controls.append(placement);
    }
    controls.append(
      button(t("Remove selection", "حذف بخش انتخاب‌شده"), () => removeStructure(target)),
    );
  }

  function drawMacros() {
    macroFields.replaceChildren();
    if (!macros.open || !draft.nodes) return;
    if (definitionEdit) {
      const edit = definitionEdit;
      const name = element("input");
      name.dir = "auto";
      name.maxLength = 48;
      name.value = edit.label;
      name.addEventListener("input", () => {
        edit.label = name.value;
      });
      const label = element("label", "", t("Expression name", "نام عبارت"));
      label.append(name);
      const body = element("div", "cm-reusable-equation");
      body.append(slot(t("Replacement", "عبارت جایگزین"), edit.body));
      const feedback = element("p");
      feedback.setAttribute("role", "alert");
      const save = button(t("Save expression", "ذخیرهٔ عبارت"), async () => {
        const requested = edit.label;
        const candidateName =
          edit.original && requested.trim() === reusableLabel(edit.original.name)
            ? edit.original.name
            : reusableName(requested);
        if (
          !candidateName ||
          draft.definitions.some((item) => item !== edit.original && item.name === candidateName)
        ) {
          feedback.textContent = t(
            "Enter a unique name with letters or numbers.",
            "نامی یکتا با حروف یا رقم وارد کنید.",
          );
          name.focus();
          return;
        }
        const source = writeMath(edit.body).trim();
        const definedBefore = edit.original
          ? draft.definitions.slice(0, edit.index)
          : draft.definitions;
        const compatible = formulaPreview({ nodes: edit.body, definitions: definedBefore })?.trim();
        if (!source || !compatible || !formulaSyntax(source, display)) {
          feedback.textContent = t(
            "Enter a valid replacement before saving.",
            "پیش از ذخیره یک عبارت جایگزین معتبر وارد کنید.",
          );
          body.querySelector("input")?.focus();
          return;
        }
        const base = revision;
        save.disabled = true;
        const rendered = await render(compatible, base);
        save.disabled = false;
        if (
          !panel.dialog.open ||
          definitionEdit !== edit ||
          revision !== base ||
          requested !== edit.label
        )
          return;
        if (!rendered) {
          feedback.textContent = t(
            "The replacement could not be rendered.",
            "عبارت جایگزین رندر نشد.",
          );
          return;
        }
        const previous = structuredClone(draft);
        if (edit.original) {
          if (candidateName !== edit.original.name)
            renameMacro(draft, edit.original, candidateName);
          edit.original.body = edit.body;
        } else draft.definitions.push({ name: candidateName, body: edit.body });
        if (!validFormulaSize(draft)) {
          draft = previous;
          definitionEdit = null;
          changed();
          redraw();
          panel.message.textContent = t(
            "This definition exceeds the formula limit.",
            "اندازهٔ تعریف از حد فرمول بیشتر است.",
          );
          return;
        }
        definitionEdit = null;
        redraw(equationAnchor?.item);
        changed();
        macroFields.querySelector("button")?.focus({ preventScroll: true });
      });
      const abandon = button(t("Cancel expression edit", "لغو ویرایش عبارت"), () => {
        definitionEdit = null;
        redraw(equationAnchor?.item);
        changed();
      });
      const controls = element("div", "cm-formula-actions");
      controls.append(save, abandon);
      const technical = element("details", "cm-editor-source");
      technical.append(
        element("summary", "", t("Scope and TeX name", "دامنه و نام TeX")),
        element(
          "p",
          "",
          t(
            "This expression belongs to this equation and has no parameters.",
            "این عبارت به همین فرمول تعلق دارد و پارامتر ندارد.",
          ),
        ),
      );
      if (edit.original) technical.append(element("code", "", "\\" + edit.original.name));
      macroFields.append(label, body, controls, feedback, technical);
      return;
    }
    const add = button(t("Define expression", "تعریف عبارت"), () => {
      definitionEdit = { label: "", body: [mathText()] };
      updatePreview();
      drawMacros();
      macroFields.querySelector("input")?.focus();
    });
    add.disabled = draft.definitions.length >= mathMacroLimit;
    if (!draft.definitions.length)
      macroFields.append(
        element(
          "p",
          "",
          t(
            "Save a subexpression to insert it more than once in this equation.",
            "عبارت جایگزین را ذخیره کنید تا بتوانید آن را چند بار در این فرمول درج کنید.",
          ),
        ),
      );
    macroFields.append(add);
    draft.definitions.forEach((macro, index) => {
      const label = reusableLabel(macro.name);
      const row = element("div", "cm-reusable-card");
      const actions = element("div", "cm-formula-actions");
      const sample = element("div", "cm-reusable-preview");
      sample.dir = "ltr";
      const use = button(
        t("Insert " + label, "درج " + label),
        () => {
          if (!equationAnchor) return;
          active = equationAnchor;
          insertTool({ kind: "macro-use", name: macro.name });
        },
        t("Insert", "درج"),
      );
      const edit = button(
        t("Edit " + label, "ویرایش " + label),
        () => {
          definitionEdit = { label, index, original: macro, body: structuredClone(macro.body) };
          updatePreview();
          drawMacros();
          macroFields.querySelector("input")?.focus();
        },
        t("Edit name or body", "ویرایش نام یا عبارت"),
      );
      const remove = button(
        t("Remove " + label, "حذف " + label),
        () => {
          if (macroUses(draft, macro.name).length) {
            panel.message.textContent = t(
              "This expression is in use. Remove its references before deleting it.",
              "این عبارت در حال استفاده است. ابتدا ارجاعاتش را حذف کنید.",
            );
            return;
          }
          draft.definitions.splice(index, 1);
          redraw(equationAnchor?.item);
          changed();
        },
        t("Delete", "حذف"),
      );
      actions.append(use, edit, remove);
      row.append(element("strong", "", label), sample, actions);
      macroFields.append(row);
      const source = formulaPreview({
        nodes: macro.body,
        definitions: draft.definitions.slice(0, index),
      })?.trim();
      if (source) {
        void render(source, revision, () => sample.isConnected && macros.open).then((formula) => {
          if (formula && sample.isConnected) sample.replaceChildren(formula);
        });
      } else sample.textContent = t("Empty replacement", "عبارت جایگزین خالی");
    });
  }

  function redraw(focusItem) {
    const remembered = equationAnchor;
    const offset = remembered?.field.selectionStart;
    const end = remembered?.field.selectionEnd;
    work.replaceChildren();
    active = equationAnchor = null;
    selected = null;
    drawContext();
    work.hidden = fieldBar.hidden = palette.hidden = macros.hidden = !draft.nodes;
    notice.hidden = Boolean(draft.nodes);
    if (!draft.nodes) return;
    drawMacros();
    const root = sequenceView(draft.nodes, t("Equation", "فرمول"));
    work.append(root);
    const fieldToFocus = focusItem && focusFields.get(focusItem);
    const restored = remembered && focusFields.get(remembered.item);
    if (restored && work.contains(restored)) {
      setActive(restored, remembered.sequence, remembered.item);
      restored.setSelectionRange(offset, end);
    } else if (root.firstElementChild)
      setActive(root.firstElementChild, draft.nodes, draft.nodes[0]);
    if (fieldToFocus?.isConnected) {
      fieldToFocus.focus();
      if (fieldToFocus !== restored)
        fieldToFocus.setSelectionRange(fieldToFocus.value.length, fieldToFocus.value.length);
    }
  }

  function insertTool(tool) {
    if (!active || (definitionEdit && !macroFields.contains(active.field))) return;
    let { item } = active;
    const { field, sequence } = active;
    let start = field.selectionStart ?? item.value.length;
    let end = field.selectionEnd ?? start;
    if (tool.kind !== "script" && start === end && end === item.value.length) {
      // A collapsed caret at the end of the base belongs after its scripts.
      // Inserting here would give the existing exponent a different base.
      let cursor = sequence.indexOf(item);
      while (sequence[cursor + 1]?.kind === "script") {
        cursor += 2;
        item = sequence[cursor];
        start = end = 0;
        if (item.value.trim()) break;
      }
    }
    const selected = item.value.slice(start, end);
    const before = item.value.slice(0, start) + (tool.kind === "script" ? selected : "");
    const next = mathText(item.value.slice(end));
    const node =
      tool.kind === "macro-use"
        ? { kind: "macro-use", name: tool.name }
        : mathStructure(tool, selected ? [mathText(selected)] : []);
    let middle = [node];
    let focus =
      node.optional?.[0] ||
      node.args?.find(Array.isArray)?.[0] ||
      node.body?.[0] ||
      node.rows?.[0][0][0] ||
      next;
    if (tool.limits) {
      const lower = { kind: "script", key: "_", body: [mathText()] };
      const upper = { kind: "script", key: "^", body: [mathText()] };
      middle = [node, mathText(), lower, mathText(), upper];
      focus = lower.body[0];
    }
    const index = sequence.indexOf(item);
    sequence.splice(index, 1, mathText(before), ...middle, next);
    if (!validFormulaSize(draft)) {
      sequence.splice(index, middle.length + 2, item);
      return;
    }
    redraw(focus);
    changed();
  }

  function navigateEquation(event) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
    const field = event.target.closest(".cm-formula-input");
    if (!field) return;
    const fields = [
      ...(work.contains(field) ? work : macroFields).querySelectorAll(".cm-formula-input"),
    ];
    if (active?.field === field && field.selectionStart === field.selectionEnd) {
      const index = active.sequence.indexOf(active.item);
      const atStart = event.key === "Backspace" && field.selectionStart === 0;
      const atEnd = event.key === "Delete" && field.selectionEnd === field.value.length;
      const sibling = atStart
        ? active.sequence[index - 1]
        : atEnd
          ? active.sequence[index + 1]
          : null;
      if (sibling && sibling.kind !== "text") {
        event.preventDefault();
        removeStructure({ sequence: active.sequence, node: sibling });
        return;
      }
    }
    if (["Enter", "Tab"].includes(event.key)) {
      const direction = event.shiftKey ? -1 : 1;
      let next = fields.indexOf(field) + direction;
      while (fields[next]?.matches(".cm-formula-boundary[data-empty]")) next += direction;
      if (fields[next]) {
        event.preventDefault();
        fields[next].focus();
        fields[next].select();
      } else if (event.key === "Enter") event.preventDefault();
      return;
    }
    const index = fields.indexOf(field);
    const left = event.key === "ArrowLeft";
    const right = event.key === "ArrowRight";
    if (["^", "_"].includes(event.key) && active?.field === field) {
      event.preventDefault();
      insertTool({ kind: "script", key: event.key });
      return;
    }
    if (left || right) {
      if (
        event.shiftKey ||
        field.selectionStart !== field.selectionEnd ||
        (left ? field.selectionStart !== 0 : field.selectionEnd !== field.value.length)
      )
        return;
      const neighbor = fields[index + (left ? -1 : 1)];
      if (!neighbor) return;
      event.preventDefault();
      neighbor.focus();
      const offset = left ? neighbor.value.length : 0;
      neighbor.setSelectionRange(offset, offset);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const origin = field.getBoundingClientRect();
      const down = event.key === "ArrowDown";
      let best;
      let distance = Infinity;
      for (const candidate of fields) {
        const rect = candidate.getBoundingClientRect();
        const vertical =
          (rect.y + rect.height / 2 - origin.y - origin.height / 2) * (down ? 1 : -1);
        if (vertical < 5) continue;
        const weight =
          vertical + Math.abs(rect.x + rect.width / 2 - origin.x - origin.width / 2) * 2;
        if (weight >= distance) continue;
        distance = weight;
        best = candidate;
      }
      if (!best) return;
      event.preventDefault();
      best.focus();
      best.select();
    }
  }

  function copyPart(event) {
    if (!selected || event.target !== selected.surface || !event.clipboardData) return;
    const source = writeMath([selected.node]);
    if (selected.node.kind === "macro-use") return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", source);
    event.clipboardData.setData("application/x-mardas-tex", source);
  }

  function pastePart(event) {
    const source = event.clipboardData?.getData("application/x-mardas-tex");
    if (!source || active?.field !== event.target) return;
    const parts = readMath(source);
    if (!parts || parts.length === 1) return;
    event.preventDefault();
    const { sequence, item, field } = active;
    const index = sequence.indexOf(item);
    parts[0].value = item.value.slice(0, field.selectionStart) + parts[0].value;
    parts.at(-1).value += item.value.slice(field.selectionEnd);
    sequence.splice(index, 1, ...parts);
    if (!validFormulaSize(draft)) {
      sequence.splice(index, parts.length, item);
      return;
    }
    redraw(parts.at(-1));
    changed();
  }

  function toolButton(tool, useLabel = true) {
    const label = t(...tool.name);
    const control = button(label, () => insertTool(tool), " ");
    control.replaceChildren(mathToolArt(tool));
    if (useLabel) control.append(element("span", "cm-math-tool-name", label));
    // Keep the native caret and selection until the tool has read their offsets.
    control.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && document.activeElement === active?.field) event.preventDefault();
    });
    return control;
  }

  function showTools() {
    tools.replaceChildren();
    const normalize = (text) => text.toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک");
    const query = normalize(search.value.trim());
    for (const item of categories.children)
      item.setAttribute("aria-pressed", String(!query && item.dataset.category === category));
    const entries = mathTools.filter((tool) => {
      if (!query)
        return tool.section === category && (!quickTools.includes(tool) || tool.withOptional);
      return [tool.glyph, tool.key, tool.source, ...tool.name].some(
        (value) => value && normalize(value).includes(query),
      );
    });
    for (const tool of entries) tools.append(toolButton(tool, tool.kind !== "atom"));
    if (!entries.length)
      tools.append(element("p", "", t("No matching tools.", "ابزار منطبقی پیدا نشد.")));
  }

  const quickTools = ["frac", "sqrt", "^", "_", "pmatrix"].map((key) =>
    mathTools.find((item) => item.key === key),
  );
  const integral = mathTools.find((item) => item.source === "\\int");
  quickTools.push({ ...integral, name: ["Integral with limits", "انتگرال با حد"], limits: true });
  for (const tool of quickTools) quick.append(toolButton(tool));
  search.addEventListener("input", showTools);
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    tools.querySelector("button")?.click();
  });
  panel.dialog.addEventListener("keydown", (event) => {
    if (
      [input, currentCode, search].includes(event.target) ||
      definitionEdit ||
      event.defaultPrevented
    )
      return;
    const shortcut = draftHistoryShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    travel(shortcut === "redo");
  });
  panel.dialog.addEventListener("close", () => clearTimeout(timer));
  panel.body.append(palette, editor);
  redraw();
  showTools();
  panel.open(() => {
    if (panel.apply.disabled || definitionEdit) return false;
    const replacement = formulaSource(draft).trim();
    const markup =
      originalMarkup && replacement === initial ? originalMarkup : mathMarkup(replacement, display);
    if (commit(markup) !== false) return true;
    panel.message.textContent = t(
      "The document changed. Close and reopen the editor to apply changes.",
      "سند تغییر کرده است. برای اعمال تغییرات، ویرایشگر را ببندید و دوباره باز کنید.",
    );
    return false;
  });
  work.addEventListener("keydown", navigateEquation);
  work.addEventListener("copy", copyPart);
  work.addEventListener("paste", pastePart);
  macroFields.addEventListener("keydown", navigateEquation);
  if (draft.nodes) work.querySelector("input")?.focus();
  else {
    code.open = true;
    input.focus();
  }
  changed();
  return true;
}

export function updateMath(view, from, to, insert, original) {
  if (view.state.readOnly || view.state.sliceDoc(from, to) !== original) return false;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    annotations: [Transaction.userEvent.of("input.math"), isolateHistory.of("full")],
  });
  return true;
}
