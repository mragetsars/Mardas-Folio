export function createFormatDialog({
  $,
  modalManager,
  t,
  outputAvailable,
  toast,
  errorText,
  commitAuthoringDrafts,
  openExportSource,
}) {
  function openExportFormat(selectFormat, { book = false, returnFocus } = {}) {
    const dialog = $("#export-format-modal");
    if (modalManager().isOpen(dialog)) return;
    const title = $("#export-format-title");
    const titleKey = book ? "exportBook" : "commandExport";
    title.dataset.i18n = titleKey;
    title.textContent = t(titleKey);
    const pdfButton = $("#export-format-pdf");
    const buttons = [...dialog.querySelectorAll("[data-publication-format]")];
    for (const button of buttons) {
      const format = button.dataset.publicationFormat;
      button.disabled = !outputAvailable(format);
      button.onclick = async () => {
        modalManager().close(dialog);
        try {
          await selectFormat(format);
        } catch (error) {
          toast(errorText(error), "error");
        }
      };
    }
    modalManager().open(dialog, {
      initialFocus: pdfButton,
      returnFocus,
      onClose: () => {
        for (const button of buttons) button.onclick = null;
      },
    });
  }

  function openFileExport() {
    if (!commitAuthoringDrafts()) return;
    openExportFormat((format) => openExportSource("", format));
  }
  return { openExportFormat, openFileExport };
}
