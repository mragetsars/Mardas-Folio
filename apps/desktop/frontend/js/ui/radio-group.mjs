export function renderRadioSelection(buttons, selectedIndex) {
  const tabStop =
    selectedIndex < 0 ? buttons.findIndex((button) => !button.disabled) : selectedIndex;
  buttons.forEach((button, index) => {
    button.setAttribute("aria-checked", String(index === selectedIndex));
    button.tabIndex = index === tabStop && !button.disabled ? 0 : -1;
  });
}

/** Apply one keyboard and roving tab stop contract to custom radio buttons. */
export function bindRadioGroup(
  group,
  { buttons, selectedIndex, onSelect, horizontal = false, signal },
) {
  group.setAttribute("role", "radiogroup");
  const setSelectedIndex = (index) => renderRadioSelection(buttons, index);
  setSelectedIndex(selectedIndex);
  buttons.forEach((button, index) => {
    button.setAttribute("role", "radio");
    button.addEventListener("click", () => onSelect(index, { keyboard: false }), { signal });
    button.addEventListener(
      "keydown",
      (event) => {
        if (
          event.defaultPrevented ||
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey
        )
          return;
        const rtl = group.ownerDocument.documentElement.dir === "rtl";
        const offsets = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
        if (!horizontal) Object.assign(offsets, { ArrowDown: 1, ArrowUp: -1 });
        const { key } = event;
        if (key !== "Home" && key !== "End" && !Object.hasOwn(offsets, key)) return;
        event.preventDefault();
        const available = buttons.filter((item) => !item.disabled);
        if (available.length < 2) return;
        const current = available.indexOf(button);
        const next =
          key === "Home"
            ? available[0]
            : key === "End"
              ? available.at(-1)
              : available[(current + offsets[key] + available.length) % available.length];
        onSelect(buttons.indexOf(next), { keyboard: true });
      },
      { signal },
    );
  });
  return { setSelectedIndex };
}
