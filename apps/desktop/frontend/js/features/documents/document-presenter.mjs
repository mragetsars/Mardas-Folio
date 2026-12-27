import { showEditorBuffer } from "./editor-buffer.mjs";
import { setTruncatableText } from "../../ui/truncatable-text.mjs";
import { isMarkdownModel, isNoteModel } from "./document-type.mjs";
import { documentDirty } from "../../core/documents.mjs";

export function createDocumentPresenter({
  newTabPage,
  documentSearch,
  $,
  t,
  renderOutline,
  renderCitations,
  documentDiagnostics,
  updateAuthoringMode,
  applyViewMode,
  setSaveState,
  updateLineGutter,
  documentMetadata,
}) {
  function presentDocument(model, editor) {
    if (!model) {
      newTabPage.render();
      documentSearch.close({ restoreFocus: false });
      showEditorBuffer(editor, null);
      editor.disabled = true;
      setTruncatableText($("#editor-title"), t("untitled"));
      setTruncatableText($("#editor-path"), "");
      renderOutline(null);
      renderCitations(null);
      documentDiagnostics.render(null);
      updateAuthoringMode(null);
      applyViewMode();
      return;
    }
    editor.disabled = model.readOnly;
    updateAuthoringMode(model);
    showEditorBuffer(editor, model, {
      markdown: isMarkdownModel(model),
      note: isNoteModel(model),
    });
    documentSearch.refresh({ clearWhenClosed: true });
    setTruncatableText($("#editor-title"), model.title);
    setTruncatableText($("#editor-path"), model.path || t("untitled"));
    setSaveState(model.saveState || (documentDirty(model) ? "dirty" : "saved"));
    updateLineGutter();
    renderOutline(isMarkdownModel(model) ? model : null);
    if (isMarkdownModel(model)) documentMetadata.render(model);
    renderCitations(isMarkdownModel(model) ? model : null);
    documentDiagnostics.render(model);
    applyViewMode();
  }
  return { presentDocument };
}
