import { bindMenuKeyboard } from "../../ui/menu-keyboard.mjs";

export function bindWorkspaceMenu({ menu, trigger, toggle, dismissOnTab = "boundary" }) {
  trigger.addEventListener("click", () => toggle());
  bindMenuKeyboard(menu, {
    trigger,
    open: () => toggle(true),
    dismissOnTab,
    dismiss(reason) {
      if (reason === "focusout" && menu.ownerDocument.activeElement === trigger) return;
      toggle(false);
      if (reason !== "focusout") trigger.focus({ preventScroll: true });
    },
  });
}
