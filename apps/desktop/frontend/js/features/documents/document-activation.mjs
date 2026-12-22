/** Commit a tab selection only while both its document and its request are current. */
export function createDocumentActivation({
  documents,
  commitDrafts,
  prepare,
  beforeActivate,
  onActivated,
}) {
  const canSelect = (id) => documents.activeId === id || commitDrafts();

  return async function activateDocument(id, { focus = "editor" } = {}) {
    const model = documents.findById(id);
    if (!model || !canSelect(id)) return;
    beforeActivate();
    const isCurrent = documents.beginActivation();
    await prepare(model);
    if (!isCurrent() || !documents.contains(model) || !canSelect(id)) return;
    documents.select(id);
    onActivated(model, focus);
    return model;
  };
}
