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
      : resume && !name.endsWith(".sheet.json")
        ? "resume"
        : "json";
  if (type === "json") return { type };
  const maxBytes = type === "sheet" ? 8 * 1024 * 1024 : 4 * 1024 * 1024;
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
