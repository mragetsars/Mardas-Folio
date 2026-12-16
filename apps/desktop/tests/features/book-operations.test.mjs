import test from "node:test";
import assert from "node:assert/strict";
import { createBookOperations } from "../../frontend/js/features/books/operations.mjs";
import {
  createDocument,
  markDocumentSaved,
  updateDocumentContent,
} from "../../frontend/js/core/documents.mjs";
import {
  captureProjectContext,
  projectContextCurrent,
} from "../../frontend/js/core/request-context.mjs";
import { installTauriFixture } from "../fixtures/tauri.mjs";

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(t, { invoke, confirm = async () => true, save } = {}) {
  const document = createDocument({ path: "/book/one.md", content: "# Saved" });
  const state = {
    project: { path: "/book", book: { output: "dist/book.pdf" } },
    projectGeneration: 1,
    documents: [document],
    projectDiagnostics: [],
  };
  const elements = new Map();
  const query = (selector) => {
    if (!elements.has(selector)) {
      const classes = new Set();
      const attributes = new Map();
      elements.set(
        selector,
        Object.assign(new EventTarget(), {
          dataset: {},
          disabled: selector === "#book-chapter-up",
          textContent: "",
          classList: {
            add: (name) => classes.add(name),
            toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
            contains: (name) => classes.has(name),
          },
          setAttribute: (key, value) => attributes.set(key, value),
          removeAttribute: (key) => attributes.delete(key),
        }),
      );
    }
    return elements.get(selector);
  };
  const controls = [query("#book-validate"), query("#book-chapter-up")];
  const notices = [];
  const events = [];
  const native = installTauriFixture(t, {
    invoke: async (command, args) => {
      events.push(args?.method || command);
      if (invoke) return invoke(command, args, state);
      if (args?.method === "project.refresh") return state.project;
      return { ok: true, diagnostics: [] };
    },
  });
  const controller = createBookOperations({
    getProject: () => state.project,
    getDocuments: () => state.documents,
    query,
    queryAll: (selector) => (selector.includes("button") ? controls : []),
    bookProject: () => state.project?.book,
    currentProjectContext: () =>
      captureProjectContext(state.project?.path, state.projectGeneration),
    projectContextIsCurrent: (context) =>
      projectContextCurrent(context, {
        projectPath: state.project?.path,
        projectGeneration: state.projectGeneration,
      }),
    applyProjectPayload: (project) => {
      state.project = project;
      state.projectGeneration += 1;
    },
    askConfirmation: async () => {
      events.push("confirm");
      return confirm();
    },
    saveDocument: async (model) => {
      events.push("save");
      if (save) return save(model);
      markDocumentSaved(model, { path: model.path }, model.content);
      return true;
    },
    refreshAuthoring: () => {},
    showProjectProblems(diagnostics) {
      state.projectDiagnostics = diagnostics;
      events.push("project-problems");
    },
    requestId: (prefix) => prefix,
    t: (key) => key,
    toast: (...notice) => notices.push(notice),
    errorText: (error) => error.message || String(error),
    errorPayload: (error) => error,
    setTruncatableText: (element, value) => {
      element.textContent = value;
    },
  });
  return { state, document, query, notices, events, calls: native.calls, ...controller };
}

test("rebinding Book controls replaces handlers and the export chooser retains project context", async (t) => {
  const fixture = setup(t);
  let choose;
  let openSettings = 0;
  fixture.bind({
    chooseFormat: () => assert.fail("stale export handler"),
    openProjectSettings: () => assert.fail("stale settings handler"),
  });
  fixture.bind({
    chooseFormat(callback) {
      assert.equal(choose, undefined);
      choose = callback;
    },
    openProjectSettings() {
      openSettings += 1;
    },
  });
  fixture.query("#book-typography-settings").dispatchEvent(new Event("click"));
  fixture.query("#book-export").dispatchEvent(new Event("click"));
  assert.equal(openSettings, 1);
  assert.equal(typeof choose, "function");

  fixture.state.projectGeneration += 1;
  await choose("pdf");
  assert.deepEqual(fixture.calls, []);
  assert.deepEqual(fixture.notices, [["bookProjectChanged", "warning"]]);
});

test("validation claims once, saves project inputs and refreshes before starting the sidecar", async (t) => {
  const fixture = setup(t, {
    invoke: async (command, args, state) => {
      if (args.method === "project.refresh") return state.project;
      return { ok: true, diagnostics: [{ severity: "warning", message: "Check title" }] };
    },
  });
  const other = createDocument({ path: "/other/draft.md", content: "" });
  updateDocumentContent(other, "Unrelated unsaved work");
  fixture.state.documents.push(other);
  updateDocumentContent(fixture.document, "# Latest chapter");
  assert.equal(fixture.isPreparing(), false);
  const first = fixture.validateActiveBook();
  assert.equal(fixture.isPreparing(), true);
  assert.equal(fixture.query("#book-validate").disabled, true);
  await fixture.validateActiveBook();
  await first;
  assert.deepEqual(fixture.events, [
    "confirm",
    "save",
    "project.refresh",
    "book.validate",
    "project-problems",
  ]);
  assert.equal(fixture.document.savedContent, "# Latest chapter");
  assert.equal(other.savedContent, "");
  assert.deepEqual(fixture.notices, [
    ["bookOperationAlreadyRunning", "warning"],
    ["bookValidWithWarnings", "warning"],
  ]);
  assert.equal(fixture.query("#book-validate").disabled, false);
  assert.equal(fixture.query("#book-chapter-up").disabled, true);
  assert.equal(fixture.isBusy(), false);
  assert.equal(fixture.isPreparing(), false);
});

for (const reason of ["confirmation", "save"]) {
  test("aborted " + reason + " never starts a book task", async (t) => {
    const fixture = setup(t, {
      confirm: async () => reason !== "confirmation",
      save: async () => false,
    });
    updateDocumentContent(fixture.document, "Keep my draft");
    await fixture.validateActiveBook();
    assert.equal(fixture.calls.length, 0);
    assert.equal(fixture.document.content, "Keep my draft");
    assert.equal(fixture.document.savedContent, "# Saved");
    assert.equal(fixture.isBusy(), false);
    assert.equal(fixture.query("#book-operation-message").textContent, "");
  });
}

test("export claims before the native picker and a cancelled picker does not save or start work", async (t) => {
  const picker = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    invoke: async (command) => {
      assert.equal(command, "pick_pdf_output");
      entered.resolve();
      return picker.promise;
    },
  });
  updateDocumentContent(fixture.document, "Unsaved");
  const first = fixture.exportActiveBook();
  await entered.promise;
  await fixture.exportActiveBook();
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].args.suggested_path, "/book/dist/book.pdf");
  picker.resolve(null);
  await first;
  assert.equal(fixture.document.savedContent, "# Saved");
  assert.equal(fixture.isBusy(), false);
  assert.equal(fixture.isPreparing(), false);
});

test("book output suggestions retain absolute locations and follow the chosen format", async (t) => {
  const cases = [
    ["C:\\Exports\\کتاب.html", "latex", "pick_tex_output", "C:\\Exports\\کتاب.tex"],
    ["\\\\server\\Share\\کتاب.htm", "html", "pick_html_output", "\\\\server\\Share\\کتاب.htm"],
    ["/exports/book.tex", "pdf", "pick_pdf_output", "/exports/book.pdf"],
    ["dist/annual", "pdf", "pick_pdf_output", "/book/dist/annual.pdf"],
  ];
  const fixture = setup(t, { invoke: async () => null });

  for (const [configured, format, command, expectedPath] of cases) {
    fixture.state.project.book.output = configured;
    await fixture.exportActiveBook(format);
    assert.deepEqual(fixture.calls.at(-1), {
      command,
      args: { suggested_path: expectedPath },
    });
  }
});

test("project transition cancels the old task and waits for settlement before allowing another", async (t) => {
  const pending = deferred();
  const entered = deferred();
  let validations = 0;
  const fixture = setup(t, {
    invoke: async (command, args, state) => {
      if (command === "sidecar_cancel") return { cancel_requested: true };
      if (args.method === "project.refresh") return state.project;
      if (++validations === 1) {
        entered.resolve();
        return pending.promise;
      }
      return { ok: true, diagnostics: [] };
    },
  });
  const first = fixture.validateActiveBook();
  await entered.promise;
  const requestId = fixture.calls.find((call) => call.args?.method === "book.validate").args
    .request_id;
  assert.equal(fixture.reportProgress({ request_id: "unrelated" }, 45), false);
  assert.equal(fixture.reportProgress({ request_id: requestId, message: "Checking" }, 45), true);
  assert.equal(fixture.query("#book-operation-message").textContent, "Checking · 45%");
  const handoff = fixture.invalidateBookTaskForProjectChange();
  assert.equal(fixture.isBusy(), true);
  fixture.state.project = { path: "/next-book", book: {} };
  fixture.state.projectGeneration += 1;
  await fixture.exportActiveBook();
  assert.equal(fixture.calls.filter((call) => call.command === "pick_pdf_output").length, 0);
  assert.deepEqual(fixture.calls.at(-1), {
    command: "sidecar_cancel",
    args: { request_id: requestId },
  });
  pending.resolve({ ok: false, diagnostics: [{ severity: "error", message: "Stale" }] });
  await first;
  await handoff;
  assert.deepEqual(fixture.state.projectDiagnostics, []);
  assert.equal(fixture.query("#book-operation-message").textContent, "");
  assert.equal(fixture.isBusy(), false);
  await fixture.validateActiveBook();
  assert.equal(validations, 2);
  assert.deepEqual(fixture.notices.at(-1), ["bookValid", "success"]);
});

for (const outcome of ["accepted", "finalizing", "stale"]) {
  test(`Book cancellation acknowledgement respects the ${outcome} operation`, async (t) => {
    const pending = deferred();
    const cancellation = deferred();
    const entered = deferred();
    const fixture = setup(t, {
      invoke: async (command, args, state) => {
        if (command === "sidecar_cancel") return cancellation.promise;
        if (args.method === "project.refresh") return state.project;
        entered.resolve();
        return pending.promise;
      },
    });
    const task = fixture.validateActiveBook();
    await entered.promise;
    const message = fixture.query("#book-operation-message");
    const before = message.textContent;
    const request = fixture.cancelActiveBookOperation();
    if (outcome === "stale") {
      pending.resolve({ ok: true, diagnostics: [] });
      await task;
    }
    cancellation.resolve({ cancel_requested: outcome !== "finalizing" });
    await request;
    if (outcome === "accepted") {
      assert.equal(message.textContent, "cancellingOperation");
      pending.reject({ code: "MARDAS-JOB-CANCELLED" });
      await task;
      assert.equal(message.textContent, "searchCancelled");
    } else {
      if (outcome === "finalizing") assert.equal(message.textContent, before);
      pending.resolve({ ok: true, diagnostics: [] });
      await task;
      assert.equal(message.textContent, "bookValid");
    }
  });
}

test("changing projects during save prevents refresh and validation of the old project", async (t) => {
  const pending = deferred();
  const entered = deferred();
  const fixture = setup(t, {
    save: async () => {
      entered.resolve();
      return pending.promise;
    },
  });
  updateDocumentContent(fixture.document, "Unsaved");
  const operation = fixture.validateActiveBook();
  await entered.promise;
  const handoff = fixture.invalidateBookTaskForProjectChange();
  fixture.state.project = { path: "/next-book", book: {} };
  pending.resolve(true);
  await operation;
  await handoff;
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.isBusy(), false);
});

test("export keeps create-only output and exposes the engine's actual output path", async (t) => {
  const fixture = setup(t, {
    invoke: async (command, args, state) => {
      if (command === "pick_pdf_output") return "/exports/requested.pdf";
      if (command === "open_path" || command === "reveal_path") return;
      if (args.method === "publication.inspect_output") return { exists: false };
      if (args.method === "project.refresh") return state.project;
      return { output_path: "/exports/actual.pdf", pages: 2 };
    },
  });
  await fixture.exportActiveBook();
  const exported = fixture.calls.find((call) => call.args?.method === "book.export");
  assert.deepEqual(exported.args.params, {
    project_path: "/book",
    output_path: "/exports/requested.pdf",
    create_only: true,
  });
  assert.equal(fixture.query("#book-output-result-path").textContent, "/exports/actual.pdf");
  assert.equal(fixture.query("#book-output-result-name").textContent, "actual.pdf");
  await fixture.openBookOutput();
  await fixture.openBookOutput(true);
  assert.deepEqual(fixture.calls.slice(-2), [
    { command: "open_path", args: { path: "/exports/actual.pdf" } },
    { command: "reveal_path", args: { path: "/exports/actual.pdf" } },
  ]);
  const callCount = fixture.calls.length;
  fixture.clearBookOutput();
  assert.equal(fixture.query("#book-output-result").classList.contains("hidden"), true);
  await fixture.openBookOutput();
  assert.equal(fixture.calls.length, callCount);
});

test("Book HTML replacement requires confirmation and only authorizes the selected output", async (t) => {
  let confirmed = false;
  const fixture = setup(t, {
    confirm: async () => confirmed,
    invoke: async (command, args, state) => {
      if (command === "pick_html_output") {
        assert.equal(args.suggested_path, "/book/dist/book.html");
        return "/exports/کتاب.htm";
      }
      if (args.method === "publication.inspect_output") {
        assert.deepEqual(args.params, { output_path: "/exports/کتاب.htm" });
        return { exists: true };
      }
      if (args.method === "project.refresh") return state.project;
      assert.equal(args.method, "book.export");
      assert.deepEqual(args.params, {
        project_path: "/book",
        output_path: "/exports/کتاب.htm",
        replace_existing: true,
      });
      return { output_path: args.params.output_path };
    },
  });
  await fixture.exportActiveBook("html");
  assert.deepEqual(fixture.events, ["pick_html_output", "publication.inspect_output", "confirm"]);
  assert.equal(fixture.query("#book-output-result-path").textContent, "");

  confirmed = true;
  await fixture.exportActiveBook("html");
  assert.equal(fixture.query("#book-output-result-path").textContent, "/exports/کتاب.htm");
  assert.deepEqual(fixture.events.slice(-3), ["confirm", "project.refresh", "book.export"]);
});

test("task errors retain diagnostic details and release the guard; cancellation stays quiet", async (t) => {
  let error = {
    message: "Invalid book",
    details: { diagnostics: [{ severity: "error", message: "Missing chapter" }] },
  };
  const fixture = setup(t, {
    invoke: async (command, args, state) => {
      if (args.method === "project.refresh") return state.project;
      throw error;
    },
  });
  await fixture.validateActiveBook();
  assert.deepEqual(fixture.state.projectDiagnostics, error.details.diagnostics);
  assert.deepEqual(fixture.notices, [["Invalid book", "error"]]);
  assert.equal(fixture.isBusy(), false);
  error = { data: { application_code: "MARDAS-JOB-CANCELLED" } };
  await fixture.validateActiveBook();
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.query("#book-operation-message").textContent, "searchCancelled");
  assert.equal(fixture.query("#book-validate").disabled, false);
});
