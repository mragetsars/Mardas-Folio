/** The browser preview has no native window. GTK supplies its own header widget. */
export function createWindowChrome(t, host = globalThis) {
  const chrome = host.__FOLIO_CHROME__;
  if (!chrome) return null;
  const { platform, brand, height, buttonWidth } = chrome;
  const native = host.__TAURI__.window.getCurrentWindow();
  const { document } = host;
  const bar = document.getElementById("window-titlebar");
  document.getElementById("window-brand").textContent = brand;
  const context = document.getElementById("window-context");
  const windows = platform === "windows";
  const report = (error) => console.error("Window controls", error);

  if (windows || platform === "macos") {
    document.body.dataset.chrome = platform;
    document.body.style.setProperty("--caption-height", height + "px");
    bar.style.setProperty("--caption-button-width", buttonWidth + "px");
    // Use the same buttons beside the tabs when the system owns the title bar.
    bar.querySelector(".window-controls").before(document.getElementById("editor-actions"));
    bar.hidden = false;
  }

  if (windows) {
    bar.querySelector(".window-controls").hidden = false;
    const maximize = document.getElementById("window-maximize");
    native
      .listen("caption-maximize", ({ payload }) => {
        maximize.dataset.pointer = payload;
      })
      .catch(report);
    let sequence = 0;
    async function syncSize() {
      const current = ++sequence;
      const maximized = await native.isMaximized();
      if (current !== sequence) return;
      maximize.dataset.maximized = String(maximized);
      maximize.dataset.i18nTitle = maximized ? "windowRestore" : "windowMaximize";
      maximize.title = t(maximize.dataset.i18nTitle);
      maximize.setAttribute("aria-label", maximize.title);
    }
    // One check when a resize settles, including changes made by the OS.
    let pending;
    host.addEventListener("resize", () => {
      host.clearTimeout(pending);
      pending = host.setTimeout(() => syncSize().catch(report), 80);
    });
    syncSize().catch(report);
    for (const [id, action] of [
      ["minimize", "minimize"],
      ["maximize", "toggleMaximize"],
      ["close", "close"],
    ]) {
      document.getElementById("window-" + id).addEventListener("click", () => {
        native[action]().catch(report);
      });
    }
  }

  let theme = "system";
  return {
    setTheme(preference) {
      if (theme === preference) return;
      theme = preference;
      native.setTheme(theme === "system" ? null : theme).catch(report);
    },
    setContext(text) {
      if (context.textContent === text) return;
      context.textContent = text;
      document.title = text + " — " + brand;
      native.setTitle(document.title).catch(report);
    },
  };
}
