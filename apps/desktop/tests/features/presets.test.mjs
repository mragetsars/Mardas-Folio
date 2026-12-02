import test from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import {
  OPTION_FIELDS,
  validateOptionValue,
} from "../../frontend/js/features/export/render-options.mjs";
import { createTranslator } from "../../frontend/js/core/i18n.mjs";
import {
  PRESETS,
  SUPPORTED_EXPORT_MODES,
  SUPPORTED_EXPORT_PALETTES,
  SUPPORTED_EXPORT_STYLES,
  mergePresetOptions,
  presetById,
} from "../../frontend/js/features/export/presets.mjs";

const engine = JSON.parse(
  readFileSync(new URL("../../../../tests/fixtures/render_options.json", import.meta.url), "utf8"),
).options;

test("presets expose stable user choices", () => {
  assert.deepEqual(Object.keys(PRESETS), [
    "general",
    "minimal",
    "technical",
    "report",
    "academic",
    "research",
    "editorial",
    "magazine",
  ]);
  assert.equal(PRESETS.academic.options.quality_profile, "strict-publication");
});

test("every profile sets only options the engine accepts, with values it validates", () => {
  for (const preset of Object.values(PRESETS)) {
    for (const [key, value] of Object.entries(preset.options)) {
      const field = OPTION_FIELDS[key];
      assert.ok(field && key in engine, `${preset.id}.${key} is not an engine option`);
      const allowed = engine[key].choices ?? [];
      if (allowed.length)
        assert.ok(allowed.includes(String(value)), `${preset.id}.${key}=${value}`);
      assert.equal(validateOptionValue(key, value), null, `${preset.id}.${key}=${value}`);
      if (field.kind === "boolean") assert.equal(typeof value, "boolean", `${preset.id}.${key}`);
    }
  }
});

test("existing choices keep their meaning and the default stays the general document", () => {
  // A stored choice must produce what it always produced, so these values are a contract.
  assert.deepEqual(PRESETS.general.options, {
    style: "modern",
    palette: "blue",
    mode: "light",
    page_size: "A4",
    toc: true,
    quality_profile: "standard",
    document_language: "auto",
  });
  // "Plain" promises no cover and no contents; the older profiles say nothing about a cover, so
  // a document that never picked one keeps the engine's own default.
  assert.deepEqual(
    { cover: PRESETS.minimal.options.cover, toc: PRESETS.minimal.options.toc },
    { cover: false, toc: false },
  );
  assert.equal(presetById("minimal").id, "minimal");
  assert.equal(presetById(undefined).id, "general");
  for (const id of ["general", "technical", "academic"])
    assert.equal("cover" in PRESETS[id].options, false, `${id} adds no cover`);
});

test("profiles differ where it matters and every one has bilingual text", () => {
  assert.equal(PRESETS.report.options.cover, true);
  assert.equal(PRESETS.report.options.h1_page_break, true);
  assert.equal(PRESETS.research.options.citation_style, "numeric");
  assert.equal(PRESETS.editorial.options.toc, false);
  assert.equal(PRESETS.magazine.options.paragraph_align, "start");
  for (const locale of ["fa", "en"]) {
    const { t } = createTranslator(locale);
    for (const preset of Object.values(PRESETS)) {
      assert.notEqual(t(preset.titleKey), preset.titleKey, `${locale} ${preset.id} title`);
      assert.notEqual(t(preset.descriptionKey), preset.descriptionKey, `${locale} ${preset.id}`);
    }
  }
});

test("every preset uses renderer-supported appearance enums", () => {
  for (const preset of Object.values(PRESETS)) {
    assert.ok(SUPPORTED_EXPORT_STYLES.includes(preset.options.style), `${preset.id} style`);
    assert.ok(SUPPORTED_EXPORT_PALETTES.includes(preset.options.palette), `${preset.id} palette`);
    assert.ok(SUPPORTED_EXPORT_MODES.includes(preset.options.mode), `${preset.id} mode`);
  }
  assert.equal(PRESETS.academic.options.style, "academic");
  assert.equal(PRESETS.technical.options.palette, "emerald");
  assert.deepEqual(
    { style: PRESETS.minimal.options.style, palette: PRESETS.minimal.options.palette },
    { style: "modern", palette: "neutral" },
  );
});

test("Quick Export style choices mirror the renderer style enum", () => {
  // The style control moved into the generated settings panel, so the contract
  // is with its schema rather than with a hand-written <select> in the markup.
  assert.deepEqual([...OPTION_FIELDS.style.choices], [...SUPPORTED_EXPORT_STYLES]);
});

test("Quick Export style choices have Persian and English labels", () => {
  for (const locale of ["fa", "en"]) {
    const translator = createTranslator(locale);
    for (const style of SUPPORTED_EXPORT_STYLES) {
      assert.notEqual(translator.t(style), style, `${locale} ${style}`);
    }
  }
});

test("fallback and override are safe", () => {
  assert.equal(presetById("x").id, "general");
  const options = mergePresetOptions("academic", { toc: false, page_size: "Letter" });
  assert.equal(options.quality_profile, "strict-publication");
  assert.equal(options.toc, false);
  assert.equal(options.page_size, "Letter");
});
