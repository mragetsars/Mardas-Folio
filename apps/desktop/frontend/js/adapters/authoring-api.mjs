import { invoke } from "./tauri.mjs";

function requestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function sidecar(method, params, id = undefined, signal = undefined) {
  signal?.throwIfAborted();
  const request = id || requestId(method.replaceAll(".", "-"));
  const cancel = () => {
    void invoke("sidecar_cancel", { request_id: request }).catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const result = await invoke("sidecar_request", {
      request_id: request,
      method,
      params,
    });
    signal?.throwIfAborted();
    return result;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

export function readDocument(path) {
  return sidecar("document.read", { path });
}

export function readTextDocument(path) {
  return sidecar("document.read_text", { path });
}

export function saveDocument({ path, content, expectedRevision = null, force = false }) {
  return sidecar("document.save", {
    path,
    content,
    expected_revision: expectedRevision,
    force,
  });
}

export function saveTextDocument({ path, content, expectedRevision = null, force = false }) {
  return sidecar("document.save_text", {
    path,
    content,
    expected_revision: expectedRevision,
    force,
  });
}

export function validateDocumentText({ path, content, options = {} }) {
  return sidecar("validate.document_text", {
    input_path: path || "untitled.md",
    content,
    discover_config: Boolean(path),
    options,
  });
}

export function exportDocumentHtml(inputPath, outputPath) {
  return sidecar("preview.document", { input_path: inputPath, output_path: outputPath });
}

/**
 * The article body for a source. `untitled` names the kind of an unsaved source: the engine
 * reads the type from the file name, so an unsaved Sheet must not be sent as Markdown.
 */
export function previewDocumentText({
  path,
  content,
  options = {},
  requestId: id,
  untitled = "untitled.md",
} = {}) {
  return sidecar(
    "preview.document_text",
    {
      input_path: path || untitled,
      content,
      discover_config: Boolean(path),
      options,
    },
    id,
  );
}

/**
 * The published page rather than its body.
 *
 * `preview.document_text` returns the article; this returns the page it will be
 * printed on — cover, contents, watermark, running footer, every stylesheet
 * and the sheet geometry — which is what the export screen has to show.
 */
export function previewDocumentPage({
  path,
  content,
  options = {},
  requestId: id,
  signal,
  untitled = "untitled.md",
} = {}) {
  return sidecar(
    "preview.document_page",
    {
      input_path: path || untitled,
      content,
      discover_config: Boolean(path),
      options,
    },
    id,
    signal,
  );
}

/**
 * Measure every Sheet cell in the print layout the PDF uses: how full it is at its own size,
 * what the fit policy shrinks it to and whether it then fits.
 */
export function measureSheet({ path, content, options = {} }) {
  return sidecar("sheet.measure", {
    input_path: path || "untitled.sheet.json",
    content,
    discover_config: Boolean(path),
    options,
  });
}

/** Cut one cell's Markdown at block boundaries into pieces that each fit its grid area. */
export function continueSheetCell({ path, content, pageId, cellId, options = {} }) {
  return sidecar("sheet.continue_cell", {
    input_path: path || "untitled.sheet.json",
    content,
    page_id: pageId,
    cell_id: cellId,
    discover_config: Boolean(path),
    options,
  });
}

/**
 * Print a résumé as the PDF export does and report its page count and, with one-page fitting,
 * the scale and type size it prints at.
 */
export function measureResume({ path, content, options = {}, signal }) {
  return sidecar(
    "resume.measure",
    {
      input_path: path || "untitled.json",
      content,
      discover_config: Boolean(path),
      options,
    },
    undefined,
    signal,
  );
}

/**
 * What an HTML or LaTeX export of `content` writes, from the export's own composition and
 * without writing a file: the HTML page in drawable pieces, or the LaTeX source.
 */
export function previewPublication({ path, content, options = {}, format, requestId: id }) {
  return sidecar(
    "preview.publication",
    { input_path: path, content, discover_config: Boolean(path), options, format },
    id,
  );
}

export function previewPdf({ path, options, requestId: id }) {
  return sidecar("preview.pdf", { input_path: path, options }, id);
}

/** One printed page as a PNG, `widthPx` wide when given (the width it is shown at). */
export function previewPdfPage(pdfId, pageNumber, widthPx) {
  const params = { pdf_id: pdfId, page_number: pageNumber };
  if (Number.isInteger(widthPx)) params.width_px = widthPx;
  return sidecar("preview.pdf_page", params);
}

export function listDocumentAssets(path) {
  return sidecar("document.list_assets", { path });
}

export function importDocumentAsset(documentPath, sourcePath) {
  return sidecar("document.import_asset", { document_path: documentPath, source_path: sourcePath });
}

export function resolveMarkdownLink(documentPath, href, projectPath = undefined) {
  return sidecar("document.resolve_markdown_link", {
    document_path: documentPath,
    href,
    ...(projectPath ? { project_path: projectPath } : {}),
  });
}
