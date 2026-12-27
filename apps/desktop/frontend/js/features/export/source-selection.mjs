import { publicationSourceError, defaultOutputPath } from "./export-request.mjs";
import { pickProjectDirectory } from "../../adapters/project-api.mjs";
import { pickDocumentAsset, importDocumentAsset } from "../../adapters/authoring-api.mjs";
import { pickPublicationSource, pickPublicationOutput } from "../../adapters/publication-api.mjs";
import { pathKey } from "../../core/documents.mjs";

export function createStudioSourceSelection({
  studioIsBusy,
  toast,
  t,
  setExportStatus,
  studioSelection,
  hideExportResult,
  studioPickers,
  exportPreview,
  previewView,
  exportOptions,
  documentDesign,
  renderSummary,
  renderExportFiles,
  setExportPane,
  $,
  showView,
  renderStudioDesign,
  schedulePdfPreview,
  errorText,
  invalidateExportStatus,
}) {
  function openExportSource(path, format, origin) {
    if (studioIsBusy()) return;
    const entering = document.body.dataset.view !== "export";
    const sourceError = path ? publicationSourceError(path) : null;
    if (sourceError) {
      if (entering) toast(t(sourceError), "error");
      else setExportStatus("error", "errorTitle", { messageKey: sourceError });
      return false;
    }
    finishStudioSelection(studioSelection.selectSource(path, format, origin), entering);
    return true;
  }

  function changeStudioFormat(format) {
    if (!studioIsBusy()) finishStudioSelection(studioSelection.selectFormat(format));
  }

  function finishStudioSelection({ changed, sourceChanged }, entering = false) {
    const { sourcePath: path } = studioSelection.current;
    hideExportResult();
    if (changed) {
      studioPickers.invalidate();
      exportPreview.invalidate();
      previewView.reset();
      exportOptions.setAppearance();
      exportOptions.setEffectiveTypography(null);
    }
    if (sourceChanged) documentDesign.show(null);
    exportOptions.render();
    renderSummary();
    renderExportFiles();
    previewView.syncSource();
    setExportStatus("idle");
    if (entering) {
      setExportPane("setup");
      exportOptions.setOpen(false, { focus: false });
      $("#export-setup").scrollTop = 0;
      showView("export");
      $(path ? "#export-title" : "#choose-source").focus({ preventScroll: true });
    }
    void renderStudioDesign();
    schedulePdfPreview(0);
  }

  async function pickStudioOptionPath({ widget }) {
    const isCurrent = studioPickers.begin(() => !$("#export-settings").hidden);
    if (!isCurrent()) return null;
    try {
      const path = await (widget === "directory" ? pickProjectDirectory() : pickDocumentAsset());
      return isCurrent() ? path : null;
    } catch (error) {
      if (isCurrent()) throw error;
      return null;
    }
  }

  async function chooseExportSource(event) {
    const isCurrent = studioPickers.begin();
    try {
      const fromPreview = event.currentTarget.id === "preview-choose-source";
      const path = await pickPublicationSource();
      if (!path || !isCurrent() || !openExportSource(path)) return;
      $(fromPreview ? "#export-preview-title" : "#choose-source").focus({ preventScroll: true });
    } catch (error) {
      if (isCurrent()) toast(errorText(error), "error");
    }
  }

  async function chooseExportOutput() {
    if (!studioSelection.current.sourcePath) {
      toast(t("selectSourceFirst"), "error");
      return;
    }
    const isCurrent = studioPickers.begin();
    try {
      const { sourcePath, format, outputPath } = studioSelection.current;
      const path = await pickPublicationOutput(
        format,
        outputPath || defaultOutputPath(sourcePath, format),
      );
      if (path && isCurrent()) {
        studioSelection.setOutputPath(path);
        renderExportFiles();
        invalidateExportStatus();
      }
    } catch (error) {
      if (isCurrent()) toast(errorText(error), "error");
    }
  }

  async function importStudioResumeAsset(model) {
    const path = model?.path;
    if (!path) return null;
    const current = studioPickers.begin(
      () =>
        documentDesign.model === model &&
        model.path === path &&
        pathKey(path) === pathKey(studioSelection.current.sourcePath),
    );
    if (!current()) return null;

    try {
      const source = await pickDocumentAsset();
      if (!source || !current()) return null;
      if (!/\.(?:png|jpe?g)$/i.test(source)) throw new Error("Unsupported résumé image type.");
      const asset = await importDocumentAsset(path, source);
      return current() ? asset.relative_path : null;
    } catch (error) {
      if (current()) throw error;
      return null;
    }
  }
  return {
    openExportSource,
    changeStudioFormat,
    pickStudioOptionPath,
    chooseExportSource,
    chooseExportOutput,
    importStudioResumeAsset,
  };
}
