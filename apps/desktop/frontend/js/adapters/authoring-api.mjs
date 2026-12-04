import { invoke } from "./tauri.mjs";

function requestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function sidecar(method, params, id = undefined) {
  return invoke("sidecar_request", {
    request_id: id || requestId(method.replaceAll(".", "-")),
    method,
    params,
  });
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

export function previewDocumentText({ path, content, options = {}, requestId: id } = {}) {
  return sidecar(
    "preview.document_text",
    {
      input_path: path || "untitled.md",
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
export function previewDocumentPage({ path, content, options = {}, requestId: id } = {}) {
  return sidecar(
    "preview.document_page",
    {
      input_path: path || "untitled.md",
      content,
      discover_config: Boolean(path),
      options,
    },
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
