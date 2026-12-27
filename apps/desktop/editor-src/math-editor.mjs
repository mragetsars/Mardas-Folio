import { createMathNotationView } from "./math-notation-view.mjs";
import { Facet, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
import { editorDialog } from "./editor-dialog.mjs";

import { mathToolArt } from "./math-tool-art.mjs";
import { mathSections, mathTools } from "./math-catalog.mjs";
import {
  formulaInput,
  formulaSyntax,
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

  const { sequenceView, slot, drawContext } = createMathNotationView({
    element,
    history,
    t,
    changed,
    setActive,
    focusFields,
    changeContext,
    removeStructure,
    panel,
    render,
    context,
    redraw,
    button,
    fa,
    getDraft: () => draft,
    getRevision: () => revision,
    getSelected: () => selected,
  });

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
