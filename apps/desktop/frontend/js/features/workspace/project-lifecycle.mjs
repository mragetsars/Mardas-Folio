import { pathKey } from "../../core/documents.mjs";

export function createProjectLifecycle({
  projectSession,
  closeChapterModal,
  invalidateBookTaskForProjectChange,
  clearBookOutput,
  projectSearch,
  bibliographyRequests,
  documentAssets,
  activeDocument,
  renderInspector,
  renderCitations,
  inspector,
  persistSession,
  renderProjectWorkspace,
  renderBookWorkspace,
  documentDiagnostics,
  invalidateProjectOpening,
  openDocuments,
  updateAuthoringMode,
  renderWorkspace,
  t,
  showView,
  activateSidebar,
  workspacePaneOpen,
  $,
  focusDocument,
  toast,
}) {
  function applyProjectPayload(payload) {
    const project = payload?.project || payload;
    if (!project?.path) return null;
    const changedProject = pathKey(project.path) !== pathKey(projectSession.project?.path);
    if (changedProject) {
      closeChapterModal();
      invalidateBookTaskForProjectChange();
      clearBookOutput();
      void projectSearch.clear();
    }
    bibliographyRequests.resetProject();
    documentAssets.invalidate();
    projectSession.apply(project);
    const model = activeDocument();
    renderInspector(model);
    renderCitations(model);
    if (inspector.selected === "citations" && projectSession.contains(model))
      void bibliographyRequests.refresh();
    persistSession();
    renderProjectWorkspace();
    renderBookWorkspace();
    documentDiagnostics.render(activeDocument());
    return project;
  }

  function clearProjectState() {
    closeChapterModal();
    const bookHandoff = invalidateBookTaskForProjectChange();
    invalidateProjectOpening();
    const searchHandoff = projectSearch.clear();
    bibliographyRequests.resetProject();
    documentAssets.invalidate();
    openDocuments.invalidateActivation();
    projectSession.reset();
    clearBookOutput();
    updateAuthoringMode(activeDocument());
    persistSession();
    renderProjectWorkspace();
    renderBookWorkspace();
    renderCitations(activeDocument());
    documentDiagnostics.render(activeDocument());
    renderWorkspace();
    void documentAssets.refresh();
    return Promise.allSettled([bookHandoff, searchHandoff]);
  }

  function closeActiveProject() {
    if (!projectSession.project?.path) return;
    const projectName = projectSession.project.name || t("projectWorkspace");
    // Detach the UI and preserve open documents immediately. Search/book
    // cancellation can take a round trip through the engine, but a project
    // close should never feel like a hung command while that handoff completes.
    const cleanup = clearProjectState();
    showView("workspace");
    activateSidebar("project", { reveal: false });
    if (workspacePaneOpen("sidebar")) $("#sidebar-open-project")?.focus({ preventScroll: true });
    else focusDocument();
    toast(`${t("projectClosed")}: ${projectName}`, "success");
    return cleanup;
  }
  return { applyProjectPayload, clearProjectState, closeActiveProject };
}
