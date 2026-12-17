import { pathIdentity } from "../../core/path-identity.mjs";
import { optionalLocalStorage } from "../../adapters/storage.mjs";
export const RECENT_STORAGE_KEY = "mardas.desktop.recent-documents.v1",
  MAX_RECENT_DOCUMENTS = 8;
function entry(value) {
  if (!value || typeof value.path !== "string" || !value.path.trim()) return null;
  const stamp = Number(value.openedAt);
  return {
    path: value.path.trim(),
    openedAt: Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now(),
  };
}
export function normalizeRecents(value, limit = MAX_RECENT_DOCUMENTS) {
  if (!Array.isArray(value)) return [];
  const unique = new Map();
  for (const item of value) {
    const normalized = entry(item);
    if (!normalized) continue;
    const key = pathIdentity(normalized.path),
      old = unique.get(key);
    if (!old || old.openedAt < normalized.openedAt) unique.set(key, normalized);
  }
  return [...unique.values()].sort((a, b) => b.openedAt - a.openedAt).slice(0, Math.max(0, limit));
}
export function addRecent(recents, path, openedAt = Date.now()) {
  return normalizeRecents([{ path, openedAt }, ...(Array.isArray(recents) ? recents : [])]);
}
export function removeRecent(recents, path) {
  const key = pathIdentity(path);
  return normalizeRecents(recents).filter((item) => pathIdentity(item.path) !== key);
}
export function readRecents(storage = undefined) {
  const localStorage = optionalLocalStorage(storage);
  try {
    return normalizeRecents(JSON.parse(localStorage?.getItem(RECENT_STORAGE_KEY) || "[]"));
  } catch {
    return [];
  }
}
export function writeRecents(recents, storage = undefined) {
  const normalized = normalizeRecents(recents),
    localStorage = optionalLocalStorage(storage);
  try {
    localStorage?.setItem(RECENT_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Optional history must not turn a successful disk save into a failure. */
  }
  return normalized;
}

export function createRecentDocuments(storage) {
  let items = Object.freeze(readRecents(storage));

  function persist(next) {
    items = Object.freeze(writeRecents(next, storage));
  }

  return {
    list: () => items,
    remember(path) {
      if (path) persist(addRecent(items, path));
    },
    forget(path) {
      persist(removeRecent(items, path));
    },
    forgetMatching(matches) {
      persist(items.filter(({ path }) => !matches(path)));
    },
  };
}
