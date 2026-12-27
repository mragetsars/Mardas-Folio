import {
  previewPublication,
  previewPdf,
  previewDocumentPage,
  previewDocumentText,
} from "../../adapters/authoring-api.mjs";

export function createPreviewRenderer({
  studioIsBusy,
  exportPreview,
  previewView,
  studioSelection,
  studioSaves,
  exportOverrides,
  readExportSource,
  exportOptions,
  renderSummary,
  engine,
}) {
  /**
   * Build a page payload from the body-only preview an older engine can give.
   *
   * `preview.document_page` was added with this screen. A desktop build carries a
   * compiled engine, so a rebuilt interface on an unrebuilt runtime is a normal
   * state — and answering it with the raw string "Unknown method:
   * preview.document_page" in the preview panel is not. The appearance the older
   * method does return is real; only the sheet geometry is assumed, and the note
   * says so.
   */
  function pagePayloadFromBodyPreview(result) {
    const appearance = result?.appearance || {};
    return {
      degraded: true,
      title: result?.title || "",
      lang: "",
      direction: "",
      page: {},
      css: {
        fonts: "",
        pygments: result?.pygments_css || "",
        style: appearance.style_css || "",
        palette: appearance.palette_css || "",
        layout: "",
      },
      body_classes: appearance.body_classes || "",
      content_html: [
        result?.toc_html || "",
        result?.reference_lists_html || "",
        result?.body_html || "",
        result?.bibliography_html || "",
      ].join(""),
      watermark_html: "",
      cover: null,
      footer: { enabled: false, html: "" },
      math: { typeset_at_export: true, expressions: 0 },
    };
  }

  /**
   * Draw the preview, one at a time.
   *
   * Composing the page is Markdown work the engine cannot interrupt, and on a
   * long document it takes seconds. Sending the next preview while that one is
   * still running earns SERVER_BUSY and puts "Preview unavailable" on screen over
   * a document with nothing wrong with it — and the longer the document, the more
   * reliably it happened. Only the newest options matter, so a request that
   * arrives mid-render is remembered rather than sent, and runs once the engine
   * is free.
   */
  async function drawExportPreview() {
    if (studioIsBusy() || document.body.dataset.view !== "export") return;
    const sequence = exportPreview.revision;
    await exportPreview.whenPagesSettle();
    if (!exportPreviewIsCurrent(sequence) || studioIsBusy()) return;
    const kind = exportPreviewKind();
    previewView.showKind(kind);
    if (!studioSelection.current.sourcePath) {
      await exportPreview.releaseCache();
      previewView.showMessage(kind, "previewChooseSource", sequence);
      return;
    }
    if (studioSelection.current.format === "latex" && kind === "pages") {
      await exportPreview.releaseCache();
      previewView.showMessage(kind, "latexPreviewUnavailable", sequence);
      return;
    }
    const id = `export-preview-${sequence}-${Date.now()}`;
    const path = studioSelection.current.sourcePath;
    if (!(await studioSaves.flush(path))) {
      if (exportPreviewIsCurrent(sequence)) previewView.setState("exportNeedsCurrentSave");
      return;
    }
    if (!exportPreviewIsCurrent(sequence) || studioIsBusy()) return;
    if (/\.json$/i.test(path) && studioSelection.sourceType() === "json") {
      if (studioSelection.current.detectedType !== null) {
        previewView.showMessage(kind, "structuredPublicationRequired", sequence);
      }
      return;
    }
    const options = exportOverrides();
    exportPreview.beginRequest(id);
    try {
      let result;
      if (kind !== "pages") {
        await exportPreview.releaseCache();
        if (!exportPreviewIsCurrent(sequence) || studioIsBusy()) return;
        const content = await readExportSource(path);
        if (!exportPreviewIsCurrent(sequence)) return;
        result = await previewPublication({
          path,
          content,
          options,
          format: studioSelection.current.format,
          requestId: id,
        });
        if (!exportPreviewIsCurrent(sequence)) return;
        exportOptions.setAppearance(result?.appearance, result?.settings);
        exportOptions.setEffectiveTypography(result?.typography);
        renderSummary();
        void previewView.paint(kind, result, sequence);
        return;
      }
      if (studioSelection.current.format === "pdf" && engine.pdfPreview) {
        result = await previewPdf({ path, options, requestId: id });
        exportPreview.rememberPrint(result.pdf_id, sequence);
      } else {
        await exportPreview.releaseCache();
        if (!exportPreviewIsCurrent(sequence) || studioIsBusy()) return;
        const content = await readExportSource(path);
        if (!exportPreviewIsCurrent(sequence)) return;
        const request = { path, content, options, requestId: id };
        result = engine.supports("preview.document_page")
          ? await previewDocumentPage(request)
          : pagePayloadFromBodyPreview(await previewDocumentText(request));
      }
      if (!exportPreviewIsCurrent(sequence)) return;
      exportOptions.setAppearance(result?.appearance, result?.settings);
      exportOptions.setEffectiveTypography(result?.typography);
      renderSummary();
      // Layout and MathJax run in the webview. They must not keep the engine
      // flight occupied when the user changes files or starts a PDF job.
      void previewView.paint(kind, result, sequence);
    } catch (error) {
      previewView.fail(kind, error, sequence);
    } finally {
      exportPreview.finishRequest(id);
    }
  }

  function exportPreviewIsCurrent(sequence) {
    return exportPreview.isCurrent(sequence);
  }

  /**
   * Which preview the chosen output gets.
   *
   * PDF is pages. HTML is a web page, drawn at a screen width; LaTeX is source.
   * An engine without `preview.publication` keeps the earlier behaviour: HTML
   * laid out as pages with a note saying so, and no LaTeX preview.
   */
  function exportPreviewKind() {
    const format = studioSelection.current.format;
    if ((format === "html" || format === "latex") && engine.supports("preview.publication"))
      return format;
    return "pages";
  }
  return { drawExportPreview };
}
