import { sidecarRequest } from "./sidecar-api.mjs";
import { invoke } from "./tauri.mjs";

const outputCommands = Object.freeze({
  pdf: "pick_pdf_output",
  html: "pick_html_output",
  latex: "pick_tex_output",
});

export function pickPublicationSource() {
  return invoke("pick_publication_source");
}

export function pickPublicationOutput(format, suggestedPath) {
  if (!Object.hasOwn(outputCommands, format)) throw new TypeError("Unsupported publication format");
  return invoke(outputCommands[format], { suggested_path: suggestedPath });
}

export function inspectPublicationOutput(outputPath, id) {
  return sidecarRequest("publication.inspect_output", { output_path: outputPath }, id);
}

export function validatePublication(params, id) {
  return sidecarRequest("validate.document", params, id);
}

export function renderPublication(params, id) {
  return sidecarRequest("render.document", params, id);
}

export function releasePdfPreview(pdfId, id) {
  return sidecarRequest("preview.pdf_release", { pdf_id: pdfId }, id);
}
