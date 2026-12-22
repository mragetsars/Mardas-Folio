import { documentDirty, pathKey } from "../../core/documents.mjs";
import { defaultOutputPath } from "./export-request.mjs";

export function createStudioSelection() {
  let current = Object.freeze({
    sourcePath: "",
    outputPath: "",
    format: "pdf",
    draftId: null,
    // Remember the last workspace source across picks made inside the Studio.
    workspaceDocumentId: null,
    detectedType: null,
  });

  function selectSource(
    sourcePath,
    format = current.format,
    { draftId = null, draftType = null, workspaceDocumentId = current.workspaceDocumentId } = {},
  ) {
    const sourceChanged = sourcePath !== current.sourcePath;
    const outputDefaultChanged = sourceChanged || format !== current.format;
    const changed = outputDefaultChanged || draftId !== current.draftId;
    current = Object.freeze({
      sourcePath,
      format,
      outputPath:
        outputDefaultChanged || !current.outputPath
          ? defaultOutputPath(sourcePath, format)
          : current.outputPath,
      draftId,
      workspaceDocumentId,
      detectedType: sourcePath ? (sourceChanged ? null : current.detectedType) : draftType,
    });
    return { changed, sourceChanged };
  }

  function planAreaEntry(model, draftType) {
    const { sourcePath, format, draftId, workspaceDocumentId } = current;
    if (model) {
      const selected = model.id !== workspaceDocumentId;
      const proposedFormat = sourcePath || draftId === model.id ? format : "pdf";
      if (!model.path && (selected || !sourcePath))
        return { format: proposedFormat, draft: { draftId: model.id, draftType } };
      const matches = model.path && pathKey(model.path) === pathKey(sourcePath);
      if (model.path && (!sourcePath || selected || (matches && documentDirty(model))))
        return { format: proposedFormat, useSavedDocument: true };
    }
    return sourcePath ? null : { format };
  }

  return {
    planAreaEntry,
    get current() {
      return current;
    },
    selectSource,
    selectFormat(format) {
      return selectSource(current.sourcePath, format, {
        draftId: current.draftId,
        draftType: current.draftId ? current.detectedType : null,
      });
    },
    setOutputPath(outputPath) {
      current = Object.freeze({ ...current, outputPath });
    },
    setDetectedType(detectedType) {
      if (current.detectedType === detectedType) return false;
      current = Object.freeze({ ...current, detectedType });
      return true;
    },
    sourceType() {
      const { sourcePath, detectedType } = current;
      if (!sourcePath) return detectedType ?? "article";
      const source = sourcePath.toLowerCase();
      if (source.endsWith(".json")) return detectedType ?? "json";
      return source.endsWith(".txt") ? "note" : "article";
    },
  };
}
