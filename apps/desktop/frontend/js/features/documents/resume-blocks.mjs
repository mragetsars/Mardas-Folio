import {
  columnTarget,
  trackBlockHover,
  createBlockGhost,
  liftBlockGhost,
  positionBlockGhost,
  scrollBlockDrag,
} from "../../ui/block-interaction.mjs";

export function trackResumeBlocks(desk, paper) {
  const controls = ".resume-doc-handles, .resume-doc-block-tools";
  const blocks = ".resume-doc-section-header, .resume-doc-entry";
  let current;
  function highlight(next) {
    if (current === next) return;
    current?.removeAttribute("data-block-hover");
    current = next;
    current?.setAttribute("data-block-hover", "");
  }
  const hover = trackBlockHover({
    root: desk,
    scroller: desk,
    controls,
    dragging: () => Boolean(current?.querySelector(".resume-block-grip:active")),
    focused: () => Boolean(current?.querySelector("button:focus-visible")),
    band: () => current?.getBoundingClientRect(),
    clear: () => highlight(null),
    find({ target, clientX, clientY }) {
      const column = target?.closest(blocks) || columnTarget(paper, clientX, clientY);
      const hit = column?.matches("ul.resume-doc-entries")
        ? columnTarget(column, clientX, clientY)?.closest(blocks)
        : column?.closest(blocks);
      highlight(hit && paper.contains(hit) ? hit : null);
    },
  });
  paper.addEventListener("input", hover.hide);
  return hover;
}

// Pointer capture also works in the desktop WebView, where native file drop
// can take over HTML drag events. Keep the original DOM intact until release.
export function bindBlockGrip({ grip, block, desk, selector, move, open }) {
  let gesture;
  let frame;
  grip.classList.add("resume-block-grip", "document-block-grip");
  grip.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown Alt+ArrowUp Alt+ArrowDown");
  grip.setAttribute("aria-haspopup", "dialog");
  grip.addEventListener("keydown", (event) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !["ArrowUp", "ArrowDown"].includes(event.key)
    )
      return;
    event.preventDefault();
    move(event.key === "ArrowUp" ? -1 : 1);
  });
  function highlight() {
    const { items, y, index, indicator } = gesture;
    let slot = 0;
    for (const item of items) {
      const box = item.getBoundingClientRect();
      if (y < box.top + box.height / 2) break;
      slot++;
    }
    gesture.target = slot > index ? slot - 1 : slot;
    const target = items[gesture.target];
    indicator.hidden = target === block;
    if (indicator.hidden) return;
    const rect = target.getBoundingClientRect();
    indicator.style.left = rect.left + "px";
    indicator.style.top = (gesture.target < index ? rect.top : rect.bottom) + "px";
    indicator.style.width = rect.width + "px";
  }
  function scroll() {
    if (!gesture?.active || !grip.isConnected) return stop();
    const y = scrollBlockDrag(desk, gesture.point);
    if (y !== false) {
      gesture.y = y;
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
    const { id, ghost, indicator } = gesture;
    gesture = null;
    cancelAnimationFrame(frame);
    document.removeEventListener("keydown", escape, true);
    block.classList.remove("cm-block-drag-origin");
    ghost?.remove();
    indicator?.remove();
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
      startX: event.clientX,
      y: event.clientY,
    };
    grip.setPointerCapture(event.pointerId);
    document.addEventListener("keydown", escape, true);
  });
  grip.addEventListener("pointermove", (event) => {
    if (gesture?.id !== event.pointerId) return;
    gesture.y = event.clientY;
    if (!gesture.active) {
      if (Math.hypot(event.clientX - gesture.startX, gesture.y - gesture.start) < 5) return;
      gesture.active = true;
      gesture.direction = getComputedStyle(block).direction;
      const rect = block.getBoundingClientRect();
      const material = document.createElement("div");
      material.className = "resume-doc-paper";
      material.dir = gesture.direction;
      material.lang = block.closest("[lang]")?.lang || "";
      const copy = block.cloneNode(true);
      for (const tool of copy.querySelectorAll(
        ".resume-doc-handles,.resume-doc-block-tools,.resume-doc-add-line,.icon-only",
      ))
        tool.remove();
      for (const element of copy.querySelectorAll("[id]")) element.removeAttribute("id");
      material.append(copy);
      gesture.ghost = createBlockGhost();
      gesture.indicator = document.createElement("div");
      gesture.indicator.className = "cm-block-drop";
      gesture.indicator.style.position = "fixed";
      gesture.indicator.dir = gesture.direction;
      gesture.indicator.setAttribute("aria-hidden", "true");
      document.body.append(gesture.ghost, gesture.indicator);
      gesture.offset = liftBlockGhost(
        gesture.ghost,
        material,
        rect.width,
        gesture.start - rect.top,
      );
      block.classList.add("cm-block-drag-origin");
      frame = requestAnimationFrame(scroll);
    }
    gesture.point = event;
    positionBlockGhost(gesture.ghost, event, gesture.direction, gesture.offset);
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
