/**
 * Contextual panels that open beside the control that asked for them.
 *
 * A `<dialog>` shown with `show()` stays non-modal: the document around it is still visible
 * and usable, which is what a menu, an outline or a small settings panel needs. It is placed
 * against its trigger, below it when there is room and above it otherwise, kept inside the
 * window, and follows the trigger while the page scrolls or resizes. Escape closes it and
 * returns focus to the trigger; a press anywhere else closes it and leaves focus where the
 * person put it (the dialog's `data-dismissed-by` says so while its `close` event runs).
 */
const anchors = new WeakMap();
const GAP = 4;
const MARGIN = 8;

function place(dialog, trigger) {
  if (!dialog.open || !trigger.isConnected) return;
  const rect = trigger.getBoundingClientRect();
  // Stay inside the application's main area, clear of the rail and the window's edges.
  const area = (trigger.closest("#app-main") || document.documentElement).getBoundingClientRect();
  const start = Math.max(0, area.left);
  const width = Math.min(window.innerWidth, area.right);
  const height = window.innerHeight;
  const style = dialog.style;
  style.position = "fixed";
  style.margin = "0";
  style.inset = "auto";
  style.maxBlockSize = "";
  // A contained ancestor can be the containing block of a fixed box: measure where 0,0 lands.
  style.left = "0px";
  style.top = "0px";
  const origin = dialog.getBoundingClientRect();
  const below = height - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;
  const natural = dialog.scrollHeight;
  // A calendar needs its whole month and its confirmation controls together.
  // Prefer a free side when neither vertical gap is tall enough.
  if (dialog.dataset.placement === "beside" && natural > Math.max(above, below)) {
    style.maxBlockSize = height - 2 * MARGIN + "px";
    const box = dialog.getBoundingClientRect();
    const onLeft = rect.left - GAP - box.width;
    const onRight = rect.right + GAP;
    const left =
      onRight + box.width <= width - MARGIN
        ? onRight
        : onLeft >= start + MARGIN
          ? onLeft
          : Math.max(start + MARGIN, Math.min(rect.left, width - box.width - MARGIN));
    const top = Math.max(MARGIN, Math.min(rect.top - box.height / 2, height - box.height - MARGIN));
    style.left = Math.round(left - origin.left) + "px";
    style.top = Math.round(top - origin.top) + "px";
    return;
  }
  const downward =
    dialog.dataset.placement === "beside"
      ? below >= natural
      : below >= Math.min(natural, 260) || below >= above;
  const room = Math.max(140, Math.floor(downward ? below : above));
  style.maxBlockSize = `${room}px`;
  const box = dialog.getBoundingClientRect();
  const boxWidth = Math.min(box.width, width - start - 2 * MARGIN);
  const rtl = getComputedStyle(trigger).direction === "rtl";
  let left = rtl ? rect.right - boxWidth : rect.left;
  left = Math.max(start + MARGIN, Math.min(left, width - boxWidth - MARGIN));
  const top = downward ? rect.bottom + GAP : Math.max(MARGIN, rect.top - GAP - box.height);
  style.left = `${Math.round(left - origin.left)}px`;
  style.top = `${Math.round(top - origin.top)}px`;
}

function watch(dialog) {
  let state = anchors.get(dialog);
  if (state) return state;
  state = { trigger: null, frame: 0 };
  anchors.set(dialog, state);
  const follow = () => {
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(() => state.trigger && place(dialog, state.trigger));
  };
  const outside = (event) => {
    if (!dialog.open || dialog.contains(event.target)) return;
    if (state.trigger?.contains(event.target)) return;
    // A modal that this panel opened (a confirmation) is not "elsewhere".
    if (event.target.closest?.("dialog[open]:modal, .modal:not(.hidden)")) return;
    dialog.dataset.dismissedBy = "pointer";
    dialog.close();
  };
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  dialog.addEventListener("close", () => {
    // A previous opening can deliver its close event after a new opening.
    if (dialog.open) return;
    cancelAnimationFrame(state.frame);
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("scroll", follow, true);
    window.removeEventListener("resize", follow);
    state.observer?.disconnect();
    const trigger = state.trigger;
    const byPointer = dialog.dataset.dismissedBy === "pointer";
    state.trigger = null;
    delete dialog.dataset.dismissedBy;
    // Escape or a close button: back to where the panel came from, unless focus moved on.
    if (
      !byPointer &&
      trigger?.isConnected &&
      (!document.activeElement ||
        document.activeElement === document.body ||
        dialog.contains(document.activeElement))
    )
      trigger.focus({ preventScroll: true });
  });
  state.open = () => {
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    if (typeof ResizeObserver === "function") {
      state.observer ??= new ResizeObserver(follow);
      state.observer.observe(dialog);
    }
  };
  return state;
}

/** Open `dialog` as a popover attached to `trigger`, or move it there if it is open. */
export function anchorPopover(dialog, trigger) {
  if (trigger?.hasAttribute("data-parked"))
    trigger = document.getElementById("format-overflow-button");
  const state = watch(dialog);
  dialog.classList.add("anchored-popover");
  const opening = !dialog.open;
  // A panel that replaces its own content (a menu item opening a form) stays where it was.
  if (opening || !state.trigger?.isConnected || (trigger?.isConnected && !dialog.contains(trigger)))
    state.trigger = trigger;
  trigger = state.trigger;
  if (opening) {
    delete dialog.dataset.dismissedBy;
    dialog.show();
    state.open();
  }
  place(dialog, trigger);
  return () => place(dialog, trigger);
}
