import { optionalLocalStorage } from "../../adapters/storage.mjs";

export function bindExportResizer(layout, handle) {
  const events = new AbortController();
  const listen = (type, fn) => handle.addEventListener(type, fn, { signal: events.signal });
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
  const observer = new ResizeObserver(() => {
    if (!handle.offsetWidth) return;
    handle.setAttribute("aria-valuenow", String(panel.offsetWidth));
    handle.setAttribute("aria-valuemax", String(max()));
  });
  observer.observe(panel);
  observer.observe(layout);
  let pointer = null;
  let initialWidth = 0;
  let initialX = 0;
  let initialSetting = "";
  function cancelDrag() {
    if (pointer === null) return;
    const previous = pointer;
    pointer = null;
    layout.style.setProperty("--inspector-width", initialSetting);
    if (handle.hasPointerCapture(previous)) handle.releasePointerCapture(previous);
  }
  listen("pointerdown", (event) => {
    if (pointer !== null || !event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    initialWidth = panel.offsetWidth;
    initialSetting = layout.style.getPropertyValue("--inspector-width");
    initialX = event.clientX;
    handle.setPointerCapture(pointer);
  });
  listen("pointermove", (event) => {
    if (pointer === event.pointerId)
      setWidth(initialWidth + (event.clientX - initialX) * (rtl() ? -1 : 1));
  });
  listen("pointerup", (event) => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    if (panel.offsetWidth !== initialWidth) save();
  });
  for (const name of ["pointercancel", "lostpointercapture"])
    listen(name, (event) => {
      if (event.pointerId === pointer) cancelDrag();
    });
  listen("keydown", (event) => {
    if (pointer !== null) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelDrag();
      }
      return;
    }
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
  return () => {
    events.abort();
    cancelDrag();
    observer.disconnect();
  };
}
