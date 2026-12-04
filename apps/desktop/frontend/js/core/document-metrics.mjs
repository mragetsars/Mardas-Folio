import { textMetrics } from "./markdown-analysis.mjs";

// Names whose string values identify or configure a structure instead of being read.
const STRUCTURE_KEYS = new Set(["id", "kind", "type", "version", "language", "lang", "$schema"]);
const SETTINGS_KEYS = new Set(["layout", "appearance", "publication", "style", "settings"]);

/**
 * The text a reader sees in a structured document (a sheet, a résumé or
 * another JSON document): its string values, without keys, identifiers,
 * layout and appearance settings. Text that is not JSON is returned as is.
 */
export function structuredText(content) {
  let value;
  try {
    value = JSON.parse(content);
  } catch {
    return String(content ?? "");
  }
  const parts = [];
  const visit = (node, key) => {
    if (typeof node === "string") {
      if (!STRUCTURE_KEYS.has(key)) parts.push(node);
    } else if (Array.isArray(node)) {
      for (const item of node) visit(item, key);
    } else if (node && typeof node === "object") {
      for (const [name, child] of Object.entries(node)) {
        if (!SETTINGS_KEYS.has(name)) visit(child, name);
      }
    }
  };
  visit(value, "");
  return parts.join("\n");
}

/**
 * Cursor movement must not rescan a book-sized buffer for its word count.
 * `textOf` picks what is counted (the source by default); each choice keeps
 * its own cache, so pass a stable function such as `structuredText`.
 */
export function createDocumentMetrics(analyze = textMetrics) {
  const caches = new Map();
  return (model, position = { line: 1, column: 1 }, textOf = null) => {
    if (!model) return { words: 0, characters: 0, ...position };
    let cache = caches.get(textOf);
    if (!cache) caches.set(textOf, (cache = new WeakMap()));
    let entry = cache.get(model);
    if (!entry || entry.version !== model.contentVersion || entry.content !== model.content) {
      const value = analyze(textOf ? textOf(model.content) : model.content, 0);
      entry = {
        version: model.contentVersion,
        content: model.content,
        words: value.words,
        characters: value.characters,
      };
      cache.set(model, entry);
    }
    return { words: entry.words, characters: entry.characters, ...position };
  };
}
