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
