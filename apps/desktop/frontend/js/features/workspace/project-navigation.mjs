export function createProjectNavigation({
  projectSession,
  commitAuthoringDrafts,
  currentProjectContext,
  openDocuments,
  projectContextIsCurrent,
  projectDocuments,
  saveCoordinator,
  activeDocument,
  showView,
  renderWorkspace,
  inspector,
  documentAssets,
  toast,
  t,
  persistSession,
  documentRecovery,
  goToLine,
  errorText,
}) {
  async function openProjectRelativeFile(relativePath, { line = null, column = 1 } = {}) {
    const project = projectSession.project;
    if (!project?.path || !commitAuthoringDrafts()) return;
    const context = currentProjectContext();
    const activationIsCurrent = openDocuments.beginActivation();
    const current = () => activationIsCurrent() && projectContextIsCurrent(context);
    try {
      const loaded = await projectDocuments.load({
        project,
        generation: context.projectGeneration,
        relativePath,
        current,
        beforeApply: (model) =>
          !saveCoordinator.isSaving(model.id) &&
          (activeDocument() === model || commitAuthoringDrafts()),
      });
      if (!loaded || !current()) return;
      const { model, conflict } = loaded;
      openDocuments.select(model.id);
      if (!conflict) showView("workspace");
      renderWorkspace();
      if (inspector.selected === "assets") void documentAssets.refresh();
      if (conflict) {
        toast(t("projectFileConflict"), "error");
        return;
      }
      persistSession();
      if (documentRecovery.offer(model)) return;
      if (line) {
        queueMicrotask(() => {
          if (current() && activeDocument() === model) goToLine(line, column);
        });
      }
      return model;
    } catch (error) {
      if (current()) toast(errorText(error), "error");
    }
  }
  return { openProjectRelativeFile };
}
