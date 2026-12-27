import { documentKinds } from "../../core/document-kinds.mjs";
import { newResumeSource } from "./resume-source.mjs";
import { newSheetSource } from "./sheet-source.mjs";

const constructors = { sheet: newSheetSource, resume: newResumeSource };

export function draftFor(type, t) {
  const definition = documentKinds[type];
  if (!definition?.storage) throw new Error("Invalid document type");
  return {
    kind: definition.storage,
    content: constructors[type]?.() ?? "",
    title: t(definition.label),
    libraryType: type,
  };
}
