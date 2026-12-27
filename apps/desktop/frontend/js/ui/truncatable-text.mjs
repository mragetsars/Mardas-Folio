export function setTruncatableText(element, value) {
  if (!element) return;
  const text = String(value ?? "");
  element.textContent = text;
  if (text) element.title = text;
  else element.removeAttribute("title");
}
