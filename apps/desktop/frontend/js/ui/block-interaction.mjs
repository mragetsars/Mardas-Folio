// Both document surfaces have a centered writing column. A pointer in either
// margin belongs to the block at the same height, even after scrolling.
export function columnTarget(column, x, y) {
  const rect = column.getBoundingClientRect();
  const style = getComputedStyle(column);
  const left = rect.left + parseFloat(style.paddingLeft);
  const right = rect.right - parseFloat(style.paddingRight);
  return column.ownerDocument.elementFromPoint(Math.max(left + 3, Math.min(x, right - 3)), y);
}

export function trackBlockHover({
  root,
  scroller,
  find,
  clear,
  dragging,
  focused,
  band,
  controls,
}) {
  let point, timer, frame;
  function cancelHide() {
    clearTimeout(timer);
    timer = undefined;
  }
  function hide() {
    cancelHide();
    clear();
  }
  function leave(y) {
    if (focused()) return;
    const rect = band();
    if (rect && (y < rect.top || y >= rect.bottom)) hide();
    else timer ??= setTimeout(hide, 140);
  }
  function hover(event) {
    if (dragging() || event.pointerType === "touch") return;
    point = { clientX: event.clientX, clientY: event.clientY };
    cancelHide();
    if (!event.target.closest?.(controls)) find(event);
  }
  function exit(event) {
    if (dragging()) return;
    point = null;
    leave(event.clientY);
  }
  function reposition() {
    if (dragging() || focused()) return;
    if (!point) return hide();
    const target = root.ownerDocument.elementFromPoint(point.clientX, point.clientY);
    if (!root.contains(target)) return hide();
    cancelHide();
    find({ ...point, target: target.closest(controls) ? null : target });
  }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      reposition();
    });
  }
  root.addEventListener("pointermove", hover);
  root.addEventListener("pointerleave", exit);
  scroller.addEventListener("scroll", schedule, { passive: true });
  return {
    hide,
    leave,
    reposition,
    cancelHide,
    destroy() {
      root.removeEventListener("pointermove", hover);
      root.removeEventListener("pointerleave", exit);
      scroller.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      hide();
    },
  };
}

let previewSequence = 0;

/** Preserve rendered markup without giving the preview live controls or duplicate SVG IDs. */
export function copyBlockAppearance(element) {
  const namespace = "drag-" + ++previewSequence + "-";
  const copy = element.cloneNode(true);
  const ids = new Map();
  for (const item of [copy, ...copy.querySelectorAll("[id]")]) {
    if (!item.id) continue;
    const next = namespace + item.id;
    ids.set(item.id, next);
    item.id = next;
  }
  for (const item of copy.querySelectorAll("*")) {
    for (const attribute of item.attributes) {
      if (!attribute.value.includes("#")) continue;
      const value = attribute.value
        .replace(/^#(.+)$/, (original, id) => (ids.has(id) ? "#" + ids.get(id) : original))
        .replace(/url\(#([^)]+)\)/g, (original, id) =>
          ids.has(id) ? "url(#" + ids.get(id) + ")" : original,
        );
      if (value !== attribute.value) attribute.value = value;
    }
  }
  for (const popup of copy.querySelectorAll("[popover]")) popup.remove();
  const originals = element.querySelectorAll("input, textarea, select");
  copy.querySelectorAll("input, textarea, select").forEach((control, index) => {
    control.value = originals[index]?.value ?? "";
    if (control.type === "checkbox") control.checked = originals[index]?.checked ?? false;
  });
  return copy;
}

export function createBlockGhost() {
  const ghost = document.createElement("div");
  ghost.className = "cm-block-drag-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.hidden = true;
  return ghost;
}

// A drag is a translation in document pixels. Leave oversized content outside
// the viewport and keep the original point on the block under the pointer.
export function liftBlockGhost(ghost, material, rect, start) {
  for (const element of [ghost, material]) {
    element.style.boxSizing = "border-box";
    element.style.inlineSize = rect.width + "px";
    element.style.blockSize = rect.height + "px";
  }
  ghost.replaceChildren(material);
  ghost.hidden = false;
  return { x: start.x - rect.left, y: start.y - rect.top };
}

export function positionBlockGhost(ghost, event, offset) {
  ghost.style.left = event.clientX - offset.x + "px";
  ghost.style.top = event.clientY - offset.y + "px";
}

export function scrollBlockDrag(scroller, point) {
  const bounds = scroller.getBoundingClientRect();
  if (point.clientX < bounds.left || point.clientX > bounds.right) return false;
  const offset =
    point.clientY < bounds.top + 30
      ? (point.clientY - bounds.top - 30) / 3
      : Math.max(0, (point.clientY - bounds.bottom + 30) / 3);
  if (!offset) return false;
  const before = scroller.scrollTop;
  scroller.scrollTop += Math.max(-18, Math.min(18, offset));
  if (scroller.scrollTop !== before)
    return Math.max(bounds.top + 1, Math.min(point.clientY, bounds.bottom - 1));
  return false;
}
