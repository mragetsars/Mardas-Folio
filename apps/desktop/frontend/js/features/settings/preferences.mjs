import { optionalLocalStorage } from "../../adapters/storage.mjs";
import { supportedLocale } from "../../core/i18n.mjs";

export const LOCALE_STORAGE_KEY = "mardas.desktop.locale";
export const PREFERENCES_STORAGE_KEY = "mardas.desktop.preferences.v1";

export const DEFAULT_PREFERENCES = Object.freeze({
  theme: "system",
  accent: "monochrome",
  contentScale: "comfortable",
  writingWidth: 75,
  autoWidth: true,
  documentZoom: 100,
  writingDensity: "comfortable",
  writingFont: "document",
  reducedMotion: "system",
  viewMode: "write",
  /**
   * Keeps the caret's line at a fixed height while writing.
   *
   * Off by default: scroll position is something writers build a physical
   * habit around, and taking it over uninvited is disorienting.
   */
  typewriter: false,
  /** Hides everything but the document. */
  focusMode: false,
  onboardingComplete: false,
});

const THEMES = new Set(["system", "light", "dark"]);
const ACCENTS = new Set(["monochrome", "blue", "red", "amber", "green", "teal", "purple", "pink"]);
const SCALES = new Set(["comfortable", "large", "extra-large"]);
const LEGACY_WIDTHS = { comfortable: 100, full: 100, readable: 45, wide: 65 };
export const WRITING_WIDTH_MIN = 25;
export const WRITING_WIDTH_MAX = 100;
const WRITING_DENSITIES = { compact: [1.5, 4], comfortable: [1.65, 8], relaxed: [1.85, 14] };
const WRITING_FONTS = {
  document: "var(--prose-font, var(--app-font))",
  system: '"Segoe UI Variable", "Segoe UI", Tahoma, sans-serif',
  serif: 'Georgia, "Noto Naskh Arabic", "Vazirmatn", serif',
};
const LEGACY_ZOOM = { comfortable: 100, large: 112, "extra-large": 124 };
export const DOCUMENT_ZOOM_MIN = 60;
export const DOCUMENT_ZOOM_MAX = 200;

export function normalizeDocumentZoom(value, fallback = 100) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(DOCUMENT_ZOOM_MIN, Math.min(DOCUMENT_ZOOM_MAX, Math.round(value)))
    : fallback;
}

export function nextDocumentZoom(value, direction) {
  const current = normalizeDocumentZoom(value);
  // Step to the next whole ten even when an older preference was 112/124%.
  const next =
    direction > 0 ? Math.floor(current / 10) * 10 + 10 : Math.ceil(current / 10) * 10 - 10;
  return normalizeDocumentZoom(next);
}
const MOTION = new Set(["system", "reduce", "full"]);
/**
 * Document and Source edit the same file. Side preview is independent.
 * Legacy Read becomes Document. Legacy Split becomes Source with preview.
 */
const VIEW_MODES = new Set(["write", "source"]);

function booleanValue(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

export function normalizePreferences(value = {}) {
  return {
    theme: THEMES.has(value?.theme) ? value.theme : DEFAULT_PREFERENCES.theme,
    accent: ACCENTS.has(value?.accent) ? value.accent : DEFAULT_PREFERENCES.accent,
    contentScale: SCALES.has(value?.contentScale)
      ? value.contentScale
      : DEFAULT_PREFERENCES.contentScale,
    autoWidth: booleanValue(value?.autoWidth, value?.writingWidth == null),
    writingWidth:
      typeof value?.writingWidth === "number" && Number.isFinite(value.writingWidth)
        ? Math.max(WRITING_WIDTH_MIN, Math.min(WRITING_WIDTH_MAX, Math.round(value.writingWidth)))
        : Object.hasOwn(LEGACY_WIDTHS, value?.writingWidth)
          ? LEGACY_WIDTHS[value.writingWidth]
          : DEFAULT_PREFERENCES.writingWidth,
    documentZoom: normalizeDocumentZoom(
      value?.documentZoom,
      LEGACY_ZOOM[value?.contentScale] || DEFAULT_PREFERENCES.documentZoom,
    ),
    writingDensity: Object.hasOwn(WRITING_DENSITIES, value?.writingDensity)
      ? value.writingDensity
      : DEFAULT_PREFERENCES.writingDensity,
    writingFont: Object.hasOwn(WRITING_FONTS, value?.writingFont)
      ? value.writingFont
      : DEFAULT_PREFERENCES.writingFont,
    reducedMotion: MOTION.has(value?.reducedMotion)
      ? value.reducedMotion
      : DEFAULT_PREFERENCES.reducedMotion,
    viewMode:
      value?.viewMode === "split"
        ? "source"
        : VIEW_MODES.has(value?.viewMode)
          ? value.viewMode
          : DEFAULT_PREFERENCES.viewMode,
    typewriter: booleanValue(value?.typewriter, DEFAULT_PREFERENCES.typewriter),
    focusMode: booleanValue(value?.focusMode, DEFAULT_PREFERENCES.focusMode),
    onboardingComplete: booleanValue(
      value?.onboardingComplete,
      DEFAULT_PREFERENCES.onboardingComplete,
    ),
  };
}

export function readLocalePreference(storage, fallback = "en") {
  const fallbackLocale = supportedLocale(fallback);
  try {
    const value = optionalLocalStorage(storage)?.getItem(LOCALE_STORAGE_KEY);
    return value ? supportedLocale(value) : fallbackLocale;
  } catch {
    return fallbackLocale;
  }
}
export function writeLocalePreference(value, storage) {
  const normalized = supportedLocale(value);
  try {
    optionalLocalStorage(storage)?.setItem(LOCALE_STORAGE_KEY, normalized);
  } catch {
    /* Locale persistence is optional and must never block the desktop shell. */
  }
  return normalized;
}

export function readPreferences(storage = undefined) {
  const localStorage = optionalLocalStorage(storage);
  try {
    return normalizePreferences(JSON.parse(localStorage?.getItem(PREFERENCES_STORAGE_KEY) || "{}"));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function writePreferences(value, storage = undefined) {
  const normalized = normalizePreferences(value);
  const localStorage = optionalLocalStorage(storage);
  try {
    localStorage?.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Preferences are convenience state; failures must not block document workflows.
  }
  return normalized;
}

export function resolvedTheme(theme, matchMedia = globalThis.matchMedia) {
  if (theme !== "system") return theme;
  try {
    return matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function resolvedReducedMotion(value, matchMedia = globalThis.matchMedia) {
  if (value === "reduce") return true;
  if (value === "full") return false;
  try {
    return Boolean(matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

export function applyPreferences(documentElement, value, matchMedia = globalThis.matchMedia) {
  const normalized = normalizePreferences(value);
  documentElement.dataset.theme = resolvedTheme(normalized.theme, matchMedia);
  documentElement.dataset.themePreference = normalized.theme;
  documentElement.dataset.accent = normalized.accent;
  documentElement.dataset.contentScale = normalized.contentScale;
  documentElement.style?.setProperty(
    "--writing-column",
    normalized.autoWidth ? "min(100%, 88ch)" : `${normalized.writingWidth}%`,
  );
  documentElement.style?.setProperty(
    "--sheet-column",
    normalized.autoWidth ? "min(100%, 76rem)" : `${normalized.writingWidth}%`,
  );
  documentElement.dataset.documentZoom = String(normalized.documentZoom);
  documentElement.style?.setProperty(
    "--document-text-scale",
    String(normalized.documentZoom / 100),
  );
  documentElement.dataset.writingDensity = normalized.writingDensity;
  const [lineHeight, paragraphGap] = WRITING_DENSITIES[normalized.writingDensity];
  documentElement.style?.setProperty("--writing-line-height", String(lineHeight));
  documentElement.style?.setProperty("--writing-paragraph-gap", `${paragraphGap}px`);
  documentElement.style?.setProperty(
    "--writing-font-family",
    WRITING_FONTS[normalized.writingFont],
  );
  documentElement.dataset.reducedMotion = resolvedReducedMotion(
    normalized.reducedMotion,
    matchMedia,
  )
    ? "reduce"
    : "full";
  documentElement.dataset.focusMode = String(normalized.focusMode);
  documentElement.dataset.typewriter = String(normalized.typewriter);
  return normalized;
}

export function createPreferences({ root, storage } = {}) {
  let current = Object.freeze(readPreferences(storage));
  return {
    get current() {
      return current;
    },
    update(changes) {
      current = Object.freeze(writePreferences({ ...current, ...changes }, storage));
    },
    apply() {
      applyPreferences(root, current);
    },
  };
}

/** The editor rendering a view mode implies. */
export function editorModeForView(viewMode) {
  return viewMode === "write" ? "live" : "source";
}

/** Whether a view mode shows the engine preview pane. */
