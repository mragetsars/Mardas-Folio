import { basename, extension } from "../../core/path-names.mjs";
import { publicationExtension, matchesPublicationFormat } from "../../core/publication-formats.mjs";
export { basename, extension };
const SOURCE_EXTENSIONS = new Set(["md", "markdown", "txt", "json"]);

export function isProjectMarkdownOnly(path) {
  const suffix = extension(path);
  return suffix === "mdown" || suffix === "mkd";
}

export function publicationSourceError(path) {
  const source = typeof path === "string" ? path.trim() : "";
  if (!source) return "source_required";
  if (SOURCE_EXTENSIONS.has(extension(source))) return null;
  return isProjectMarkdownOnly(source) ? "source_project_markdown" : "source_markdown";
}

export function defaultOutputPath(path, format = "pdf") {
  if (typeof path !== "string" || !path.trim()) return "";
  return (
    path.trim().replace(/\.(?:sheet\.json|md|markdown|txt|json)$/i, "") +
    "." +
    publicationExtension(format)
  );
}
export function validateExportSelection({ sourcePath, outputPath, format = "pdf" }) {
  const errors = [],
    source = typeof sourcePath === "string" ? sourcePath.trim() : "",
    output = typeof outputPath === "string" ? outputPath.trim() : "";
  const sourceError = publicationSourceError(source);
  if (sourceError) errors.push(sourceError);
  if (!output) errors.push("output_required");
  else if (!matchesPublicationFormat(output, format))
    errors.push(format === "pdf" ? "output_pdf" : "output_format");
  if (source && output && source.toLocaleLowerCase() === output.toLocaleLowerCase())
    errors.push("paths_differ");
  return errors;
}
export function buildDocumentParams({
  sourcePath,
  outputPath,
  format = "pdf",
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
    options: { ...(options ?? overrides) },
  };
}
