export function createStudioPane({ $, $$ }) {
  function setExportPane(pane) {
    $("#export-view").dataset.pane = pane;
    for (const button of $$("[data-export-pane]")) {
      button.setAttribute("aria-pressed", String(button.dataset.exportPane === pane));
    }
    syncExportToastPlacement();
  }

  /** Keep notifications in the setup column above the export controls. */
  function syncExportToastPlacement() {
    if (document.body.dataset.view !== "export") return;
    const region = $("#toast-region");
    const dock = $("#export-view .export-dock");
    if (!region || !dock) return;
    const { left, right, top, width } = dock.getBoundingClientRect();
    const inlineStart = document.documentElement.dir === "rtl" ? window.innerWidth - right : left;
    region.style.setProperty("--export-toast-start", `${inlineStart}px`);
    region.style.setProperty("--export-toast-width", `${width}px`);
    if (getComputedStyle(dock).visibility === "hidden") {
      region.style.removeProperty("--export-toast-bottom");
      return;
    }
    region.style.setProperty(
      "--export-toast-bottom",
      `${Math.ceil(Math.max(12, window.innerHeight - top + 12))}px`,
    );
  }
  return { setExportPane, syncExportToastPlacement };
}
