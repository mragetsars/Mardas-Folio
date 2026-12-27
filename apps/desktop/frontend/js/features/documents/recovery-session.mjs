import {
  createDocument,
  documentDirty,
  revisionSha256,
  updateDocumentContent,
} from "../../core/documents.mjs";
import { readRecoveries, recoveryForPath, recoveryKey, removeRecovery } from "./recovery.mjs";

export function recoverUntitledDocuments(documents) {
  const existing = new Set(documents.map(({ id }) => id));
  const recovered = [];
  for (const recovery of readRecoveries()) {
    if (recovery.path) continue;
    const id = recovery.key.startsWith("draft:") ? recovery.key.slice("draft:".length) : null;
    if (id && existing.has(id)) continue;
    const model = createDocument({ content: recovery.content, kind: recovery.kind || "markdown" });
    if (recovery.libraryType) model.libraryType = recovery.libraryType;
    if (recovery.libraryAppearance) model.libraryAppearance = recovery.libraryAppearance;
    if (recovery.libraryHidden) model.libraryMember = false;
    if (id) model.id = id;
    model.title = recovery.title || model.title;
    recovered.push(model);
  }
  return recovered;
}

export function createDocumentRecovery({
  query: $,
  getModalManager,
  hasDocument,
  activateDocument,
  formatMoment,
  t,
}) {
  const queue = [];
  let pending = null;
  let listeners;

  function canRecover(model) {
    return model.path && hasDocument(model) && !documentDirty(model);
  }

  function canApply({ model, recovery }) {
    return (
      canRecover(model) && recoveryKey(model) === recovery.key && recovery.content !== model.content
    );
  }

  function showNext() {
    if (pending) return;
    while (queue.length) {
      const item = queue.shift();
      if (!canApply(item)) continue;
      pending = item;
      $("#recovery-message").textContent =
        `${t("recoveryMessage")} ${formatMoment(item.recovery.updatedAt)}`;
      getModalManager().open($("#recovery-modal"), {
        initialFocus: "#restore-recovery",
        escape: false,
      });
      return;
    }
  }

  function offer(model) {
    if (!canRecover(model)) return false;
    if (pending?.model === model || queue.some((item) => item.model === model)) return true;
    const recovery = recoveryForPath(model.path);
    if (!recovery || recovery.content === model.content) return false;
    queue.push({ model, recovery });
    showNext();
    return true;
  }

  function resolve(restore) {
    if (!pending) return;
    const item = pending;
    const { model, recovery } = item;
    pending = null;
    getModalManager().close($("#recovery-modal"));
    if (canApply(item)) {
      if (restore) {
        // Saving must compare against the file the draft was edited from, even after a restart.
        if (model.revision !== recovery.revision) {
          model.revision = recovery.revision?.trim() || null;
          if (model.projectPath) model.projectSha256 = revisionSha256(model.revision);
        }
        updateDocumentContent(model, recovery.content);
      } else removeRecovery(recovery.key);
      void activateDocument(model.id);
    }
    showNext();
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    $("#restore-recovery").addEventListener("click", () => resolve(true), { signal });
    $("#discard-recovery").addEventListener("click", () => resolve(false), { signal });
  }

  return { offer, bind };
}
