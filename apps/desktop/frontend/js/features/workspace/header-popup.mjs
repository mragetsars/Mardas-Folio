export function positionHeaderPopup(popup, anchor, { end = false } = {}) {
  if (!popup || !anchor) return;
  const viewport = document.documentElement;
  const box = anchor.getBoundingClientRect();
  const margin = 8;
  const topMargin = margin + (document.getElementById("window-titlebar")?.offsetHeight || 0);
  const gap = 5;
  const belowTop = Math.max(topMargin, box.bottom + gap);
  const below = Math.max(0, viewport.clientHeight - belowTop - margin);
  const above = Math.max(0, box.top - gap - topMargin);
  popup.style.maxInlineSize = viewport.clientWidth - 2 * margin + "px";
  popup.style.maxBlockSize = Math.max(below, above) + "px";
  const { width, height } = popup.getBoundingClientRect();
  const flip = height > below && above > below;
  // Caption buttons stay on the physical right in both interface directions.
  const alignRight = anchor.closest("#window-titlebar") || end !== (viewport.dir === "rtl");
  const left = alignRight ? box.right - width : box.left;
  popup.style.inset = "auto";
  popup.style.left = Math.max(margin, Math.min(left, viewport.clientWidth - width - margin)) + "px";
  popup.style.top = (flip ? Math.max(topMargin, box.top - gap - height) : belowTop) + "px";
  popup.style.maxBlockSize = (flip ? above : below) + "px";
}
