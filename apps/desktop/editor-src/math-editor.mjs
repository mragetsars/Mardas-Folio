import { Facet, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
import { editorDialog } from "./editor-dialog.mjs";
import { mathNotation } from "./math-notation.mjs";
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
  mathNodes,
  nextMacroName,
  renameMacro,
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
    { returnFocus: trigger },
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
  const section = element("select");
  section.ariaLabel = t("Tool category", "دستهٔ ابزار");
  for (const [id, label] of Object.entries(mathSections)) section.add(new Option(t(...label), id));
  filters.append(search, section);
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
  palette.append(actions, quick, library);

  const work = element("section", "cm-formula-parts");
  work.dir = "ltr";
  work.setAttribute("role", "region");
  work.ariaLabel = t("Editable equation", "فرمول قابل ویرایش");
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
  editor.append(palette, work, context, macros, notice, compare);

  const code = element("details", "cm-editor-source");
  code.append(element("summary", "", t("Import or view TeX", "ورود یا مشاهدهٔ TeX")));
  const input = element("textarea");
  input.rows = 3;
  input.dir = "ltr";
  input.maxLength = mathSourceLimit;
  input.spellcheck = false;
  input.ariaLabel = t("TeX source", "کد TeX");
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
    sourceDirty = false;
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
      if (!sourceDirty) input.select();
      codeStatus.textContent = t(
        "Clipboard unavailable. You can select and copy the source.",
        "دسترسی به کلیپ‌بورد ممکن نیست. می‌توانید کد را انتخاب و کپی کنید.",
      );
    }
  });
  const codeActions = element("div", "cm-formula-actions");
  codeActions.append(importSource, copy);
  code.append(input, codeActions, codeStatus);
  input.addEventListener("input", () => {
    sourceDirty = true;
    sourceRevision += 1;
    codeStatus.textContent = "";
    importSource.disabled = !input.value.trim();
  });

  async function render(source, version) {
    const staging = element("div");
    const formula = element(
      "span",
      "math " + (display ? "display" : "inline"),
      mathMarkup(source, display),
    );
    staging.append(formula);
    try {
      const result = await renderer?.(staging, {
        isCurrent: () => panel.dialog.open && version === revision,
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
    if (!sourceDirty) {
      input.value = formulaSource(draft);
      importSource.disabled = !input.value;
    }
    updatePreview();
  }

  function travel(forward) {
    const value = history.step(forward);
    if (!value) return;
    draft = value;
    redraw();
    changed();
    (work.querySelector("input") || input).focus();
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
    return item.kind === "macro-use" ? item.name : t("Group", "گروه");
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
      structure.append(mathNotation(item, args, optional, { create: element, caption }));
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
    const add = button(t("Define expression", "تعریف عبارت"), () => {
      const body = [mathText()];
      const name = nextMacroName(draft.definitions);
      draft.definitions.push({ name, body });
      redraw(body[0]);
      changed();
    });
    add.disabled = draft.definitions.length >= mathMacroLimit;
    macroFields.append(add);
    draft.definitions.forEach((macro, index) => {
      const row = element("div", "cm-formula-structure");
      const actions = element("div", "cm-formula-actions");
      const name = element("label", "", t("Macro name", "نام ماکرو"));
      const nameControl = element("input");
      nameControl.dir = "ltr";
      nameControl.value = macro.name;
      nameControl.maxLength = 29;
      nameControl.title = t(
        "Start with folio, followed by letters.",
        "با folio آغاز کنید و سپس از حروف لاتین استفاده کنید.",
      );
      name.append(nameControl);
      const rename = button(t("Rename", "تغییر نام"), () => {
        if (nameControl.value === macro.name) return;
        if (!renameMacro(draft, macro, nameControl.value)) {
          panel.message.textContent = t(
            "Use a unique name starting with folio, followed by letters.",
            "نامی یکتا با پیشوند folio و سپس حروف لاتین وارد کنید.",
          );
          nameControl.focus();
          return;
        }
        redraw();
        changed();
      });
      const use = button(t("Insert " + macro.name, "درج " + macro.name), () => {
        if (!active) return;
        const inDefinition = draft.definitions.findIndex(({ body }) => {
          for (const node of mathNodes(body)) if (node === active.item) return true;
          return false;
        });
        if (inDefinition !== -1 && inDefinition <= index) {
          panel.message.textContent = t(
            "Choose the equation or a later definition first.",
            "ابتدا فرمول یا یکی از تعریف‌های بعدی را انتخاب کنید.",
          );
          return;
        }
        insertTool({ kind: "macro-use", name: macro.name });
      });
      const remove = button(t("Remove definition", "حذف تعریف"), () => {
        if (macroUses(draft, macro.name).length) {
          panel.message.textContent = t(
            "Remove this macro from the formula before deleting its definition.",
            "پیش از حذف تعریف، موارد استفاده از این ماکرو را بردارید.",
          );
          return;
        }
        draft.definitions.splice(index, 1);
        redraw();
        changed();
      });
      actions.append(rename, use, remove);
      row.append(name, slot(t("Replacement", "عبارت جایگزین"), macro.body), actions);
      macroFields.append(row);
    });
  }

  function redraw(focusItem) {
    work.replaceChildren();
    active = null;
    selected = null;
    drawContext();
    work.hidden = palette.hidden = macros.hidden = !draft.nodes;
    notice.hidden = Boolean(draft.nodes);
    if (!draft.nodes) return;
    drawMacros();
    if (draft.definitions.length) macros.open = true;
    const root = sequenceView(draft.nodes, t("Equation", "فرمول"));
    work.append(root);
    const fieldToFocus = focusItem && focusFields.get(focusItem);
    if (fieldToFocus) {
      fieldToFocus.focus();
      fieldToFocus.setSelectionRange(fieldToFocus.value.length, fieldToFocus.value.length);
    } else if (root.firstElementChild) {
      setActive(root.firstElementChild, draft.nodes, draft.nodes[0]);
    }
  }

  function insertTool(tool) {
    if (!active) return;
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
    const fields = [...work.querySelectorAll(".cm-formula-input")];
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

  function showTools() {
    tools.replaceChildren();
    const query = search.value.trim().toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک");
    section.disabled = Boolean(query);
    const entries = mathTools.filter((tool) => {
      if (!query) return tool.section === section.value;
      return [tool.glyph, tool.key, tool.source, ...tool.name].some((value) =>
        value?.toLowerCase().includes(query),
      );
    });
    for (const tool of entries.filter(
      (tool) =>
        Boolean(query) ||
        !["frac", "sqrt", "^", "_", "pmatrix"].includes(tool.key) ||
        tool.withOptional,
    ))
      tools.append(button(t(...tool.name), () => insertTool(tool), tool.glyph));
    if (!entries.length)
      tools.append(element("p", "", t("No matching tools.", "ابزار منطبقی پیدا نشد.")));
  }

  for (const key of ["frac", "sqrt", "^", "_", "pmatrix"]) {
    const tool = mathTools.find((item) => item.key === key);
    if (tool) quick.append(button(t(...tool.name), () => insertTool(tool), tool.glyph));
  }
  const integral = mathTools.find((item) => item.source === "\\int");
  if (integral)
    quick.append(
      button(
        t("Integral with limits", "انتگرال با حد"),
        () => insertTool({ ...integral, limits: true }),
        integral.glyph,
      ),
    );
  search.addEventListener("input", showTools);
  section.addEventListener("change", showTools);
  panel.dialog.addEventListener("keydown", (event) => {
    if (event.target === input || event.target === search) return;
    const shortcut = draftHistoryShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    travel(shortcut === "redo");
  });
  panel.dialog.addEventListener("close", () => clearTimeout(timer));
  panel.body.append(editor, code);
  redraw();
  showTools();
  panel.open(() => {
    if (panel.apply.disabled) return false;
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
