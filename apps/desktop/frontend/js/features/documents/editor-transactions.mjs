import { editorText } from "./editor-buffer.mjs";
import { replaceSelection } from "../../core/editor-commands.mjs";

export function createEditorTransactions({ documentEditable, currentEditor, onEditorInput }) {
  function applyEditorResult(result) {
    if (!documentEditable()) return;
    const editor = currentEditor();
    editor.value = result.text;
    editor.focus();
    editor.setSelectionRange(result.start, result.end);
    onEditorInput();
  }

  function applyEditorContent(content) {
    if (!documentEditable()) return;
    const editor = currentEditor();
    const cursor = Math.min(editor.selectionStart, content.length);
    editor.value = content;
    editor.setSelectionRange(cursor, cursor);
    onEditorInput(content);
  }

  /** Apply a single range transaction to preserve source caret and history. */
  function applyStructuredContent(content, isolate) {
    if (!documentEditable()) return false;
    const editor = currentEditor();
    const previous = editor.value;
    const next = editorText(content);
    if (previous === next) return true;

    let from = 0;
    let previousEnd = previous.length;
    let nextEnd = next.length;
    while (from < previousEnd && from < nextEnd && previous[from] === next[from]) from += 1;
    while (
      previousEnd > from &&
      nextEnd > from &&
      previous[previousEnd - 1] === next[nextEnd - 1]
    ) {
      previousEnd -= 1;
      nextEnd -= 1;
    }

    const mapOffset = (offset) => {
      if (offset <= from) return offset;
      if (offset >= previousEnd) return offset + nextEnd - previousEnd;
      return Math.min(offset, nextEnd);
    };
    return editor.replaceRange(
      from,
      previousEnd,
      next.slice(from, nextEnd),
      mapOffset(editor.selectionStart),
      mapOffset(editor.selectionEnd),
      { focus: false, isolate },
    );
  }

  function insertAtCursor(value) {
    const editor = currentEditor();
    applyEditorResult(
      replaceSelection(editor.value, editor.selectionStart, editor.selectionEnd, value),
    );
  }
  return { applyEditorResult, applyEditorContent, applyStructuredContent, insertAtCursor };
}
