import { spriteIcon } from "../../ui/icons.mjs";
export const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
export const text = (value) => (typeof value === "string" ? value : "");
export const list = (value) => (Array.isArray(value) ? value : []);

export function node(tag, name = "", value) {
  const element = document.createElement(tag);
  element.className = name;
  if (value !== undefined) element.textContent = value;
  return element;
}

export function action(label, icon, run, variant = "") {
  const button = node("button", `button resume-doc-action ${variant}`);
  button.type = "button";
  button.title = label;
  if (icon) button.append(spriteIcon(icon));
  button.append(node("span", variant.includes("icon-only") ? "sr-only" : "", label));
  if (run) button.addEventListener("click", run);
  return button;
}

export function focusKey(element, key) {
  element.dataset.resumeFocus = key;
  return element;
}

export function searchKey(value) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ");
}
