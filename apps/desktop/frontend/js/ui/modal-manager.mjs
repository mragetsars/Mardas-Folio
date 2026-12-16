const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function isVisible(element) {
  if (!element) return false;
  if (element.hidden) return false;
  if (element.closest?.("[hidden], .hidden")) return false;
  return true;
}

export function focusableElements(modal) {
  return [...(modal?.querySelectorAll?.(FOCUSABLE_SELECTOR) || [])].filter(isVisible);
}

export function createModalManager(documentRef = globalThis.document) {
  const openStack = [];
  const previousFocus = new WeakMap();
  const optionsByModal = new WeakMap();

  function updateBackground() {
    const active = openStack.length > 0;
    // Keep the native window controls available while the editor is inert.
    for (const selector of [".shell", "#editor-actions", "#command-center"]) {
      const background = documentRef?.querySelector?.(selector);
      if (!background) continue;
      background.inert = active;
      if (active) background.setAttribute?.("aria-hidden", "true");
      else background.removeAttribute?.("aria-hidden");
    }
  }

  /**
   * Focus the dialog without scrolling it away from its own beginning.
   *
   * Focusing a control scrolls its scrollable ancestors to reveal it, and a
   * dialog taller than the window is such an ancestor. The help dialog opened
   * 273px down its own card — past its title and its first two sections —
   * because the control it focused was the button at the far end of it.
   *
   * So: focus without scrolling, put the card back at the top, and only then
   * bring the focused control into view if it is genuinely out of it. A
   * dialog whose first control is in its heading, which is all of them, ends
   * up exactly where it should.
   */
  function focusInitial(modal, initialFocus) {
    const candidate =
      typeof initialFocus === "string" ? modal.querySelector?.(initialFocus) : initialFocus;
    const target = candidate || focusableElements(modal)[0] || modal;
    if (!target || typeof target.focus !== "function") return;
    target.focus({ preventScroll: true });
    for (const region of [modal, modal.querySelector?.(".modal-card")]) {
      if (region && typeof region.scrollTop === "number") region.scrollTop = 0;
    }
    if (target !== modal && typeof target.scrollIntoView === "function") {
      const card = modal.querySelector?.(".modal-card");
      const box = target.getBoundingClientRect?.();
      const frame = card?.getBoundingClientRect?.();
      if (box && frame && (box.top < frame.top || box.bottom > frame.bottom)) {
        target.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function open(
    modal,
    { initialFocus = null, returnFocus = null, escape = true, onClose = null } = {},
  ) {
    if (!modal || openStack.includes(modal)) return;
    previousFocus.set(modal, returnFocus || documentRef?.activeElement || null);
    optionsByModal.set(modal, { escape: escape !== false, onClose, initialFocus });
    const previous = openStack.at(-1);
    if (previous) {
      previous.inert = true;
      previous.setAttribute?.("aria-hidden", "true");
    }
    modal.classList?.remove("hidden");
    modal.inert = false;
    modal.setAttribute?.("aria-hidden", "false");
    if (!modal.hasAttribute?.("tabindex")) modal.setAttribute?.("tabindex", "-1");
    openStack.push(modal);
    updateBackground();
    queueMicrotask(() => {
      if (openStack.at(-1) === modal) focusInitial(modal, initialFocus);
    });
  }

  function close(modal, { restoreFocus = true, reason = "programmatic" } = {}) {
    if (!modal) return;
    const index = openStack.lastIndexOf(modal);
    if (index < 0) return;
    const wasTop = index === openStack.length - 1;
    openStack.splice(index, 1);
    modal.classList?.add("hidden");
    modal.inert = false;
    modal.setAttribute?.("aria-hidden", "true");
    const target = previousFocus.get(modal);
    previousFocus.delete(modal);
    // A surviving dialog can still point into the one being closed.
    for (const remaining of openStack) {
      if (modal.contains?.(previousFocus.get(remaining))) previousFocus.set(remaining, target);
    }
    const next = openStack.at(-1);
    if (wasTop && next) {
      next.inert = false;
      next.setAttribute?.("aria-hidden", "false");
    }
    updateBackground();
    const options = optionsByModal.get(modal);
    optionsByModal.delete(modal);
    if (typeof options?.onClose === "function") options.onClose(reason);
    if (!wasTop || !restoreFocus) return;
    queueMicrotask(() => {
      if (openStack.at(-1) !== next) return;
      if (typeof target?.focus === "function" && (!next || next.contains?.(target))) {
        target.focus();
      } else if (next) {
        focusInitial(next, optionsByModal.get(next)?.initialFocus);
      }
    });
  }

  function closeTop() {
    const modal = openStack.at(-1);
    if (modal) close(modal);
    return modal;
  }

  let origin = null,
    end = null,
    pointerId = null;
  function down(e) {
    origin = e.button === 0 && openStack.at(-1) === e.target ? e.target : null;
    pointerId = e.pointerId;
    end = null;
  }
  function up(e) {
    end = e.pointerId === pointerId && e.target === origin ? origin : null;
  }
  function cancelPointer() {
    origin = end = null;
  }
  function click(e) {
    const modal = openStack.at(-1);
    const outside = modal && modal === e.target && modal === origin && modal === end;
    cancelPointer();
    if (!outside || optionsByModal.get(modal)?.escape === false) return;
    e.preventDefault();
    close(modal, { reason: "backdrop" });
    modal.dispatchEvent?.(new CustomEvent("mardas-modal-close", { bubbles: false }));
  }
  function handleKeydown(event) {
    const modal = openStack.at(-1);
    if (!modal || documentRef?.querySelector?.("dialog:modal")) return false;
    if (event.key === "Escape") {
      if (optionsByModal.get(modal)?.escape === false) return false;
      event.preventDefault();
      close(modal, { reason: "escape" });
      modal.dispatchEvent?.(new CustomEvent("mardas-modal-close", { bubbles: false }));
      return true;
    }
    if (event.key !== "Tab") return false;
    const items = focusableElements(modal);
    if (!items.length) {
      event.preventDefault();
      modal.focus?.();
      return true;
    }
    const currentIndex = items.indexOf(documentRef.activeElement);
    const nextIndex = event.shiftKey
      ? currentIndex <= 0
        ? items.length - 1
        : currentIndex - 1
      : currentIndex < 0 || currentIndex === items.length - 1
        ? 0
        : currentIndex + 1;
    event.preventDefault();
    items[nextIndex].focus?.();
    return true;
  }

  for (const [type, handler] of [
    ["pointerdown", down],
    ["pointerup", up],
    ["pointercancel", cancelPointer],
    ["click", click],
  ])
    documentRef?.addEventListener?.(type, handler, true);
  documentRef?.addEventListener?.("keydown", handleKeydown, true);

  return {
    open,
    close,
    closeTop,
    isOpen: (modal) => openStack.includes(modal),
    hasOpenModal: () => openStack.length > 0,
    destroy() {
      documentRef?.removeEventListener?.("keydown", handleKeydown, true);
      for (const [type, handler] of [
        ["pointerdown", down],
        ["pointerup", up],
        ["pointercancel", cancelPointer],
        ["click", click],
      ])
        documentRef?.removeEventListener?.(type, handler, true);
      for (const modal of openStack.splice(0)) {
        modal.classList?.add("hidden");
        modal.inert = false;
        modal.setAttribute?.("aria-hidden", "true");
      }
      updateBackground();
    },
  };
}
