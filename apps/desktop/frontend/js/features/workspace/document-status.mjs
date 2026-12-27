import { isNoteModel } from "../documents/document-type.mjs";

export function createDocumentStatus({ $, t, activeDocument, currentEditor, getAdapter }) {
  function setSaveState(kind) {
    const element = $("#save-state");
    if (!element) return;
    element.dataset.state = kind;
    const key = { dirty: "unsaved", saving: "saving", error: "headerSaveFailed", saved: "saved" }[
      kind
    ];
    element.textContent = t(key);
    const model = activeDocument();
    const readOnly = model?.readOnly && kind === "saved";
    const indicator = $("#document-file-status");
    indicator.hidden = !model || isNoteModel(model) || (kind === "saved" && !readOnly);
    indicator.textContent = readOnly ? t("documentReadOnly") : t(key);
    indicator.dataset.state = readOnly ? "read-only" : kind;
    if (isNoteModel(model)) {
      const status = $("#note-save-status");
      const label = readOnly
        ? t("documentReadOnly")
        : kind === "dirty" && !model.path
          ? t("noteNotSaved")
          : element.textContent;
      status.dataset.state = readOnly ? "read-only" : kind;
      $("#note-edit-copy").disabled = kind === "saving";
      if (status.textContent !== label) status.textContent = label;
    }
    const button = $("#workspace-save");
    if (button) {
      button.dataset.state = kind;
      button.title = t("save") + " (Ctrl+S) · " + element.textContent;
      button.setAttribute("aria-busy", String(kind === "saving"));
      button.disabled = kind === "saving" || !activeDocument() || activeDocument().readOnly;
    }
  }

  function updateLineGutter() {
    const editor = currentEditor();
    const gutter = $("#line-gutter");
    if (getAdapter()?.usesNativeLineNumbers) {
      gutter.hidden = true;
      return;
    }
    gutter.hidden = false;
    const lines = Math.max(1, editor.value.split("\n").length);
    gutter.textContent = Array.from({ length: lines }, (_, index) => index + 1).join("\n");
    gutter.scrollTop = editor.scrollTop;
  }
  return { setSaveState, updateLineGutter };
}
