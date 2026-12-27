import { isMarkdownModel, isNoteModel } from "../documents/document-type.mjs";
import { isProjectMarkdownOnly } from "../../core/publication-formats.mjs";

export function createAuthoringMode({
  $,
  preferences,
  getAdapter,
  t,
  documentEditable,
  $$,
  renderInspector,
  documentMetadata,
  activeDocument,
  structuredView,
  syncEditingTools,
  projectSession,
}) {
  function updateAuthoringMode(model) {
    const hasDocument = Boolean(model);
    $("#workspace-view").dataset.empty = String(!hasDocument);
    document.documentElement.dataset.focusMode = String(
      hasDocument && preferences.current.focusMode,
    );
    $(".document-toolbar").inert = !hasDocument;
    const markdown = isMarkdownModel(model);
    const note = isNoteModel(model);
    getAdapter()?.setAriaLabel?.(
      t(note ? "noteEditor" : markdown ? "markdownEditor" : "textResourceEditor"),
    );
    updateNotePresentation(note ? model : null);
    const editable = documentEditable();
    $("#workspace-save").disabled = !hasDocument || model.readOnly || model.saveState === "saving";
    $("#workspace-save-as").disabled = !hasDocument;
    updateWorkspaceExportLabel(model);
    for (const element of $$("#import-asset, #refresh-assets"))
      element.disabled = !editable || !markdown;
    renderInspector(model);
    if (markdown) documentMetadata.render(activeDocument());
    $("#workspace-view")?.classList.toggle("plain-text-mode", hasDocument && !markdown);
    $("#workspace-show-outline").hidden = !(
      markdown || Boolean(structuredView.current?.openOutline)
    );
    $("#toolbar-customize").hidden = !hasDocument;
    syncEditingTools();
    getAdapter()?.setReadOnly?.(!editable);
  }

  function updateNotePresentation(note) {
    const workspace = $("#workspace-view");
    workspace.classList.toggle("note-mode", Boolean(note));
    $("#save-state").hidden = Boolean(note);
    $("#note-editor-controls").hidden = !note;
    $("#note-save-status").hidden = !note;
    $("#note-edit-copy").hidden = !note?.readOnly;
    const wrap = note ? note.noteWrap !== false : null;
    if (wrap == null) delete workspace.dataset.noteWrap;
    else workspace.dataset.noteWrap = String(wrap);
    $("#note-wrap").setAttribute("aria-pressed", String(wrap !== false));
    getAdapter()?.setTextPresentation?.({
      wrap,
      blocks: $(".editor-surface").classList.contains("text-document"),
      prompt:
        note && !note.readOnly
          ? t("notePrompt")
          : isMarkdownModel(activeDocument()) && documentEditable()
            ? t("articlePrompt")
            : "",
    });
  }

  function updateWorkspaceExportLabel(model) {
    const chapter = projectSession.isBookChapter(model);
    const key = chapter ? "exportChapterPdf" : "exportAsPdf";
    $("#workspace-export span").dataset.chapterLabel = t("exportChapterPdf");
    const button = $("#workspace-export");
    const projectOnly = isProjectMarkdownOnly(model?.path);
    button.disabled = projectOnly;
    button.dataset.i18nTitle = projectOnly ? "source_project_markdown" : key;
    button.dataset.i18nAriaLabel = key;
    button.title = t(button.dataset.i18nTitle);
    button.setAttribute("aria-label", t(key));
    if (projectOnly) button.setAttribute("aria-description", button.title);
    else button.removeAttribute("aria-description");
    for (const selector of [
      "#workspace-export span",
      "#workspace-export-menu [data-export-format=pdf] span",
    ]) {
      const label = $(selector);
      label.dataset.i18n = key;
      label.textContent = t(key);
    }
  }
  return { updateAuthoringMode, updateNotePresentation };
}
