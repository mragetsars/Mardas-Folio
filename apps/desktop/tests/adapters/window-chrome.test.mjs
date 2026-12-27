import assert from "node:assert/strict";
import test from "node:test";
import { createWindowChrome } from "../../frontend/js/adapters/window-chrome.mjs";
import { createTranslator } from "../../frontend/js/core/i18n.mjs";

function setup(platform) {
  const nodes = {};
  const events = {};
  const calls = [];
  function element(id) {
    return (nodes[id] ??= {
      hidden: true,
      dataset: {},
      style: {
        setProperty(key, value) {
          this[key] = value;
        },
      },
      querySelector: element,
      setAttribute(key, value) {
        this[key] = value;
      },
      addEventListener(name, listener, { signal } = {}) {
        this[name] = listener;
        signal?.addEventListener("abort", () => {
          delete this[name];
        });
      },
    });
  }
  const native = {
    maximized: false,
    isMaximized: async () => native.maximized,
    listen: async (name, listener) => {
      events[name] = listener;
      return () => {
        delete events[name];
      };
    },
  };
  for (const action of ["close", "minimize", "toggleMaximize", "setTheme", "setTitle"]) {
    native[action] = async (...args) => calls.push([action, ...args]);
  }
  const host = {
    __FOLIO_CHROME__: { platform, height: 36, buttonWidth: 46, brand: "Mardas Folio Trial" },
    __TAURI__: { window: { getCurrentWindow: () => native } },
    document: { getElementById: element, body: element("body") },
    addEventListener: (name, listener) => (events[name] = listener),
    clearTimeout: () => {},
    setTimeout: (listener) => listener(),
  };
  const translator = createTranslator("en");
  const chrome = createWindowChrome(translator.t, host);
  return { chrome, native, element, events, translator, calls };
}

test("preview, GTK and macOS never get duplicate window controls", () => {
  assert.equal(createWindowChrome(null, {}), null);
  for (const platform of ["linux", "macos"]) {
    const { chrome, element, calls } = setup(platform);
    assert.equal(element("body").dataset.chrome, platform);
    assert.equal(element(".window-controls").hidden, true);
    chrome.setContext("فصل ۱.md");
    chrome.setContext("فصل ۱.md");
    chrome.setTheme("dark");
    chrome.setTheme("dark");
    chrome.setTheme("system");
    assert.deepEqual(calls, [
      ["setTitle", "فصل ۱.md — Mardas Folio Trial"],
      ["setTheme", "dark"],
      ["setTheme", null],
    ]);
  }
});

test("the Windows caption follows external resize, language and native hover events", async () => {
  const { element, events, native, translator, calls } = setup("windows");
  const button = element("window-maximize");
  await Promise.resolve();
  assert.equal(element(".window-controls").hidden, false);
  assert.equal(button["aria-label"], "Maximize");
  events["caption-maximize"]({ payload: "hover" });
  assert.equal(button.dataset.pointer, "hover");
  assert.deepEqual(calls, []);
  translator.locale = "fa";
  native.maximized = true;
  events.resize();
  await Promise.resolve();
  assert.equal(button.dataset.maximized, "true");
  assert.equal(button["aria-label"], translator.t("windowRestore"));
  assert.equal(button.dataset.i18nTitle, "windowRestore");
  element("window-minimize").click();
  button.click();
  element("window-close").click();
  assert.deepEqual(calls, [["minimize"], ["toggleMaximize"], ["close"]]);
});

test("disposing window controls releases native and DOM listeners even during startup", async () => {
  const { chrome, element, events } = setup("windows");
  chrome.dispose();
  chrome.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(events["caption-maximize"], undefined);
  assert.equal(element("window-close").click, undefined);
});
