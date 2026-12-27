import { documentKinds } from "../../core/document-kinds.mjs";
import { sourceBudget } from "./source-limits.mjs";
import { extension } from "../../core/path-names.mjs";
import { jsonTree } from "./json-source.mjs";
import { resumeData } from "./resume-source.mjs";
import { sheetData } from "./sheet-source.mjs";

const classifications = new WeakMap();

function hasDuplicateKeys(node) {
  if (!node.children) return false;
  return (
    (node.type === "object" &&
      new Set(node.children.map(({ key }) => key)).size !== node.children.length) ||
    node.children.some(({ node: child }) => hasDuplicateKeys(child))
  );
}

function inspectJson(content, path) {
  const name = String(path || "").toLowerCase();
  const sheet = sheetData(content);
  const resume = sheet ? null : resumeData(content);
  const sheetShape =
    sheet?.version === 1 &&
    typeof sheet.id === "string" &&
    Array.isArray(sheet.pages) &&
    sheet.pages.length > 0 &&
    sheet.pages.every((page) => typeof page?.id === "string" && Array.isArray(page.cells));
  const type =
    sheetShape && !name.endsWith(".resume.json")
      ? "sheet"
      : resume && !name.endsWith(documentKinds.sheet.suffix)
        ? "resume"
        : "json";
  if (type === "json") return { type };
  const maxBytes = sourceBudget(type);
  try {
    if (hasDuplicateKeys(jsonTree(content.replace(/^\uFEFF/, ""), maxBytes)))
      return { type: "json" };
  } catch {
    return { type: "json" };
  }
  return type === "sheet" ? { type, sheet } : { type, resume };
}

export function documentType(model) {
  if (!model) return { type: null };
  if (["markdown", "md"].includes(model.kind)) return { type: "article" };
  if (model.kind !== "json")
    return {
      type: extension(model.path) === "txt" || model.libraryType === "note" ? "note" : "text",
    };
  const { content, path } = model;
  const cached = classifications.get(model);
  if (cached && cached.content === content && cached.path === path) return cached.result;
  const result = inspectJson(content, path);
  classifications.set(model, { content, path, result });
  return result;
}

export { documentKinds };

export function isMarkdownModel(model) {
  return !model || ["markdown", "md"].includes(String(model.kind || "markdown").toLowerCase());
}
export function isNoteModel(model) {
  return Boolean(
    model && ["text", "txt"].includes(model.kind) && documentType(model).type === "note",
  );
}

export function documentCapabilities(model) {
  if (!model) return null;
  if (isMarkdownModel(model)) return documentKinds.article;
  if (!["text", "txt", "json"].includes(model.kind)) return null;
  return documentKinds[documentType(model).type];
}

export function supportsDocumentView(model) {
  return Boolean(documentCapabilities(model));
}

export function documentMode(model, preferred) {
  const capabilities = documentCapabilities(model);
  if (!capabilities) return "source";
  if (capabilities.writeOnly) return "write";
  return model.viewMode || capabilities.defaultMode || preferred;
}
