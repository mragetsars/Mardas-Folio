import { bindMenuKeyboard } from "../../ui/menu-keyboard.mjs";
import { isNoteModel } from "../documents/document-type.mjs";

export function bindEditingControls({
  listen,
  $,
  saveActiveDocument,
  closeEditorContextMenu,
  focusDocument,
  documentSearch,
  openFind,
  activeDocument,
  updateNotePresentation,
  structuredView,
}) {
  listen($("#workspace-save"), "click", () => saveActiveDocument());
  listen($("#workspace-save-as"), "click", () => saveActiveDocument({ saveAs: true }));
  bindMenuKeyboard($("#editor-context-menu"), {
    dismissOnTab: true,
    dismiss: (reason) => {
      closeEditorContextMenu();
      if (reason !== "focusout") focusDocument();
    },
  });
  const toggleFind = () => {
    if (!documentSearch.isOpen()) openFind({ replace: false });
    else documentSearch.close();
  };
  listen($("#format-find"), "click", toggleFind);
  listen($("#note-edit-copy"), "click", () => saveActiveDocument({ saveAs: true }));
  listen($("#note-wrap"), "click", () => {
    const note = activeDocument();
    if (!isNoteModel(note)) return;
    note.noteWrap = note.noteWrap === false;
    updateNotePresentation(note);
  });
  listen(document, "pointerdown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (
      !target?.closest("#find-bar, #format-find") &&
      (structuredView.current || target?.closest(".editor-header, .document-toolbar"))
    )
      documentSearch.dismiss();
    if (!target?.closest("#editor-context-menu")) closeEditorContextMenu();
  });
}
