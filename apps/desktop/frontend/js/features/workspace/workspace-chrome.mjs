export function bindWorkspaceChrome({
  listen,
  $,
  updatePreference,
  resetWorkspaceLayout,
  headerPopovers,
  modalManager,
  openNewTab,
  chooseAuthoringFiles,
  preferences,
  focusDocument,
  documentSearch,
  resizeWorkspace,
  documentAssets,
  revealActiveTab,
}) {
  listen($("#workspace-reset-layout"), "click", () => {
    updatePreference({ focusMode: false });
    resetWorkspaceLayout();
    headerPopovers.close("layout");
    $("#workspace-layout-button").focus();
  });
  listen($("#document-mode-help"), "click", () => modalManager.open($("#view-guide-modal")));
  listen($("#close-view-guide"), "click", () => modalManager.close($("#view-guide-modal")));
  listen($("#tab-new-document"), "click", openNewTab);
  listen($("#navigator-open"), "click", () => chooseAuthoringFiles());
  listen($("#workspace-focus"), "click", () => {
    headerPopovers.close("layout");
    updatePreference({ focusMode: !preferences.current.focusMode });
    focusDocument();
  });
  listen($("#exit-focus-mode"), "click", () => {
    updatePreference({ focusMode: false });
    focusDocument();
  });
  listen($("#document-actions-menu"), "toggle", (event) => {
    if (event.currentTarget.open) documentSearch.dismiss();
  });
  listen($("#document-actions-menu"), "click", (event) => {
    if (event.target.closest("button")) event.currentTarget.open = false;
  });
  listen(document, "pointerdown", (event) => {
    if (!event.target.closest("#document-actions-menu"))
      $("#document-actions-menu")?.removeAttribute("open");
  });
  listen(window, "resize", () => {
    const sidebarWasOpen = $("#workspace-view").dataset.sidebarOpen === "true";
    resizeWorkspace();
    if (!sidebarWasOpen) void documentAssets.refresh();
    requestAnimationFrame(() => revealActiveTab(true));
    headerPopovers.reposition();
  });
}
