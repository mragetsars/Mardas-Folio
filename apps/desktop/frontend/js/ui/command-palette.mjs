import { filterCommands } from "../core/command-palette.mjs";
import { filterNavigationEntries } from "../core/document-navigation.mjs";
import { compactDocumentLocation, displayFilePath } from "../core/path-display.mjs";
import { spriteIcon } from "./icons.mjs";

/** One non-modal combobox for the app, including file and heading shortcuts. */
export function createCommandPalette({
  query: $,
  getModalManager,
  commandDefinitions,
  settingEntries,
  getEntries,
  onChoose,
  canSearchHeadings,
  t,
  toast,
  errorText,
}) {
  const root = $("#command-center");
  const input = $("#command-query");
  const popup = $("#command-popup");
  const list = $("#command-list");
  const empty = $("#command-empty");
  const narrow = matchMedia("(max-width: 720px)");
  function allHintKey() {
    return narrow.matches ? "globalSearch" : "globalSearchHint";
  }
  narrow.addEventListener("change", () => {
    if (!popup.hidden && scope === "all") input.placeholder = t(allHintKey());
  });
  const scopes = [...root.querySelectorAll("[data-command-scope]")];
  let scope = "all";
  let index = 0;
  let results = [];
  let previousFocus;
  const sources = new Map();

  function entries(kind) {
    if (!sources.has(kind)) {
      let items;
      if (kind === "commands") items = commandDefinitions();
      else if (kind === "settings") items = settingEntries();
      else
        items = getEntries(kind).map((entry) => ({
          ...entry,
          detail: entry.detail || t("unsavedDocument"),
          symbol: kind === "headings" ? "outline" : "file",
          keywords: entry.detail,
          run: () => onChoose(entry, kind),
        }));
      sources.set(
        kind,
        items.map((item) => ({ ...item, kind })),
      );
    }
    return sources.get(kind);
  }

  function search(query) {
    if (scope === "files" || scope === "headings")
      return filterNavigationEntries(entries(scope), query);
    if (scope !== "all") return filterCommands(entries(scope), query, 100);
    if (!query.trim()) {
      return [
        ...filterCommands(entries("commands"), "", 5),
        ...entries("files").slice(0, 3),
        ...entries("settings").slice(0, 3),
      ];
    }
    const items = [...entries("commands"), ...entries("settings")];
    items.push(...filterNavigationEntries(entries("files"), query, 12));
    if (canSearchHeadings()) items.push(...filterNavigationEntries(entries("headings"), query, 12));
    return filterCommands(items, query, 60);
  }

  function highlight(next, scroll = true) {
    const current = list.children[index];
    current?.setAttribute("aria-selected", "false");
    index = (next + results.length) % (results.length || 1);
    const active = list.children[index];
    if (!active) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    active.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", active.id);
    if (scroll) active.scrollIntoView({ block: "nearest" });
  }

  function render() {
    results = search(input.value);
    empty.hidden = results.length > 0;
    empty.textContent = results.length ? "" : t("noSearchResults");
    list.replaceChildren();
    const kinds = {
      commands: "commandsShort",
      settings: "settings",
      files: "files",
      headings: "outline",
    };
    results.forEach((result, position) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "command-item";
      row.tabIndex = -1;
      row.id = "command-option-" + position;
      row.dataset.commandId = result.id;
      row.dataset.kind = result.kind;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      const title = document.createElement("strong");
      title.dir = "auto";
      title.textContent = result.label;
      const text = document.createElement("span");
      text.append(title);
      if (result.detail && result.detail !== result.label) {
        const detail = document.createElement("small");
        detail.dir = "auto";
        detail.textContent =
          result.kind === "files"
            ? compactDocumentLocation(result.detail) || displayFilePath(result.detail)
            : result.detail;
        text.append(detail);
        row.title = result.label + "\n" + result.detail;
      }
      row.append(spriteIcon(result.symbol || "file"), text);
      if (result.dirty) row.classList.add("dirty");
      if (result.shortcut || (scope === "all" && result.kind !== "commands")) {
        const hint = document.createElement(result.shortcut ? "kbd" : "small");
        hint.textContent = result.shortcut || t(kinds[result.kind]);
        if (result.shortcut) hint.dir = "ltr";
        row.append(hint);
      }
      row.addEventListener("pointermove", () => highlight(position, false));
      row.addEventListener("click", () => runCommand(result));
      list.append(row);
    });
    list.scrollTop = 0;
    highlight(0, false);
  }

  function selectScope(kind) {
    const headings = canSearchHeadings();
    scope = kind === "headings" && !headings ? "all" : kind;
    for (const button of scopes) {
      button.hidden = button.dataset.commandScope === "headings" && !headings;
      button.setAttribute("aria-pressed", String(button.dataset.commandScope === scope));
    }
    input.placeholder = t(
      {
        all: allHintKey(),
        commands: "typeACommand",
        settings: "searchSettings",
        files: "searchOpenFiles",
        headings: "searchHeadings",
      }[scope],
    );
    render();
  }

  function openCommandPalette(kind = "all", origin = document.activeElement) {
    if (getModalManager()?.hasOpenModal() || document.querySelector("dialog:modal")) return;
    if (popup.hidden) {
      previousFocus = origin;
      popup.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    selectScope(kind);
    input.focus({ preventScroll: true });
  }

  function closeCommandPalette(restore = false) {
    input.placeholder = t("globalSearch");
    if (popup.hidden) return;
    popup.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    input.value = "";
    list.replaceChildren();
    sources.clear();
    results = [];
    if (restore) {
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      if (root.contains(document.activeElement)) input.blur();
    }
    previousFocus = null;
  }

  async function runCommand(command) {
    if (!command) return;
    closeCommandPalette(true);
    try {
      // The menu may outlive a change of document, view or publication capability.
      const current =
        command.kind === "commands"
          ? commandDefinitions().find((item) => item.id === command.id)
          : command;
      if (current && current.enabled !== false) await current.run();
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  input.addEventListener("focus", (event) => {
    if (popup.hidden) openCommandPalette("all", event.relatedTarget);
  });
  input.addEventListener("click", () => {
    if (popup.hidden) openCommandPalette();
  });
  input.addEventListener("input", render);
  for (const button of scopes) {
    button.addEventListener("click", () => openCommandPalette(button.dataset.commandScope));
  }
  root.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeCommandPalette(true);
    } else if (event.target === input && ["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Enter") void runCommand(results[index]);
      else highlight(index + (event.key === "ArrowDown" ? 1 : -1));
    }
  });
  popup.addEventListener("mousedown", (event) => event.preventDefault());
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget)) closeCommandPalette();
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!root.contains(event.target)) closeCommandPalette();
    },
    true,
  );
  return { openCommandPalette, closeCommandPalette };
}
