import { historyShortcut } from "../../core/keyboard-shortcuts.mjs";
import { focusableElements } from "../../ui/modal-manager.mjs";

export function createEditorFocus({ getAdapter, structuredView, editorCommands, $ }) {
  function bindEditorHistoryShortcuts(adapter) {
    if (adapter?.kind !== "codemirror" || !adapter.element) return;
    adapter.element.addEventListener(
      "keydown",
      (event) => {
        if (getAdapter() !== adapter || structuredView.current) return;
        const command = historyShortcut(event);
        const succeeded = command && editorCommands.run(command, { preserveFocus: true });
        if (succeeded) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      { capture: true },
    );
  }

  function syncToolbarTabStop(bar, focused) {
    const controls = [...bar.querySelectorAll("button:enabled")].filter(
      (button) => button.getClientRects().length,
    );
    const current = controls.includes(focused)
      ? focused
      : (controls.find((button) => button.tabIndex === 0) ?? controls[0]);
    for (const button of bar.querySelectorAll("button"))
      button.tabIndex = button === current ? 0 : -1;
  }

  /**
   * Move focus to the control before or after the editor.
   *
   * Tab indents inside the document, so Escape arms the next Tab to leave
   * instead. Where it lands is the workbench's business rather than the
   * editor's: deciding it here means the workbench's own focus order, in both
   * directions, on every webview — the browsers' contenteditable release only
   * goes forwards and only when nothing else claimed the Escape first.
   */
  function moveFocusOutOfEditor(backwards = false, surface = $(".editor-surface")) {
    if (!surface) return;
    const candidates = focusableElements(document.body).filter(
      (element) => !surface.contains(element) && element.offsetParent !== null,
    );
    if (!candidates.length) return;
    const before = [];
    const after = [];
    for (const element of candidates) {
      const where = surface.compareDocumentPosition(element);
      if (where & Node.DOCUMENT_POSITION_PRECEDING) before.push(element);
      else if (where & Node.DOCUMENT_POSITION_FOLLOWING) after.push(element);
    }
    // Wrapping matches what the browser does at either end of the document.
    const target = backwards ? before.at(-1) || after.at(-1) : after[0] || before[0];
    target?.focus();
  }
  return { bindEditorHistoryShortcuts, syncToolbarTabStop, moveFocusOutOfEditor };
}
