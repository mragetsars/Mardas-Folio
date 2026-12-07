export const SUPPORTED_EXPORT_STYLES = Object.freeze(["modern", "github", "textbook", "academic"]);

export const SUPPORTED_EXPORT_PALETTES = Object.freeze([
  "blue",
  "emerald",
  "violet",
  "amber",
  "rose",
  "slate",
  "neutral",
]);

export const SUPPORTED_EXPORT_MODES = Object.freeze(["light", "dark"]);

function createPreset(id, titleKey, descriptionKey, options) {
  return Object.freeze({
    id,
    titleKey,
    descriptionKey,
    options: Object.freeze(options),
  });
}

/**
 * Publication profiles for an Article: each is a set of semantic choices for the one canonical
 * template (colour, typefaces, heading scale, page and contents), never a template of its own.
 * Explicit choices override a selected profile. The automatic setting leaves the engine's
 * project and document defaults in control.
 */
export const PRESETS = Object.freeze({
  general: createPreset("general", "presetGeneral", "presetGeneralHelp", {
    palette: "blue",
    mode: "light",
    page_size: "A4",
    toc: true,
    quality_profile: "standard",
    document_language: "auto",
  }),
  // The id stays "minimal" so a stored choice keeps working; the person-facing name is "Plain".
  minimal: createPreset("minimal", "presetMinimal", "presetMinimalHelp", {
    // The quiet preset is a neutral, no-TOC variant of the general document.
    palette: "neutral",
    mode: "light",
    page_size: "A4",
    cover: false,
    toc: false,
    quality_profile: "standard",
    document_language: "auto",
  }),
  technical: createPreset("technical", "presetTechnical", "presetTechnicalHelp", {
    palette: "emerald",
    mode: "light",
    page_size: "A4",
    toc: true,
    quality_profile: "strict-publication",
    document_language: "auto",
  }),
  report: createPreset("report", "presetReport", "presetReportHelp", {
    palette: "blue",
    mode: "light",
    page_size: "A4",
    cover: true,
    toc: true,
    toc_depth: 3,
    toc_page_break: true,
    h1_page_break: true,
    paragraph_align: "justify",
    quality_profile: "standard",
    document_language: "auto",
  }),
  academic: createPreset("academic", "presetAcademic", "presetAcademicHelp", {
    palette: "blue",
    mode: "light",
    body_font: "serif",
    type_scale: "compact",
    page_size: "A4",
    toc: true,
    quality_profile: "strict-publication",
    document_language: "auto",
    references_enabled: true,
    citations_enabled: true,
  }),
  research: createPreset("research", "presetResearch", "presetResearchHelp", {
    palette: "slate",
    mode: "light",
    page_size: "A4",
    cover: true,
    toc: true,
    toc_depth: 3,
    body_font: "serif",
    type_scale: "compact",
    body_size_pt: 11,
    body_leading: 1.5,
    paragraph_align: "justify",
    numbering_scope: "chapter",
    list_of_figures: true,
    list_of_tables: true,
    list_of_equations: true,
    references_enabled: true,
    citations_enabled: true,
    citation_style: "numeric",
    quality_profile: "strict-publication",
    document_language: "auto",
  }),
  editorial: createPreset("editorial", "presetEditorial", "presetEditorialHelp", {
    palette: "neutral",
    mode: "light",
    page_size: "A4",
    cover: false,
    toc: false,
    body_font: "serif",
    type_scale: "expressive",
    body_size_pt: 11.5,
    body_leading: 1.7,
    paragraph_align: "justify",
    margin_x: "26mm",
    quality_profile: "standard",
    document_language: "auto",
  }),
  magazine: createPreset("magazine", "presetMagazine", "presetMagazineHelp", {
    palette: "rose",
    mode: "light",
    page_size: "A4",
    cover: true,
    toc: false,
    body_font: "sans",
    type_scale: "dramatic",
    body_size_pt: 10.5,
    body_leading: 1.5,
    paragraph_align: "start",
    margin_top: "14mm",
    margin_bottom: "16mm",
    margin_x: "16mm",
    quality_profile: "standard",
    document_language: "auto",
  }),
});

const automatic = createPreset("automatic", "presetAutomatic", "presetAutomaticHelp", {});

export function presetById(id) {
  if (id === "automatic") return automatic;
  return PRESETS[id] ?? PRESETS.general;
}

export function mergePresetOptions(id, overrides = {}) {
  return { ...presetById(id).options, ...overrides };
}
