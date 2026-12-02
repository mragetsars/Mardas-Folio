import { basename, extension } from "../../core/path-names.mjs";
export { basename, extension };
import { mergePresetOptions } from "./presets.mjs";
export const FORMATS = Object.freeze({ pdf: "pdf", html: "html", latex: "tex" });
const SOURCE_EXTENSIONS = new Set(["md", "markdown", "txt", "json"]);
export function defaultOutputPath(path, format = "pdf") {
  if (typeof path !== "string" || !path.trim()) return "";
  return (
    path.trim().replace(/\.(?:sheet\.json|md|markdown|txt|json)$/i, "") + "." + FORMATS[format]
  );
}
export function outputPicker(format) {
  return { pdf: "pick_pdf_output", html: "pick_html_output", latex: "pick_tex_output" }[format];
}
export function validateExportSelection({ sourcePath, outputPath, format = "pdf" }) {
  const errors = [],
    source = typeof sourcePath === "string" ? sourcePath.trim() : "",
    output = typeof outputPath === "string" ? outputPath.trim() : "";
  if (!source) errors.push("source_required");
  else if (!SOURCE_EXTENSIONS.has(extension(source))) errors.push("source_markdown");
  if (!output) errors.push("output_required");
  else if (
    extension(output) !== FORMATS[format] &&
    !(format === "html" && extension(output) === "htm")
  )
    errors.push(format === "pdf" ? "output_pdf" : "output_format");
  if (source && output && source.toLocaleLowerCase() === output.toLocaleLowerCase())
    errors.push("paths_differ");
  return errors;
}
export function buildDocumentParams({
  sourcePath,
  outputPath,
  format = "pdf",
  presetId = "general",
  overrides = {},
  options,
}) {
  const errors = validateExportSelection({ sourcePath, outputPath, format });
  if (errors.length) {
    const error = new Error("Invalid export selection");
    error.codes = errors;
    throw error;
  }
  return {
    input_path: sourcePath.trim(),
    output_path: outputPath.trim(),
    discover_config: true,
    options: options === undefined ? mergePresetOptions(presetId, overrides) : { ...options },
  };
}
