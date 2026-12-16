import { invoke } from "../../adapters/tauri.mjs";
import { cancelSidecarRequest, refreshProject } from "../../adapters/project-api.mjs";
import {
  startBookExport,
  startBookPreview,
  startBookValidation,
} from "../../adapters/book-api.mjs";
import { documentDirty, pathKey } from "../../core/documents.mjs";
import { basename } from "../../core/path-names.mjs";
import { pickPublicationOutput } from "../../adapters/publication-api.mjs";
import { matchesPublicationFormat, publicationExtension } from "../../core/publication-formats.mjs";
import { prepareBookFiles } from "../../core/book-preparation.mjs";
import { bookTaskBlocked, claimBookTask } from "../../core/book-task-state.mjs";
import { beginCancellationHandoff } from "../../core/task-handoff.mjs";
import { typesetPreviewMath } from "../../preview/math.mjs";

export function createBookOperations({
  getProject,
  getDocuments,
  query: $,
  queryAll: $$,
  getModalManager,
  bookProject,
  currentProjectContext,
  projectContextIsCurrent,
  applyProjectPayload,
  askConfirmation,
  saveDocument,
  refreshAuthoring,
  showProjectProblems,
  safePreviewHtml,
  requestId,
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
}) {
  const taskState = {
    activeBookRequestId: null,
    activeBookCompletion: null,
    bookCancellationHandoff: null,
  };
  let bookRequestSequence = 0;
  let preparing = false;
  let bookOutputPath = null;
  let listeners;

  function isBusy() {
    return bookTaskBlocked(taskState);
  }

  function setBookOperationStatus(message = "", { kind = "info", running = false } = {}) {
    const container = $("#book-operation-status");
    const text = $("#book-operation-message");
    const cancel = $("#book-cancel-operation");
    if (!container || !text || !cancel) return;
    container.classList.toggle("hidden", !message);
    container.dataset.kind = kind;
    text.textContent = message;
    cancel.classList.toggle("hidden", !running);
    syncBookOperationControls();
  }

  function syncBookOperationControls() {
    const locked = isBusy();
    const tools = $("#book-tools");
    if (locked) tools?.setAttribute("aria-busy", "true");
    else tools?.removeAttribute("aria-busy");
    for (const control of $$(
      "#book-add-chapter, #book-validate, #book-preview, #book-export, #book-chapter-list button",
    )) {
      if (locked) {
        if (!("bookDisabledBeforeLock" in control.dataset)) {
          control.dataset.bookDisabledBeforeLock = String(control.disabled);
        }
        control.disabled = true;
      } else if ("bookDisabledBeforeLock" in control.dataset) {
        control.disabled = control.dataset.bookDisabledBeforeLock === "true";
        delete control.dataset.bookDisabledBeforeLock;
      }
    }
    $$("#book-chapter-list .book-chapter-row").forEach((row) => {
      row.draggable = !locked;
    });
  }

  async function cancelActiveBookOperation() {
    const requestId = taskState.activeBookRequestId;
    if (!requestId) return;
    const sequence = bookRequestSequence;
    const stillActive = () =>
      taskState.activeBookRequestId === requestId && bookRequestSequence === sequence;
    try {
      const response = await cancelSidecarRequest(requestId);
      if (stillActive() && response?.cancel_requested) {
        setBookOperationStatus(t("cancellingOperation"), { running: true });
      }
    } catch (error) {
      if (stillActive()) toast(errorText(error), "error");
    }
  }

  function invalidateBookTaskForProjectChange() {
    const requestId = taskState.activeBookRequestId;
    const completion = taskState.activeBookCompletion;
    bookRequestSequence += 1;
    preparing = false;
    refreshAuthoring();
    taskState.activeBookRequestId = null;
    taskState.activeBookCompletion = null;
    setBookOperationStatus("");
    if (!requestId && !completion) {
      syncBookOperationControls();
      return taskState.bookCancellationHandoff || Promise.resolve(true);
    }
    const handoff = beginCancellationHandoff({
      completion,
      cancel: requestId ? () => cancelSidecarRequest(requestId) : null,
    });
    let trackedHandoff;
    trackedHandoff = handoff.finally(() => {
      if (taskState.bookCancellationHandoff === trackedHandoff) {
        taskState.bookCancellationHandoff = null;
      }
      syncBookOperationControls();
    });
    taskState.bookCancellationHandoff = trackedHandoff;
    syncBookOperationControls();
    return trackedHandoff;
  }

  async function runBookTask(
    startTask,
    { successMessage = "", onSuccess = null, showProblems = false, beforePrepare = null } = {},
  ) {
    const projectPath = getProject()?.path;
    const projectIdentity = pathKey(projectPath);
    let projectContext = currentProjectContext();
    // Claim before any picker, confirmation or save can yield to another click.
    const task = claimBookTask(taskState, () => ({
      requestId: null,
      promise: Promise.resolve().then(async () => {
        const isCurrent = () =>
          sequence === bookRequestSequence && pathKey(getProject()?.path) === projectIdentity;
        if (!projectIdentity || !isCurrent()) return null;
        if (beforePrepare && !(await beforePrepare(isCurrent))) return null;
        const prepared = await prepareBookFiles({
          projectPath,
          getDocuments,
          isDirty: documentDirty,
          isCurrent,
          confirm: () =>
            askConfirmation({
              title: t("bookSaveChangesTitle"),
              message: t("bookSaveChangesHelp"),
              confirmLabel: t("bookSaveAndContinue"),
            }),
          save: saveDocument,
        });
        if (!prepared || !isCurrent()) return null;
        // mardas.toml can change chapter order or bibliography settings. Refresh
        // once after every open project input has reached disk.
        const refreshed = await refreshProject(projectPath);
        if (!isCurrent()) return null;
        applyProjectPayload(refreshed);
        projectContext = currentProjectContext();
        const started = startTask();
        taskState.activeBookRequestId = started.requestId || null;
        setBookOperationStatus(t("bookOperationRunning"), { running: true });
        preparing = false;
        refreshAuthoring();
        return started.promise;
      }),
    }));
    if (!task) {
      toast(t("bookOperationAlreadyRunning"), "warning");
      syncBookOperationControls();
      return null;
    }
    const sequence = ++bookRequestSequence;
    const taskPromise = task.promise;
    preparing = true;
    refreshAuthoring();
    setBookOperationStatus(t("bookOperationRunning"));
    try {
      const result = await taskPromise;
      if (!result) {
        if (sequence === bookRequestSequence) setBookOperationStatus("");
        return null;
      }
      if (sequence !== bookRequestSequence || !projectContextIsCurrent(projectContext)) {
        return null;
      }
      if (
        result?.project?.path &&
        pathKey(result.project.path) !== projectContext.projectIdentity
      ) {
        return null;
      }
      if (result?.project) applyProjectPayload(result.project);
      if (showProblems) {
        const diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
        showProjectProblems(diagnostics);
        const hasWarnings = diagnostics.some((item) => item.severity === "warning");
        const message =
          result.ok === false
            ? t("bookInvalid")
            : hasWarnings
              ? t("bookValidWithWarnings")
              : t("bookValid");
        const kind = result.ok === false ? "error" : hasWarnings ? "warning" : "success";
        setBookOperationStatus(message, { kind });
        toast(message, kind);
        return result;
      }
      if (typeof onSuccess === "function") await onSuccess(result);
      setBookOperationStatus(successMessage || t("bookValid"), { kind: "success" });
      if (successMessage) toast(successMessage, "success");
      return result;
    } catch (error) {
      if (sequence !== bookRequestSequence || !projectContextIsCurrent(projectContext)) {
        return null;
      }
      const payload = errorPayload(error);
      const applicationCode =
        payload?.application_code || payload?.data?.application_code || payload?.code;
      if (applicationCode === "MARDAS-JOB-CANCELLED") {
        setBookOperationStatus(t("searchCancelled"), { kind: "warning" });
        return null;
      }
      const diagnostics =
        payload?.details?.diagnostics ||
        payload?.data?.details?.diagnostics ||
        payload?.diagnostics ||
        [];
      if (diagnostics.length) showProjectProblems(diagnostics);
      setBookOperationStatus(errorText(error), { kind: "error" });
      toast(errorText(error), "error");
      return null;
    } finally {
      if (sequence === bookRequestSequence) {
        preparing = false;
        refreshAuthoring();
        taskState.activeBookRequestId = null;
        taskState.activeBookCompletion = null;
        $("#book-cancel-operation")?.classList.add("hidden");
      }
      syncBookOperationControls();
    }
  }

  function renderBookOutputResult() {
    const container = $("#book-output-result");
    const path = bookOutputPath;
    if (!container) return;
    container.classList.toggle("hidden", !path);
    if (!path) return;
    setTruncatableText($("#book-output-result-name"), basename(path));
    setTruncatableText($("#book-output-result-path"), path);
  }

  function clearBookOutput() {
    bookOutputPath = null;
    renderBookOutputResult();
  }

  async function openBookOutput(reveal = false) {
    if (!bookOutputPath) return;
    try {
      await invoke(reveal ? "reveal_path" : "open_path", { path: bookOutputPath });
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  async function validateActiveBook() {
    if (!getProject()?.path || !bookProject()) return;
    await runBookTask(() => startBookValidation(getProject().path), {
      successMessage: t("bookValid"),
      showProblems: true,
    });
  }

  function renderFullBookPreview(html) {
    const modalManager = getModalManager();
    const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
    const content = (parsed.querySelector(".md2pdf-article") || parsed.body).cloneNode(true);
    // This is a review of the saved chapters, not the publication layout. Keep
    // the ordered contents/references while leaving cover and watermark in PDF.
    content
      .querySelectorAll(":scope > .md2pdf-cover, :scope > .md2pdf-watermark")
      .forEach((element) => element.remove());
    const dialog = $("#book-review-modal");
    const container = $("#book-review-document");
    const token = requestId("book-review");
    container.dataset.reviewToken = token;
    container.dir =
      parsed.body.getAttribute("dir") || parsed.documentElement.getAttribute("dir") || "auto";
    container.lang = parsed.documentElement.lang || "";
    container.replaceChildren();
    // Full renderer styles target html/body and must never escape into the desktop
    // shell. Whole-book review does not replace the active chapter's comparison
    // pane or change its editing mode.
    container.append(safePreviewHtml(content.innerHTML, "book-review-"));
    $("#book-review-project").textContent =
      bookProject()?.title || getProject()?.name || t("bookProject");
    modalManager.open(dialog, {
      initialFocus: "#close-book-review",
      returnFocus: $("#book-preview"),
      onClose: () => {
        container.replaceChildren();
        delete container.dataset.reviewToken;
      },
    });
    void typesetPreviewMath(container, {
      isCurrent: () => container.dataset.reviewToken === token && modalManager.isOpen(dialog),
      errorLabel: t("previewMathFailed"),
    });
  }

  async function previewActiveBook() {
    if (!getProject()?.path || !bookProject()) return;
    await runBookTask(() => startBookPreview(getProject().path), {
      successMessage: t("bookPreviewReady"),
      onSuccess: (result) => renderFullBookPreview(result.html),
    });
  }

  async function exportActiveBook(format = "pdf") {
    const project = getProject();
    const book = bookProject();
    if (!project?.path || !book) return;
    let outputPath;
    let replaceExisting = false;
    await runBookTask(
      () =>
        startBookExport({
          projectPath: project.path,
          outputPath,
          replaceExisting,
        }),
      {
        beforePrepare: async (isCurrent) => {
          const configured = book.output || "dist/book.pdf";
          const absolute = /^(?:[\\/]|[a-z]:[\\/])/i.test(configured);
          const path = absolute ? configured : `${project.path}/${configured}`;
          const suggestedPath = matchesPublicationFormat(path, format)
            ? path
            : path.replace(/\.(?:pdf|html?|tex)$/i, "") + "." + publicationExtension(format);
          outputPath = await pickPublicationOutput(format, suggestedPath);
          if (!outputPath || !isCurrent()) return false;
          if (!matchesPublicationFormat(outputPath, format)) throw new Error(t("output_format"));
          const inspection = await invoke("sidecar_request", {
            request_id: requestId("book-output-check"),
            method: "publication.inspect_output",
            params: { output_path: outputPath },
          });
          if (!isCurrent()) return false;
          if (!inspection?.exists) return true;
          replaceExisting = await askConfirmation({
            title: t("replacePublicationTitle"),
            message: t("replacePublicationMessage").replace(
              "%s",
              () => `\u2068${outputPath}\u2069`,
            ),
            confirmLabel: t("replacePublicationAction"),
            danger: true,
          });
          return replaceExisting && isCurrent();
        },
        successMessage: t("bookExported"),
        onSuccess: (result) => {
          bookOutputPath = result?.output_path || outputPath;
          renderBookOutputResult();
        },
      },
    );
  }

  function reportProgress({ request_id, message }, percent) {
    if (!request_id || request_id !== taskState.activeBookRequestId) return false;
    setBookOperationStatus(`${message || t("bookOperationRunning")} · ${percent}%`, {
      running: true,
    });
    return true;
  }

  function bind({ chooseFormat, openProjectSettings }) {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    const onClick = (selector, listener) =>
      $(selector).addEventListener("click", listener, { signal });
    const closeReview = () => getModalManager().close($("#book-review-modal"));
    onClick("#book-validate", validateActiveBook);
    onClick("#book-preview", previewActiveBook);
    onClick("#book-typography-settings", openProjectSettings);
    onClick("#book-export", () => {
      const context = currentProjectContext();
      chooseFormat((format) => {
        if (!projectContextIsCurrent(context)) {
          toast(t("bookProjectChanged"), "warning");
          return;
        }
        return exportActiveBook(format);
      });
    });
    onClick("#book-cancel-operation", cancelActiveBookOperation);
    onClick("#book-open-output", () => openBookOutput(false));
    onClick("#book-reveal-output", () => openBookOutput(true));
    onClick("#close-book-review", closeReview);
    onClick("#book-review-done", closeReview);
  }

  return {
    bind,
    isPreparing: () => preparing,
    isBusy,
    reportProgress,
    syncBookOperationControls,
    cancelActiveBookOperation,
    invalidateBookTaskForProjectChange,
    renderBookOutputResult,
    clearBookOutput,
    openBookOutput,
    validateActiveBook,
    previewActiveBook,
    exportActiveBook,
  };
}
