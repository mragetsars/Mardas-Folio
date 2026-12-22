import {
  DEFAULT_PREFERENCES,
  DOCUMENT_ZOOM_MAX,
  DOCUMENT_ZOOM_MIN,
} from "../settings/preferences.mjs";

export function createWritingAppearance({ root, update, zoom, t }) {
  const font = root.querySelector("#writing-font");
  const density = root.querySelector("#writing-density");
  const size = root.querySelector("#writing-zoom");
  const sizeLabel = root.querySelector("#writing-zoom-label");
  const smaller = root.querySelector("#document-zoom-out");
  const defaultSize = root.querySelector("#document-zoom-reset");
  const larger = root.querySelector("#document-zoom-in");
  const width = root.querySelector("#writing-width");
  const widthLabel = root.querySelector("#document-width-label");
  const readable = root.querySelector("#writing-readable");
  const full = root.querySelector("#writing-full");
  const reset = root.querySelector("#writing-appearance-reset");
  let binding;

  function render(preferences, mode) {
    font.value = preferences.writingFont;
    density.value = preferences.writingDensity;
    font.disabled = mode === "source";
    density.disabled = mode === "source";

    const documentZoom = preferences.documentZoom;
    const percent = String(documentZoom) + "%";
    size.value = String(documentZoom);
    sizeLabel.textContent = percent;
    defaultSize.textContent = percent;
    defaultSize.setAttribute(
      "aria-label",
      t("documentTextSize") + ": " + percent + ". " + t("resetDocumentZoom"),
    );
    defaultSize.title = t("resetDocumentZoom") + " (Ctrl+0)";
    smaller.disabled = documentZoom <= DOCUMENT_ZOOM_MIN;
    larger.disabled = documentZoom >= DOCUMENT_ZOOM_MAX;

    const { writingWidth, autoWidth } = preferences;
    width.value = String(writingWidth);
    const label = autoWidth ? t("writingAuto") : writingWidth + "%";
    width.setAttribute("aria-valuetext", label);
    widthLabel.textContent = label;
    readable.setAttribute("aria-pressed", String(autoWidth));
    full.setAttribute("aria-pressed", String(!autoWidth && writingWidth === 100));
  }

  function bind() {
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    font.addEventListener("change", () => update({ writingFont: font.value }), { signal });
    density.addEventListener("change", () => update({ writingDensity: density.value }), { signal });
    size.addEventListener("input", () => update({ documentZoom: Number(size.value) }), { signal });
    smaller.addEventListener("click", () => zoom(-1), { signal });
    defaultSize.addEventListener("click", () => zoom(0), { signal });
    larger.addEventListener("click", () => zoom(1), { signal });
    readable.addEventListener("click", () => update({ autoWidth: true }), { signal });
    full.addEventListener("click", () => update({ autoWidth: false, writingWidth: 100 }), {
      signal,
    });
    width.addEventListener(
      "input",
      () => update({ autoWidth: false, writingWidth: Number(width.value) }),
      { signal },
    );
    reset.addEventListener(
      "click",
      () => {
        const { documentZoom, writingDensity, writingFont, writingWidth, autoWidth } =
          DEFAULT_PREFERENCES;
        update({ documentZoom, writingDensity, writingFont, writingWidth, autoWidth });
      },
      { signal },
    );
  }

  return { bind, render };
}
