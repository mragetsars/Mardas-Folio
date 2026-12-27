import { bindMenuKeyboard } from "../../ui/menu-keyboard.mjs";
import { positionHeaderPopup } from "../../ui/header-popup.mjs";

export function createHeaderPopovers({
  root,
  beforeOpen,
  buildOverflow,
  prepareExport,
  focusDocument,
}) {
  const select = (id) => root.getElementById(id);
  const items = {
    layout: {
      menu: select("workspace-layout-menu"),
      button: select("workspace-layout-button"),
      dismissOnTab: "boundary",
    },
    export: {
      menu: select("workspace-export-menu"),
      button: select("workspace-export-formats"),
      prepare: prepareExport,
      dismissOnTab: true,
    },
    heading: { menu: select("heading-menu"), button: select("heading-menu-button") },
    insert: { menu: select("insert-menu"), button: select("insert-menu-button") },
    overflow: {
      menu: select("format-overflow-menu"),
      button: select("format-overflow-button"),
      prepare: buildOverflow,
    },
    appearance: { menu: select("writing-appearance"), button: select("writing-appearance-button") },
  };
  let active;
  let unbind;

  function anchor(trigger) {
    if (trigger.getClientRects().length) return trigger;
    const fallback = items.overflow.button;
    return fallback.getClientRects().length ? fallback : null;
  }

  function reposition() {
    if (!active) return;
    positionHeaderPopup(items[active.name].menu, anchor(active.trigger), {
      end: active.name === "appearance",
    });
  }

  function close(...names) {
    if (!active || (names.length && !names.includes(active.name))) return;
    const { name, trigger } = active;
    active = undefined;
    items[name].menu.classList.add("hidden");
    trigger.setAttribute("aria-expanded", "false");
  }

  function toggle(name, force, trigger = items[name].button) {
    const open = force ?? (active?.name !== name || active.trigger !== trigger);
    if (!open) {
      close(name);
      return;
    }
    const { menu, prepare } = items[name];
    prepare?.(menu);
    beforeOpen();
    close();
    active = { name, trigger };
    menu.classList.remove("hidden");
    trigger.setAttribute("aria-expanded", "true");
    reposition();
    const initialFocus =
      name === "appearance" ? select("writing-font") : menu.querySelector("button:not(:disabled)");
    initialFocus?.focus({ preventScroll: true });
  }

  function dismiss(name, reason, relatedTarget) {
    if (active?.name !== name) return;
    const { trigger } = active;
    if (reason === "focusout" && relatedTarget === trigger) return;
    close(name);
    if (reason === "escape" && trigger !== items[name].button) focusDocument();
    else if (reason === "escape" || reason === "tab")
      anchor(trigger)?.focus({ preventScroll: true });
  }

  function actionSelected(button) {
    if (active && items[active.name].menu.contains(button)) close();
  }

  function bind() {
    unbind?.();
    const controller = new AbortController();
    const { signal } = controller;
    const unbindMenus = [];
    for (const [name, { menu, button, dismissOnTab }] of Object.entries(items)) {
      button.addEventListener("click", () => toggle(name), { signal });
      if (name === "appearance") continue;
      unbindMenus.push(
        bindMenuKeyboard(menu, {
          trigger: button,
          open: () => toggle(name, true),
          dismiss: (reason, relatedTarget) => dismiss(name, reason, relatedTarget),
          dismissOnTab,
        }),
      );
    }
    items.appearance.menu.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dismiss("appearance", "escape");
      },
      { signal },
    );
    select("writing-appearance-close").addEventListener(
      "click",
      () => dismiss("appearance", "escape"),
      { signal },
    );
    root.addEventListener(
      "pointerdown",
      ({ target }) => {
        if (!active) return;
        const { menu, button } = items[active.name];
        if (menu.contains(target) || button.contains(target) || active.trigger.contains(target))
          return;
        close();
      },
      { signal },
    );
    unbind = () => {
      controller.abort();
      for (const unbindMenu of unbindMenus) unbindMenu();
      close();
    };
    return unbind;
  }

  return { actionSelected, bind, close, reposition, toggle };
}
