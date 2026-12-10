import { optionalLocalStorage } from "../../adapters/storage.mjs";

export function bindExportResizer(layout, handle) {
  const panel = layout.querySelector(".export-setup-column");
  const storage = optionalLocalStorage();
  const key = "mardas.export.inspectorWidth";
  const min = 320;
  const max = () => Math.max(min, Math.floor(layout.clientWidth * 0.65));
  const rtl = () => getComputedStyle(layout).direction === "rtl";
  const setWidth = (value) => {
    const width = Math.round(Math.max(min, Math.min(max(), value)));
    layout.style.setProperty("--inspector-width", width + "px");
  };
  try {
    const saved = Number(storage?.getItem(key));
    if (Number.isFinite(saved) && saved >= min)
      layout.style.setProperty("--inspector-width", saved + "px");
  } catch {
    /* Storage is optional. */
  }
  const save = () => {
    try {
      storage?.setItem(key, String(panel.offsetWidth));
    } catch {
      /* Session-only layout. */
    }
  };
  new ResizeObserver(() => {
    if (!handle.offsetWidth) return;
    handle.setAttribute("aria-valuenow", String(panel.offsetWidth));
    handle.setAttribute("aria-valuemax", String(max()));
  }).observe(panel);
  let pointer = null;
  let initialWidth = 0;
  let initialX = 0;
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    initialWidth = panel.offsetWidth;
    initialX = event.clientX;
    handle.setPointerCapture(pointer);
  });
  handle.addEventListener("pointermove", (event) => {
    if (pointer === event.pointerId)
      setWidth(initialWidth + (event.clientX - initialX) * (rtl() ? -1 : 1));
  });
  handle.addEventListener("pointerup", (event) => {
    if (pointer === event.pointerId) save();
  });
  handle.addEventListener("pointercancel", () => setWidth(initialWidth));
  handle.addEventListener("lostpointercapture", () => {
    pointer = null;
  });
  handle.addEventListener("keydown", (event) => {
    const step = rtl() ? -16 : 16;
    const next = {
      ArrowLeft: panel.offsetWidth - step,
      ArrowRight: panel.offsetWidth + step,
      Home: min,
      End: max(),
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setWidth(next);
    save();
  });
}
