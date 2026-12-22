import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createTranslator } from "../../frontend/js/core/i18n.mjs";
import {
  LOCALE_STORAGE_KEY,
  readLocalePreference,
  writeLocalePreference,
} from "../../frontend/js/features/settings/preferences.mjs";

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("locale preference uses persisted language and a normalized fallback", () => {
  const store = storage({ [LOCALE_STORAGE_KEY]: "fa-IR" });
  assert.equal(readLocalePreference(store, "en-US"), "fa");
  assert.equal(writeLocalePreference("en-US", store), "en");
  assert.equal(store.getItem(LOCALE_STORAGE_KEY), "en");
  assert.equal(readLocalePreference(storage(), "fa-IR"), "fa");
  assert.equal(readLocalePreference(storage(), "de-DE"), "en");
});

test("locale persistence failures never block application startup or switching", () => {
  const broken = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.equal(readLocalePreference(broken, "fa-IR"), "fa");
  assert.equal(writeLocalePreference("fa-IR", broken), "fa");
  assert.equal(writeLocalePreference("en-US", broken), "en");
});

test("native accessibility labels are routed through the interface locale", () => {
  const source = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
  assert.match(source, /id="document-tabs"[^>]*data-i18n-aria-label="openTabs"/);
  assert.match(source, /class="book-metrics"[^>]*data-i18n-aria-label="bookStatus"/);
  assert.match(source, /id="update-progress-bar"[^>]*data-i18n-aria-label="updateProgress"/);
});

test("every interface string exists in both languages", () => {
  // Persian is the primary interface language, and a key added only to the
  // English table falls back silently — the whole export preview and view
  // switcher shipped in English inside a Persian window that way.
  const core = new URL("../../frontend/js/core/", import.meta.url);
  const messageFiles = readdirSync(new URL("messages/", core))
    .filter((name) => name.endsWith(".mjs"))
    .map((name) => "messages/" + name);
  const source = ["i18n.mjs", ...messageFiles]
    .map((name) => readFileSync(new URL(name, core), "utf8"))
    .join("\n");
  const keys = [
    ...new Set(
      [...source.matchAll(/["']?([A-Za-z][A-Za-z0-9_.]*)["']?\s*:\s*["']/g)].map((m) => m[1]),
    ),
  ];
  const fa = createTranslator("fa");
  const en = createTranslator("en");
  const untranslated = keys.filter((key) => {
    const english = en.t(key);
    if (english === key || !/[A-Za-z]/.test(english)) return false;
    return fa.t(key) === english;
  });
  assert.deepEqual(untranslated, [], "these strings have no Persian translation");
});
