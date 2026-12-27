import { authoringShortcutKey } from "../../core/keyboard-shortcuts.mjs";

const CELL_SHORTCUTS = ["s", "f", "h", "p", "o", "n", "\\", "+", "=", "-", "0"];
const ZOOM_STEPS = new Map([
  ["+", 1],
  ["=", 1],
  ["-", -1],
  ["0", 0],
]);

export function isKeyboardComposition(event) {
  return event.isComposing || event.keyCode === 229;
}

export function bindAuthoringShortcuts({
  document,
  listen = (target, ...args) => target.addEventListener(...args),
  hasModal,
  openHelp,
  openPalette,
  library,
  editor,
}) {
  const libraryCommands = new Map([
    ["n", library.create],
    ["o", library.open],
    ["f", library.focusSearch],
  ]);

  function modalOpen() {
    return hasModal() || Boolean(document.querySelector("dialog[open]"));
  }

  function handleKeydown(event) {
    const { target, shiftKey } = event;
    if (
      event.defaultPrevented ||
      isKeyboardComposition(event) ||
      target?.closest?.(".cm-editor-dialog")
    )
      return;

    if (event.key === "Escape") {
      if (!modalOpen()) editor.escape();
      return;
    }
    if (event.key === "F1") {
      event.preventDefault();
      if (!modalOpen()) openHelp();
      return;
    }

    const key = authoringShortcutKey(event);
    if (!key || modalOpen()) return;
    const area = document.body.dataset.view;
    const editing = area === "workspace";
    if (key === "p") {
      event.preventDefault();
      openPalette(shiftKey ? "commands" : "files");
      return;
    }
    if (!editing && key === "s") {
      // The selected document survives area changes, but only its editor can save it.
      event.preventDefault();
      return;
    }
    if (area === "library" && !shiftKey && libraryCommands.has(key)) {
      event.preventDefault();
      libraryCommands.get(key)();
      return;
    }
    if (editing && key === "tab") {
      event.preventDefault();
      editor.cycleTabs(shiftKey ? -1 : 1);
      return;
    }
    if (editing && key === "w" && !shiftKey) {
      event.preventDefault();
      editor.closeTab();
      return;
    }
    if (editing && key === "o" && shiftKey && editor.hasDocument()) {
      event.preventDefault();
      editor.openOutline();
      return;
    }

    const formControl =
      target?.matches?.("input,textarea,select,[contenteditable]") &&
      !target.closest(".editor-surface,.sheet-cell-editor .cm-content,.resume-doc-live");
    const cellShortcut =
      target?.closest?.(".cm-table-cell-editor, .cm-table-cell-input") &&
      CELL_SHORTCUTS.includes(key);
    const structuredSave = key === "s" && editor.isStructured();
    if (formControl && !cellShortcut && !structuredSave && target !== editor.textTarget()) return;

    if (key === "o") {
      event.preventDefault();
      editor.open();
    } else if (key === "n") {
      event.preventDefault();
      editor.create();
    } else if (key === "t" && !shiftKey) {
      event.preventDefault();
      editor.newTab();
    } else if (!editing) {
      return;
    } else if (ZOOM_STEPS.has(key)) {
      event.preventDefault();
      editor.zoom(ZOOM_STEPS.get(key));
    } else if (key === "\\") {
      event.preventDefault();
      editor.toggleFiles();
    } else if (key === "f" || key === "h") {
      event.preventDefault();
      editor.find({ replace: key === "h" });
    } else if (key === "s") {
      event.preventDefault();
      editor.save({ saveAs: shiftKey });
    } else if (key === "v" && shiftKey && editor.textTarget()) {
      event.preventDefault();
      editor.pastePlainText();
    } else if (
      // CodeMirror owns shortcuts on its editing surface.
      !target?.closest?.(".cm-editor") &&
      editor.runOutsideEditorShortcut(key, event)
    ) {
      event.preventDefault();
    }
  }

  // CodeMirror reserves these chords to suppress its own search and the WebView
  // defaults. Give Folio's commands the event before that reservation consumes it.
  listen(
    document,
    "keydown",
    (event) => {
      if (document.body.dataset.view !== "workspace" || !event.target?.closest?.(".cm-editor"))
        return;
      const key = authoringShortcutKey(event);
      if (key === "p" || key === "f" || key === "h" || (key === "o" && event.shiftKey))
        handleKeydown(event);
    },
    true,
  );
  listen(document, "keydown", handleKeydown);
}
