/** Resolve app shortcuts without requiring a Latin text input layout. */
export function authoringShortcutKey(event) {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.getModifierState?.("AltGraph")
  )
    return null;
  const key = String(event.key || "").toLowerCase();
  if (!key || ["dead", "process", "unidentified"].includes(key)) return null;
  // Keep logical alphabetic keys for Latin layouts (including swapped
  // QWERTZ/AZERTY letters). Other single printable keys can belong to a letter
  // key in another layout: Persian Ctrl+S is س and Ctrl+Shift+P is backslash.
  if (/^.$/u.test(key) && !/^[a-z]$/.test(key)) {
    const letter = /^Key([A-Z])$/.exec(event.code || "");
    if (letter) return letter[1].toLowerCase();
    if (
      (event.code == null || event.code === "") &&
      Number.isInteger(event.keyCode) &&
      event.keyCode >= 65 &&
      event.keyCode <= 90
    ) {
      return String.fromCharCode(event.keyCode + 32);
    }
  }
  if (/^[^\x00-\x7f]$/u.test(key)) {
    if (event.code === "Digit0") return "0";
    if (event.code === "Minus") return "-";
    if (event.code === "Equal") return "=";
    if (event.code === "Backslash") return "\\";
    // Some native Windows input paths supply the legacy virtual key but no
    // `code`. Do not override an explicit code or infer letters from arbitrary
    // values; the composition/AltGraph guards above still apply.
    if ((event.code == null || event.code === "") && Number.isInteger(event.keyCode)) {
      if (event.keyCode === 48) return "0";
      if (event.keyCode === 189) return "-";
      if (event.keyCode === 187) return "=";
      if (event.keyCode === 220) return "\\";
    }
  }
  return key;
}

/** Shared by the main editor and structured surfaces that own their history. */
export function historyShortcut(event) {
  if (event.defaultPrevented) return null;
  const key = authoringShortcutKey(event);
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && !event.shiftKey ? "redo" : null;
}

export const MARKDOWN_KEY_BINDINGS = Object.freeze([
  { key: "Mod-b", command: "bold" },
  { key: "Mod-i", command: "italic" },
  { key: "Mod-k", command: "link" },
  { key: "Mod-Shift-x", command: "strike" },
  { key: "Mod-e", command: "code" },
  { key: "Mod-Shift-8", command: "bullet-list" },
  { key: "Mod-Shift-7", command: "ordered-list" },
  { key: "Mod-Shift-9", command: "task-list" },
  { key: "Mod-Shift-.", command: "quote" },
  { key: "Mod-Shift-c", command: "code-block" },
  { key: "Mod-Shift-t", command: "table" },
  { key: "Mod-Shift-h", command: "rule" },
  { key: "Mod-Shift-Enter", command: "toggle-task" },
  { key: "Mod-Alt-0", command: "paragraph" },
  { key: "Mod-Alt-1", command: "heading-1" },
  { key: "Mod-Alt-2", command: "heading-2" },
  { key: "Mod-Alt-3", command: "heading-3" },
  { key: "Mod-Alt-4", command: "heading-4" },
  { key: "Mod-Alt-5", command: "heading-5" },
  { key: "Mod-Alt-6", command: "heading-6" },
]);
