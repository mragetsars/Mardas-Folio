import { Facet, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
import { editorDialog } from "./editor-dialog.mjs";
import {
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

export function openMathEditor(view, { display, expression, apply: commit }) {
  if (view.state.readOnly) return false;
  const renderer = view.state.facet(mathRenderer);
  const fa = document.documentElement.lang.startsWith("fa");
  const t = (en, persian) => (fa ? persian : en);
  const panel = editorDialog(
    view,
    display ? t("Display equation", "فرمول مستقل") : t("Inline equation", "فرمول درون‌متنی"),
  );
  panel.dialog.classList.add("cm-math-dialog");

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
  let active;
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
  const tools = element("div", "cm-math-templates");
  tools.setAttribute("role", "group");
  tools.ariaLabel = t("Formula tools", "ابزارهای فرمول");
  palette.append(filters, tools);

  const work = element("section", "cm-formula-parts");
  work.ariaLabel = t("Equation structure", "ساختار فرمول");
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
  editor.append(palette, work, macros, notice, preview);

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

  function setActive(field, sequence, item) {
    active?.field.classList.remove("cm-formula-active");
    active = { field, sequence, item };
    field.classList.add("cm-formula-active");
  }

  function plainField(value, title, change) {
    const field = element("input", "cm-formula-input");
    field.ariaLabel = title;
    field.spellcheck = false;
    field.dir = "auto";
    field.value = value;
    field.size = Math.min(26, Math.max(3, value.length + 1));
    field.maxLength = mathSourceLimit;
    field.addEventListener("input", () => {
      field.size = Math.min(26, Math.max(3, field.value.length + 1));
      change(field.value, field);
    });
    field.addEventListener("blur", () => history.endGroup());
    return field;
  }

  function slot(title, nodes) {
    const region = element("div", "cm-formula-slot");
    region.setAttribute("role", "group");
    region.ariaLabel = title;
    region.append(element("span", "cm-formula-slot-name", title), sequenceView(nodes, title));
    return region;
  }

  function sequenceView(sequence, title) {
    const row = element("div", "cm-formula-sequence");
    row.dir = "ltr";
    for (const item of sequence) {
      if (item.kind === "text") {
        const field = plainField(item.value, title, (value, input) => {
          const previous = item.value;
          item.value = value;
          if (!validFormulaSize(draft)) {
            input.value = item.value = previous;
            return;
          }
          changed(input);
        });
        field.addEventListener("focus", () => setActive(field, sequence, item));
        focusFields.set(item, field);
        row.append(field);
        continue;
      }
      const structure = element("div", "cm-formula-structure");
      const entry =
        item.kind === "call"
          ? mathCalls.get(item.key)
          : item.kind === "grid"
            ? mathGrids.get(item.key)
            : item.kind === "atom"
              ? mathAtoms.get(item.source)
              : item.kind === "script"
                ? mathTools.find((tool) => tool.kind === "script" && tool.key === item.key)
                : null;
      const name =
        item.kind === "call" && item.key === "sqrt" && item.optional
          ? t("Indexed root", "ریشهٔ درجهٔ دلخواه")
          : entry
            ? t(...entry.name)
            : item.kind === "fence"
              ? t(
                  ...fences
                    .find(([left, right]) => left === item.left && right === item.right)
                    .slice(2),
                )
              : item.kind === "macro-use"
                ? item.name
                : t("Group", "گروه");
      if (["atom", "macro-use"].includes(item.kind)) structure.classList.add("cm-formula-atom");
      structure.setAttribute("role", "group");
      structure.ariaLabel = name;
      const header = element("div", "cm-formula-structure-title");
      const caption = element(
        "span",
        "",
        item.kind === "atom" ? entry?.glyph || item.source : name,
      );
      caption.title = name;
      const remove = button(
        t("Remove " + name, "حذف " + name),
        () => {
          const index = sequence.indexOf(item);
          const previous = sequence[index - 1];
          const next = sequence[index + 1];
          previous.value += next.value;
          sequence.splice(index, 2);
          redraw(previous);
          changed();
        },
        "×",
      );
      remove.classList.add("cm-formula-mini");
      header.append(caption, remove);
      structure.append(header);
      const label = (key) => t(...slotNames[key]);
      if (item.kind === "call") {
        item.args.forEach((arg, index) => {
          const title = label(entry.slots[index]);
          if (Array.isArray(arg)) {
            structure.append(slot(title, arg));
            return;
          }
          const wrapper = element("label", "cm-formula-slot", title);
          wrapper.append(
            plainField(arg, title, (value, field) => {
              const previous = item.args[index];
              item.args[index] = value;
              if (!validFormulaSize(draft)) {
                field.value = item.args[index] = previous;
                return;
              }
              changed(field);
            }),
          );
          structure.append(wrapper);
        });
        if (entry.optional) {
          if (item.optional) structure.append(slot(label(entry.optional), item.optional));
          structure.append(
            button(
              item.optional
                ? t("Remove " + label(entry.optional), "حذف " + label(entry.optional))
                : t("Add " + label(entry.optional), "افزودن " + label(entry.optional)),
              () => {
                item.optional = item.optional ? null : [mathText()];
                redraw(item.optional?.[0] || sequence[sequence.indexOf(item) + 1]);
                changed();
              },
            ),
          );
        }
      } else if (item.kind === "grid") {
        structure.append(gridView(item, sequence[sequence.indexOf(item) + 1]));
      } else if (!["atom", "macro-use"].includes(item.kind)) {
        structure.append(
          slot(
            item.kind === "script"
              ? label(item.key === "^" ? "exponent" : "subscript")
              : label("expression"),
            item.body,
          ),
        );
      }
      if (item.kind === "atom" && limitOperators.has(item.source.slice(1))) {
        const index = sequence.indexOf(item);
        const adjacent = sequence[index + 2];
        const hasMode =
          !sequence[index + 1].value.trim() &&
          limitModes.slice(1).some(([key]) => key === adjacent?.source);
        const placement = element("select");
        placement.ariaLabel = t("Limit placement", "جایگاه حدها");
        for (const [key, en, fa] of limitModes) placement.add(new Option(t(en, fa), key));
        placement.value = hasMode ? adjacent.source : "";
        placement.addEventListener("change", () => {
          if (hasMode) {
            if (placement.value) adjacent.source = placement.value;
            else {
              sequence[index + 1].value += sequence[index + 3].value;
              sequence.splice(index + 2, 2);
            }
          } else if (placement.value) {
            sequence.splice(index + 1, 0, mathText(), { kind: "atom", source: placement.value });
          }
          redraw(sequence[index + (placement.value ? 3 : 1)]);
          changed();
        });
        structure.append(placement);
      }
      row.append(structure);
    }
    return row;
  }

  function gridView(node, after) {
    const wrapper = element("div", "cm-formula-grid");
    const rows = element("div", "cm-formula-grid-rows");
    const columns = Math.max(...node.rows.map((row) => row.length));
    const fixed = ["gathered", "substack", "cases", "dcases", "rcases", "drcases"].includes(
      node.key,
    );
    node.rows.forEach((row, rowIndex) => {
      const line = element("div", "cm-formula-grid-row");
      row.forEach((cell, colIndex) => {
        line.append(
          slot(
            t(
              "Row " + (rowIndex + 1) + ", column " + (colIndex + 1),
              "سطر " + (rowIndex + 1) + "، ستون " + (colIndex + 1),
            ),
            cell,
          ),
        );
      });
      const remove = button(
        t("Remove row " + (rowIndex + 1), "حذف سطر " + (rowIndex + 1)),
        () => {
          node.rows.splice(rowIndex, 1);
          redraw(node.rows[Math.min(rowIndex, node.rows.length - 1)][0][0]);
          changed();
        },
        "×",
      );
      remove.classList.add("cm-formula-mini");
      remove.disabled = node.rows.length === 1;
      line.append(remove);
      rows.append(line);
    });

    const controls = element("div", "cm-formula-actions");
    const addRow = button(t("Add row", "افزودن سطر"), () => {
      const row = Array.from({ length: columns }, () => [mathText()]);
      node.rows.push(row);
      redraw(row[0][0]);
      changed();
    });
    addRow.disabled = node.rows.length >= mathGridLimit;
    controls.append(addRow);
    if (!fixed) {
      const addColumn = button(t("Add column", "افزودن ستون"), () => {
        for (const row of node.rows) row.push([mathText()]);
        redraw(node.rows[0].at(-1)[0]);
        changed();
      });
      addColumn.disabled = columns >= mathGridLimit;
      const removeColumn = button(t("Remove last column", "حذف ستون آخر"), () => {
        for (const row of node.rows) if (row.length === columns) row.pop();
        redraw(after);
        changed();
      });
      removeColumn.disabled = columns === 1;
      controls.append(addColumn, removeColumn);
    }
    wrapper.append(rows, controls);
    return wrapper;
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
    const index = sequence.indexOf(item);
    sequence.splice(index, 1, mathText(before), node, next);
    if (!validFormulaSize(draft)) {
      sequence.splice(index, 3, item);
      return;
    }
    const firstArg = node.args?.find(Array.isArray);
    const focus =
      node.optional?.[0] || firstArg?.[0] || node.body?.[0] || node.rows?.[0][0][0] || next;
    redraw(focus);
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
    for (const tool of entries)
      tools.append(button(t(...tool.name), () => insertTool(tool), tool.glyph));
    if (!entries.length)
      tools.append(element("p", "", t("No matching tools.", "ابزار منطبقی پیدا نشد.")));
  }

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
  panel.body.append(actions, editor, code);
  redraw();
  showTools();
  panel.open(() => {
    if (panel.apply.disabled) return false;
    if (commit(mathMarkup(formulaSource(draft).trim(), display)) !== false) return true;
    panel.message.textContent = t(
      "The document changed. Close and reopen the editor to apply changes.",
      "سند تغییر کرده است. برای اعمال تغییرات، ویرایشگر را ببندید و دوباره باز کنید.",
    );
    return false;
  });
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
