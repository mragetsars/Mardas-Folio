// Pointer capture also works in the desktop WebView, where native file drop
// can take over HTML drag events. Keep the original DOM intact until release.
export function bindBlockGrip({ grip, block, desk, selector, move, open }) {
  let gesture;
  let frame;
  grip.classList.add("resume-block-grip");
  grip.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  grip.setAttribute("aria-haspopup", "dialog");
  grip.addEventListener("keydown", (event) => {
    if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    move(event.key === "ArrowUp" ? -1 : 1);
  });
  function highlight() {
    const { items, y, index } = gesture;
    let slot = 0;
    for (const item of items) {
      const box = item.getBoundingClientRect();
      if (y < box.top + box.height / 2) break;
      slot++;
    }
    gesture.target = slot > index ? slot - 1 : slot;
    const target = items[gesture.target];
    gesture.mark?.removeAttribute("data-drop");
    if (target === block) return;
    target.dataset.drop = gesture.target < index ? "before" : "after";
    gesture.mark = target;
  }
  function scroll() {
    if (!gesture?.active || !grip.isConnected) return stop();
    const rect = desk.getBoundingClientRect();
    const direction = gesture.y < rect.top + 38 ? -1 : gesture.y > rect.bottom - 38 ? 1 : 0;
    if (direction) {
      desk.scrollTop += direction * 12;
      highlight();
    }
    frame = requestAnimationFrame(scroll);
  }
  function escape(event) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    stop();
  }
  function stop() {
    if (!gesture) return;
    const { id, mark } = gesture;
    gesture = null;
    cancelAnimationFrame(frame);
    document.removeEventListener("keydown", escape, true);
    block.removeAttribute("data-dragging");
    mark?.removeAttribute("data-drop");
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
  }
  grip.addEventListener("pointerdown", (event) => {
    if (event.button || !event.isPrimary) return;
    event.preventDefault();
    grip.focus({ preventScroll: true });
    const items = Array.from(block.parentElement.querySelectorAll(":scope > " + selector));
    const index = items.indexOf(block);
    gesture = {
      items,
      index,
      target: index,
      id: event.pointerId,
      start: event.clientY,
      y: event.clientY,
    };
    grip.setPointerCapture(event.pointerId);
    document.addEventListener("keydown", escape, true);
  });
  grip.addEventListener("pointermove", (event) => {
    if (gesture?.id !== event.pointerId) return;
    gesture.y = event.clientY;
    if (!gesture.active) {
      if (Math.abs(gesture.y - gesture.start) < 5) return;
      gesture.active = true;
      block.dataset.dragging = "";
      frame = requestAnimationFrame(scroll);
    }
    highlight();
  });
  grip.addEventListener("pointerup", (event) => {
    if (gesture?.id !== event.pointerId) return;
    const { active, index, target } = gesture;
    stop();
    if (!active) open();
    else if (index !== target) move(target - index);
  });
  grip.addEventListener("pointercancel", stop);
  grip.addEventListener("lostpointercapture", stop);
  grip.addEventListener("click", (event) => {
    if (!event.detail) open();
  });
}
