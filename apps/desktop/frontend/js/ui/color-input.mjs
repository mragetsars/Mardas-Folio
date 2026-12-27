import { bindRadioGroup } from "./radio-group.mjs";

/** A native color input and its live, left-to-right value. */
export function createColorInput(
  documentRef,
  { id, inputClass = "", outputClass = "", format = (value) => value } = {},
) {
  const input = documentRef.createElement("input");
  input.type = "color";
  input.className = inputClass;
  const output = documentRef.createElement("output");
  output.className = outputClass;
  output.dir = "ltr";
  if (id) {
    input.id = id;
    output.htmlFor = id;
  }

  function updateReadout() {
    output.textContent = format(input.value);
  }

  input.addEventListener("input", updateReadout);
  return {
    input,
    output,
    setValue(value) {
      input.value = value;
      updateReadout();
    },
  };
}

/** Each palette owns its tab stop. A selection may replace its host synchronously. */
export function createColorSwatches(
  group,
  { choices, selectedIndex, className, property, onSelect, signal },
) {
  const buttons = choices.map(({ value, title, label = title, color, sample = false }) => {
    const button = group.ownerDocument.createElement("button");
    button.type = "button";
    button.className = className;
    button.title = title;
    if (value !== undefined) button.value = value;
    button.setAttribute("aria-label", label);
    button.style.setProperty(property, color);
    if (sample) {
      const shape = group.ownerDocument.createElement("span");
      shape.setAttribute("aria-hidden", "true");
      button.append(shape);
    }
    return button;
  });
  group.replaceChildren(...buttons);
  return bindRadioGroup(group, {
    buttons,
    selectedIndex,
    signal,
    onSelect(index) {
      onSelect(index, buttons[index]);
    },
  });
}
