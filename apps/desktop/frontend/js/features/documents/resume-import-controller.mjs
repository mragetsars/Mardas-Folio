import { readTextDocument } from "../../adapters/authoring-api.mjs";
import { pickPublicationSource } from "../../adapters/publication-api.mjs";
import { createDocument } from "../../core/documents.mjs";
import { importReferenceResume, ReferenceResumeError } from "./resume-import.mjs";

export function createResumeReferenceImport({
  captureContext,
  activateDraft,
  getLocale,
  t,
  toast,
}) {
  let pending;

  return async function importReferenceDraft() {
    if (pending?.()) return;
    const isCurrent = captureContext();
    pending = isCurrent;
    try {
      const path = await pickPublicationSource();
      if (!path || !isCurrent()) return;
      const reference = /\.json$/i.test(path) ? await readTextDocument(path) : null;
      if (!isCurrent()) return;
      const result = reference ? importReferenceResume(reference.content) : null;
      if (!result) {
        toast(t("resumeImportUnrecognized"), "error");
        return;
      }
      const model = createDocument({ kind: "json", content: result.source });
      model.title = t("resumeImportDraft");
      model.libraryType = "resume";
      model.viewMode = "write";
      const issueKeys = {
        reselectAsset: "resumeImportAsset",
        unsupportedField: "resumeImportField",
        unsupportedLink: "resumeImportLink",
        unsupportedSection: "resumeImportSection",
      };
      model.resumeImportIssues = result.issues
        .slice(0, 12)
        .map(({ code, path }) => t(issueKeys[code]).replace("%s", () => `\u2068${path}\u2069`));
      if (result.issues.length > 12) {
        const remaining = new Intl.NumberFormat(getLocale()).format(result.issues.length - 12);
        model.resumeImportIssues.push(t("resumeImportMore").replace("%s", remaining));
      }
      if (activateDraft(model)) toast(t("resumeImportSuccess"), "success");
    } catch (error) {
      if (!isCurrent()) return;
      const errorKeys = {
        duplicateKey: "resumeImportDuplicate",
        invalidJson: "resumeImportInvalid",
        invalidValue: "resumeImportValue",
        size: "resumeImportSize",
      };
      const message =
        error instanceof ReferenceResumeError
          ? t(errorKeys[error.code]).replace("%s", () => `\u2068${error.path}\u2069`)
          : t("resumeImportReadFailed");
      toast(message, "error");
    } finally {
      if (pending === isCurrent) pending = null;
    }
  };
}
