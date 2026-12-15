export function positionHeaderPopup(popup, anchor, { end = false } = {}) {
  if (!popup || !anchor) return;
  const viewport = document.documentElement;
  const box = anchor.getBoundingClientRect();
  const margin = 8;
  const topMargin = margin + (document.getElementById("window-titlebar")?.offsetHeight || 0);
  const gap = 5;
  const rtl = viewport.dir === "rtl";
  const below = Math.max(0, viewport.clientHeight - box.bottom - gap - margin);
  const above = Math.max(0, box.top - gap - topMargin);
  popup.style.maxInlineSize = viewport.clientWidth - 2 * margin + "px";
  popup.style.maxBlockSize = Math.max(below, above) + "px";
  const { width, height } = popup.getBoundingClientRect();
  const flip = height > below && above > below;
  const left = end === rtl ? box.left : box.right - width;
  popup.style.inset = "auto";
  popup.style.left = Math.max(margin, Math.min(left, viewport.clientWidth - width - margin)) + "px";
  popup.style.top = Math.max(topMargin, flip ? box.top - gap - height : box.bottom + gap) + "px";
  popup.style.maxBlockSize = (flip ? above : below) + "px";
}
