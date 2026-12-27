import { saveRecovery } from "../documents/recovery.mjs";
import { documentDirty } from "../../core/documents.mjs";

export function createStudioSourceHandoff({
  studioSaves,
  studioSelection,
  findOpenDocument,
  commitAuthoringDrafts,
  documentMetadata,
  saveCoordinator,
  persistDocumentModel,
  invalidateExportStatus,
  previewView,
  exportPreview,
}) {
  async function prepareStudioSourceForEditor(path) {
    if (!studioSaves.pendingModel(path) || (await studioSaves.flush(path))) return true;
    const pending = studioSaves.pendingModel(path);
    if (!pending || !saveRecovery(pending).ok) return false;
    studioSaves.releaseForEditor(path);
    return true;
  }

  function studioSourceIsCurrent(path) {
    if (path !== studioSelection.current.sourcePath || document.body.dataset.view !== "export")
      return false;
    const model = findOpenDocument(path) || studioSaves.pendingModel(path);
    return !model || !documentDirty(model);
  }

  async function prepareStudioSource(path) {
    if (!commitAuthoringDrafts() || !(await studioSaves.flush(path, { retry: true }))) return false;
    const model = findOpenDocument(path);
    if (
      model &&
      (!documentMetadata.commit(model) ||
        (documentDirty(model) &&
          !(await saveCoordinator.save(model, () =>
            persistDocumentModel(model, { confirmConflict: false }),
          ))))
    )
      return false;
    return studioSourceIsCurrent(path);
  }

  function queueStudioDesignSave(model) {
    invalidateExportStatus();
    previewView.setState("previewUpdating");
    exportPreview.invalidate();
    saveRecovery(model);
    studioSaves.queue(model);
  }
  return {
    prepareStudioSourceForEditor,
    studioSourceIsCurrent,
    prepareStudioSource,
    queueStudioDesignSave,
  };
}
