export function bindStudioControls({
  listen,
  $$,
  setExportPane,
  previewView,
  $,
  studioSelection,
  activeDocument,
  openWorkspaceExport,
  studioPickers,
  modalManager,
  chooseExportSource,
  outputAvailable,
  changeStudioFormat,
  chooseExportOutput,
  validateExportDocument,
  exportDocument,
  cancelExport,
  openResult,
}) {
  for (const button of $$("[data-export-pane]")) {
    listen(button, "click", () => setExportPane(button.dataset.exportPane));
  }
  previewView.bind();
  listen($("#preview-use-draft"), "click", () => {
    const { draftId, format } = studioSelection.current;
    if (activeDocument()?.id !== draftId) return;
    void openWorkspaceExport(format, studioPickers.begin());
  });
  listen($("#close-export-format"), "click", () => modalManager.close($("#export-format-modal")));
  listen($("#choose-source"), "click", chooseExportSource);
  listen($("#preview-choose-source"), "click", chooseExportSource);
  listen($("#output-format"), "change", (event) => {
    if (event.target.checked && outputAvailable(event.target.value))
      changeStudioFormat(event.target.value);
  });
  listen($("#choose-output"), "click", chooseExportOutput);
  listen($("#validate-button"), "click", validateExportDocument);
  listen($("#export-form"), "submit", exportDocument);
  // Enter commits just the focused field.
  listen($("#export-document-design"), "keydown", (event) => {
    if (event.key === "Enter" && event.target.matches("input:not([type=checkbox], [type=radio])"))
      event.preventDefault();
  });
  listen($("#cancel-button"), "click", cancelExport);
  listen($("#export-show-details"), "click", () =>
    modalManager.open($("#export-details-modal"), {
      initialFocus: "#export-close-details",
    }),
  );
  listen($("#export-close-details"), "click", () => modalManager.close($("#export-details-modal")));
  listen($("#open-pdf"), "click", () => openResult(false));
  listen($("#reveal-pdf"), "click", () => openResult(true));
}
