import { restoredAppearance } from "../library/appearance-options.mjs";
import { validType } from "../library/catalog.mjs";
import { pathIdentity } from "../../core/path-identity.mjs";
import { optionalLocalStorage } from "../../adapters/storage.mjs";

export const RECOVERY_STORAGE_KEY = "mardas.desktop.authoring-recovery.v1";
export const MAX_RECOVERY_DOCUMENTS = 12;
export const MAX_RECOVERY_CHARS = 1_000_000;
export const MAX_RECOVERY_TOTAL_CHARS = 3_000_000;

function safeEntries(value) {
  if (!Array.isArray(value)) return [];
  const unique = new Map();
  for (const item of value) {
    if (!item || typeof item.key !== "string" || typeof item.content !== "string") continue;
    if (item.content.length > MAX_RECOVERY_CHARS) continue;
    const updatedAt = Number(item.updatedAt);
    unique.set(item.key, {
      key: item.key,
      path: typeof item.path === "string" ? item.path : null,
      title: typeof item.title === "string" && item.title ? item.title : "Untitled",
      content: item.content,
      ...(["json", "text"].includes(item.kind) ? { kind: item.kind } : {}),
      ...(validType(item.libraryType) && item.libraryType !== "book"
        ? { libraryType: item.libraryType }
        : {}),
      ...(item.libraryAppearance
        ? { libraryAppearance: restoredAppearance(item.libraryAppearance) }
        : {}),
      ...(item.libraryHidden === true ? { libraryHidden: true } : {}),
      revision: typeof item.revision === "string" ? item.revision : null,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    });
  }
  const sorted = [...unique.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const bounded = [];
  let total = 0;
  for (const item of sorted) {
    if (bounded.length >= MAX_RECOVERY_DOCUMENTS) break;
    const size =
      item.content.length +
      (item.libraryAppearance ? JSON.stringify(item.libraryAppearance).length : 0);
    if (total + size > MAX_RECOVERY_TOTAL_CHARS) continue;
    total += size;
    bounded.push(item);
  }
  return bounded;
}

export function recoveryKey(document) {
  return document.path ? `path:${pathIdentity(document.path)}` : `draft:${document.id}`;
}

export function readRecoveries(storage = undefined) {
  const localStorage = optionalLocalStorage(storage);
  try {
    return safeEntries(JSON.parse(localStorage?.getItem(RECOVERY_STORAGE_KEY) || "[]"));
  } catch {
    return [];
  }
}

export function writeRecoveries(entries, storage = undefined) {
  const normalized = safeEntries(entries);
  const localStorage = optionalLocalStorage(storage);
  if (!localStorage) {
    return { ok: false, entries: normalized, error: new Error("Local storage is unavailable") };
  }
  try {
    localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true, entries: normalized };
  } catch (error) {
    return { ok: false, entries: normalized, error };
  }
}

export function saveRecovery(document, storage = undefined, now = Date.now()) {
  if (document.content.length > MAX_RECOVERY_CHARS) {
    return { ok: false, reason: "too_large", entries: readRecoveries(storage) };
  }
  const key = recoveryKey(document);
  const next = [
    {
      key,
      path: document.path,
      title: document.title,
      content: document.content,
      kind: document.kind,
      libraryType: document.libraryType,
      libraryAppearance: document.libraryAppearance,
      // A draft taken off the Library shelf stays off it after a restart.
      libraryHidden: document.libraryMember === false,
      revision: document.revision,
      updatedAt: now,
    },
    ...readRecoveries(storage).filter((item) => item.key !== key),
  ];
  return writeRecoveries(next, storage);
}

export function removeRecovery(documentOrKey, storage = undefined) {
  const key = typeof documentOrKey === "string" ? documentOrKey : recoveryKey(documentOrKey);
  return writeRecoveries(
    readRecoveries(storage).filter((item) => item.key !== key),
    storage,
  );
}

export function recoveryForPath(path, storage = undefined) {
  if (typeof path !== "string" || !path.trim()) return null;
  const key = `path:${pathIdentity(path)}`;
  return readRecoveries(storage).find((item) => item.key === key) ?? null;
}
