import { invoke } from "../../adapters/tauri.mjs";
import { saveProjectFile } from "../../adapters/project-api.mjs";
import { saveDocument, saveTextDocument } from "../../adapters/authoring-api.mjs";
import {
  documentDirty,
  findSavePathCollision,
  markDocumentSaved,
  pathKey,
} from "../../core/documents.mjs";
import { normalizedTabOrder, nextTabAfterClose } from "./tab-order.mjs";
import { recoveryKey, removeRecovery, saveRecovery } from "./recovery.mjs";
import { documentType } from "./document-type.mjs";

export function createDocumentPersistence({
  state,
  query: $,
  commitDrafts,
  activeDocument,
  isMarkdownModel,
  saveCoordinator,
  activateDocument,
  focusDocument,
  saveRecent,
  onSaved = () => {},
  persistSession,
  renderWorkspace,
  renderDocumentTabs,
  refreshActiveProject,
  setSaveState,
  askConfirmation,
  t,
  toast,
  errorText,
  errorPayload,
}) {
  let closing = false;
  const savingPaths = new Map();
  const recoveryTimers = new Map();

  async function saveActiveDocument({ saveAs = false, force = false } = {}) {
    if (!commitDrafts()) return false;
    const model = activeDocument();
    if (!model || saveCoordinator.isSaving(model.id)) return false;
    return saveCoordinator.save(model, () => persistDocumentModel(model, { saveAs, force }), {
      alwaysRun: saveAs,
    });
  }

  async function persistDocumentModel(
    model,
    {
      saveAs = false,
      force = false,
      refreshProjectOnSave = true,
      studioSource = false,
      confirmConflict = true,
    } = {},
  ) {
    if (studioSource ? !model.path || !model.revision : !state.documents.includes(model))
      return false;
    if (model.readOnly && !saveAs) {
      toast(t("readOnlyDocument"), "error");
      return false;
    }
    const contentSnapshot = model.content;
    const { type } = documentType(model);
    const sheet = type === "sheet";
    let path = model.path;
    if (!path || saveAs) {
      try {
        const picker = isMarkdownModel(model) ? "pick_markdown_output" : "pick_text_output";
        path = await invoke(picker, {
          suggested_path:
            model.path ||
            model.title.replace(/\s+/g, "-") +
              (sheet
                ? ".sheet.json"
                : model.kind === "json"
                  ? ".json"
                  : isMarkdownModel(model)
                    ? ".md"
                    : ".txt"),
        });
      } catch (error) {
        if (activeDocument()?.id === model.id) toast(errorText(error), "error");
        return false;
      }
      if (!path) return false;
    }
    if (
      (sheet && (!model.path || saveAs) && !/\.sheet\.json$/i.test(path)) ||
      (type === "resume" && !/\.json$/i.test(path)) ||
      (type === "note" && !/\.txt$/i.test(path))
    ) {
      toast(t("shelfExtension"), "error");
      return false;
    }
    const collision = findSavePathCollision(state.documents, model, path);
    const destinationKey = pathKey(path);
    const writing = savingPaths.get(destinationKey);
    if (collision || (writing && writing !== model)) {
      if (collision && activeDocument() === model) void activateDocument(collision.id);
      toast(t("saveAsPathAlreadyOpen"), "error");
      return false;
    }
    if (!writing) savingPaths.set(destinationKey, model);
    model.saveState = "saving";
    if (activeDocument()?.id === model.id) setSaveState("saving");
    const isProjectSave = !saveAs && Boolean(model.projectPath && model.projectRelativePath);
    try {
      const previousRecoveryKey = recoveryKey(model);
      let result;
      if (isProjectSave) {
        result = await saveProjectFile({
          projectPath: model.projectPath,
          relativePath: model.projectRelativePath,
          content: contentSnapshot,
          expectedSha256: model.projectSha256,
        });
        model.projectSha256 = result.sha256;
        markDocumentSaved(
          model,
          {
            path: result.absolute_path || model.path,
            revision: result.revision,
            read_only: result.read_only,
          },
          contentSnapshot,
        );
      } else {
        const saveStandalone = isMarkdownModel(model) ? saveDocument : saveTextDocument;
        result = await saveStandalone({
          path,
          content: contentSnapshot,
          expectedRevision: pathKey(path) === pathKey(model.path) ? model.revision : null,
          force,
        });
        markDocumentSaved(model, result, contentSnapshot);
        if (saveAs && model.projectPath) {
          delete model.projectPath;
          delete model.projectRelativePath;
          delete model.projectSha256;
        }
      }
      model.saveState = null;
      removeRecovery(previousRecoveryKey);
      if (documentDirty(model)) saveRecovery(model);
      else {
        removeRecovery(model);
        cancelRecoveryTimer(model);
      }
      if (studioSource) return true;
      saveRecent(model.path);
      await onSaved(model);
      persistSession();
      if (activeDocument()?.id === model.id) {
        renderWorkspace();
        toast(t("documentSaved"), "success");
      } else {
        renderDocumentTabs();
      }
      if (refreshProjectOnSave && isProjectSave && model.projectRelativePath === "mardas.toml") {
        void refreshActiveProject();
      }
      return true;
    } catch (error) {
      model.saveState = "error";
      if (activeDocument()?.id === model.id) setSaveState("error");
      const payload = errorPayload(error);
      const applicationCode =
        payload?.application_code || payload?.data?.application_code || payload?.code;
      const conflict =
        applicationCode === "MARDAS-DOCUMENT-CONFLICT" ||
        applicationCode === "MARDAS-PROJECT-FILE-CHANGED" ||
        applicationCode === "project_file_changed";
      if (conflict) {
        if (isProjectSave) {
          if (activeDocument()?.id === model.id) toast(t("projectFileConflict"), "error");
          return false;
        }
        if (!confirmConflict || studioSource) {
          toast(errorText(error), "error");
          return false;
        }
        const overwrite = await askConfirmation({
          title: t("externalChange"),
          message: t("documentConflict"),
          confirmLabel: t("forceSave"),
          danger: true,
        });
        if (overwrite)
          return await persistDocumentModel(model, {
            saveAs: false,
            force: true,
            refreshProjectOnSave,
          });
        return false;
      }
      toast(errorText(error), "error");
      return false;
    } finally {
      if (!writing && savingPaths.get(destinationKey) === model) savingPaths.delete(destinationKey);
    }
  }

  function requestCloseDocument(id) {
    return requestCloseDocuments([id]);
  }

  async function requestCloseDocuments(ids) {
    if (closing) return false;
    const order = normalizedTabOrder(
      state.tabOrder || [],
      state.documents.map(({ id }) => id),
    );
    const requested = new Set(ids);
    const models = order
      .filter((id) => requested.has(id))
      .map((id) => state.documents.find((model) => model.id === id));
    if (!models.length) return false;
    if (models.includes(activeDocument()) && !commitDrafts()) return false;
    closing = true;
    try {
      const versions = new Map();
      for (const model of models) {
        if (model !== activeDocument() && !commitDrafts(model)) return false;
        if (saveCoordinator.isSaving(model.id)) {
          const saved = await saveCoordinator.save(model, () => persistDocumentModel(model));
          if (!saved) return false;
        }
        const version = model.contentVersion;
        const hasUnsavedWork = model.persisted
          ? documentDirty(model)
          : model.content !== "" || Object.keys(model.libraryAppearance || {}).length > 0;
        if (hasUnsavedWork) {
          const answer = await askConfirmation({
            title: model.title,
            message: t("closeDraftChoice"),
            confirmLabel: t("closeWithoutSaving"),
            alternateLabel: t("save"),
            danger: true,
          });
          if (!answer || version !== model.contentVersion) return false;
          if (answer === "alternate") {
            const saved = await saveCoordinator.save(model, () =>
              persistDocumentModel(model, {
                saveAs: model.readOnly,
              }),
            );
            if (!saved || documentDirty(model)) return false;
          }
        }
        versions.set(model, model.contentVersion);
      }
      if (models.some((model) => versions.get(model) !== model.contentVersion)) return false;

      const closingIds = new Set(models.map(({ id }) => id));
      const current = state.activeDocumentId;
      const next = nextTabAfterClose(order, current, closingIds);
      for (const model of models) {
        cancelRecoveryTimer(model);
        removeRecovery(model);
      }
      state.documentActivationSequence += 1;
      state.documents = state.documents.filter(({ id }) => !closingIds.has(id));
      state.activeDocumentId = next;
      state.tabOrder = order.filter((id) => !closingIds.has(id));
      persistSession();
      if (current !== next && next) {
        await activateDocument(next, {
          focus: globalThis.document?.body?.dataset.view === "library" ? "background" : "editor",
        });
      } else {
        renderWorkspace();
        if (!next) focusDocument();
      }
      return true;
    } finally {
      closing = false;
    }
  }

  function cancelRecoveryTimer(model) {
    if (!model?.id) return;
    const timer = recoveryTimers.get(model.id);
    if (timer !== undefined) clearTimeout(timer);
    recoveryTimers.delete(model.id);
  }

  function scheduleRecovery(model = activeDocument()) {
    if (!model) return;
    cancelRecoveryTimer(model);
    if (!documentDirty(model)) {
      removeRecovery(model);
      if (activeDocument()?.id === model.id) $("#recovery-status").textContent = "";
      return;
    }
    const timer = setTimeout(() => {
      recoveryTimers.delete(model.id);
      if (!state.documents.includes(model) || !documentDirty(model)) return;
      const result = saveRecovery(model);
      if (activeDocument()?.id === model.id) {
        $("#recovery-status").textContent = result.ok
          ? t("recoverySaved")
          : result.reason === "too_large"
            ? t("recoveryTooLarge")
            : "";
        setTimeout(() => {
          if ($("#recovery-status") && activeDocument()?.id === model.id) {
            $("#recovery-status").textContent = "";
          }
        }, 2500);
      }
    }, 700);
    recoveryTimers.set(model.id, timer);
  }
  return {
    saveActiveDocument,
    persistDocumentModel,
    requestCloseDocument,
    requestCloseDocuments,
    cancelRecoveryTimer,
    scheduleRecovery,
  };
}
