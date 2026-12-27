import { setTruncatableText } from "../../ui/truncatable-text.mjs";
import { displayFilePath } from "../../core/path-display.mjs";
import { basename } from "../../core/path-names.mjs";
import { validateExportSelection } from "./export-request.mjs";

export function createSetupSummary({
  $,
  exportOptions,
  t,
  translator,
  exportOptionApplies,
  studioSelection,
  renderWindowTitle,
  $$,
  outputAvailable,
  engine,
  syncExportControls,
  setExportStatus,
  setExportPane,
}) {
  function renderSummary() {
    const container = $("#export-summary");
    const options = exportOptions.effectiveValues();
    const changed = exportOptions.modifiedCount();
    const invalid = exportOptions.hasInvalidOptions();
    $("#export-invalid").hidden = !invalid;
    $("#export-invalid-message").textContent = invalid ? t("exportSettingsNeedAttention") : "";
    const count = $("#export-change-count");
    count.hidden = changed === 0;
    count.textContent = changed ? `${changed} ${t("changedCount")}` : "";
    const rows = [
      [
        "appearance",
        "palette",
        t("opt.palette"),
        options.accent_color || t(options.palette || "inherit"),
      ],
      ["appearance", "mode", t("opt.mode"), t(options.mode || "inherit")],
      ["typography", "body_font", t("opt.body_font"), t(options.body_font || "inherit")],
      ["page", "page_size", t("pageSize"), options.page_size ? t(options.page_size) : t("inherit")],
      [
        "typography",
        "body_size_pt",
        t("opt.body_size_pt"),
        options.body_size_pt !== undefined
          ? new Intl.NumberFormat(translator.locale).format(options.body_size_pt) + " pt"
          : t("inherit"),
      ],
      [
        "typography",
        "paragraph_align",
        t("opt.paragraph_align"),
        options.paragraph_align ? t(options.paragraph_align) : t("inherit"),
      ],
      [
        "contents",
        "toc",
        t("toc"),
        options.toc === undefined ? t("inherit") : t(options.toc ? "enabled" : "disabled"),
      ],
      [
        "quality",
        "quality_profile",
        t("quality"),
        options.quality_profile === undefined
          ? t("inherit")
          : t(options.quality_profile === "strict-publication" ? "strict" : "standard"),
      ],
    ];
    container.replaceChildren(
      ...rows
        .filter(([group, key]) => exportOptionApplies(key, group))
        .map(([, , label, value]) => {
          const row = document.createElement("div");
          row.className = "summary-row";
          const caption = document.createElement("dt");
          caption.textContent = label;
          const detail = document.createElement("dd");
          setTruncatableText(detail, value);
          row.append(caption, detail);
          return row;
        }),
    );
  }

  function renderExportFiles() {
    const { sourcePath, outputPath, format } = studioSelection.current;
    if (document.body.dataset.view === "export") renderWindowTitle();
    $("#export-view").dataset.format = format;
    for (const option of $$("#output-format input")) {
      option.checked = option.value === format;
      option.disabled = !outputAvailable(option.value);
    }
    const label = $("#export-button [data-i18n]");
    label.dataset.i18n = { pdf: "exportPdf", html: "exportAsHtml", latex: "exportAsLatex" }[format];
    label.textContent = t(label.dataset.i18n);
    const previewLabel = $("#export-preview-title span");
    previewLabel.dataset.i18n = {
      pdf: engine.pdfPreview ? "exportPrintPreview" : "exportLayoutPreview",
      html: "exportWebPreview",
      latex: "preview",
    }[format];
    previewLabel.textContent = t(previewLabel.dataset.i18n);
    const sourceType = studioSelection.sourceType();
    $("#export-template-name").textContent = t(
      { resume: "templateResume", sheet: "templateSheet", note: "templateNote" }[sourceType] ||
        "modern",
    );
    $("#export-reader-help").hidden = format !== "html";
    for (const [kind, path] of [
      ["source", sourcePath],
      ["output", outputPath],
    ]) {
      const input = $(`#${kind}-path`);
      input.value = displayFilePath(path);
      input.title = input.value;
      input.closest(".export-file").dataset.selected = String(Boolean(path));
      setTruncatableText($(`#export-${kind}-name`), basename(path));
    }
    const choose = $("#choose-source");
    choose.classList.toggle("primary", !sourcePath);
    choose.classList.toggle("secondary", Boolean(sourcePath));
    choose.dataset.i18n = sourcePath ? "exportChange" : "exportChooseFile";
    choose.textContent = t(choose.dataset.i18n);
    if (sourcePath) choose.setAttribute("aria-label", t("exportChangeSource"));
    else choose.removeAttribute("aria-label");
    syncExportControls();
  }

  function exportSelectionValid() {
    if (exportOptions.hasInvalidOptions()) return false;
    const { sourcePath, outputPath, format } = studioSelection.current;
    if (/\.json$/i.test(sourcePath) && studioSelection.sourceType() === "json") {
      setExportStatus("error", "errorTitle", { messageKey: "structuredPublicationRequired" });
      return false;
    }
    const errors = validateExportSelection({ sourcePath, outputPath, format });
    if (!errors.length) return true;
    setExportStatus("error", "errorTitle", { message: errors.map((code) => t(code)).join(" ") });
    if (errors.some((code) => code === "source_required" || code === "source_markdown")) {
      setExportPane("setup");
      exportOptions.setOpen(false, { focus: false });
      $("#choose-source").focus();
    } else if (
      errors.some((code) =>
        ["output_required", "output_pdf", "output_format", "paths_differ"].includes(code),
      )
    ) {
      $("#choose-output").focus();
    }
    return false;
  }
  return { renderSummary, renderExportFiles, exportSelectionValid };
}
