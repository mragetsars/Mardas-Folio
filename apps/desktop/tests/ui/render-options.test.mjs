import test from "node:test";
import { installTauriFixture } from "../fixtures/tauri.mjs";
import { createPreviewRenderer } from "../../frontend/js/features/export/preview-renderer.mjs";
import { cancelSidecarRequest } from "../../frontend/js/adapters/sidecar-api.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTranslator } from "../../frontend/js/core/i18n.mjs";
import { publicationOptionMessages } from "../../frontend/js/core/messages/publication-options.mjs";

import {
  OPTION_FIELDS,
  OPTION_GROUPS,
  collectRenderOptions,
  fieldIsActive,
  modifiedCountsByGroup,
  modifiedKeys,
  optionKeys,
  optionAppliesTo,
  searchOptions,
  validateOptionValue,
} from "../../frontend/js/features/export/render-options.mjs";

const engine = JSON.parse(
  readFileSync(new URL("../../../../tests/fixtures/render_options.json", import.meta.url), "utf8"),
).options;

test("the settings panel exposes every option the engine accepts", () => {
  // The point of the panel is that nothing is CLI-only. If the engine gains an
  // option, this fails until it is given a control.
  const missing = Object.keys(engine)
    .filter((key) => !(key in OPTION_FIELDS))
    .sort();
  assert.deepEqual(missing, [], "these engine options have no control in the interface");
});

test("the panel never sends an option the engine would reject", () => {
  const unknown = optionKeys().filter((key) => !(key in engine));
  assert.deepEqual(unknown, [], "these controls map to options the engine does not accept");
});

test("every select offers exactly the values the engine validates", () => {
  for (const [key, field] of Object.entries(OPTION_FIELDS)) {
    const allowed = engine[key]?.choices ?? [];
    if (field.kind !== "select" || !allowed.length) continue;
    assert.deepEqual(
      [...field.choices].sort(),
      [...allowed].sort(),
      `choices for ${key} have drifted from the engine`,
    );
  }
});

test("untouched controls are omitted so project configuration survives", () => {
  // An empty control means "inherit", not "override with empty"; otherwise
  // opening the panel would wipe whatever mardas.toml had configured.
  assert.deepEqual(collectRenderOptions({}), {});
  assert.deepEqual(collectRenderOptions({ title: "" }), {});
  assert.deepEqual(collectRenderOptions({ title: "   " }), {});
  assert.deepEqual(collectRenderOptions({ margin_top: "" }), {});
});

test("negated engine options are shown positively and flipped on the way out", () => {
  // The engine says `no_mathjax`; the user decides "render maths".
  assert.deepEqual(collectRenderOptions({ no_mathjax: true }), { no_mathjax: false });
  assert.deepEqual(collectRenderOptions({ no_mathjax: false }), { no_mathjax: true });
  assert.deepEqual(collectRenderOptions({ no_header_footer: true }), { no_header_footer: false });
  // A plain boolean passes through unchanged.
  assert.deepEqual(collectRenderOptions({ toc: true }), { toc: true });
});

test("numbers and lists are converted to the shapes the engine expects", () => {
  assert.deepEqual(collectRenderOptions({ toc_depth: "3" }), { toc_depth: 3 });
  assert.deepEqual(collectRenderOptions({ watermark_opacity: "0.15" }), {
    watermark_opacity: 0.15,
  });
  assert.deepEqual(collectRenderOptions({ toc_depth: "abc" }), {});
  assert.deepEqual(collectRenderOptions({ required_fonts: "Vazirmatn, Cascadia Mono ,, " }), {
    required_fonts: ["Vazirmatn", "Cascadia Mono"],
  });
  assert.deepEqual(collectRenderOptions({ required_fonts: " , " }), {});
});

test("every field sits in exactly one group and has a label key", () => {
  const seen = new Set();
  for (const group of OPTION_GROUPS) {
    assert.ok(group.labelKey, `group ${group.id} needs a label`);
    for (const field of group.fields) {
      assert.ok(!seen.has(field.key), `${field.key} appears in more than one group`);
      seen.add(field.key);
      assert.ok(
        ["select", "toggle", "text", "number", "length", "list", "path"].includes(field.kind),
        `${field.key} has an unknown control kind ${field.kind}`,
      );
    }
  }
  assert.equal(seen.size, Object.keys(engine).length);
});

test("the export preview is painted with the engine's own stylesheets", () => {
  // A preview that shows generic Markdown cannot answer the question the export
  // screen exists to answer, so the deck mounts the same style sheet, palette,
  // page layout and body classes the PDF is built with.
  const deck = readFileSync(
    new URL("../../frontend/js/preview/page-deck.mjs", import.meta.url),
    "utf8",
  );
  for (const key of ["style", "palette", "layout", "pygments", "fonts"]) {
    assert.match(deck, new RegExp(`css\\?\\.${key}`), `the deck must mount css.${key}`);
  }
  assert.match(deck, /body_classes/);
  // Those sheets style a whole printed page, so they are kept in a document of
  // their own rather than loosed on the application around the preview.
  assert.match(deck, /createElement\("iframe"\)/);
});

test("speculative preview work yields to a job the user asked for", async (t) => {
  const main = readFileSync(new URL("../../frontend/js/main.mjs", import.meta.url), "utf8");
  assert.match(main, /return exportPreview\.yieldEngine\(\)/);
  assert.match(main, /await cancelSidecarRequest\(id\)/);
  const { calls } = installTauriFixture(t);
  await cancelSidecarRequest("preview-id");
  const renderer = createPreviewRenderer({ studioIsBusy: () => true });
  await renderer.drawExportPreview();
  assert.deepEqual(calls, [{ command: "sidecar_cancel", args: { request_id: "preview-id" } }]);
});

test("every publication option resolves its label and help in both languages", () => {
  for (const locale of ["en", "fa"]) {
    const translator = createTranslator(locale);
    const catalog = publicationOptionMessages[locale];
    for (const field of Object.values(OPTION_FIELDS)) {
      for (const key of [field.helpKey, "opt." + field.key]) {
        assert.ok(key && Object.hasOwn(catalog, key), "missing " + field.key + " in " + locale);
        assert.ok(catalog[key].trim(), key + " is blank in " + locale);
        assert.equal(translator.t(key), catalog[key], key + " in " + locale);
      }
    }
  }
});

test("bad lengths and numbers are caught before the render is started", () => {
  assert.equal(validateOptionValue("margin_top", "18mm"), null);
  assert.equal(validateOptionValue("margin_top", "0.5in"), null);
  assert.equal(validateOptionValue("margin_top", ""), null);
  assert.equal(validateOptionValue("margin_top", "18"), null);
  assert.equal(validateOptionValue("margin_top", "wide"), "invalidLength");
  // Only the watermark takes a percentage; a page margin in percent is not a
  // length the engine accepts.
  assert.equal(validateOptionValue("watermark_width", "60%"), null);
  assert.equal(validateOptionValue("margin_x", "60%"), "invalidLength");
  assert.equal(validateOptionValue("toc_depth", "3"), null);
  assert.equal(validateOptionValue("toc_depth", "9"), "outOfRange");
  assert.equal(validateOptionValue("toc_depth", "x"), "invalidNumber");
  assert.equal(validateOptionValue("not_an_option", "x"), null);
  assert.equal(validateOptionValue("accent_color", "#2A7B88"), null);
  assert.equal(validateOptionValue("accent_color", "#abc"), null);
  assert.equal(validateOptionValue("accent_color", "teal"), "invalidColor");
});

test("an option that depends on another is reported as inert, not wrong", () => {
  const depth = OPTION_FIELDS.toc_depth;
  assert.equal(fieldIsActive(depth, { toc: true }), true);
  assert.equal(fieldIsActive(depth, { toc: false }), false);
  assert.equal(fieldIsActive(depth, {}, { toc: true }), true);
  assert.equal(fieldIsActive(depth, {}, { toc: false }), false);
  assert.equal(fieldIsActive(OPTION_FIELDS.style, {}), true);
});

test("explicit changes are counted per category", () => {
  assert.deepEqual(modifiedKeys({}), []);
  assert.deepEqual(modifiedKeys({ toc: false, extra: true }), ["toc"]);
  const counts = modifiedCountsByGroup({
    palette: "rose",
    watermark_text: "DRAFT",
    watermark_opacity: 0.2,
  });
  assert.equal(counts.appearance, 1);
  assert.equal(counts.watermark, 2);
});

test("options are findable by engine name and by plain language", () => {
  const translate = (key) => (key === "opt.margin_x" ? "Side margins" : key);
  const byKey = searchOptions("margin_x", translate).map(({ field }) => field.key);
  assert.ok(byKey.includes("margin_x"));
  const byWords = searchOptions("side margins", translate).map(({ field }) => field.key);
  assert.deepEqual(byWords, ["margin_x"]);
  assert.ok(
    searchOptions("landscape A۴", translate).some(({ field }) => field.key === "page_size"),
  );
  const persian = (key) => (key === "opt.citation_style" ? "سبک استناد" : key);
  assert.ok(
    searchOptions("اِستناد سبك", persian).some(({ field }) => field.key === "citation_style"),
  );
  assert.equal(searchOptions("", translate), null);
  assert.deepEqual(searchOptions("zzzz", translate), []);
  // A legacy option is accepted from files but never offered, so search does not find it.
  const styles = searchOptions("style", translate).map(({ field }) => field.key);
  assert.ok(!styles.includes("style") && styles.includes("citation_style"));
});

test("the group rail can name every group and every group has a description", () => {
  for (const group of OPTION_GROUPS) {
    assert.ok(group.id && group.labelKey && group.descriptionKey, `${group.id} is underspecified`);
    assert.ok(group.fields.length, `${group.id} has no fields`);
  }
  // Expert groups must only hold expert fields, or turning expert mode off
  // would hide an everyday option. Legacy fields are never shown at all.
  for (const group of OPTION_GROUPS.filter((item) => item.expert)) {
    for (const field of group.fields) {
      assert.ok(field.expert || field.legacy, `${field.key} is hidden inside an expert group`);
    }
  }
});

test("a dependency always names a real option", () => {
  for (const field of Object.values(OPTION_FIELDS)) {
    if (!field.dependsOn) continue;
    assert.ok(field.dependsOn in OPTION_FIELDS, `${field.key} depends on an unknown option`);
  }
});

test("paper, reader and document controls only appear for applicable formats", () => {
  for (const type of ["article", "sheet", "resume", "note"]) {
    for (const format of ["pdf", "html", "latex"]) {
      const applies = (key, group) => optionAppliesTo(type, format, key, group);
      assert.equal(applies("mode", "appearance"), format !== "html");
      assert.equal(applies("palette", "appearance"), true);
      assert.equal(applies("margin_top", "page"), type !== "sheet" && format !== "html");
      assert.equal(applies("cover", "document"), type === "article");
      assert.equal(applies("watermark_width", "watermark"), type !== "resume");
      assert.equal(applies("unsafe_html", "security"), type === "article" && format === "pdf");
      assert.equal(applies("debug_html", "engine"), false);
      assert.equal(applies("quality_report", "quality"), false);
    }
  }
});

test("length controls share engine limits and accept millimetres and Persian digits", () => {
  assert.deepEqual(
    collectRenderOptions({ margin_top: "۱۸٫۵", margin_x: "12 MM", watermark_width: "۵۰٪" }),
    { margin_top: "18.5mm", margin_x: "12mm", watermark_width: "50%" },
  );
  assert.equal(validateOptionValue("watermark_width", "۱۰۱٪"), "outOfRange");
  assert.equal(validateOptionValue("margin_bottom", "201cm"), "outOfRange");
  assert.equal(validateOptionValue("toc_depth", "2.5"), "invalidNumber");
});
