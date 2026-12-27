import { cellPlacement, resizeToSlot, canPlaceCell } from "./sheet-source.mjs";
import {
  copyBlockAppearance,
  createBlockGhost,
  liftBlockGhost,
  positionBlockGhost,
} from "../../ui/block-interaction.mjs";

/** One gesture owns pointer capture, autoscroll, the ghost and its global listeners. */
export function createSheetDrag({
  canvas,
  layout,
  tiles,
  page,
  viewport,
  host,
  node,
  canStart,
  ready,
  accept,
  reject,
}) {
  let endDrag = null;
  function slotAt(x, y) {
    const elements = document.elementsFromPoint(x, y);
    if (!canvas.contains(elements[0])) return null;
    const hit = elements.find((element) => element.classList.contains("sheet-slot"));
    return hit ? { row: Number(hit.dataset.row), column: Number(hit.dataset.column) } : null;
  }
  function area({ row, column, row_span, column_span }) {
    const r = Math.min(Math.max(row, 0), layout.rows.length - 1);
    const c = Math.min(Math.max(column, 0), layout.columns.length - 1);
    const rs = Math.min(Math.max(row_span, 1), layout.rows.length - r);
    const cs = Math.min(Math.max(column_span, 1), layout.columns.length - c);
    return `${r + 1} / ${c + 1} / span ${rs} / span ${cs}`;
  }
  // Moving and resizing share placement validation and commit a single edit.
  let dragged = false;
  function track(event, item, edge = "") {
    const mode = edge ? "resize" : "move";
    dragged = false;
    if (event.button !== 0 || !canStart()) return;
    event.preventDefault();
    endDrag?.();
    const tile = tiles.get(item.id);
    let lifted, offset;
    const origin = cellPlacement(item);
    const start = { x: event.clientX, y: event.clientY };
    const grab = slotAt(start.x, start.y) || origin;
    const ghost = node("div", "sheet-drop-preview");
    ghost.setAttribute("aria-hidden", "true");
    let active = false;
    let candidate = null;
    let pointer;
    let scrollFrame = 0;
    function updateCandidate() {
      const slot = slotAt(pointer.clientX, pointer.clientY);
      if (!slot) {
        candidate = null;
        ghost.hidden = true;
        return;
      }
      ghost.hidden = false;
      const next =
        mode === "move"
          ? {
              ...origin,
              row: origin.row + slot.row - grab.row,
              column: origin.column + slot.column - grab.column,
            }
          : resizeToSlot(origin, edge, slot);
      candidate = canPlaceCell({ ...item, ...next }, page.cells, layout) ? next : null;
      ghost.dataset.valid = String(Boolean(candidate));
      ghost.style.gridArea = area(next);
    }
    function followPointer() {
      const bounds = viewport.getBoundingClientRect();
      const x = pointer.clientX;
      const y = pointer.clientY;
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
      const edge = 32;
      const speed = 13;
      const dx = x < bounds.left + edge ? -speed : x > bounds.right - edge ? speed : 0;
      const dy = y < bounds.top + edge ? -speed : y > bounds.bottom - edge ? speed : 0;
      if (!dx && !dy) return;
      const left = viewport.scrollLeft;
      const top = viewport.scrollTop;
      viewport.scrollBy(dx, dy);
      if (viewport.scrollLeft !== left || viewport.scrollTop !== top) {
        updateCandidate();
        scrollFrame = requestAnimationFrame(followPointer);
      }
    }
    const onMove = (move) => {
      if (move.pointerId !== event.pointerId) return;
      if (!active) {
        if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < 7) return;
        dragged = true;
        active = true;
        if (edge) canvas.style.setProperty("--resize-cursor", edge + "-resize");
        else {
          const copy = copyBlockAppearance(tile);
          copy.removeAttribute("data-sheet-action");
          copy.removeAttribute("aria-current");
          for (const tool of copy.querySelectorAll(
            ".sheet-cell-edge, .document-block-grip, .cm-block-drag-ghost, .cm-cursorLayer, .cm-selectionLayer",
          ))
            tool.remove();
          lifted = createBlockGhost();
          host.append(lifted);
          offset = liftBlockGhost(lifted, copy, tile.getBoundingClientRect(), start);
        }
        canvas.dataset.dragging = mode;
        canvas.append(ghost);
      }
      if (lifted) positionBlockGhost(lifted, move, offset);
      pointer = move;
      updateCandidate();
      cancelAnimationFrame(scrollFrame);
      scrollFrame = requestAnimationFrame(followPointer);
    };
    const cancel = () => {
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape);
      canvas.removeAttribute("data-dragging");
      canvas.style.removeProperty("--resize-cursor");
      lifted?.remove();
      ghost.remove();
      endDrag = null;
    };
    const escape = (key) => {
      if (key.key === "Escape") cancel();
    };
    const finish = (up) => {
      if (up.pointerId !== event.pointerId) return;
      if (active && up.type === "pointerup") onMove(up);
      cancel();
      if (active && up.type === "pointerup" && ready()) {
        if (candidate && JSON.stringify(candidate) !== JSON.stringify(origin)) {
          accept(item, candidate);
        } else if (!candidate) {
          reject();
        }
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape);
    endDrag = cancel;
  }
  return {
    track,
    cancel: () => endDrag?.(),
    get dragged() {
      return dragged;
    },
  };
}
