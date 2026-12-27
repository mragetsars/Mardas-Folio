export function bindUtilities({
  listen,
  $,
  openCommandPalette,
  openHelp,
  openSettings,
  closeHelp,
  saveSupportBundle,
}) {
  const utilities = $("#app-utilities");
  const more = utilities.querySelector("summary");
  const closeUtilities = ({ focus = false } = {}) => {
    utilities.open = false;
    if (focus) more.focus();
  };
  listen(document, "pointerdown", (event) => {
    if (utilities.open && !utilities.contains(event.target)) closeUtilities();
  });
  listen(utilities, "focusout", (event) => {
    if (event.relatedTarget && !utilities.contains(event.relatedTarget)) closeUtilities();
  });
  listen(utilities, "keydown", (event) => {
    if (event.key === "Escape" && utilities.open) {
      event.preventDefault();
      closeUtilities({ focus: true });
    }
  });
  listen($("#command-button"), "click", () => {
    closeUtilities({ focus: true });
    openCommandPalette("commands");
  });
  listen($("#help-button"), "click", () => {
    closeUtilities({ focus: true });
    openHelp();
  });
  listen($("#settings-button"), "click", () => openSettings());
  listen($("#close-help"), "click", closeHelp);
  listen($("#help-done"), "click", closeHelp);
  listen($("#save-support-bundle"), "click", saveSupportBundle);
}
