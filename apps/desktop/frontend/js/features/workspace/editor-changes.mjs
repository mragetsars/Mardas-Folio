import { documentDirty, updateDocumentContent } from "../../core/documents.mjs";
import { sourceAfterEditorChange } from "../documents/editor-buffer.mjs";
import { isNoteModel } from "../documents/document-type.mjs";

export function createEditorChangeHandler({
  currentEditor,
  activeDocument,
  documentImages,
  documentSearch,
  bibliographyRequests,
  documentDiagnostics,
  setSaveState,
  structuredView,
  renderDocumentTabs,
  scheduleStructuredMetrics,
  renderOutline,
  renderCitations,
  updateLineGutter,
  updateEditorMetrics,
  scheduleRecovery,
}) {
  function onEditorInput(content = currentEditor().value) {
    const model = activeDocument();
    if (!model) return;
    const wasDirty = documentDirty(model);
    updateDocumentContent(model, sourceAfterEditorChange(model, content));
    documentImages.schedule(model);
    documentSearch.refresh();
    bibliographyRequests.invalidate();
    documentDiagnostics.documentChanged(model);
    if (model.saveState !== "saving") model.saveState = null;
    const dirty = documentDirty(model);
    setSaveState(model.saveState || (dirty ? "dirty" : "saved"));
    if (structuredView.current) {
      if (wasDirty !== dirty) renderDocumentTabs();
      scheduleStructuredMetrics();
    } else {
      renderDocumentTabs();
      renderOutline(isNoteModel(model) ? null : model);
      renderCitations(isNoteModel(model) ? null : model);
      updateLineGutter();
      updateEditorMetrics();
    }
    scheduleRecovery();
  }
  return { onEditorInput };
}
