import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RECOVERY_CHARS,
  readRecoveries,
  recoveryForPath,
  removeRecovery,
  saveRecovery,
} from "../../frontend/js/features/documents/recovery.mjs";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("recovery snapshots are bounded and addressable by path", () => {
  const storage = memoryStorage();
  const document = {
    id: "1",
    path: "C:\\Docs\\a.md",
    title: "a.md",
    content: "dirty",
    revision: "r1",
  };
  assert.equal(saveRecovery(document, storage, 10).ok, true);
  assert.equal(recoveryForPath("c:/docs/a.md", storage).content, "dirty");
  assert.equal(readRecoveries(storage).length, 1);
  removeRecovery(document, storage);
  assert.equal(readRecoveries(storage).length, 0);
});

test("a draft taken off the Library stays off it after recovery", () => {
  const storage = memoryStorage();
  const draft = { id: "d1", path: null, title: "Draft", content: "x", revision: null };
  saveRecovery({ ...draft, libraryMember: false }, storage, 10);
  assert.equal(readRecoveries(storage)[0].libraryHidden, true);
  saveRecovery({ ...draft, libraryMember: true }, storage, 20);
  assert.equal("libraryHidden" in readRecoveries(storage)[0], false);
  saveRecovery(draft, storage, 30);
  assert.equal("libraryHidden" in readRecoveries(storage)[0], false);
});

test("oversized browser recovery is rejected without throwing", () => {
  const storage = memoryStorage();
  const result = saveRecovery(
    { id: "1", path: null, title: "x", content: "x".repeat(MAX_RECOVERY_CHARS + 1) },
    storage,
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "too_large");
});

import { prepareForClose } from "../../frontend/js/features/documents/recovery-on-close.mjs";

test("close protects editor and Studio together without evicting a previous recovery", () => {
  const storage = memoryStorage();
  const drafts = Array.from({ length: 13 }, (_, i) => ({
    id: String(i),
    title: "note",
    content: String(i),
    persisted: false,
  }));
  const close = (items, studio = [], store = storage) =>
    prepareForClose({
      storage: store,
      commitAuthoringDrafts: () => true,
      documentMetadata: { commit: () => true },
      getDocuments: () => items,
      studioSaves: { pendingDocuments: () => studio },
    });
  assert.equal(close(drafts.slice(0, 12)), true);
  const before = readRecoveries(storage);
  assert.equal(close(drafts), false);
  assert.equal(close([], drafts.slice(12)), false);
  assert.equal(close([{ ...drafts[0], content: "x".repeat(MAX_RECOVERY_CHARS + 1) }]), false);
  assert.equal(
    close([drafts[0]], [], {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error("quota");
      },
    }),
    false,
  );
  assert.deepEqual(readRecoveries(storage), before);
});
