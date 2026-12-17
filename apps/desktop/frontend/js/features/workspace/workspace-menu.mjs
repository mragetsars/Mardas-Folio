import { bindMenuKeyboard } from "../../ui/menu-keyboard.mjs";

const bindings = new WeakMap();

export function bindWorkspaceMenu({ menu, trigger, toggle, dismissOnTab = "boundary" }) {
  bindings.get(menu)?.();
  const controller = new AbortController();
  const { signal } = controller;

  trigger.addEventListener("click", () => toggle(), { signal });
  menu.ownerDocument.addEventListener(
    "pointerdown",
    ({ target }) => {
      if (!menu.contains(target) && !trigger.contains(target)) toggle(false);
    },
    { signal },
  );
  const unbindKeyboard = bindMenuKeyboard(menu, {
    trigger,
    open: () => toggle(true),
    dismissOnTab,
    dismiss(reason) {
      if (reason === "focusout" && menu.ownerDocument.activeElement === trigger) return;
      toggle(false);
      if (reason !== "focusout") trigger.focus({ preventScroll: true });
    },
  });

  function unbind() {
    controller.abort();
    unbindKeyboard();
    if (bindings.get(menu) === unbind) bindings.delete(menu);
  }

  bindings.set(menu, unbind);
  return unbind;
}
