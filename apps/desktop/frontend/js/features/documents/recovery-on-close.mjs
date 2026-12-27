import { documentDirty } from "../../core/documents.mjs";
import { saveRecoveryBatch } from "./recovery.mjs";

export function prepareForClose({
  commitAuthoringDrafts,
  getDocuments,
  documentMetadata,
  studioSaves,
  storage,
}) {
  if (!commitAuthoringDrafts() || !getDocuments().every(documentMetadata.commit)) return false;
  const dirty = [...getDocuments(), ...studioSaves.pendingDocuments()].filter(documentDirty);
  return saveRecoveryBatch(dirty, storage).ok;
}

export function bindRecoveryOnClose({ listen, onDispose, watchClose, onBlocked, ...context }) {
  function guard(event) {
    try {
      if (prepareForClose(context)) return;
    } catch (error) {
      console.error("Document recovery", error);
    }
    event.preventDefault();
    if (event.type === "beforeunload") event.returnValue = "";
    onBlocked();
  }
  listen(window, "beforeunload", guard);
  onDispose(watchClose(guard, onBlocked));
}
