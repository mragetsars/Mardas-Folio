import { isMarkdownPath } from "../core/path-names.mjs";
import { sidecarRequest } from "./sidecar-api.mjs";
import { invoke, tauriApi } from "./tauri.mjs";

export function readDocument(path) {
  return sidecarRequest("document.read", { path });
}

export function readTextDocument(path) {
  return sidecarRequest("document.read_text", { path });
}

export function readLocalDocumentFile(path) {
  return isMarkdownPath(path) ? readDocument(path) : readTextDocument(path);
}

export function pickAuthoringFiles() {
  return invoke("pick_markdown_files");
}

export function pickLibraryFiles() {
  return invoke("pick_library_files");
}

export function pickMarkdownOutput(suggestedPath) {
  return invoke("pick_markdown_output", { suggested_path: suggestedPath });
}

export function pickTextOutput(suggestedPath) {
  return invoke("pick_text_output", { suggested_path: suggestedPath });
}

export function saveDocument({ path, content, expectedRevision = null, force = false }) {
  return sidecarRequest("document.save", {
    path,
    content,
    expected_revision: expectedRevision,
    force,
  });
}

export function saveTextDocument({ path, content, expectedRevision = null, force = false }) {
  return sidecarRequest("document.save_text", {
    path,
    content,
    expected_revision: expectedRevision,
    force,
  });
}

export function validateDocumentText({ path, content, options = {} }) {
  return sidecarRequest("validate.document_text", {
    input_path: path || "untitled.md",
    content,
    discover_config: Boolean(path),
    options,
  });
}

export function exportDocumentHtml(inputPath, outputPath) {
  return sidecarRequest("preview.document", { input_path: inputPath, output_path: outputPath });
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
  return sidecarRequest(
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
  return sidecarRequest(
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
  return sidecarRequest("sheet.measure", {
    input_path: path || "untitled.sheet.json",
    content,
    discover_config: Boolean(path),
    options,
  });
}

/** Cut one cell's Markdown at block boundaries into pieces that each fit its grid area. */
export function continueSheetCell({ path, content, pageId, cellId, options = {} }) {
  return sidecarRequest("sheet.continue_cell", {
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
  return sidecarRequest(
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
  return sidecarRequest(
    "preview.publication",
    { input_path: path, content, discover_config: Boolean(path), options, format },
    id,
  );
}

export function previewPdf({ path, options, requestId: id }) {
  return sidecarRequest("preview.pdf", { input_path: path, options }, id);
}

/** One printed page as a PNG, `widthPx` wide when given (the width it is shown at). */
export function previewPdfPage(pdfId, pageNumber, widthPx) {
  const params = { pdf_id: pdfId, page_number: pageNumber };
  if (Number.isInteger(widthPx)) params.width_px = widthPx;
  return sidecarRequest("preview.pdf_page", params);
}

export function pickDocumentAsset() {
  return invoke("pick_document_asset");
}

export function grantDocumentImages(path, sources) {
  return invoke("allow_document_images", { path, sources });
}

export function documentAssetURL(path) {
  try {
    return tauriApi().core.convertFileSrc?.(path) || null;
  } catch {
    return null;
  }
}

export function listDocumentAssets(path) {
  return sidecarRequest("document.list_assets", { path });
}

export function importDocumentAsset(documentPath, sourcePath) {
  return sidecarRequest("document.import_asset", {
    document_path: documentPath,
    source_path: sourcePath,
  });
}

export function resolveMarkdownLink(documentPath, href, projectPath = undefined) {
  return sidecarRequest("document.resolve_markdown_link", {
    document_path: documentPath,
    href,
    ...(projectPath ? { project_path: projectPath } : {}),
  });
}

export function takeLaunchFiles() {
  return invoke("take_launch_files");
}
