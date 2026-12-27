import { isMarkdownModel } from "../documents/document-type.mjs";
import { previewDocumentText } from "../../adapters/authoring-api.mjs";
import { typesetPreviewMath } from "../../preview/math.mjs";

export function createWorkspaceClipboard({
  toast,
  t,
  activeDocument,
  activeCellWriter,
  requestContext,
  previewOptions,
  contextIsCurrent,
  safePreviewHtml,
  errorText,
  documentEditable,
  openDocuments,
  textCommandTarget,
}) {
  /** Plain text of the current selection, or the whole document. */
  function selectionOrDocument(editor) {
    const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    return selected || editor.value;
  }

  async function copyToClipboard(text, { html = null } = {}) {
    try {
      if (html && navigator.clipboard?.write && typeof ClipboardItem === "function") {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" }),
          }),
        ]);
        return true;
      }
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      toast(t("clipboardUnavailable"), "error");
      return false;
    }
  }

  /** Copy the rendered document as HTML, for pasting into a word processor. */
  async function copyAsHtml() {
    const model = activeDocument();
    const cell = activeCellWriter();
    const content = cell ? cell.editor.value : model?.content;
    if (!model || (!isMarkdownModel(model) && !cell) || !content?.trim()) {
      toast(t("previewEmpty"));
      return;
    }
    const context = requestContext(model);
    try {
      const result = await previewDocumentText({
        path: cell ? undefined : model.path,
        content,
        options: previewOptions(),
      });
      if (!contextIsCurrent(context) || cell !== activeCellWriter()) {
        toast(t("copyDocumentChanged"));
        return;
      }
      const article = document.createElement("div");
      article.append(
        safePreviewHtml(
          `${result.body_html || ""}${result.reference_lists_html || ""}${result.bibliography_html || ""}`,
          "clipboard-",
        ),
      );
      await typesetPreviewMath(article, {
        isCurrent: () => contextIsCurrent(context),
        errorLabel: t("previewMathFailed"),
      });
      if (!contextIsCurrent(context) || cell !== activeCellWriter()) return;
      if (await copyToClipboard(article.textContent || "", { html: article.innerHTML }))
        toast(t("copied"), "success");
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  async function pasteAsPlainText() {
    const model = activeDocument();
    if (!documentEditable()) return;
    const context = requestContext(model);
    const activationIsCurrent = openDocuments.captureActivation();
    const editor = textCommandTarget();
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    try {
      const text = await navigator.clipboard.readText();
      if (
        !contextIsCurrent(context) ||
        !activationIsCurrent() ||
        !documentEditable() ||
        editor !== textCommandTarget() ||
        editor.selectionStart !== start ||
        editor.selectionEnd !== end
      )
        return;
      if (text) editor.replaceRange(start, end, text, undefined, undefined, { isolate: true });
    } catch {
      toast(t("clipboardUnavailable"), "error");
    }
  }
  return { selectionOrDocument, copyToClipboard, copyAsHtml, pasteAsPlainText };
}
