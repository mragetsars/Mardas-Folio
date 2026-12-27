import { pickAuthoringFiles } from "../../adapters/authoring-api.mjs";

export function createAuthoringFileActions({
  commitAuthoringDrafts,
  openDocuments,
  captureAuthoringContext,
  fileDocuments,
  recentDocuments,
  documentRecovery,
  toast,
  errorText,
  findOpenDocument,
  activeDocument,
  showView,
  documentAssets,
  bibliographyRequests,
  persistSession,
  renderWorkspace,
  authoringOpenRequests,
}) {
  async function openAuthoringPaths(
    paths,
    { catalogue = true, background = false, activate = true } = {},
  ) {
    const values = [...new Set((Array.isArray(paths) ? paths : [paths]).filter(Boolean))];
    if (!values.length) return;
    if (!background && !commitAuthoringDrafts()) return null;
    if (activate) openDocuments.invalidateActivation();
    const isCurrent = activate ? captureAuthoringContext({ background }) : () => false;
    let intended = null;
    for (const path of values) {
      try {
        const loaded = await fileDocuments.load(path, { catalogue });
        if (!loaded) continue;
        intended = loaded;
        if (loaded.readFromDisk) recentDocuments.remember(loaded.path);
        if (!background && isCurrent()) documentRecovery.offer(loaded.model);
      } catch (error) {
        if (isCurrent()) toast(errorText(error), "error");
      }
    }

    const shouldSelect = isCurrent();
    let selected = null;
    if (
      intended &&
      shouldSelect &&
      findOpenDocument(intended.path) === intended.model &&
      (activeDocument() === intended.model || commitAuthoringDrafts())
    ) {
      selected = intended.model;
      openDocuments.select(selected.id);
      if (!background) showView("workspace");
      documentAssets.invalidate();
      bibliographyRequests.invalidate();
    }
    persistSession();
    renderWorkspace();
    if (!background && shouldSelect) void documentAssets.refresh();
    return selected;
  }

  async function chooseAuthoringFiles(pick = pickAuthoringFiles) {
    try {
      const paths = await authoringOpenRequests.choose(pick);
      if (paths?.length) await openAuthoringPaths(paths);
    } catch (error) {
      toast(errorText(error), "error");
    }
  }
  return { openAuthoringPaths, chooseAuthoringFiles };
}
