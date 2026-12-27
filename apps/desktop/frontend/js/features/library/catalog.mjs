import { extension } from "../../core/path-names.mjs";
import { pathIdentity } from "../../core/path-identity.mjs";
export { shelfTypes as TYPES, validType } from "../../core/document-kinds.mjs";
export { resumeData } from "../documents/resume-source.mjs";
export { describe, proseExcerpt } from "../documents/document-summary.mjs";
export { draftFor } from "../documents/drafts.mjs";
export function primaryType(item) {
  if (item.type === "document") return extension(item.path) === "json" ? null : "article";
  return item.type;
}
export function shelfTypeLabel(item) {
  const type = primaryType(item);
  return type ? "shelf" + type : "shelfJsonSource";
}
export const newId = () => globalThis.crypto.randomUUID();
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
