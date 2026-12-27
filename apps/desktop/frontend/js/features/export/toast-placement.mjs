export function bindToastPlacement({ listen, onDispose, syncExportToastPlacement, $ }) {
  let toastPlacementFrame = 0;
  const scheduleToastPlacement = () => {
    cancelAnimationFrame(toastPlacementFrame);
    toastPlacementFrame = requestAnimationFrame(syncExportToastPlacement);
  };
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(scheduleToastPlacement);
    onDispose(() => observer.disconnect());
    for (const selector of ["#export-view", "#export-view .export-dock"]) {
      const region = $(selector);
      if (region) observer.observe(region);
    }
  }
  listen(window, "resize", scheduleToastPlacement);
  listen(window.visualViewport, "resize", scheduleToastPlacement);
  onDispose(() => cancelAnimationFrame(toastPlacementFrame));
}
