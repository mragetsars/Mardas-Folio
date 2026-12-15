import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const frontend = new URL("../../frontend/", import.meta.url);
const styles = readFileSync(new URL("../../frontend/styles/base.css", import.meta.url), "utf8");
const workspaceStyles = readFileSync(
  new URL("../../frontend/styles/workspace.css", import.meta.url),
  "utf8",
);
const settingsStyles = readFileSync(new URL("styles/settings.css", frontend), "utf8");
const designTokens = readFileSync(new URL("design/tokens.css", frontend), "utf8");
const components = readFileSync(new URL("design/components.css", frontend), "utf8");
const sheets = readdirSync(frontend, { recursive: true })
  .filter((name) => name.endsWith(".css"))
  .map((name) => [name, readFileSync(new URL(name.replaceAll("\\", "/"), frontend), "utf8")]);

function channel(value) {
  const normalized = value / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map((value) => channel(Number.parseInt(value, 16)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

/**
 * Resolve custom properties with theme inheritance and token references.
 *
 * These assertions deliberately resolve the palette that is actually declared
 * instead of pinning hex literals. Pinning values meant a palette change failed
 * the suite for changing colour rather than for breaking a contract, which told
 * nobody anything useful; what has to hold is that the tokens exist and that
 * the resulting text clears WCAG AA.
 *
 * A role may reference a shared ramp or another semantic role. Root values
 * remain inherited unless the theme overrides them; references resolve in
 * that effective palette, just as they do in the browser.
 */
function declarations(css, selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `expected a ${selector} block`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}

function tokens(css, selector) {
  const ramp = declarations(css, ":root {");
  const block = { ...ramp, ...declarations(css, selector) };
  const resolve = (value, visited = new Set()) => {
    const reference = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(value);
    if (!reference) return value;
    assert.ok(!visited.has(reference[1]), `cyclic token reference: ${reference[1]}`);
    return resolve(block[reference[1]], new Set([...visited, reference[1]]));
  };
  return Object.fromEntries(
    Object.entries(block)
      .map(([name, value]) => [name, resolve(value)])
      .filter(([, value]) => /^#[0-9a-fA-F]{3,8}$/.test(value ?? "")),
  );
}

test("theme and accent selectors belong to the design tokens", () => {
  for (const [name, css] of sheets) {
    if (name.replaceAll("\\", "/") === "design/tokens.css") continue;
    assert.doesNotMatch(css, /\[data-(?:theme|accent)\b/, `${name} bypasses the palette`);
  }
});

test("workspace surface tokens keep small UI text above AA contrast", () => {
  const light = tokens(designTokens, ":root {");
  const dark = tokens(designTokens, 'html[data-theme="dark"] {');

  const pairs = [
    ["light muted on soft panel", light["--ui-muted"], light["--ui-panel-soft"]],
    ["light muted on panel", light["--ui-muted"], light["--ui-panel"]],
    ["light accent on panel", light["--ui-accent"], light["--ui-panel"]],
    ["light selected text", light["--ui-selected-text"], light["--ui-selected-bg"]],
    ["light text on panel", light["--ui-text"], light["--ui-panel"]],
    ["light toast count", light["--ui-text"], light["--ui-panel-muted"]],
    ["light problem badge", light["--ui-on-danger"], light["--ui-danger"]],
    ["dark muted on soft panel", dark["--ui-muted"], dark["--ui-panel-soft"]],
    ["dark muted on panel", dark["--ui-muted"], dark["--ui-panel"]],
    ["dark accent on panel", dark["--ui-accent"], dark["--ui-panel"]],
    ["dark selected text", dark["--ui-selected-text"], dark["--ui-selected-bg"]],
    ["dark text on panel", dark["--ui-text"], dark["--ui-panel"]],
    ["dark toast count", dark["--ui-text"], dark["--ui-panel-muted"]],
    ["dark problem badge", dark["--ui-on-danger"], dark["--ui-danger"]],
  ];

  for (const [label, foreground, background] of pairs) {
    assert.ok(foreground && background, `${label}: token missing`);
    const ratio = contrast(foreground, background);
    assert.ok(ratio >= 4.5, `${label}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1`);
  }
});

test("the trial accent fills are available alongside the monochrome default", () => {
  const index = readFileSync(new URL("index.html", frontend), "utf8");
  const picker = index.match(/<div [^>]*id="setting-accent"[^>]*>([^]*?)<\/div>/)?.[1] ?? "";
  const accents = [...picker.matchAll(/name="accent" value="([^"]+)"/g)].map((match) => match[1]);
  const trialFills = {
    blue: "#006efe",
    red: "#cf2f36",
    amber: "#8a5300",
    green: "#18703a",
    teal: "#0b7268",
    purple: "#7e3ab8",
    pink: "#a20d71",
  };
  assert.deepEqual(accents, ["monochrome", ...Object.keys(trialFills)]);
  const swatches = declarations(designTokens, ":root {");
  for (const [accent, fill] of Object.entries(trialFills)) {
    assert.equal(swatches[`--ui-accent-${accent}`], fill);
    assert.equal(
      declarations(designTokens, `:root[data-accent="${accent}"] {`)["--ui-primary-bg"],
      `var(--ui-accent-${accent})`,
    );
    assert.ok(contrast("#ffffff", fill) >= 4.5, `${accent} action contrast`);
  }
  for (const [selector, ink] of [
    [":root {", "#000000"],
    ['html[data-theme="dark"] {', "#ffffff"],
  ]) {
    const palette = tokens(designTokens, selector);
    assert.equal(palette["--ui-accent"], ink);
    assert.equal(palette["--ui-primary-bg"], ink);
    for (const surface of ["--ui-primary-bg", "--ui-primary-hover"]) {
      const ratio = contrast(palette["--ui-primary-text"], palette[surface]);
      assert.ok(ratio >= 4.5, `${selector} on ${surface} contrast is ${ratio.toFixed(2)}:1`);
    }
  }
});

test("Go to file keeps recent titles and locations distinct in the global picker", () => {
  const html = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
  const picker = readFileSync(
    new URL("../../frontend/js/ui/command-palette.mjs", import.meta.url),
    "utf8",
  );
  assert.match(html.slice(0, html.indexOf('<main id="app-main"')), /id="workspace-quick-open"/);
  assert.doesNotMatch(html, /id="recent-list"/);
  assert.match(picker, /createElement\("strong"\)/);
  assert.match(picker, /createElement\("small"\)/);
});

test("settings scrolling and preview anchors are deliberately constrained", () => {
  assert.match(
    settingsStyles,
    /\.settings-card \{[\s\S]*?grid-template-rows: auto minmax\(0, 1fr\) auto;[\s\S]*?overflow: hidden;/,
  );
  assert.match(settingsStyles, /\.settings-sections \{[\s\S]*?overflow: auto;/);
  assert.match(workspaceStyles, /\.document-content \.heading-anchor \{[\s\S]*?opacity: 0;/);
  assert.match(
    workspaceStyles,
    /\.document-content :is\(h1, h2, h3, h4, h5, h6\):hover \.heading-anchor/,
  );
});

test("workspace chrome distinguishes the active tab and command search", () => {
  assert.match(workspaceStyles, /\.document-tab\.active \{[\s\S]*?box-shadow:/);
  assert.match(workspaceStyles, /\.sidebar-tabs button\.active \.sidebar-tab-icon,/);
  const styles = readFileSync(
    new URL("../../frontend/styles/command-center.css", import.meta.url),
    "utf8",
  );
  assert.match(styles, /#command-center:focus-within \.command-field \{/);
  assert.match(styles, /\.command-item\[aria-selected="true"\]/);
});

test("book and export workflows expose durable result and active-chapter affordances", () => {
  const index = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
  const operations = readFileSync(
    new URL("../../frontend/js/features/books/operations.mjs", import.meta.url),
    "utf8",
  );
  assert.match(index, /id="export-result"/);
  assert.match(index, /id="book-output-result"/);
  assert.match(index, /id="book-current-chapter"/);
  assert.match(operations, /state\.bookOutputPath = result\?\.output_path \|\| outputPath/);
  const chapters = readFileSync(
    new URL("../../frontend/js/features/books/chapters.mjs", import.meta.url),
    "utf8",
  );
  assert.match(chapters, /aria-current", "page"/);
  assert.match(workspaceStyles, /\.book-chapter-row\.active \{/);
});

test("onboarding and light theme use the same native surface tokens", () => {
  const index = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
  assert.match(index, /id="onboarding-intent-summary"/);
  assert.match(workspaceStyles, /\.onboarding-intent-summary \{/);
  // These surfaces used to be lifted by an `html[data-theme="light"]` rule
  // that restated a colour at a specificity no component rule could reach,
  // which is how the title bar kept reverting after the palette moved under
  // it. Elevation is the one thing that genuinely differs by theme, and it
  // lives on --ui-shadow, which switches with the theme on its own.
  assert.match(components, /\.panel,\n\.template-section \{/);
  assert.doesNotMatch(
    workspaceStyles,
    /html\[data-theme="light"\][^{]*\{[^}]*(?:#fff|#ffffff)/i,
    "a theme-scoped rule is hard-coding a colour the tokens already switch",
  );
  assert.match(workspaceStyles, /\.choice-card,[\s\S]*?\.shortcut-hints span \{/);
});

test("narrow book chapter rows preserve titles and reveal actions on intent", () => {
  assert.match(
    workspaceStyles,
    /\.book-chapter-row \{[\s\S]*?grid-template-columns: 18px minmax\(0, 1fr\);/,
  );
  assert.match(workspaceStyles, /\.book-chapter-actions \{[\s\S]*?position: absolute;/);
  assert.match(workspaceStyles, /\.book-chapter-row:focus-within \.book-chapter-actions/);
  assert.match(workspaceStyles, /\.book-actions-primary \{[\s\S]*?grid-template-columns: 1fr;/);
});

test("every stylesheet is brace-balanced", () => {
  // A single unmatched brace silently disables every rule after it, and a
  // minified stylesheet gives no visual clue that it happened.
  for (const [name, css] of sheets) {
    let depth = 0;
    for (const character of css) {
      if (character === "{") depth += 1;
      else if (character === "}") depth -= 1;
      assert.ok(depth >= 0, `${name} closes a block that was never opened`);
    }
    assert.equal(depth, 0, `${name} leaves ${depth} block(s) open`);
  }
});

test("type is a scale of tokens, not two hundred literals", () => {
  // Surfaces, borders, accents, spacing, radii, control heights and pane
  // widths were all tokens; type was 207 literals in nineteen sizes, four of
  // them half a pixel off any other and three of them 8px, which is under any
  // size a badge can be read at.
  const sheets = [styles, workspaceStyles].join("\n");
  for (const token of [
    "--ui-text-3xs",
    "--ui-text-2xs",
    "--ui-text-xs",
    "--ui-text-sm",
    "--ui-text-md",
    "--ui-text-base",
    "--ui-text-lg",
    "--ui-text-xl",
    "--ui-text-2xl",
    "--ui-text-3xl",
  ]) {
    assert.match(designTokens, new RegExp(`${token}:\\s*\\d+px`), `${token} is declared`);
    assert.ok(sheets.includes(`var(${token})`), `${token} is used`);
  }
  // Nothing sets a size outside the scale.
  const literals = [...sheets.matchAll(/font(?:-size)?:\s*(?:[\w-]+\s+)*?([0-9.]+)px/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(literals, [], `font sizes are still written as literals: ${literals}`);
});

test("nothing in the editor puts vertical space outside the box that is measured", () => {
  // CodeMirror builds the height map from the boxes it measures, and a margin
  // is outside the box. A table with `margin-block: 0.9em` was 27px the map
  // never learned about; by the line below it the map ran 45px short of what
  // had been painted, and a click there resolved to the wrong line. The rule
  // is stated twice in this stylesheet for lines and had never been applied to
  // the widgets. Horizontal margins are fine — they change no height.
  const offenders = [];
  for (const [, selector, body] of workspaceStyles.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    if (!/codemirror-mount|\.cm-/.test(selector)) continue;
    for (const [, property, value] of body.matchAll(
      /(margin(?:-block[\w-]*|-top|-bottom)?)\s*:\s*([^;]+)/g,
    )) {
      if (property === "margin-inline" || property.startsWith("margin-inline")) continue;
      // A `margin` shorthand of zero moves nothing.
      if (/^\s*0(px|em|rem)?\s*$/.test(value)) continue;
      if (property === "margin" && /^\s*0\s+[^\s]+\s*$/.test(value)) continue;
      offenders.push(
        `${selector.trim().split("\n").pop().trim()} { ${property}: ${value.trim()} }`,
      );
    }
  }
  assert.deepEqual(offenders, [], `vertical margins inside the editor: ${offenders.join(" | ")}`);
});
