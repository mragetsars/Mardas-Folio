import { extension } from "./path-names.mjs";

const extensions = Object.freeze({ pdf: "pdf", html: "html", latex: "tex" });

export function isProjectMarkdownOnly(path) {
  const suffix = extension(path);
  return suffix === "mdown" || suffix === "mkd";
}

export function publicationExtension(format) {
  return Object.hasOwn(extensions, format) ? extensions[format] : "";
}

export function matchesPublicationFormat(path, format) {
  const expected = publicationExtension(format);
  if (!expected) return false;
  const suffix = extension(path);
  return suffix === expected || (format === "html" && suffix === "htm");
}
