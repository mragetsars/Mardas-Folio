import { bodyStartOffset } from "../../core/markdown-analysis.mjs";

/** Both editor adapters use LF for their text and selection coordinates. */
export function editorText(content) {
  return content.replace(/\r\n?/g, "\n");
}

export function showEditorBuffer(editor, model, { markdown = true, note = false } = {}) {
  const content = model ? editorText(model.content) : "";
  if (editor.setDocument) {
    // The adapter retains history, selection and scroll for a known document.
    editor.setDocument(model?.id ?? null, content, {
      initialSelection: note ? 0 : bodyStartOffset(content),
      kind: markdown ? "markdown" : "text",
    });
  } else if (editor.value !== content) {
    editor.value = content;
  }
}

export function sourceAfterEditorChange(model, content) {
  const { savedContent } = model;
  // Undo back to the saved buffer restores its source bytes and clears recovery.
  return savedContent.includes("\r") && editorText(savedContent) === content
    ? savedContent
    : content;
}
