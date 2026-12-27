import {
  MAX_DOCUMENT_BYTES,
  MAX_WORKSPACE_TEXT_BYTES,
  MAX_RESUME_BYTES,
  MAX_CELL_MARKDOWN,
} from "../../core/document-limits.mjs";
export function fitsSource(source, limit) {
  return (
    typeof source === "string" &&
    source.length <= limit &&
    (source.length <= limit / 3 || new TextEncoder().encode(source).length <= limit)
  );
}
export function sourceBudget(kind, model) {
  if (model?.projectPath && model.projectRelativePath) return MAX_WORKSPACE_TEXT_BYTES;
  return kind === "resume" ? MAX_RESUME_BYTES : MAX_DOCUMENT_BYTES;
}
export function fitsCell(text) {
  if (text.length <= MAX_CELL_MARKDOWN) return true;
  if (text.length > 2 * MAX_CELL_MARKDOWN) return false;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (++count > MAX_CELL_MARKDOWN) return false;
    if (text.codePointAt(i) > 0xffff) i++;
  }
  return true;
}
