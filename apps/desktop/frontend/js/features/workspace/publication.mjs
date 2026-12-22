import { pickMarkdownOutput, saveDocument } from "../../adapters/authoring-api.mjs";
import { documentDirty } from "../../core/documents.mjs";
import { basename } from "../../core/path-names.mjs";
import { isProjectMarkdownOnly } from "../../core/publication-formats.mjs";
import { documentType } from "../documents/document-type.mjs";

export function canPublishWorkspaceDocument(model) {
  return (
    Boolean(model) &&
    !isProjectMarkdownOnly(model.path) &&
    ["article", "note", "sheet", "resume"].includes(documentType(model).type)
  );
}

export function createWorkspacePublication({
  documents,
  captureArea,
  commitDrafts,
  canCopyMarkdown,
  saveActiveDocument,
  outputAvailable,
  openStudio,
  t,
  toast,
  errorText,
}) {
  const running = new Set();

  async function copyMarkdown(model, contextProblem) {
    if (!canCopyMarkdown(model)) return;
    const content = model.content;
    const base = (model.path || model.title || t("untitled")).replace(/\.(md|markdown)$/i, "");
    const output = await pickMarkdownOutput(base + "-copy.md");
    if (!output) return;
    const problem = contextProblem();
    if (problem) {
      toast(t(problem));
      return;
    }
    const result = await saveDocument({ path: output, content });
    toast(t("exportFileSaved") + " · " + basename(result.path), "success");
  }

  async function prepareSource(model, contextProblem) {
    if ((!model.path || documentDirty(model)) && !(await saveActiveDocument())) return null;
    const problem = contextProblem();
    if (problem) {
      toast(t(problem));
      return null;
    }
    if (documentDirty(model)) {
      toast(t("exportNeedsCurrentSave"));
      return null;
    }
    return model.path;
  }

  return async function openWorkspaceExport(format = "pdf", originIsCurrent = () => true) {
    if (!commitDrafts()) return;
    const model = documents.activeDocument();
    if (model && running.has(model.id)) return;
    if (model && format !== "markdown" && isProjectMarkdownOnly(model.path)) {
      toast(t("source_project_markdown"), "error");
      return;
    }
    if (!model || (format !== "markdown" && !canPublishWorkspaceDocument(model))) {
      if (format === "pdf") openStudio("", "pdf");
      return;
    }

    const activationIsCurrent = documents.captureActivation();
    const areaIsCurrent = captureArea();
    const contextProblem = () => {
      if (!activationIsCurrent() || documents.activeDocument()?.id !== model.id)
        return "headerExportContextChanged";
      return areaIsCurrent() ? null : "headerExportAreaChanged";
    };
    running.add(model.id);
    try {
      if (format === "markdown") {
        await copyMarkdown(model, contextProblem);
        return;
      }
      if (!outputAvailable(format)) return;
      const source = await prepareSource(model, contextProblem);
      if (source && originIsCurrent())
        openStudio(source, format, { workspaceDocumentId: model.id });
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      running.delete(model.id);
    }
  };
}
