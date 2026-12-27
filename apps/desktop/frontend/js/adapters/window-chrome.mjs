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

  document.body.dataset.chrome = platform;
  document.body.style.setProperty("--caption-height", height + "px");
  bar.style.setProperty("--caption-button-width", buttonWidth + "px");

  const controller = new AbortController();
  const { signal } = controller;
  if (windows) {
    bar.querySelector(".window-controls").hidden = false;
    const maximize = document.getElementById("window-maximize");
    const caption = native
      .listen("caption-maximize", ({ payload }) => {
        if (!signal.aborted) maximize.dataset.pointer = payload;
      })
      .catch(report);
    let sequence = 0;
    async function syncSize() {
      const current = ++sequence;
      const maximized = await native.isMaximized();
      if (signal.aborted || current !== sequence) return;
      maximize.dataset.maximized = String(maximized);
      maximize.dataset.i18nTitle = maximized ? "windowRestore" : "windowMaximize";
      maximize.title = t(maximize.dataset.i18nTitle);
      maximize.setAttribute("aria-label", maximize.title);
    }
    // One check when a resize settles, including changes made by the OS.
    let pending;
    host.addEventListener(
      "resize",
      () => {
        host.clearTimeout(pending);
        pending = host.setTimeout(() => syncSize().catch(report), 80);
      },
      { signal },
    );
    signal.addEventListener(
      "abort",
      () => {
        host.clearTimeout(pending);
        void caption.then((unlisten) => unlisten?.()).catch(report);
      },
      { once: true },
    );
    syncSize().catch(report);
    for (const [id, action] of [
      ["minimize", "minimize"],
      ["maximize", "toggleMaximize"],
      ["close", "close"],
    ]) {
      document.getElementById("window-" + id).addEventListener(
        "click",
        () => {
          native[action]().catch(report);
        },
        { signal },
      );
    }
  }

  let theme = "system";
  return {
    dispose: () => controller.abort(),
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

// Native window close (including Alt+F4) can skip the WebView unload prompt.
export function watchWindowClose(guard, onError, host = globalThis) {
  const native = host.__TAURI__?.window?.getCurrentWindow?.();
  if (!native?.onCloseRequested) return () => {};
  let closed = false;
  const release = native
    .onCloseRequested((event) => {
      if (closed) event.preventDefault();
      else guard(event);
    })
    .catch((error) => {
      console.error("Window close guard", error);
      onError();
    });
  return () => {
    closed = true;
    void release
      .then((unlisten) => unlisten?.())
      .catch((error) => console.error("Window close cleanup", error));
  };
}
