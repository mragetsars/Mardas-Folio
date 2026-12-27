import test from "node:test";
import assert from "node:assert/strict";
import { createDocument } from "../../frontend/js/core/documents.mjs";
import { attachProjectMembership } from "../../frontend/js/core/project-lifecycle.mjs";
import { createDocumentPersistence } from "../../frontend/js/features/documents/persistence.mjs";
import { createProjectDocumentLoader } from "../../frontend/js/features/documents/project-document-loader.mjs";
import { prepareForClose } from "../../frontend/js/features/documents/recovery-on-close.mjs";
import { createDocumentRecovery } from "../../frontend/js/features/documents/recovery-session.mjs";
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

const file = "/book/chapter.md";
const project = { path: "/book", files: [{ path: "chapter.md" }] };
const diskHash = "b".repeat(64);
const diskRevision = "200:8:" + diskHash;
const baseRevision = "100:4:" + "a".repeat(64);

function recoverFile(t, revision, { inProject = false, discard = false } = {}) {
  const storage = memoryStorage();
  const handlers = new Map();
  const model = createDocument({ path: file, content: "external", revision: diskRevision });
  if (inProject) attachProjectMembership(model, project);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  assert.equal(saveRecovery({ ...model, content: "draft", revision }, storage).ok, true);
  const recovery = createDocumentRecovery({
    query: (id) => ({ addEventListener: (_, handler) => handlers.set(id, handler) }),
    getModalManager: () => ({ open() {}, close() {} }),
    hasDocument: (item) => item === model,
    activateDocument() {},
    formatMoment: String,
    t: (key) => key,
  });
  recovery.bind();
  assert.equal(recovery.offer(model), true);
  handlers.get(discard ? "#discard-recovery" : "#restore-recovery")();
  return model;
}

test("restoring a draft keeps its original revision through another recovery", (t) => {
  const model = recoverFile(t, baseRevision);
  assert.equal(model.content, "draft");
  assert.equal(model.savedContent, "external");
  assert.equal(model.revision, baseRevision);
  assert.equal(saveRecovery(model).ok, true);
  assert.equal(recoveryForPath(file).revision, baseRevision);
});

test("discarding a stale draft leaves the opened file and its revision alone", (t) => {
  const model = recoverFile(t, baseRevision, { discard: true, inProject: true });
  assert.equal(model.content, "external");
  assert.equal(model.revision, diskRevision);
  assert.equal(model.projectSha256, diskHash);
  assert.equal(recoveryForPath(file), null);
});

test("a project reload cannot silently adopt the disk hash for a recovered draft", async (t) => {
  const model = recoverFile(t, baseRevision, { inProject: true });
  const previous = globalThis.__TAURI__;
  globalThis.__TAURI__ = {
    core: {
      async invoke(_, { method }) {
        assert.equal(method, "project.read");
        return {
          absolute_path: file,
          path: "chapter.md",
          content: "external",
          revision: diskRevision,
          sha256: diskHash,
        };
      },
    },
  };
  t.after(() => {
    if (previous) globalThis.__TAURI__ = previous;
    else delete globalThis.__TAURI__;
  });
  const loader = createProjectDocumentLoader({
    findDocument: () => model,
    prepareSource: () => true,
    images: { request() {}, install() {} },
  });
  const { conflict } = await loader.load({
    project,
    relativePath: "chapter.md",
    current: () => true,
    beforeApply: () => true,
  });
  assert.equal(conflict, true);
  assert.equal(model.revision, baseRevision);
  assert.equal(model.projectSha256, "a".repeat(64));
  assert.equal(model.content, "draft");
});

for (const inProject of [false, true]) {
  test(
    "a recovery with no base cannot overwrite its " +
      (inProject ? "project" : "standalone") +
      " file",
    async (t) => {
      const model = recoverFile(t, null, { inProject });
      const messages = [];
      const persistence = createDocumentPersistence({
        openDocuments: { contains: () => true, list: () => [model] },
        activeDocument: () => model,
        isMarkdownModel: () => true,
        t: (key) => key,
        toast: (message) => messages.push(message),
      });
      assert.equal(await persistence.persistDocumentModel(model), false);
      assert.deepEqual(messages, ["unverifiedRevision"]);
      assert.equal(model.content, "draft");
      assert.equal(model.revision, null);
      assert.equal(recoveryForPath(file).content, "draft");
    },
  );
}
