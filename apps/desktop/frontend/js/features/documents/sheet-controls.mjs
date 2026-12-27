import { spriteIcon } from "../../ui/icons.mjs";

export function createSheetControls({
  ICONS,
  node,
  t,
  controls,
  writable,
  publish,
  number,
  disclosures,
}) {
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
    disclosures.attach(key, details);
    const summary = node("summary");
    titleContent(summary, key);
    summary.dataset.sheetAction = key;
    controls.push(summary);
    details.append(summary, ...children);
    return details;
  }
  return {
    button,
    label,
    compactIcon,
    input,
    titleField,
    option,
    pageLabel,
    disclosure,
    titleContent,
  };
}
