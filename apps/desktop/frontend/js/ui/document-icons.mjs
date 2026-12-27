export { typeIcons as TYPE_ICONS } from "../core/document-kinds.mjs";
const ns = "http://www.w3.org/2000/svg";
export const smallIcons = {
  unshelve:
    '<path d="M13 4H5v16l5-3 5 3v-6m0-6h7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  triangle: '<path d="m12 3 10 18H2z" fill="currentColor" stroke="none"></path>',
  spark:
    '<path d="m12 1.5 2.4 7.7 7.1 2.8-7.1 2.8-2.4 7.7-2.4-7.7-7.1-2.8 7.1-2.8z" fill="currentColor" stroke="none"></path>',
  leaf: '<path d="M4.5 17.5C2 9 9 3 20 3c0 11-6 18-14 15m-2 3L15 10" stroke-width="2.2"></path>',
  orbit:
    '<circle cx="12" cy="12" r="7"></circle><ellipse cx="12" cy="12" rx="11" ry="3.4" transform="rotate(-35 12 12)"></ellipse>',
  trash: '<path d="M4 6h16M9 6V3.5h6V6m-9 0 1 14h10l1-14M10 9v7m4-7v7"></path>',
  note: '<path d="M4 4h16v11l-5 5H4zM15 20v-5h5M7.5 9h8m-8 3h5"></path>',
  resume:
    '<rect x="4" y="3" width="16" height="18" rx="1.5"></rect><circle cx="12" cy="8.5" r="2"></circle><path d="M8.2 14a4.3 4.3 0 0 1 7.6 0M8 17.5h8"></path>',
  article:
    '<rect x="6" y="3" width="14" height="18" rx="1.6"></rect><path d="M3 6h5M3 10h5M3 14h5M3 18h5m3-11h5m-5 4h5m-5 4h3"></path>',
};
export function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function libraryIcon(name) {
  const vector = document.createElementNS(ns, "svg");
  vector.setAttribute("class", "library-icon");
  vector.setAttribute("viewBox", "0 0 24 24");
  vector.setAttribute("aria-hidden", "true");
  if (Object.hasOwn(smallIcons, name)) vector.innerHTML = smallIcons[name];
  else {
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#icon-" + (name === "edit" ? "pencil" : name));
    vector.append(use);
  }
  return vector;
}
