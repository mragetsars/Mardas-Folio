import { createDocument } from "../../core/documents.mjs";
import { draftFor } from "../documents/drafts.mjs";
import { documentKinds } from "../documents/document-type.mjs";
import { saveRecovery } from "../documents/recovery.mjs";

export function createDraftActions({
  openNewBookModal,
  commitAuthoringDrafts,
  t,
  toast,
  activeDocument,
  openDocuments,
  showView,
  renderWorkspace,
  newTabPage,
  activateDocument,
  library,
  scheduleRecovery,
  focusDocument,
}) {
  function startDocument(type) {
    if (type === "book") return openNewBookModal();
    if (commitAuthoringDrafts()) return activateNewDraft(createTypedDraft(type));
  }

  function createUntitledDocument() {
    return activateNewDraft(createDocument({ content: "" }));
  }

  /**
   * A draft of one of the Library's types, kept for recovery from the start so it
   * stays on the Library shelf as a draft until it is saved. The Library's New
   * document and the new tab both start documents here.
   */
  function createTypedDraft(type) {
    const seed = draftFor(type, t);
    const model = createDocument({ kind: seed.kind, content: seed.content });
    model.title = seed.title;
    model.libraryType = type;
    if (documentKinds[type]?.defaultMode) model.viewMode = documentKinds[type].defaultMode;
    const recovery = saveRecovery(model);
    if (!recovery.ok) toast(t("shelfWriteError"), "error");
    return model;
  }

  /**
   * Show the new tab page in place of the selected document. The page is the
   * workspace with nothing selected; opening or starting a document from it
   * fills its place, and closing it returns to the document it was opened from.
   */
  function openNewTab() {
    if (activeDocument() && !commitAuthoringDrafts()) return;
    openDocuments.openNewTab();
    showView("workspace");
    renderWorkspace();
    newTabPage.focus();
  }

  async function closeNewTab() {
    const back = openDocuments.returnFromNewTab;
    if (back) await activateDocument(back.id, { focus: "tab" });
    else {
      showView("library");
      library.focusNew();
    }
  }

  function activateNewDraft(model) {
    if (!commitAuthoringDrafts()) return null;
    openDocuments.invalidateActivation();
    openDocuments.add(model);
    openDocuments.select(model.id);
    showView("workspace");
    renderWorkspace();
    scheduleRecovery();
    focusDocument();
    return model;
  }
  return {
    startDocument,
    createUntitledDocument,
    createTypedDraft,
    openNewTab,
    closeNewTab,
    activateNewDraft,
  };
}
