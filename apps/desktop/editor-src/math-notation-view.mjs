import { mathSourceLimit, mathText, mathGridLimit } from "./math-model.mjs";
import {
  mathCalls,
  mathGrids,
  mathAtoms,
  fences,
  slotNames,
  limitModes,
  fenceOptions,
} from "./math-catalog.mjs";
import { reusableLabel, validFormulaSize, formulaPreview } from "./math-formula.mjs";
import { mathNotation } from "./math-notation.mjs";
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

export function createMathNotationView({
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
  getDraft,
  getRevision,
  getSelected,
}) {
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
          if (!validFormulaSize(getDraft())) {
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
              if (!validFormulaSize(getDraft())) {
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
        const expanded = formulaPreview({
          nodes: [item],
          definitions: getDraft().definitions,
        })?.trim();
        if (expanded) {
          queueMicrotask(async () => {
            if (!structure.isConnected || !panel.dialog.open) return;
            const formula = await render(
              expanded,
              getRevision(),
              () => structure.isConnected,
              false,
            );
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

  function drawContext() {
    context.replaceChildren();
    context.toggleAttribute("data-empty", !getSelected());
    if (!getSelected()) return;
    const target = getSelected();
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
  return { sequenceView, slot, drawContext };
}
