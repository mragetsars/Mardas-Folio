import { bindRadioGroup, renderRadioSelection } from "../../ui/radio-group.mjs";

export function createDocumentViewModes(group, { onSelect }) {
  const buttons = [...group.querySelectorAll("button[data-view-mode]")];
  let listeners;

  function render(mode, { enabled, canWrite }) {
    const selectedIndex = buttons.findIndex((button) => button.dataset.viewMode === mode);
    buttons.forEach((button, index) => {
      button.disabled = !enabled || (!canWrite && button.dataset.viewMode === "write");
      button.classList.toggle("selected", index === selectedIndex);
    });
    renderRadioSelection(buttons, selectedIndex);
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    bindRadioGroup(group, {
      buttons,
      selectedIndex: buttons.findIndex((button) => button.getAttribute("aria-checked") === "true"),
      horizontal: true,
      signal: listeners.signal,
      onSelect(index, { keyboard }) {
        const button = buttons[index];
        const accepted = onSelect(button.dataset.viewMode, { focus: !keyboard });
        if (accepted && keyboard) button.focus();
      },
    });
  }

  return { render, bind };
}
