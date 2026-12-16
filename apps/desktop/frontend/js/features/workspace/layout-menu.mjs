import { bindMenuKeyboard } from "../../ui/menu-keyboard.mjs";

export function bindWorkspaceLayoutMenu({ menu, trigger, toggle }) {
  trigger.addEventListener("click", () => toggle());
  bindMenuKeyboard(menu, {
    trigger,
    open: () => toggle(true),
    dismissOnTab: "boundary",
    dismiss(reason) {
      if (reason === "focusout" && menu.ownerDocument.activeElement === trigger) return;
      toggle(false);
      if (reason !== "focusout") trigger.focus({ preventScroll: true });
    },
  });
}
