export function bindNavigatorControls({
  listen,
  $,
  activateNavigator,
  headerPopovers,
  structuredView,
  isNavigatorShown,
  toggleWorkspacePane,
  openCommandPalette,
  createUntitledDocument,
  openWorkspaceExport,
}) {
  const layoutTrigger = $("#workspace-layout-button");
  const revealOutline = () => {
    activateNavigator("outline");
    $("#navigator-tab-outline").focus({ preventScroll: true });
  };
  listen($("#workspace-show-outline"), "click", () => {
    headerPopovers.close("layout");
    if (Boolean(structuredView.current?.openOutline))
      structuredView.current.openOutline(layoutTrigger);
    else if (isNavigatorShown("outline")) toggleWorkspacePane("files");
    else revealOutline();
  });
  listen($("#editor-section-status"), "click", revealOutline);
  listen($("#workspace-quick-open"), "click", () => openCommandPalette("files"));
  listen($("#navigator-new"), "click", createUntitledDocument);
  listen($("#workspace-export"), "click", () => void openWorkspaceExport());
  const exportTrigger = $("#workspace-export-formats");
  const exportMenu = $("#workspace-export-menu");
  listen(exportMenu, "click", (event) => {
    const item = event.target.closest("[data-export-format]");
    if (!item || item.disabled) return;
    headerPopovers.close("export");
    exportTrigger.focus({ preventScroll: true });
    void openWorkspaceExport(item.dataset.exportFormat);
  });
}
