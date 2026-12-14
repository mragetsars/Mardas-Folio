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

// Keep the lifted block readable, on screen and on the writing side of the
// pointer. Both surfaces supply their own content and share all drag geometry.
export function createBlockGhost() {
  const ghost = document.createElement("div");
  ghost.className = "cm-block-drag-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.hidden = true;
  return ghost;
}

export function liftBlockGhost(ghost, material, width, offset) {
  material.style.inlineSize = Math.max(1, width) + "px";
  ghost.replaceChildren(material);
  ghost.hidden = false;
  const scale = Math.min(
    1,
    (innerWidth - 36) / Math.max(1, width),
    (innerHeight * 0.62) / Math.max(1, material.offsetHeight),
  );
  material.style.zoom = scale;
  return Math.max(0, offset * scale);
}

export function positionBlockGhost(ghost, event, direction, offset) {
  const width = ghost.offsetWidth;
  const height = ghost.offsetHeight;
  const left = direction === "rtl" ? event.clientX - width - 14 : event.clientX + 14;
  ghost.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + "px";
  ghost.style.top = Math.max(8, Math.min(event.clientY - offset, innerHeight - height - 8)) + "px";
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
