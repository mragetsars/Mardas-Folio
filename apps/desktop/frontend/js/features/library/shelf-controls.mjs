import { pickLibraryFiles } from "../../adapters/authoring-api.mjs";

export function bindShelfControls({
  listen,
  $,
  chooseAuthoringFiles,
  activeDocument,
  effectiveViewMode,
  focusDocument,
  setViewMode,
}) {
  const libraryImport = $("#shelf-import");
  listen(libraryImport, "click", () => chooseAuthoringFiles(pickLibraryFiles));
  libraryImport.disabled = false;
  listen($("#shelf-resume-fields"), "click", () => {
    const model = activeDocument();
    $("#document-actions-menu").open = false;
    if (!model) return;
    if (effectiveViewMode() === "write") focusDocument();
    else setViewMode("write");
  });
}
