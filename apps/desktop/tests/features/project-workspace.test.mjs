import test from "node:test";
import assert from "node:assert/strict";
import { createProjectWorkspace } from "../../frontend/js/features/workspace/project.mjs";
import { createDocumentTabSelection } from "../../frontend/js/features/documents/tab-selection.mjs";
import { installTauriFixture } from "../fixtures/tauri.mjs";

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(t, { invoke, query, activeDocument = () => null } = {}) {
  const state = { project: null, generation: 0 };
  const selection = createDocumentTabSelection(() => []);
  const events = [];
  const notices = [];
  const native = installTauriFixture(t, { invoke });
  const controller = createProjectWorkspace({
    getProject: () => state.project,
    getProjectGeneration: () => state.generation,
    search: { cancel: async () => false, bind() {} },
    query,
    activeDocument,
    beginDocumentActivation: selection.beginActivation,
    invalidateBookTaskForProjectChange: () => {
      events.push("cancelBook");
      return Promise.resolve(true);
    },
    applyProjectPayload: (payload) => {
      state.project = payload.project || payload;
      state.generation += 1;
      events.push(state.project.path);
    },
    showView: (name) => events.push("view:" + name),
    activateSidebar: (name) => events.push("sidebar:" + name),
    openProjectRelativeFile: async (path) => events.push("file:" + path),
    t: (key) => key,
    toast: (...notice) => notices.push(notice),
    errorText: (error) => error.message,
  });
  return { state, selection, events, notices, calls: native.calls, ...controller };
}

test("rebinding project controls releases the previous close handler", (t) => {
  const close = new EventTarget();
  const controller = setup(t, {
    query: (selector) => (selector === "#close-project" ? close : null),
  });
  const calls = [];
  controller.bind(() => calls.push("old"));
  controller.bind(() => calls.push("current"));
  close.dispatchEvent(new Event("click"));
  assert.deepEqual(calls, ["current"]);
});

test("a folder picker result cannot reopen a project after a newer load", async (t) => {
  const picked = deferred();
  const shown = deferred();
  const fixture = setup(t, {
    invoke(command, args) {
      if (command === "pick_project_directory") {
        shown.resolve();
        return picked.promise;
      }
      return { project: { path: args.params.path } };
    },
  });
  const choosing = fixture.chooseProjectDirectory();
  await shown.promise;
  await fixture.loadProject("/new");
  picked.resolve("/late");
  await choosing;
  assert.equal(fixture.state.project.path, "/new");
  assert.deepEqual(
    fixture.calls.map(({ command, args }) => args?.method ?? command),
    ["pick_project_directory", "project.open"],
  );
});

test("overlapping project loads apply only the most recent reply", async (t) => {
  const pending = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    invoke: async (command, args) => {
      if (args.params.path === "/first") {
        entered.resolve();
        return pending.promise;
      }
      return { project: { path: "/second" }, book: { chapters: [{ path: "two.md" }] } };
    },
  });
  const first = fixture.loadProject("/first");
  await entered.promise;
  const second = fixture.loadProject("/second");
  pending.resolve({ project: { path: "/first" }, book: { chapters: [{ path: "one.md" }] } });
  assert.equal(await first, null);
  await second;
  assert.equal(fixture.state.project.path, "/second");
  assert.deepEqual(fixture.events, [
    "cancelBook",
    "cancelBook",
    "/second",
    "view:workspace",
    "sidebar:project",
    "file:two.md",
  ]);
  assert.deepEqual(fixture.notices, [["projectOpened", "success"]]);
});

test("a user activation during project loading keeps focus while attaching the project", async (t) => {
  const pending = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    invoke: async () => {
      entered.resolve();
      return pending.promise;
    },
  });
  const loading = fixture.loadProject("/book");
  await entered.promise;
  fixture.selection.invalidateActivation();
  pending.resolve({ path: "/book", book: { chapters: [{ path: "one.md" }] } });
  await loading;
  assert.equal(fixture.state.project.path, "/book");
  assert.deepEqual(fixture.events, ["cancelBook", "/book"]);
  assert.deepEqual(fixture.notices, []);
});

test("restoring a session suppresses announcements and automatic chapter activation", async (t) => {
  const fixture = setup(t, {
    invoke: async () => ({
      path: "/book",
      book: { chapters: [{ path: "one.md" }] },
    }),
  });
  await fixture.loadProject("/book", { announce: false, openFirstChapter: false });
  assert.deepEqual(fixture.events, ["cancelBook", "/book", "view:workspace", "sidebar:project"]);
  assert.deepEqual(fixture.notices, []);
});

test("refresh after project closure cannot reattach the old project", async (t) => {
  const pending = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    invoke: async () => {
      entered.resolve();
      return pending.promise;
    },
  });
  fixture.state.project = { path: "/book" };
  const refresh = fixture.refreshActiveProject();
  await entered.promise;
  fixture.state.project = null;
  fixture.invalidateOpening();
  pending.resolve({ path: "/book" });
  await refresh;
  assert.equal(fixture.state.project, null);
  assert.deepEqual(fixture.events, []);
  assert.deepEqual(fixture.notices, []);
});

test("a late refresh cannot replace a newer snapshot of the same workspace", async (t) => {
  const pending = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    invoke: async () => {
      entered.resolve();
      return pending.promise;
    },
  });
  const original = { path: "/book", config_sha256: "read-before-chapter-change" };
  const newer = { path: "/book", config_sha256: "read-after-chapter-change" };
  fixture.state.project = original;
  const refresh = fixture.refreshActiveProject();
  await entered.promise;
  fixture.state.project = newer;
  fixture.state.generation += 1;
  pending.resolve({ project: original });
  await refresh;
  assert.equal(fixture.state.project, newer);
  assert.deepEqual(fixture.events, []);
  assert.deepEqual(fixture.notices, []);
});

test("opening the same project preserves the active document and does not cancel book work", async (t) => {
  const fixture = setup(t, {
    activeDocument: () => ({ path: "/book/two.md" }),
    invoke: async () => ({ path: "/book", book: { chapters: [{ path: "one.md" }] } }),
  });
  fixture.state.project = { path: "/book" };
  await fixture.loadProject("/book");
  assert.deepEqual(fixture.events, ["/book", "view:workspace", "sidebar:project"]);
});

test("only the current project request can report an open or refresh failure", async (t) => {
  const opening = deferred();
  const openStarted = deferred();
  const refreshing = deferred();
  const refreshStarted = deferred();
  const staleError = new Error("Old project failed");
  const fixture = setup(t, {
    invoke(command, args) {
      if (command === "pick_project_directory") return "/old";
      if (args.method === "project.refresh") {
        refreshStarted.resolve();
        return refreshing.promise;
      }
      if (args.params.path === "/old") {
        openStarted.resolve();
        return opening.promise;
      }
      if (args.params.path === "/unreadable") throw new Error("Current project failed");
      return { project: { path: args.params.path } };
    },
  });
  const old = fixture.chooseProjectDirectory();
  await openStarted.promise;
  const next = fixture.loadProject("/next");
  opening.reject(staleError);
  await old;
  await next;
  const refresh = fixture.refreshActiveProject();
  await refreshStarted.promise;
  const current = fixture.loadProject("/current");
  refreshing.reject(staleError);
  await refresh;
  await current;
  await assert.rejects(fixture.loadProject("/unreadable"), /Current project failed/);
  assert.equal(fixture.state.project.path, "/current");
  assert.deepEqual(fixture.notices, [
    ["projectOpened", "success"],
    ["projectOpened", "success"],
  ]);
});
