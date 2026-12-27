export function bindFormatNavigation({ listen, syncToolbarTabStop }) {
  const formatBar = document.querySelector(".format-bar");
  listen(formatBar, "focusin", ({ target }) => syncToolbarTabStop(formatBar, target));
  listen(formatBar, "keydown", (event) => {
    if (
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.isComposing
    )
      return;
    const buttons = [...formatBar.querySelectorAll("button:enabled")].filter(
      (button) => button.getClientRects().length,
    );
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement);
    const step =
      (event.key === "ArrowRight" ? 1 : -1) * (document.documentElement.dir === "rtl" ? -1 : 1);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (index + step + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
  });
}
