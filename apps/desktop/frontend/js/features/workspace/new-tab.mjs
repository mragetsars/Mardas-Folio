import { basename } from "../../core/path-names.mjs";
import { compactDocumentLocation } from "../../core/path-display.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { element, libraryIcon, TYPE_ICONS } from "../../ui/document-icons.mjs";

/** The order a new document's types are offered in: the everyday ones first. */
import { draftTypes } from "../../core/document-kinds.mjs";
export const NEW_TAB_TYPES = Object.freeze([...draftTypes, "book"]);

/** A recent file's type, from the Library when it knows the file and its name otherwise. */
export function recentType(path, known) {
  if (known && Object.hasOwn(TYPE_ICONS, known)) return known;
  if (/\.(?:md|markdown)$/i.test(path)) return "article";
  if (/\.txt$/i.test(path)) return "note";
  if (/\.sheet\.json$/i.test(path)) return "sheet";
  if (/\.resume\.json$/i.test(path)) return "resume";
  return "";
}

const RELATIVE_STEPS = [
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.35],
  ["month", 12],
  ["year", Infinity],
];

/** "5 minutes ago", "yesterday": how long since a file was opened, in the interface language. */
export function openedAgo(openedAt, locale, now = Date.now()) {
  let value = (openedAt - now) / 60_000;
  if (Math.abs(value) < 1)
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "minute");
  for (const [unit, next] of RELATIVE_STEPS) {
    if (Math.abs(value) < next)
      return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
        Math.round(value),
        unit,
      );
    value /= next;
  }
  return "";
}

/**
 * The page a new tab shows, and the workspace when no document is open: open a
 * file or a recent one, start a document of any type, or go to the Library.
 */
export function createNewTabPage(
  host,
  {
    t,
    locale,
    recents,
    typeOf,
    libraryCount,
    openFile,
    openRecent,
    forgetRecent,
    create,
    showLibrary,
  },
) {
  const content = element("div", "new-tab-content");
  const title = element("h1", "sr-only");
  title.id = "new-tab-title";

  const open = element("section", "new-tab-section new-tab-open");
  open.setAttribute("aria-labelledby", "new-tab-recent-title");
  const openHeading = element("header", "new-tab-heading");
  const recentTitle = element("h2");
  recentTitle.id = "new-tab-recent-title";
  const openButton = element("button", "button secondary compact new-tab-open-file");
  openButton.type = "button";
  openButton.id = "new-tab-open-file";
  openButton.setAttribute("aria-keyshortcuts", "Control+O");
  const openLabel = element("span");
  const openKey = element("kbd", "", "Ctrl O");
  openButton.append(spriteIcon("folder"), openLabel, openKey);
  openButton.addEventListener("click", () => openFile());
  openHeading.append(recentTitle, openButton);
  const list = element("ul", "new-tab-recents");
  list.setAttribute("aria-labelledby", recentTitle.id);
  const empty = element("p", "new-tab-empty");
  open.append(openHeading, list, empty);

  const start = element("section", "new-tab-section new-tab-create");
  start.setAttribute("aria-labelledby", "new-tab-create-title");
  const createHeading = element("header", "new-tab-heading");
  const createTitle = element("h2");
  createTitle.id = "new-tab-create-title";
  createHeading.append(createTitle);
  const types = element("div", "new-tab-types");
  types.setAttribute("role", "group");
  types.setAttribute("aria-labelledby", createTitle.id);
  const typeButtons = NEW_TAB_TYPES.map((type) => {
    const button = element("button", "new-tab-type");
    button.type = "button";
    button.dataset.type = type;
    const icon = element("span", "library-mini");
    icon.dataset.type = type;
    icon.setAttribute("aria-hidden", "true");
    icon.append(libraryIcon(TYPE_ICONS[type]));
    const text = element("span", "new-tab-type-text");
    text.append(element("strong"), element("small"));
    button.append(icon, text);
    button.addEventListener("click", () => create(type));
    return button;
  });
  types.append(...typeButtons);
  start.append(createHeading, types);

  const shelf = element("section", "new-tab-section new-tab-library-section");
  const libraryButton = element("button", "new-tab-library");
  libraryButton.type = "button";
  libraryButton.id = "new-tab-library";
  const libraryText = element("span", "new-tab-type-text");
  libraryText.append(element("strong"), element("small"));
  const chevron = spriteIcon("chevron-right");
  chevron.classList.add("new-tab-chevron");
  libraryButton.append(spriteIcon("library"), libraryText, chevron);
  libraryButton.addEventListener("click", () => showLibrary());
  shelf.append(libraryButton);

  content.append(title, open, start, shelf);
  host.replaceChildren(content);

  function recentRow(item) {
    const row = element("li", "new-tab-recent");
    const button = element("button", "new-tab-recent-open");
    button.type = "button";
    const type = recentType(item.path, typeOf(item.path));
    const icon = type ? libraryIcon(TYPE_ICONS[type]) : spriteIcon("file");
    icon.setAttribute("class", "ui-icon");
    const name = element("bdi", "new-tab-recent-name", basename(item.path));
    const where = element("small", "new-tab-recent-where", compactDocumentLocation(item.path));
    where.dir = "auto";
    const when = element("small", "new-tab-recent-when", openedAgo(item.openedAt, locale()));
    button.append(icon, name, where, when);
    button.title = item.path;
    button.addEventListener("click", () => openRecent(item.path));
    const forget = element("button", "toolbar-icon-button new-tab-recent-forget");
    forget.type = "button";
    forget.append(spriteIcon("close"));
    const forgetLabel = t("newTabForgetRecent").replace("%s", () => basename(item.path));
    forget.title = forgetLabel;
    forget.setAttribute("aria-label", forgetLabel);
    forget.addEventListener("click", () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      forgetRecent(item.path);
      (next?.querySelector(".new-tab-recent-open") || openButton).focus({ preventScroll: true });
    });
    row.append(button, forget);
    return row;
  }

  function render() {
    title.textContent = t("newTab");
    recentTitle.textContent = t("recentDocuments");
    openLabel.textContent = t("newTabOpenFile");
    createTitle.textContent = t("shelfNew");
    typeButtons.forEach((button) => {
      const [label, hint] = button.querySelector(".new-tab-type-text").children;
      label.textContent = t("shelf" + button.dataset.type);
      hint.textContent = t("newTabType" + button.dataset.type);
    });
    const [libraryLabel, libraryHint] = libraryText.children;
    libraryLabel.textContent = t("shelfTitle");
    const count = libraryCount();
    libraryHint.textContent = count
      ? t("newTabLibraryCount").replace("%s", new Intl.NumberFormat(locale()).format(count))
      : t("newTabLibraryEmpty");
    const items = recents();
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    list.replaceChildren(...items.map(recentRow));
    list.hidden = !items.length;
    empty.hidden = Boolean(items.length);
    empty.textContent = t("newTabNoRecent");
    if (focused && !focused.isConnected) openButton.focus({ preventScroll: true });
  }

  return {
    render,
    focus() {
      (list.querySelector(".new-tab-recent-open") || openButton).focus({ preventScroll: true });
    },
  };
}
