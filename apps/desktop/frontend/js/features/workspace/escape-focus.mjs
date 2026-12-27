import { isKeyboardComposition } from "./authoring-shortcuts.mjs";

export function bindEscapeFocus({
  listen,
  changeDocumentZoom,
  modalManager,
  documentSearch,
  hasCompactDrawer,
  preferences,
  $,
  updatePreference,
  closeCompactDrawer,
  focusDocument,
}) {
  let lastTextWheel = 0;
  listen(
    document,
    "wheel",
    (event) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        !event.deltaY ||
        !event.target.closest(".editor-surface,#book-review-document")
      )
        return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastTextWheel < 80) return;
      lastTextWheel = now;
      changeDocumentZoom(event.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );
  listen(
    document,
    "keydown",
    (event) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        isKeyboardComposition(event) ||
        modalManager.hasOpenModal()
      )
        return;
      if (
        event.target.closest?.(
          ".cm-editor-dialog, dialog[open], .sheet-cell-writer, .sheet-writing-tools, #writing-appearance, #document-actions-menu",
        ) ||
        documentSearch.isOpen()
      )
        return;
      const closesDrawer = event.target.closest?.(".editor-surface") && hasCompactDrawer();
      if (!preferences.current.focusMode && !closesDrawer) return;
      const completion = $(".cm-tooltip-autocomplete");
      const editorPopupFocused = event.target.closest?.(".cm-selection-toolbar");
      if (completion?.getClientRects().length || editorPopupFocused) return;
      if (
        [
          "#editor-context-menu",
          "#insert-menu",
          "#heading-menu",
          "#format-overflow-menu",
          "#workspace-layout-menu",
        ].some((selector) => !$(selector)?.classList.contains("hidden"))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (preferences.current.focusMode) updatePreference({ focusMode: false });
      else closeCompactDrawer();
      focusDocument();
    },
    true,
  );
}
