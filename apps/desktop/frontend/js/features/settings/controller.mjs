import { renderFieldError } from "../../ui/field-error.mjs";
import { createSettingsPanel } from "./settings-panel.mjs";
import { DEFAULT_PREFERENCES, WRITING_WIDTH_MIN, WRITING_WIDTH_MAX } from "./preferences.mjs";
/** Owns this feature's DOM interactions; cross-feature actions are injected. */
export function createSettingsController({
  getPreferences,
  getLocale,
  updatePreferences,
  restartOnboarding,
  query: $,
  getModalManager,
  setLocale,
  t,
  toast,
}) {
  const form = $("#settings-form");
  const theme = form.elements.namedItem("theme");
  const accent = form.elements.namedItem("accent");
  const zoom = $("#setting-document-zoom");
  const zoomProblem = $("#settings-zoom-problem");
  const width = $("#setting-writing-width");
  const widthOutput = $("#setting-writing-width-value");
  width.min = WRITING_WIDTH_MIN;
  width.max = WRITING_WIDTH_MAX;
  let autoWidth = false;
  const showWidth = () => {
    const value = width.valueAsNumber;
    widthOutput.value = autoWidth ? t("writingAuto") : value + "%";
    width.setAttribute("aria-valuetext", widthOutput.value);
    width.style.setProperty(
      "--range-progress",
      ((value - WRITING_WIDTH_MIN) / (WRITING_WIDTH_MAX - WRITING_WIDTH_MIN)) * 100 + "%",
    );
  };
  width.addEventListener("input", () => {
    autoWidth = false;
    showWidth();
  });
  const settingsPanel = createSettingsPanel(form);
  let resetPending = false;
  let binding;
  function fillSettingsForm(preferences = getPreferences()) {
    theme.value = preferences.theme;
    accent.value = preferences.accent;
    zoom.value = String(preferences.documentZoom);
    renderFieldError(zoom, zoomProblem, "");
    $("#setting-motion").value = preferences.reducedMotion;
    $("#setting-typewriter").checked = preferences.typewriter;
    autoWidth = preferences.autoWidth;
    width.value = String(preferences.writingWidth);
    showWidth();
    $("#setting-locale").value = getLocale();
  }

  function openSettings(section = "settings-appearance", initialFocus = "#settings-search") {
    resetPending = false;
    fillSettingsForm();
    settingsPanel.showSection(section);
    getModalManager().open($("#settings-modal"), { initialFocus });
  }

  function closeSettings() {
    getModalManager().close($("#settings-modal"));
  }

  function submitSettings(event) {
    event.preventDefault();
    const current = getPreferences();
    updatePreferences({
      ...(resetPending ? DEFAULT_PREFERENCES : current),
      onboardingComplete: current.onboardingComplete,
      theme: theme.value,
      accent: accent.value,
      documentZoom: zoom.valueAsNumber,
      writingWidth: width.valueAsNumber,
      autoWidth,
      reducedMotion: $("#setting-motion").value,
      typewriter: $("#setting-typewriter").checked,
    });
    setLocale($("#setting-locale").value);
    closeSettings();
    toast(t("settingsSaved"), "success");
  }

  function reportZoomProblem(event) {
    event.preventDefault();
    const { rangeUnderflow, rangeOverflow } = zoom.validity;
    renderFieldError(
      zoom,
      zoomProblem,
      t(rangeUnderflow || rangeOverflow ? "outOfRange" : "invalidNumber"),
    );
    zoom.focus();
  }

  function resetSettings() {
    resetPending = true;
    fillSettingsForm(DEFAULT_PREFERENCES);
    settingsPanel.showSection();
  }
  return {
    openSettings,
    closeSettings,
    bind() {
      binding?.abort();
      binding = new AbortController();
      const { signal } = binding;
      form.addEventListener("submit", submitSettings, { signal });
      zoom.addEventListener("invalid", reportZoomProblem, { signal });
      zoom.addEventListener("input", () => renderFieldError(zoom, zoomProblem, ""), { signal });
      $("#close-settings").addEventListener("click", closeSettings, { signal });
      $("#cancel-settings").addEventListener("click", closeSettings, { signal });
      $("#reset-settings").addEventListener("click", resetSettings, { signal });
      $("#restart-onboarding").addEventListener(
        "click",
        () => {
          closeSettings();
          restartOnboarding();
        },
        { signal },
      );
    },
    settingEntries: () => settingsPanel.searchEntries(openSettings),
  };
}
