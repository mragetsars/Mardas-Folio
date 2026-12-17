import { basename, extension } from "../../core/path-names.mjs";
import { pathIdentity } from "../../core/path-identity.mjs";
import { parseFrontMatter, bodyStartOffset } from "../../core/markdown-analysis.mjs";
import { newResumeSource, resumeData, resumeSkills } from "../documents/resume-source.mjs";
import { newSheetSource, sheetThumbnail } from "../documents/sheet-source.mjs";

import { documentType } from "../documents/document-type.mjs";

export { resumeData };
export const TYPES = ["book", "sheet", "note", "resume", "article"];
export const validType = (value) => TYPES.includes(value) || value === "document";
export function primaryType(item) {
  if (item.type === "document") return extension(item.path) === "json" ? null : "article";
  return item.type;
}
export function shelfTypeLabel(item) {
  const type = primaryType(item);
  return type ? "shelf" + type : "shelfJsonSource";
}
export const newId = () => globalThis.crypto.randomUUID();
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

export function draftFor(type, t) {
  const kind = { article: "markdown", note: "text", resume: "json", sheet: "json" }[type];
  if (!kind) throw new Error("Invalid document type");
  const content = type === "resume" ? newResumeSource() : type === "sheet" ? newSheetSource() : "";
  return {
    kind,
    content,
    title: t("shelfNew" + type[0].toUpperCase() + type.slice(1)),
    libraryType: type,
  };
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

const previewFields = ["detail", "author", "organization", "summary", "skills", "grid"];
export function privatePreview() {
  return Object.fromEntries(["title", ...previewFields].map((key) => [key, ""]));
}

export function librarySourceContains(item, path) {
  const source = pathIdentity(item.path);
  const candidate = pathIdentity(path);
  if (!source || !candidate) return false;
  if (item.type !== "book") return source === candidate;
  const directory = source.replace(/[/]+$/, "");
  return candidate === directory || candidate.startsWith(directory + "/");
}

export function upsert(items, record) {
  const key = pathIdentity(record.path);
  const prior = items.find((item) => pathIdentity(item.path) === key);
  if (!prior)
    return [
      ...items,
      items.some((item) => item.id === record.id) ? { ...record, id: newId() } : record,
    ];
  if (
    prior.type === record.type &&
    prior.title === record.title &&
    previewFields.every((field) => (prior[field] || "") === (record[field] || ""))
  )
    return items;
  return items.map((item) =>
    item.id === prior.id
      ? {
          ...item,
          type: record.type,
          title: record.title,
          ...Object.fromEntries(previewFields.map((field) => [field, record[field] || ""])),
        }
      : item,
  );
}

export function moveVisible(items, movingId, targetId, visibleIds, side) {
  const visible = new Set(visibleIds);
  const order = items.filter((item) => visible.has(item.id));
  const from = order.findIndex((item) => item.id === movingId);
  const target = order.findIndex((item) => item.id === targetId);
  if (from < 0 || target < 0 || from === target) return items;
  const insert =
    target -
    Number(from < target) +
    Number((side || (from < target ? "after" : "before")) === "after");
  if (insert === from) return items;
  order.splice(insert, 0, order.splice(from, 1)[0]);
  let cursor = 0;
  return items.map((item) => (visible.has(item.id) ? order[cursor++] : item));
}

export function packNotes(items) {
  const slots = [];
  for (const item of items) {
    const last = slots.at(-1);
    if (item.type === "note" && last?.length === 1 && last[0].type === "note") last.push(item);
    else slots.push([item]);
  }
  return slots;
}

export { searchKey } from "../../core/persian.mjs";

export function createCatalogue({ read, write, changed }) {
  let snapshot = { items: [], revision: 0 };
  let ready = false;
  let pending = Promise.resolve();
  const serial = (run) => {
    const task = pending.then(run);
    pending = task.catch(() => {});
    return task;
  };
  async function load(request = read) {
    const data = await request();
    if (!Number.isSafeInteger(data?.revision) || !Array.isArray(data.items))
      throw new Error("Invalid shelf response");
    snapshot = data;
    ready = true;
  }
  function change(edit) {
    return serial(async () => {
      if (!ready) await load();
      for (let attempt = 0; ; attempt++) {
        const items = edit(snapshot.items);
        if (items === snapshot.items) {
          changed();
          return;
        }
        try {
          const { revision } = await write(snapshot.revision, items);
          snapshot = { items, revision };
          changed();
          return;
        } catch (error) {
          const code = error?.application_code || error?.data?.application_code || error?.code;
          if (attempt || code !== "MARDAS-LIBRARY-CONFLICT") throw error;
          await load();
        }
      }
    });
  }
  return {
    change,
    get items() {
      return snapshot.items;
    },
    get revision() {
      return snapshot.revision;
    },
    refresh: (request) =>
      serial(async () => {
        await load(request);
        changed();
      }),
  };
}
