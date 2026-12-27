import { basename } from "../../core/path-names.mjs";
import { validType } from "../../core/document-kinds.mjs";
import { parseFrontMatter, bodyStartOffset } from "../../core/markdown-analysis.mjs";
import { resumeSkills } from "./resume-source.mjs";
import { sheetThumbnail } from "./sheet-source.mjs";
import { documentType } from "./document-type.mjs";
const short = (value, max = 240) =>
  typeof value === "string" ? Array.from(value.trim()).slice(0, max).join("") : "";

/**
 * The first line of running prose, as plain text.
 *
 * A card shows this under the title. Markdown structure (callout markers, fences,
 * images, tables, rules, raw HTML, definitions) is not prose, and inline markup
 * would show as stray punctuation, so both are removed. Returns "" when the
 * excerpt holds no prose.
 */
export function proseExcerpt(body, max = 110) {
  let fence = "";
  for (const raw of String(body || "").split(/\r?\n/)) {
    let line = raw.trim();
    const marker = line.match(/^(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = "";
      continue;
    }
    if (fence || !line || line.startsWith("#") || line.startsWith("|")) continue;
    line = line.replace(/^(?:>\s*)+/, "").trim();
    line = line.replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "");
    if (!line || /^\[!\w+\][+-]?/.test(line) || /^:{3,}/.test(line)) continue;
    if (/^(?:[-*_=]\s*){3,}$/.test(line) || /^\|?[\s:|-]+\|[\s:|-]*$/.test(line)) continue;
    if (/^\[\^?[^\]]+\]:/.test(line) || /^<[^>]+>$/.test(line) || /^<\/?\w+[^>]*>$/.test(line))
      continue;
    line = line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/(\*\*|__|~~|[*_`])/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (/[\p{L}\p{N}]/u.test(line)) return short(line, max);
  }
  return "";
}

export function describe(model, stored) {
  const sample = (model.content || "").slice(0, 16000);
  const fields = model.kind === "markdown" ? parseFrontMatter(sample).fields : {};
  const { type: semanticType, sheet, resume } = documentType(model);
  const type =
    semanticType === "json"
      ? stored?.type || model.libraryType
        ? "document"
        : null
      : sheet || resume
        ? semanticType
        : stored?.type || model.libraryType || (semanticType === "text" ? null : semanticType);
  if (!validType(type)) return null;
  let title = "",
    detail = "",
    author = "";
  const extra = {};
  // A thumbnail reads a bounded excerpt. The editor keeps the complete source.
  if (type === "resume") {
    const basics = resume?.basics || {};
    title = short(basics.displayName) || short(basics.name);
    detail = short(basics.label, 110);
    extra.summary = short(basics.summary);
    extra.skills = short(resumeSkills(resume).join(", "), 180);
  } else if (type === "sheet") {
    title = short(sheet?.title);
    detail = short(Array.isArray(sheet?.pages) ? sheet.pages[0]?.title : "", 110);
    const picture = sheetThumbnail(sheet);
    extra.grid = picture ? JSON.stringify(picture) : "";
  } else if (model.kind === "json") {
    title =
      String(model.path || model.title || "JSON")
        .split(/[\\/]/)
        .at(-1) || "JSON";
  } else if (type === "note") {
    const lines = sample
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(Boolean);
    title = short(lines[0]);
    detail = short(lines.slice(1, 4).join("\n"), 110);
  } else {
    const body = sample.slice(bodyStartOffset(sample));
    if (type === "document")
      extra.organization = short(fields.organization || fields.institution, 110);
    title = short(fields.title) || short(body.match(/^#\s+(.+)$/m)?.[1]);
    detail = short((type === "article" && fields.journal) || proseExcerpt(body), 110);
    author = short(
      [
        short(fields.author),
        typeof fields.year === "number" ? String(fields.year) : short(fields.year),
      ]
        .filter(Boolean)
        .join(" · "),
      110,
    );
  }
  return {
    type,
    title: title || short(basename(model.path) || model.title),
    detail,
    author,
    ...extra,
  };
}
