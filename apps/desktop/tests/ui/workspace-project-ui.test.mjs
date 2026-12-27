import { projectCommands } from "../../frontend/js/features/workspace/project-commands.mjs";
import test from "node:test";
import { createProjectSession } from "../../frontend/js/core/project-lifecycle.mjs";
import { createOpenDocuments } from "../../frontend/js/features/documents/open-documents.mjs";
import { createProjectLifecycle } from "../../frontend/js/features/workspace/project-lifecycle.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const index = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
const projectWorkspace = readFileSync(
  new URL("../../frontend/js/features/workspace/project.mjs", import.meta.url),
  "utf8",
);
const main = readFileSync(new URL("../../frontend/js/main.mjs", import.meta.url), "utf8");

test("an open project exposes one close action with an explicit keep-open-tabs contract", () => {
  assert.match(index, /id="close-project"[^>]*data-i18n-title="closeProjectHelp"/);
  assert.match(index, /id="close-project"[\s\S]*?<span data-i18n="closeProject">/);
  const projectSession = { project: null };
  let closed = 0;
  const action = () =>
    projectCommands({ t: (key) => key, projectSession, closeActiveProject: () => closed++ }).find(
      (item) => item.id === "close-project",
    );
  assert.equal(action().enabled, false);
  projectSession.project = { path: "/book" };
  assert.equal(action().enabled, true);
  action().run();
  assert.equal(closed, 1);
  assert.match(main, /bindProjectControls\(closeActiveProject\)/);
  assert.match(projectWorkspace, /on\("#close-project", "click", closeProject\)/);
  assert.match(main, /closeActiveProject \} = createProjectLifecycle\(/);
});

test("book projects expose one project-level close action in the Project inspector", () => {
  assert.match(
    index,
    /id="sidebar-panel-project"[\s\S]*?id="close-project"[^>]*data-i18n-title="closeProjectHelp"/,
  );
  const projectFileSection =
    index.match(
      /<section class="navigator-section navigator-project-section[\s\S]*?<\/section>/,
    )?.[0] || "";
  assert.notEqual(projectFileSection, "");
  assert.doesNotMatch(projectFileSection, /id="close-project"/);
  assert.doesNotMatch(index, /id="book-close-project"/);
  assert.match(projectWorkspace, /\$\("#close-project"\)\.hidden = !project/);
  assert.doesNotMatch(main, /book-close-project/);
});

test("closing the project clears project state without closing open tabs", async () => {
  const openDocuments = createOpenDocuments();
  const draft = { id: "tab", path: "/book/one.md", content: "ویرایش" };
  openDocuments.add(draft);
  openDocuments.select(draft.id);
  const projectSession = createProjectSession(openDocuments.list);
  projectSession.apply({ path: "/book", files: [{ path: "one.md" }] });
  assert.ok(projectSession.contains(draft));
  const persisted = [];
  const views = [];
  const noop = () => {};
  let finish;
  const pending = new Promise((resolve) => (finish = resolve));
  const { closeActiveProject } = createProjectLifecycle({
    openDocuments,
    projectSession,
    activeDocument: openDocuments.activeDocument,
    invalidateProjectOpening: noop,
    closeChapterModal: noop,
    invalidateBookTaskForProjectChange: () => pending,
    clearBookOutput: noop,
    projectSearch: { clear: noop },
    bibliographyRequests: { resetProject: noop },
    documentAssets: { invalidate: noop, refresh: noop },
    documentDiagnostics: { render: noop },
    renderProjectWorkspace: noop,
    renderBookWorkspace: noop,
    renderCitations: noop,
    renderWorkspace: noop,
    activateSidebar: noop,
    updateAuthoringMode: noop,
    workspacePaneOpen: () => false,
    focusDocument: noop,
    toast: noop,
    t: (key) => key,
    persistSession: () => persisted.push(projectSession.path),
    showView: (name) => views.push(name),
  });
  const cleanup = closeActiveProject();
  assert.deepEqual(persisted, [null]);
  assert.deepEqual(views, ["workspace"]);
  assert.equal(openDocuments.activeDocument(), draft);
  assert.equal(draft.projectPath, undefined);
  assert.equal(draft.content, "ویرایش");
  finish("cancelled");
  const [book] = await cleanup;
  assert.deepEqual(book, { status: "fulfilled", value: "cancelled" });
  assert.deepEqual(openDocuments.list(), [draft]);
});
