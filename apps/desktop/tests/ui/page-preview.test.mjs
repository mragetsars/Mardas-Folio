import test from "node:test";
import { createStudioSourceSelection } from "../../frontend/js/features/export/source-selection.mjs";
import { createStudioSelection } from "../../frontend/js/features/export/selection.mjs";
import { installTauriFixture } from "../fixtures/tauri.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CSS_PX_PER_MM,
  clampZoom,
  currentPageNumber,
  fitPageZoom,
  fitWidthZoom,
  mmToPx,
  normalizePageGeometry,
  PDF_IMAGE_WIDTHS,
  paginate,
  pdfImageWidth,
  stepZoom,
  visiblePageRange,
} from "../../frontend/js/core/page-preview.mjs";

const A4 = {
  width_mm: 210,
  height_mm: 297,
  margin_top_mm: 18,
  margin_bottom_mm: 20,
  margin_x_mm: 16,
  content_width_mm: 178,
  content_height_mm: 259,
};

test("the sheet arrives in both the units the preview needs", () => {
  const geometry = normalizePageGeometry(A4);
  assert.equal(geometry.widthMm, 210);
  assert.equal(geometry.orientation, "portrait");
  assert.equal(geometry.widthPx, mmToPx(210));
  assert.ok(Math.abs(geometry.contentHeightPx - 259 * CSS_PX_PER_MM) < 1e-9);
  assert.equal(normalizePageGeometry({ width_mm: 297, height_mm: 210 }).orientation, "landscape");
});

test("a payload without geometry still produces a usable page", () => {
  // An older engine, or a failed request, must not hand the preview a zero it
  // is about to divide the document by.
  const geometry = normalizePageGeometry();
  assert.equal(geometry.widthMm, 210);
  assert.ok(geometry.contentHeightPx > 0);

  const impossible = normalizePageGeometry({
    width_mm: 148,
    height_mm: 210,
    margin_x_mm: 200,
    content_width_mm: -50,
  });
  assert.ok(impossible.contentWidthPx > 0);
});

test("the sheet takes its colour from the engine, not from a guess", () => {
  // Each dark style prints on its own near-black. The deck used to paint one
  // slate for all of them, which showed as a coloured border around the text
  // area of every document whose paper was a different colour.
  assert.equal(normalizePageGeometry({ ...A4, background: "#050505" }).background, "#050505");
  assert.equal(normalizePageGeometry({ ...A4, background: "#0B1020" }).background, "#0B1020");
  assert.equal(normalizePageGeometry({ ...A4, background: "#fff" }).background, "#fff");
  assert.equal(normalizePageGeometry({ ...A4, background: "#0d1117ff" }).background, "#0d1117ff");
});

test("a colour the deck cannot trust falls back to white paper", () => {
  // The value is written into a style attribute, so anything that is not a
  // plain hex colour is refused rather than injected.
  for (const value of [
    undefined,
    null,
    "",
    "red",
    "rgb(0,0,0)",
    "#12345",
    "url(evil)",
    "#000; background-image: url(x)",
    "var(--x)",
    42,
  ]) {
    assert.equal(
      normalizePageGeometry({ ...A4, background: value }).background,
      "#ffffff",
      `${String(value)} should not reach the stylesheet`,
    );
  }
});

test("fit-width makes one sheet fill the panel", () => {
  const geometry = normalizePageGeometry(A4);
  const zoom = fitWidthZoom(500, geometry.widthPx, 40);
  assert.ok(Math.abs(zoom * geometry.widthPx - 460) < 1e-6);
  // A panel that has not been laid out yet must not collapse the preview.
  assert.equal(fitWidthZoom(0, geometry.widthPx), 1);
  assert.equal(fitWidthZoom(500, 0), 1);
});

test("fit-page never shows more than fit-width across", () => {
  const geometry = normalizePageGeometry(A4);
  const wide = fitPageZoom(2000, 300, geometry, 0);
  assert.ok(wide <= fitWidthZoom(2000, geometry.widthPx, 0) + 1e-9);
  assert.ok(wide * geometry.heightPx <= 300 + 1e-6);
});

test("zoom stays inside the offered range and steps predictably", () => {
  assert.equal(clampZoom(9), 3);
  assert.equal(clampZoom(0.01), 0.25);
  assert.equal(clampZoom("nonsense"), 1);
  assert.equal(stepZoom(1, 1), 1.25);
  assert.equal(stepZoom(1, -1), 0.75);
  assert.equal(stepZoom(3, 1), 3);
  assert.equal(stepZoom(0.25, -1), 0.25);
});

test("printed pages are requested as sharp as they are shown, in steps", () => {
  const a4 = normalizePageGeometry(A4).widthPx; // about 794 CSS px
  // A sheet shown 600 device pixels wide is not drawn 2100 pixels wide.
  assert.equal(pdfImageWidth(a4, 0.6, 1.25), 640);
  // Every step is at least as sharp as what is on screen.
  for (const [zoom, ratio] of [
    [0.5, 1],
    [1, 1],
    [1, 1.5],
    [1.25, 2],
    [3, 1.5],
  ]) {
    const shown = a4 * zoom * ratio;
    const width = pdfImageWidth(a4, zoom, ratio);
    assert.ok(PDF_IMAGE_WIDTHS.includes(width));
    assert.ok(width >= Math.min(shown, PDF_IMAGE_WIDTHS.at(-1)), `${zoom}x${ratio}`);
  }
  // A small change in zoom or panel width reuses the same image.
  assert.equal(pdfImageWidth(a4, 0.9, 1), pdfImageWidth(a4, 0.95, 1));
  // The largest step bounds what a huge zoom asks for; nonsense falls back.
  assert.equal(pdfImageWidth(a4, 3, 3), PDF_IMAGE_WIDTHS.at(-1));
  assert.equal(pdfImageWidth(a4, Number.NaN, undefined), pdfImageWidth(a4, 1, 1));
});

const block = (top, height, flags = {}) => ({ top, height, ...flags });

test("splittable content fills each page to the bottom", () => {
  // Plain paragraphs carry no break rules, so a printer runs them right to the
  // edge of the margin box and continues on the next page.
  const pages = paginate([block(0, 100), block(100, 100), block(200, 100)], 120, 300);
  assert.deepEqual(pages, [0, 120, 240]);
});

test("a block that will not fit moves to the next page rather than being cut", () => {
  // A table or a figure asks not to be split; a printer honours that by
  // starting it on the next page.
  const pages = paginate(
    [block(0, 80), block(80, 90, { breakInside: true }), block(170, 30)],
    120,
    200,
  );
  assert.deepEqual(pages, [0, 80]);
});

test("a block taller than the page is split instead of stranding the document", () => {
  const pages = paginate([block(0, 500, { breakInside: true })], 100, 500);
  assert.deepEqual(pages, [0, 100, 200, 300, 400]);
});

test("an explicit page break starts a page", () => {
  // This is how "start every H1 on a new page" reaches the preview: the engine
  // stylesheet says break-before, and the measured block reports it.
  const pages = paginate(
    [block(0, 40), block(40, 40, { breakBefore: true }), block(80, 40)],
    500,
    120,
  );
  assert.deepEqual(pages, [0, 40]);
});

test("a break-after rule pushes the following block to a new page", () => {
  // "Contents on its own page" is break-after on the table of contents.
  const pages = paginate(
    [block(0, 50, { breakAfter: true }), block(50, 50), block(100, 50)],
    400,
    150,
  );
  assert.deepEqual(pages, [0, 50]);
});

test("a heading is not left alone at the foot of a page", () => {
  // The heading ends exactly where the unsplittable block begins, and asks to
  // stay with it, so the break moves up to take the heading along.
  const pages = paginate(
    [block(0, 90), block(90, 20, { keepWithNext: true }), block(110, 60, { breakInside: true })],
    140,
    170,
  );
  assert.deepEqual(pages, [0, 90]);
});

test("pagination always terminates and always moves forward", () => {
  for (const pageHeight of [1, 7, 120]) {
    const pages = paginate(
      [block(0, 0, { breakBefore: true, breakAfter: true }), block(0, 1000)],
      pageHeight,
      1000,
    );
    for (let index = 1; index < pages.length; index += 1) {
      assert.ok(pages[index] > pages[index - 1], "page starts must increase");
    }
    assert.ok(pages.length < 10_001);
  }
  assert.deepEqual(paginate([], 0, 500), [0]);
  assert.deepEqual(paginate(null, 100, 0), [0]);
});

test("only the sheets near the viewport are materialised", () => {
  // A hundred-page document must not put a hundred copies of itself in the DOM.
  assert.deepEqual(visiblePageRange(0, 800, 300, 100), { first: 0, last: 3 });
  assert.deepEqual(visiblePageRange(3000, 800, 300, 100), { first: 9, last: 13 });
  const end = visiblePageRange(29_700, 800, 300, 100);
  assert.equal(end.last, 99);
  assert.deepEqual(visiblePageRange(0, 800, 300, 0), { first: 0, last: -1 });
});

test("the page counter follows the middle of the viewport", () => {
  assert.equal(currentPageNumber(0, 400, 300, 10), 1);
  assert.equal(currentPageNumber(300, 200, 300, 10), 2);
  assert.equal(currentPageNumber(100_000, 200, 300, 10), 10);
  assert.equal(currentPageNumber(0, 0, 0, 5), 1);
});

test("the deck renders inside a frame because engine CSS needs a real document", () => {
  // The engine declares its palette and type scale on `:root` and keys the
  // appearance, direction and break rules off `body.md2pdf-…`. Neither can
  // match inside a shadow tree, so a shadow-root preview loses exactly the
  // things the export screen exists to show.
  const deck = readFileSync(
    new URL("../../frontend/js/preview/page-deck.mjs", import.meta.url),
    "utf8",
  );
  assert.match(deck, /createElement\("iframe"\)/);
  assert.doesNotMatch(deck, /attachShadow/);
  // Break decisions come from the document's own computed style.
  assert.match(deck, /getComputedStyle/);
  assert.match(deck, /breakBefore/);
});

test("the export screen asks for the page, not just the body", () => {
  const main = readFileSync(
    new URL("../../frontend/js/features/export/preview-renderer.mjs", import.meta.url),
    "utf8",
  );
  assert.match(main, /previewDocumentPage/);
  const api = readFileSync(
    new URL("../../frontend/js/adapters/authoring-api.mjs", import.meta.url),
    "utf8",
  );
  assert.match(api, /preview\.document_page/);
});

test("choosing a source file starts the preview", async (t) => {
  const path = "/drafts/مقاله.md";
  const studioSelection = createStudioSelection();
  const previews = [];
  const noop = () => {};
  let busy = false;
  const { calls } = installTauriFixture(t, { invoke: async () => path });
  const previous = globalThis.document;
  globalThis.document = { body: { dataset: { view: "export" } } };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const { chooseExportSource, openExportSource } = createStudioSourceSelection({
    studioIsBusy: () => busy,
    studioSelection,
    studioPickers: { begin: () => () => true, invalidate: noop },
    hideExportResult: noop,
    exportPreview: { invalidate: noop },
    previewView: { reset: noop, syncSource: noop },
    exportOptions: { setAppearance: noop, setEffectiveTypography: noop, render: noop },
    documentDesign: { show: noop },
    renderSummary: noop,
    renderExportFiles: noop,
    setExportStatus: noop,
    renderStudioDesign: noop,
    $: () => ({ focus: noop }),
    schedulePdfPreview: (delay) => previews.push([studioSelection.current.sourcePath, delay]),
  });
  await chooseExportSource({ currentTarget: { id: "choose-source" } });
  assert.equal(calls[0].command, "pick_publication_source");
  assert.deepEqual(previews, [[path, 0]]);
  busy = true;
  openExportSource("/other.md");
  assert.equal(studioSelection.current.sourcePath, path);
  assert.equal(previews.length, 1);
});

test("the deck restores itself if the webview replaces the frame document", () => {
  // Writing into the initial about:blank is the standard way to own a frame's
  // document, but WebView2, WKWebView and WebKitGTK do not sequence that load
  // identically, and a late navigation would silently discard the deck.
  const deck = readFileSync(
    new URL("../../frontend/js/preview/page-deck.mjs", import.meta.url),
    "utf8",
  );
  assert.match(deck, /function reattach\(\)/);
  assert.match(deck, /frame\.addEventListener\("load", reattach\)/);
  assert.match(deck, /state\.lastPayload/);
  // The check is cheap and idempotent: a document that already has the deck
  // stylesheet is one we wrote.
  assert.match(deck, /getElementById\("pv-deck"\)/);
});
