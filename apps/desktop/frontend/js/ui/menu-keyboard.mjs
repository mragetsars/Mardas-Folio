/** Keyboard interactions for a menu of enabled buttons. The caller owns its visibility and focus return. */
export function bindMenuKeyboard(menu, { trigger, open, dismiss, dismissOnTab = false }) {
  const controller = new AbortController();
  const { signal } = controller;
  const items = () =>
    [...menu.querySelectorAll("button:enabled")].filter((item) => item.getClientRects().length);
  const ownsFocus = () => menu.contains(menu.ownerDocument.activeElement);
  const modified = (event) =>
    event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey;
  let search = "";
  let lastKey = 0;
  let dismissed = false;

  function close(reason, relatedTarget) {
    if (dismissed) return;
    dismissed = true;
    search = "";
    dismiss(reason, relatedTarget);
  }

  menu.addEventListener(
    "focusin",
    () => {
      dismissed = false;
    },
    { signal },
  );

  trigger?.addEventListener(
    "keydown",
    (event) => {
      if (modified(event) || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      search = "";
      open();
      items()
        .at(event.key === "ArrowUp" ? -1 : 0)
        ?.focus();
    },
    { signal },
  );

  menu.addEventListener(
    "keydown",
    (event) => {
      if (modified(event)) return;
      const visible = items();
      const index = visible.indexOf(menu.ownerDocument.activeElement);
      const atBoundary = index >= 0 && index === (event.shiftKey ? 0 : visible.length - 1);
      const leavesMenu =
        event.key === "Tab" &&
        (dismissOnTab === true || (dismissOnTab === "boundary" && atBoundary));
      if (event.key === "Escape" || leavesMenu) {
        event.preventDefault();
        event.stopPropagation();
        close(event.key.toLowerCase());
        return;
      }

      if (index < 0) return;
      const next = {
        Home: 0,
        End: visible.length - 1,
        ArrowDown: (index + 1) % visible.length,
        ArrowUp: (index + visible.length - 1) % visible.length,
      };
      if (Object.hasOwn(next, event.key)) {
        event.preventDefault();
        visible[next[event.key]].focus();
        return;
      }
      if (event.key.length !== 1 || !event.key.trim()) return;

      event.preventDefault();
      const now = performance.now();
      search = (now - lastKey < 600 ? search : "") + event.key.toLocaleLowerCase();
      lastKey = now;
      const ordered = [...visible.slice(index + 1), ...visible.slice(0, index + 1)];
      ordered
        .find((item) =>
          (item.getAttribute("aria-label") || item.textContent)
            .trim()
            .toLocaleLowerCase()
            .startsWith(search),
        )
        ?.focus();
    },
    { signal },
  );

  menu.addEventListener(
    "focusout",
    ({ relatedTarget }) => {
      if (!relatedTarget || menu.contains(relatedTarget)) return;
      queueMicrotask(() => {
        if (!signal.aborted && !ownsFocus()) close("focusout", relatedTarget);
      });
    },
    { signal },
  );

  return () => controller.abort();
}
