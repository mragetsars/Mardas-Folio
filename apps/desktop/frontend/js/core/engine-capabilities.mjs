const PDF_PREVIEW_METHODS = ["preview.pdf", "preview.pdf_page", "preview.pdf_release"];

export function readEngineCapabilities(payload) {
  if (
    !Array.isArray(payload?.methods) ||
    payload.methods.some((method) => typeof method !== "string")
  )
    return null;
  const methods = new Set(payload.methods);
  const formats = new Set(Array.isArray(payload.output_formats) ? payload.output_formats : ["pdf"]);
  return {
    supports: (method) => methods.has(method),
    pdfPreview: PDF_PREVIEW_METHODS.every((method) => methods.has(method)),
    offers: (format) => formats.has(format),
  };
}
