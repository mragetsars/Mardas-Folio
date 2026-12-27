export function bindInspectorToggle({
  listen,
  $,
  headerPopovers,
  toggleWorkspacePane,
  workspacePaneOpen,
  inspector,
  documentAssets,
  bibliographyRequests,
}) {
  listen($("#workspace-toggle-sidebar"), "click", () => {
    headerPopovers.close("layout");
    toggleWorkspacePane("sidebar");
    if (workspacePaneOpen("sidebar")) {
      inspector.focusSelected();
      if (inspector.selected === "assets") void documentAssets.refresh();
      if (inspector.selected === "citations") void bibliographyRequests.refresh();
    }
  });
  listen($("#citation-search"), "input", bibliographyRequests.schedule);
  listen($("#refresh-citations"), "click", bibliographyRequests.refresh);
}
