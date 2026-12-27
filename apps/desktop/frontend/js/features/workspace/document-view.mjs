import {
  isMarkdownModel,
  supportsDocumentView,
  documentMode,
  isNoteModel,
} from "../documents/document-type.mjs";
import { editorModeForView } from "../settings/preferences.mjs";

export function createDocumentView({
  headerPopovers,
  activeDocument,
  getAdapter,
  documentEditable,
  documentViewModes,
  $,
  surfaces,
  translator,
  writingAppearance,
  preferences,
  updateAuthoringMode,
  documentMetadata,
  updateEditorMetrics,
  documentSearch,
  commitAuthoringDrafts,
  library,
  newTabPage,
  structuredView,
  currentEditor,
}) {
  /**
   * Apply the current view mode.
   *
   * The Document view is the reading and writing surface. Source exposes the
   * same buffer's markup.
   */
  function applyViewMode() {
    headerPopovers.close("heading", "insert", "overflow", "appearance");
    const mode = effectiveViewMode();
    const model = activeDocument();
    const markdown = Boolean(model && isMarkdownModel(model));
    getAdapter()?.setMode?.(markdown ? editorModeForView(mode) : "source");
    getAdapter()?.setReadOnly?.(!documentEditable());

    documentViewModes.render(mode, {
      enabled: Boolean(model),
      canWrite: supportsDocumentView(model),
    });
    $("#workspace-focus").disabled = !model;
    const surface = $(".editor-pane");
    if (surface) surface.dataset.viewMode = mode;
    const structured = surfaces.render(
      model,
      mode,
      translator.locale,
      document.body.dataset.view === "workspace",
    );
    $(".editor-surface").inert = !model;
    $(".editor-surface").classList.toggle("structured-buffer", structured);
    $(".editor-surface").classList.toggle(
      "text-document",
      mode === "write" && Boolean(model) && !markdown && !structured,
    );
    $("#workspace-view")?.setAttribute("data-view-mode", mode);
    writingAppearance.render(preferences.current, mode);
    updateAuthoringMode(model);
    if (markdown) documentMetadata.render(model);
    updateEditorMetrics();
    documentSearch.refresh();
  }

  function effectiveViewMode() {
    return documentMode(activeDocument(), preferences.current.viewMode);
  }

  function setViewMode(mode, { focus = true } = {}) {
    const model = activeDocument();
    if (!model || isNoteModel(model) || !["write", "source"].includes(mode)) return false;
    if (mode === "write" && !supportsDocumentView(model)) return false;
    if (mode === effectiveViewMode()) return true;
    if (!commitAuthoringDrafts()) return false;
    model.viewMode = mode;
    applyViewMode();
    if (focus) focusDocument({ preventScroll: true });
    return true;
  }

  function focusDocument(options) {
    if (document.body.dataset.view === "library") library.focusNew();
    else if (!activeDocument()) newTabPage.focus();
    else if (structuredView.current?.focus) structuredView.current.focus();
    else if (structuredView.current) surfaces.focus();
    else currentEditor().focus(options);
  }
  return { applyViewMode, effectiveViewMode, setViewMode, focusDocument };
}
