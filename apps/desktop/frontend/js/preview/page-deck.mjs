/**
 * Show the pages printed by the engine. Older runtimes supply HTML, which
 * the deck can still lay out as an approximate preview.
 *
 * The engine hands over the exact composition the exporter prints — cover,
 * contents, body, bibliography, watermark, every stylesheet, the running
 * footer, and the page geometry. This module lays that out as paper: a sheet
 * of the configured size, the configured margins drawn as real margins, and
 * the document flowed across as many pages as it takes.
 *
 * Three decisions carry the fidelity:
 *
 *   - The page is drawn inside a same-origin frame rather than a shadow root.
 *     The engine's stylesheets are written for a whole printed document: the
 *     palette and the type scale are declared on `:root`, and the appearance,
 *     direction and page-break rules are all `body.md2pdf-…` selectors.
 *     Neither selector can match inside a shadow tree, so a shadow-root
 *     preview silently loses the palette, the dark mode, the fonts and the
 *     break rules — which is most of what the preview exists to show.
 *   - The content is measured once, at 1:1 CSS pixels, and each sheet shows a
 *     window onto that single measured flow. Zoom is a transform applied
 *     afterwards, so changing it cannot change where a page ends.
 *   - Where a page ends comes from the computed break rules of the document's
 *     own blocks, so the engine's "contents on its own page" and "every H1
 *     starts a page" appear here without this module knowing they exist.
 */

import {
  currentPageNumber,
  fitPageZoom,
  fitWidthZoom,
  lineSnapper,
  normalizePageGeometry,
  paginate,
  pdfImageWidth,
  stepZoom,
  visiblePageRange,
} from "../core/page-preview.mjs";
import { typesetPreviewMath } from "./math.mjs";

/** Elements that have no business in a preview of a printed page. */
const FORBIDDEN_TAGS =
  "script,iframe,object,embed,link,meta,base,form,input,button,select,textarea,noscript";

/** Sheets kept in the DOM around the viewport; the rest stay blank paper. */
const OVERSCAN_PAGES = 1;
const PDF_PAGE_CACHE = 8;
/** Zoom and resize settle for this long before sharper page images are fetched. */
const SHARPEN_DELAY_MS = 180;
/**
 * How long a new printed preview waits for its visible pages before replacing
 * the old one anyway. Until then the old pages stay on screen, so an edit never
 * flashes blank paper.
 */
const SWAP_WAIT_MS = 2500;

/** Space between sheets, and around the deck, in unscaled pixels. */
const SHEET_GAP = 20;

/**
 * Strip anything active out of engine HTML.
 *
 * The markup is produced by the engine from the user's own document, so the
 * risk is a crafted document rather than a hostile server — but a preview
 * renders untrusted prose, and the cheapest safe posture is to allow no
 * behaviour at all. Inline `style` survives because table alignment and
 * diagram colours live there, and element ids survive because rewriting them
 * breaks the `url(#id)` references Mermaid arrowheads depend on.
 */
export function sanitizePageHtml(ownerDocument, value) {
  const template = ownerDocument.createElement("template");
  template.innerHTML = String(value || "");
  for (const element of template.content.querySelectorAll(FORBIDDEN_TAGS)) element.remove();

  // Publication stylesheets arrive in the CSS payload. Preserve SVG-local
  // styles and inline formatting used by the engine's composed elements.
  for (const style of template.content.querySelectorAll("style")) {
    if (style.namespaceURI === "http://www.w3.org/1999/xhtml") style.remove();
  }
  for (const element of template.content.querySelectorAll("*")) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || ["srcdoc", "srcset", "ping", "formaction"].includes(name)) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (name === "style" && /url\(\s*(?!['"]?data:)/i.test(attribute.value)) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (name === "href" && !attribute.value.startsWith("#")) {
        element.removeAttribute(attribute.name);
        element.setAttribute("aria-disabled", "true");
        continue;
      }
      if (name === "src" && !/^\s*data:/i.test(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  return template.content;
}

/**
 * Line boxes cap: past this the document is long enough that measuring every
 * line costs more than the extra fidelity is worth, and pages fall back to
 * splitting at the margin.
 */
const MAX_MEASURED_LINES = 20_000;

/**
 * Every line box in the flow, as offsets from its top.
 *
 * A printer never cuts through a line of text, so neither should the preview.
 * Where a line of mixed Persian and English actually breaks is something only
 * the layout engine knows, so it is asked directly.
 */
function collectLineTops(root, flowTop) {
  const ownerDocument = root.ownerDocument;
  const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = ownerDocument.createRange();
  const tops = [];
  let node = walker.nextNode();
  while (node) {
    if (node.data && node.data.trim()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.height <= 0) continue;
        tops.push(rect.top - flowTop);
        if (tops.length >= MAX_MEASURED_LINES) return tops;
      }
    }
    node = walker.nextNode();
  }
  return tops;
}

/** Read one block's break rules out of its computed style. */
function blockMetrics(view, element, flowTop) {
  const style = view.getComputedStyle(element);
  const before = `${style.breakBefore || ""} ${style.pageBreakBefore || ""}`;
  const after = `${style.breakAfter || ""} ${style.pageBreakAfter || ""}`;
  const inside = `${style.breakInside || ""} ${style.pageBreakInside || ""}`;
  const box = element.getBoundingClientRect();
  return {
    top: box.top - flowTop,
    height: box.height,
    breakBefore: /\b(page|always|left|right)\b/.test(before),
    breakAfter: /\b(page|always|left|right)\b/.test(after),
    breakInside: /\bavoid\b/.test(inside),
    keepWithNext: /\bavoid\b/.test(after),
  };
}

/**
 * Styling for the paper itself.
 *
 * Loaded after the engine's stylesheets so it can undo the few rules that
 * assume a real printed page: the white document background, and the
 * full-bleed cover's `100vh`, which inside a frame would be the frame rather
 * than the sheet.
 */
const DECK_CSS = `
html.pv-frame {
  height: 100%;
  background: var(--pv-desk, #e5e5e5) !important;
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--pv-scrollbar-thumb, #737373) transparent;
}
@supports not (scrollbar-color: gray transparent) {
  html.pv-frame::-webkit-scrollbar { width: 10px; height: 10px; }
  html.pv-frame::-webkit-scrollbar-track, html.pv-frame::-webkit-scrollbar-corner { background: transparent; }
  html.pv-frame::-webkit-scrollbar-thumb { border: 2px solid transparent; border-radius: 8px; background: var(--pv-scrollbar-thumb, #737373); background-clip: padding-box; }
}
@media (forced-colors: active) { html.pv-frame { scrollbar-width: auto; scrollbar-color: auto; } }
body.pv-frame-body {
  margin: 0 !important;
  min-height: 100%;
  background: transparent !important;
  padding: ${SHEET_GAP}px 0;
}
/* The scaffolding is deliberately physical, never logical: a right-to-left
   document flips the inline-start edge, which would push the scaled deck out
   of its own canvas. Direction belongs to the text on the page, not to the
   paper the page is printed on. */
.pv-canvas { position: relative; margin: 0 auto; direction: ltr; }
.pv-stage { position: absolute; top: 0; left: 0; transform-origin: top left; }
/* The sheet is whatever colour the engine says the paper is. It used to be
   white, with one hard-coded slate for every dark document — so a style whose
   dark page is near-black printed a navy border around its own text area,
   because only the text area carried the document's real background. */
.pv-page {
  position: absolute;
  left: 0;
  width: var(--pv-sheet-w);
  height: var(--pv-sheet-h);
  background: var(--pv-sheet-bg, #ffffff);
  box-shadow: 0 0 0 1px var(--pv-sheet-edge, transparent), 0 2px 12px rgba(0, 0, 0, 0.22);
  overflow: hidden;
}
/* The window cuts the flow where the page breaks, top and bottom. Across, it spans the
   sheet and the flow sits inside the side margins: printed content that overflows its
   measure runs into the margin on paper too, and an outline drawn around a full-width
   block must not be cut off at the text edge. */
.pv-window {
  position: absolute;
  overflow: hidden;
  top: var(--pv-margin-top);
  bottom: var(--pv-margin-bottom);
  left: 0;
  right: 0;
}
.pv-flow { position: absolute; left: var(--pv-margin-x); right: var(--pv-margin-x); top: 0; }
/* The exporter prints the cover full bleed as its own PDF: no margin box, no
   running footer, no page furniture. */
.pv-page[data-kind="cover"] .pv-window { inset: 0; }
.pv-page[data-kind="cover"] .pv-flow { left: 0; right: 0; }
.pv-page[data-rendered="true"] .pv-window { inset: 0; }
.pv-page[data-rendered="true"] .pv-flow { left: 0; right: 0; bottom: 0; }
.pv-destination {
  position: absolute; display: block; border: 0; padding: 0; margin: 0;
  background: transparent; cursor: pointer; border-radius: 2px;
}
.pv-destination:hover, .pv-destination:focus-visible {
  outline: 2px solid Highlight; outline-offset: 1px;
}
.pv-pdf-image { display: block; width: 100%; height: 100%; }
/* A page arriving on blank paper fades in; an image replacing another (a new
   revision, a sharper zoom) swaps in place without one. */
.pv-pdf-image--enter { animation: pv-page-in 180ms cubic-bezier(0.2, 0, 0, 1) both; }
@keyframes pv-page-in { from { opacity: 0; } }
html[data-reduced-motion="reduce"] .pv-pdf-image--enter { animation: none; }
.pv-flow > .md2pdf-document { margin: 0; }
.pv-footer {
  position: absolute;
  left: var(--pv-margin-x);
  right: var(--pv-margin-x);
  bottom: 0;
  height: var(--pv-margin-bottom);
  display: flex;
  align-items: center;
  overflow: hidden;
}
.pv-footer > * { width: 100%; }
.pv-watermark { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.pv-guide {
  position: absolute;
  top: var(--pv-margin-top);
  bottom: var(--pv-margin-bottom);
  left: var(--pv-margin-x);
  right: var(--pv-margin-x);
  border: 1px dashed rgba(161, 151, 134, 0.7);
  pointer-events: none;
  display: none;
}
body[data-guides="true"] .pv-page:not([data-kind="cover"]) .pv-guide { display: block; }
.pv-number {
  position: absolute;
  right: 8px;
  top: 8px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.62);
  color: #ffffff;
  font: 600 9.5px/1.7 system-ui, sans-serif;
  direction: ltr;
  opacity: 0;
  transition: opacity 120ms ease;
}
.pv-page:hover .pv-number { opacity: 1; }
.pv-measure {
  position: fixed;
  top: 0;
  left: 0;
  z-index: -1;
  visibility: hidden;
  pointer-events: none;
  width: var(--pv-content-w);
}
/* The notes sit on the desk, not on a page, so they take the desk's ink.
   They used to be paper-coloured unconditionally, which was legible only
   because the desk was a dark grey; on the light desk the same text washed
   out to roughly 1.4:1. */
.pv-note {
  margin: 0;
  padding: 40px 20px 0;
  color: var(--pv-note-ink, #111111);
  font: 12.5px/1.75 system-ui, sans-serif;
  text-align: center;
}
.pv-note-details {
  margin: 16px auto 40px;
  padding: 0;
  max-width: 52ch;
  list-style: none;
  color: var(--pv-note-muted, #6b6b6b);
  font: 12px/1.6 system-ui, sans-serif;
}
.pv-note-details li {
  margin-top: 8px;
  padding: 8px 12px;
  border-inline-start: 2px solid var(--pv-accent, #737373);
  border-radius: 3px;
  background: var(--pv-note-surface, rgba(17, 17, 17, 0.05));
  text-align: start;
  overflow-wrap: anywhere;
}
.md2pdf-cover-full-bleed .md2pdf-document,
.md2pdf-cover-full-bleed .md2pdf-article,
.md2pdf-cover-full-bleed .md2pdf-cover { min-height: var(--pv-sheet-h) !important; }
.md2pdf-watermark { position: absolute !important; inset: 0 !important; }
/* Heading anchors are an authoring affordance; printed paper has none. */
.heading-anchor, a.heading-anchor { display: none !important; }
/* What the editor has selected. An outline, never a border or padding: marking
   a block must not move a single line of the page it marks. The colour is fixed
   rather than the interface accent, which is near-white in the dark theme and
   would vanish on white paper. */
.pv-revealed {
  outline: 2px solid #0070f3;
  outline-offset: 6px;
  border-radius: 3px;
  animation: pv-reveal-in 220ms cubic-bezier(0.2, 0, 0, 1) both;
}
@keyframes pv-reveal-in { from { outline-color: transparent; } }
html[data-reduced-motion="reduce"] .pv-revealed { animation: none; }
@media (forced-colors: active) { .pv-revealed { outline-color: Highlight; } }
img, svg { max-width: 100%; }
`;

const BLANK_DOCUMENT =
  '<!doctype html><html class="pv-frame"><head><meta charset="utf-8">' +
  '<style id="pv-engine"></style><style id="pv-deck"></style></head>' +
  '<body class="pv-frame-body"></body></html>';

/**
 * Mount a page deck inside `host`.
 *
 * The frame is created once and reused; each render replaces its stylesheets
 * and sheets rather than the frame, so scroll position and zoom survive
 * changing a single option — which is the whole point of a live preview.
 */
export function createPageDeck(
  host,
  { onState, loadPdfPage, onPdfPageError, onContentClick } = {},
) {
  const frame = document.createElement("iframe");
  frame.className = "pv-frame-element";
  frame.setAttribute("title", host.getAttribute("aria-label") || "PDF preview");
  // Sized here rather than in the application stylesheet: the frame's own box
  // is what "fit width" measures, so the deck cannot afford to inherit a
  // default 300×150 replaced-element size if a rule is ever missed.
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:transparent";
  // An `about:blank` frame written into from here, rather than `srcdoc`: it is
  // same-origin without argument, and no content-security policy has to be
  // widened to permit it.
  host.replaceChildren(frame);

  const state = {
    drawSequence: 0,
    ready: false,
    geometry: normalizePageGeometry({}),
    pages: [],
    zoom: 1,
    zoomMode: "auto",
    guides: false,
    source: null,
    coverSource: null,
    footerSource: null,
    watermarkSource: null,
    pdf: null,
    sheets: [],
    pitch: 0,
    frameRequest: 0,
    pending: null,
    // Kept so the deck can be restored if the frame's document is replaced.
    lastPayload: null,
    lastMessage: null,
    lastDetails: [],
  };

  const view = () => frame.contentWindow;
  const doc = () => frame.contentDocument;
  const scroller = () => doc()?.scrollingElement || doc()?.documentElement || null;

  // The desk follows the interface even when the paper uses another palette.
  function syncDeskTheme() {
    const root = doc()?.documentElement;
    const owner = host.ownerDocument;
    if (!root || !owner?.defaultView) return;
    const styles = owner.defaultView.getComputedStyle(host);
    const tokens = {
      "--pv-desk": "--export-desk",
      "--pv-sheet-edge": "--ui-border",
      "--pv-note-ink": "--ui-text",
      "--pv-note-muted": "--ui-muted",
      "--pv-note-surface": "--ui-panel-muted",
      "--pv-scrollbar-thumb": "--ui-scrollbar-thumb",
      "--pv-accent": "--ui-accent",
    };
    for (const [target, source] of Object.entries(tokens)) {
      const value = styles.getPropertyValue(source).trim();
      if (value) root.style.setProperty(target, value);
    }
    // The app resolves its motion preference (including "follow the system")
    // onto its root; the frame is a separate document and follows the same.
    const motion = owner.documentElement.dataset.reducedMotion;
    if (motion) root.dataset.reducedMotion = motion;
    else delete root.dataset.reducedMotion;
  }
  const themeObserver = new MutationObserver(syncDeskTheme);
  themeObserver.observe(host.ownerDocument.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-accent", "data-reduced-motion", "style", "class"],
  });

  function publish() {
    const box = scroller();
    onState?.({
      pageCount: state.sheets.length,
      currentPage: box
        ? currentPageNumber(
            box.scrollTop,
            box.clientHeight,
            state.pitch * state.zoom,
            state.sheets.length,
          )
        : 1,
      zoom: state.zoom,
      zoomMode: state.zoomMode,
      guides: state.guides,
    });
  }

  const devicePixels = () => view()?.devicePixelRatio || globalThis.devicePixelRatio || 1;
  const wantedImageWidth = (geometry = state.geometry, zoom = state.zoom) =>
    pdfImageWidth(geometry.widthPx, zoom, devicePixels());

  /** A page image at least `width` wide: the cached one if it is sharp enough. */
  function pdfPageEntry(pdf, number, width, isWanted) {
    const cached = pdf.images.get(number);
    const entry =
      cached && cached.width >= width
        ? cached
        : { width, request: loadPdfPage(pdf.id, number, isWanted, width) };
    pdf.images.delete(number);
    pdf.images.set(number, entry);
    if (pdf.images.size > PDF_PAGE_CACHE) pdf.images.delete(pdf.images.keys().next().value);
    return entry;
  }

  /** Decode off-screen, so putting the image on a sheet never shows it half-drawn. */
  async function decodedPageImage(ownerDocument, png) {
    const image = ownerDocument.createElement("img");
    image.className = "pv-pdf-image";
    image.alt = "";
    image.decoding = "async";
    image.src = `data:image/png;base64,${png}`;
    if (typeof image.decode === "function") await image.decode().catch(() => {});
    return image;
  }

  function placePdfPage(sheet, image, links = []) {
    const owner = sheet.flow.ownerDocument;
    const buttons = links.map(({ rect, page, top }) => {
      const button = owner.createElement("button");
      button.type = "button";
      button.className = "pv-destination";
      const fa = host.ownerDocument.documentElement.lang === "fa";
      button.setAttribute("aria-label", fa ? `رفتن به صفحهٔ ${page}` : `Go to page ${page}`);
      const [left, y, width, height] = rect;
      Object.assign(button.style, {
        left: `${left * 100}%`,
        top: `${y * 100}%`,
        width: `${width * 100}%`,
        height: `${height * 100}%`,
      });
      button.onclick = (event) => {
        event.stopPropagation();
        const box = scroller();
        if (!box) return;
        box.scrollTop = ((page - 1) * state.pitch + top * state.geometry.heightPx) * state.zoom;
        materialise();
        const target = state.sheets[page - 1]?.flow;
        if (target) {
          target.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
      };
      return button;
    });
    sheet.flow.replaceChildren(image, ...buttons);
  }

  function showPdfPage(sheet) {
    const pdf = state.pdf;
    const number = sheet.number;
    const entry = pdfPageEntry(
      pdf,
      number,
      wantedImageWidth(),
      () => state.pdf === pdf && sheet.filled,
    );
    const current = () => state.pdf === pdf && sheet.filled;
    return entry.request
      .then(async ({ png_base64: png, links }) => {
        if (!png && pdf.images.get(number) === entry) pdf.images.delete(number);
        if (!current()) return;
        if (!png) throw new Error("The engine returned an empty PDF preview page.");
        // A sharper image for this sheet may already have arrived.
        if ((sheet.imageWidth || 0) >= entry.width) return;
        const image = await decodedPageImage(sheet.flow.ownerDocument, png);
        if (!current() || (sheet.imageWidth || 0) >= entry.width) return;
        if (!sheet.imageWidth && !sheet.replacing) image.classList.add("pv-pdf-image--enter");
        sheet.imageWidth = entry.width;
        placePdfPage(sheet, image, links);
      })
      .catch(() => {
        if (pdf.images.get(number) === entry) pdf.images.delete(number);
        // A failed upgrade leaves the image already on the sheet in place.
        if (current() && !sheet.imageWidth) onPdfPageError?.(pdf.id);
        return false;
      });
  }

  let sharpenTimer = 0;
  /** Once zoom or size settles, fetch sharper images for sheets now shown larger. */
  function scheduleSharpen() {
    if (!state.pdf) return;
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(() => {
      sharpenTimer = 0;
      if (!state.pdf) return;
      const width = wantedImageWidth();
      for (const sheet of state.sheets) {
        if (sheet.filled && (sheet.imageWidth || 0) < width) showPdfPage(sheet);
      }
    }, SHARPEN_DELAY_MS);
  }

  /** Attach or drop page contents so a long document stays light. */
  function materialise() {
    const box = scroller();
    if (!box || !state.sheets.length) return;
    const { first, last } = visiblePageRange(
      box.scrollTop,
      box.clientHeight,
      state.pitch * state.zoom,
      state.sheets.length,
      OVERSCAN_PAGES,
    );
    const loading = [];
    for (let index = 0; index < state.sheets.length; index += 1) {
      const sheet = state.sheets[index];
      const wanted = index >= first && index <= last;
      if (wanted === sheet.filled) continue;
      sheet.filled = wanted;
      if (!wanted) {
        sheet.flow.replaceChildren();
        sheet.imageWidth = 0;
        continue;
      }
      if (state.pdf) {
        loading.push(showPdfPage(sheet));
        continue;
      }
      const source = sheet.kind === "cover" ? state.coverSource : state.source;
      if (!source) continue;
      sheet.flow.append(source.cloneNode(true));
      sheet.flow.style.transform = `translateY(${-sheet.offset}px)`;
    }
    publish();
    return loading;
  }

  function onScroll() {
    if (state.frameRequest) return;
    const raf = view()?.requestAnimationFrame || globalThis.requestAnimationFrame;
    state.frameRequest = raf.call(view() || globalThis, () => {
      state.frameRequest = 0;
      materialise();
    });
  }

  function applyZoom() {
    const document_ = doc();
    if (!document_) return;
    const canvas = document_.querySelector(".pv-canvas");
    const stage = document_.querySelector(".pv-stage");
    if (!canvas || !stage) return;
    const height = state.pitch * state.sheets.length;
    stage.style.width = `${state.geometry.widthPx}px`;
    stage.style.height = `${height}px`;
    stage.style.transform = `scale(${state.zoom})`;
    // The transform does not change layout, so the scrollable box has to be
    // told the scaled size or long documents cannot be scrolled to the end.
    canvas.style.width = `${state.geometry.widthPx * state.zoom}px`;
    canvas.style.height = `${Math.max(0, height - SHEET_GAP) * state.zoom}px`;
  }

  function pagePosition() {
    const stride = state.pitch * state.zoom;
    return state.sheets.length && stride > 0 ? (scroller()?.scrollTop ?? 0) / stride : 0;
  }

  function restorePagePosition(position) {
    const box = scroller();
    if (box) box.scrollTop = position * state.pitch * state.zoom;
  }

  /** The zoom the current mode gives a deck of `geometry` in the frame as it is now. */
  function fittedZoom(geometry, hasCover) {
    const box = scroller();
    if (!box) return state.zoom;
    const fitCover = state.zoomMode === "auto" && hasCover;
    if (!fitCover && (state.zoomMode === "auto" || state.zoomMode === "fit-width")) {
      const zoom = fitWidthZoom(box.clientWidth, geometry.widthPx, SHEET_GAP * 2);
      return state.zoomMode === "auto" ? Math.min(1, zoom) : zoom;
    }
    if (fitCover || state.zoomMode === "fit-page") {
      return fitPageZoom(box.clientWidth, box.clientHeight, geometry, SHEET_GAP * 2);
    }
    return state.zoom;
  }

  function recomputeFit(position = pagePosition()) {
    if (!scroller()) return;
    state.zoom = fittedZoom(state.geometry, Boolean(state.coverSource || state.pdf?.hasCover));
    applyZoom();
    restorePagePosition(position);
  }

  /**
   * Fetch and decode the pages a new printed preview will show first.
   *
   * Called while the previous revision is still on screen: it stays there until
   * these are ready (or `SWAP_WAIT_MS` passes), so editing a setting never
   * blanks the deck. Returns decoded images by page number.
   */
  async function prepareVisiblePages(pdf, geometry, position, isWanted) {
    const box = scroller();
    const document_ = doc();
    if (!box || !document_) return new Map();
    const zoom = fittedZoom(geometry, Boolean(pdf.hasCover));
    const stride = (geometry.heightPx + SHEET_GAP) * zoom;
    const { first, last } = visiblePageRange(
      position * stride,
      box.clientHeight,
      stride,
      pdf.pageCount,
      0,
    );
    const width = wantedImageWidth(geometry, zoom);
    const jobs = [];
    for (let index = first; index <= last; index += 1) {
      const number = index + 1;
      const entry = pdfPageEntry(pdf, number, width, isWanted);
      jobs.push(
        entry.request
          .then(async ({ png_base64: png, links }) =>
            png ? [number, { width, links, image: await decodedPageImage(document_, png) }] : null,
          )
          .catch(() => null),
      );
    }
    let timer = 0;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve([]), SWAP_WAIT_MS);
    });
    const ready = await Promise.race([Promise.all(jobs), timeout]);
    clearTimeout(timer);
    return new Map(ready.filter(Boolean));
  }

  const resize =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          recomputeFit();
          materialise();
          scheduleSharpen();
        })
      : null;
  resize?.observe(host);

  function buildSheets(stage) {
    const document_ = doc();
    stage.replaceChildren();
    state.sheets = [];
    state.pitch = state.geometry.heightPx + SHEET_GAP;

    const makeSheet = (kind, offset, number) => {
      const page = document_.createElement("div");
      page.className = "pv-page";
      page.dataset.kind = kind;
      if (state.pdf) page.dataset.rendered = "true";
      page.style.top = `${state.sheets.length * state.pitch}px`;

      if (kind !== "cover" && state.watermarkSource) {
        const watermark = document_.createElement("div");
        watermark.className = "pv-watermark";
        watermark.append(state.watermarkSource.cloneNode(true));
        page.append(watermark);
      }

      const window_ = document_.createElement("div");
      window_.className = "pv-window";
      const flow = document_.createElement("div");
      flow.className = "pv-flow";
      window_.append(flow);
      page.append(window_);

      if (kind !== "cover") {
        const guide = document_.createElement("div");
        guide.className = "pv-guide";
        page.append(guide);
        if (state.footerSource) {
          const footer = document_.createElement("div");
          footer.className = "pv-footer";
          footer.append(state.footerSource.cloneNode(true));
          page.append(footer);
        }
      }

      const badge = document_.createElement("span");
      badge.className = "pv-number";
      badge.textContent = String(number);
      page.append(badge);

      stage.append(page);
      state.sheets.push({ kind, offset, number, flow, page, filled: false });
    };

    if (state.pdf) {
      for (let number = 1; number <= state.pdf.pageCount; number += 1) {
        makeSheet(number === 1 && state.pdf.hasCover ? "cover" : "content", 0, number);
      }
      return;
    }

    let number = 1;
    if (state.coverSource) makeSheet("cover", 0, number++);
    for (const offset of state.pages) makeSheet("content", offset, number++);

    // The running footer numbers printed sheets, and the cover carries none —
    // exactly how the merged PDF is numbered.
    const total = state.sheets.length;
    let printed = 0;
    for (const sheet of state.sheets) {
      printed += 1;
      if (sheet.kind === "cover") continue;
      for (const node of sheet.page.querySelectorAll(".pv-footer .pageNumber")) {
        node.textContent = String(printed);
      }
      for (const node of sheet.page.querySelectorAll(".pv-footer .totalPages")) {
        node.textContent = String(total);
      }
    }
  }

  function configureFrame(document_, payload, geometry) {
    document_.getElementById("pv-engine").textContent = [
      payload?.css?.fonts || "",
      payload?.css?.pygments || "",
      payload?.css?.style || "",
      payload?.css?.palette || "",
      payload?.css?.layout || "",
    ].join("\n");
    document_.getElementById("pv-deck").textContent = DECK_CSS;

    const root = document_.documentElement;
    root.className = "pv-frame";
    root.lang = String(payload?.lang || "en");
    root.dir = payload?.direction === "rtl" ? "rtl" : "ltr";

    const body = document_.body;
    // The cover's only extra class is the full-bleed marker; carrying it on the
    // shared body lets the cover sheet style itself, and the deck stylesheet
    // stops it reaching the content pages.
    const coverClasses = String(payload?.cover?.body_classes || "")
      .split(/\s+/)
      .filter((name) => name === "md2pdf-cover-full-bleed");
    body.className = ["pv-frame-body", payload?.body_classes || "", ...coverClasses]
      .join(" ")
      .trim();
    body.dataset.guides = String(state.guides);
    body.style.setProperty("--pv-sheet-bg", geometry.background);
    body.style.setProperty("--pv-sheet-w", `${geometry.widthPx}px`);
    body.style.setProperty("--pv-sheet-h", `${geometry.heightPx}px`);
    body.style.setProperty("--pv-margin-top", `${geometry.marginTopPx}px`);
    body.style.setProperty("--pv-margin-bottom", `${geometry.marginBottomPx}px`);
    body.style.setProperty("--pv-margin-x", `${geometry.marginXPx}px`);
    body.style.setProperty("--pv-content-w", `${geometry.contentWidthPx}px`);
    return body;
  }

  async function draw(payload, isCurrent = () => true) {
    const sequence = ++state.drawSequence;
    const document_ = doc();
    const window_ = view();
    if (!document_ || !window_ || !isCurrent()) return;

    if (payload?.pdf_id && payload.pdf_id === state.pdf?.id && state.sheets.length) {
      // The engine has revalidated the source and kept the same print artifact.
      // Keep decoded pages and the user's position instead of repainting the same PDF.
      state.lastPayload = payload;
      // Scrolling while validation was pending may have filled the slot before a
      // raster was available. Revisit only those slots; decoded images stay put.
      for (const sheet of state.sheets) {
        if (!sheet.imageWidth) sheet.filled = false;
      }
      const loading = await Promise.all(materialise() || []);
      if (loading.includes(false)) throw new Error("A PDF preview page could not be loaded.");
      return;
    }

    const geometry = normalizePageGeometry(payload?.page);
    let prepared = new Map();
    let pdfPosition = 0;
    let pdf = null;
    if (payload?.pdf_id) {
      pdfPosition = pagePosition();
      pdf = {
        id: payload.pdf_id,
        hasCover: payload.has_cover,
        pageCount: payload.page_count,
        images: new Map(),
      };
      // Replacing a printed deck: keep it on screen until the new one has
      // something to show in its place.
      if (state.pdf && state.sheets.length) {
        prepared = await prepareVisiblePages(
          pdf,
          geometry,
          pdfPosition,
          () => sequence === state.drawSequence && isCurrent(),
        );
        if (sequence !== state.drawSequence || document_ !== doc() || !isCurrent()) return;
      }
    }
    const body = configureFrame(document_, payload, geometry);
    const canvas = document_.createElement("div");
    canvas.className = "pv-canvas";
    const stage = document_.createElement("div");
    stage.className = "pv-stage";
    canvas.append(stage);

    if (pdf) {
      state.pdf = pdf;
      state.coverSource = null;
      state.source = null;
      state.footerSource = null;
      state.watermarkSource = null;
      state.geometry = geometry;
      state.lastPayload = payload;
      state.lastMessage = null;
      state.lastDetails = [];
      body.replaceChildren(canvas);
      buildSheets(stage);
      for (const sheet of state.sheets) sheet.replacing = prepared.size > 0;
      recomputeFit(pdfPosition);
      const loading = materialise() || [];
      // Pages prepared off-screen go on in the same frame as the new deck.
      for (const sheet of state.sheets) {
        const ready = sheet.filled && prepared.get(sheet.number);
        if (!ready) continue;
        sheet.imageWidth = ready.width;
        placePdfPage(sheet, ready.image, ready.links);
      }
      const loaded = await Promise.all(loading);
      if (loaded.includes(false)) throw new Error("A PDF preview page could not be loaded.");
      return;
    }

    const measure = document_.createElement("div");
    measure.className = "pv-measure";
    const flowRoot = document_.createElement("main");
    flowRoot.className = "md2pdf-document";
    const article = document_.createElement("article");
    article.className = "md2pdf-article";
    article.append(sanitizePageHtml(document_, payload?.content_html));
    flowRoot.append(article);
    measure.append(flowRoot);
    body.append(measure);
    const current = () => sequence === state.drawSequence && document_ === doc() && isCurrent();

    // Typeset before measuring page breaks: an integral or matrix changes the
    // line height. The very same offline component also renders Split/Read.
    try {
      if (payload?.math?.typeset_at_export !== false) {
        await typesetPreviewMath(article, { isCurrent: current });
      }
      if (!current()) return;
      await document_.fonts?.ready;
      await Promise.all(
        [...article.querySelectorAll("img")].map((image) =>
          typeof image.decode === "function" ? image.decode().catch(() => {}) : Promise.resolve(),
        ),
      );
      if (!current()) return;

      const flowTop = article.getBoundingClientRect().top;
      const blocks = [];
      for (const child of article.children) {
        if (typeof child.getBoundingClientRect !== "function") continue;
        blocks.push(blockMetrics(window_, child, flowTop));
      }
      const total = article.getBoundingClientRect().height;
      state.pdf = null;
      let snap;
      state.pages = paginate(blocks, geometry.contentHeightPx, total, {
        snap: (point) => (snap ??= lineSnapper(collectLineTops(article, flowTop)))(point),
      });
      state.source = flowRoot.cloneNode(true);

      if (payload?.cover?.html) {
        const coverRoot = document_.createElement("main");
        coverRoot.className = "md2pdf-document";
        const coverArticle = document_.createElement("article");
        coverArticle.className = "md2pdf-article";
        coverArticle.append(sanitizePageHtml(document_, payload.cover.html));
        coverRoot.append(coverArticle);
        state.coverSource = coverRoot;
      } else {
        state.coverSource = null;
      }

      const wrap = (html) => {
        const holder = document_.createElement("div");
        holder.append(sanitizePageHtml(document_, html));
        return holder;
      };
      state.watermarkSource = payload?.watermark_html ? wrap(payload.watermark_html) : null;
      state.footerSource =
        payload?.footer?.enabled && payload.footer.html ? wrap(payload.footer.html) : null;

      const position = pagePosition();
      state.geometry = geometry;
      state.lastPayload = payload;
      state.lastMessage = null;
      state.lastDetails = [];
      body.replaceChildren(canvas);
      buildSheets(stage);
      recomputeFit(position);
      materialise();
    } finally {
      measure.remove();
    }
  }

  function showMessageNow(text, details) {
    state.drawSequence += 1;
    const document_ = doc();
    if (!document_) return;
    const lines = (Array.isArray(details) ? details : []).map(String).filter(Boolean);
    state.lastMessage = String(text || "");
    state.lastDetails = lines;
    state.lastPayload = null;
    document_.getElementById("pv-engine").textContent = "";
    document_.getElementById("pv-deck").textContent = DECK_CSS;
    document_.documentElement.className = "pv-frame";
    document_.body.className = "pv-frame-body";
    state.sheets = [];
    state.pages = [];
    state.source = null;
    state.pdf = null;
    const note = document_.createElement("p");
    note.className = "pv-note";
    note.textContent = String(text || "");
    const nodes = [note];
    if (lines.length) {
      const list = document_.createElement("ul");
      list.className = "pv-note-details";
      // `dir="auto"` because a diagnostic quotes the document, and a Persian
      // document's citation keys and headings arrive mixed with Latin codes.
      list.dir = "auto";
      for (const line of lines) {
        const item = document_.createElement("li");
        item.textContent = line;
        list.append(item);
      }
      nodes.push(list);
    }
    document_.body.replaceChildren(...nodes);
    publish();
  }

  function attach() {
    const window_ = view();
    const document_ = doc();
    if (!window_ || !document_ || state.ready) return;
    document_.open();
    document_.write(BLANK_DOCUMENT);
    document_.close();
    syncDeskTheme();
    state.ready = true;
    window_.addEventListener("scroll", onScroll, { passive: true });
    if (onContentClick) document_.addEventListener("click", onContentClick);
    const pending = state.pending;
    state.pending = null;
    if (pending?.kind === "payload") {
      Promise.resolve(draw(pending.value, pending.isCurrent)).then(pending.resolve, pending.reject);
    } else if (pending?.kind === "message") showMessageNow(pending.value, pending.details);
  }

  /**
   * Re-establish the frame if the engine replaces its document under us.
   *
   * Writing into the initial `about:blank` is the standard way to own a frame's
   * document, but the three webviews this app ships on — WebView2, WKWebView
   * and WebKitGTK — do not all sequence that initial load identically, and a
   * late navigation would silently discard the deck. Rather than assume, the
   * last payload is kept and redrawn whenever the frame reports a load it did
   * not get from us.
   */
  function reattach() {
    if (!state.ready) {
      attach();
      return;
    }
    const document_ = doc();
    if (!document_ || document_.getElementById("pv-deck")) return;
    state.ready = false;
    attach();
    if (state.lastPayload) draw(state.lastPayload);
    else if (state.lastMessage !== null) showMessageNow(state.lastMessage, state.lastDetails);
  }

  // A frame with no source is already an about:blank document by the time it is
  // in the tree; the load listener only covers engines that disagree.
  attach();
  frame.addEventListener("load", reattach);

  return {
    /** Draw a `preview.document_page` payload. */
    render(payload, { isCurrent } = {}) {
      if (!state.ready) {
        state.pending?.resolve?.(false);
        return new Promise((resolve, reject) => {
          state.pending = { kind: "payload", value: payload, isCurrent, resolve, reject };
        });
      }
      return draw(payload, isCurrent);
    },

    /**
     * Show a short message instead of a document.
     *
     * `details` carries the engine's own diagnostics — the lines that say which
     * citation key or heading is at fault. Without them the panel can only
     * report that something failed, which is not something a user can act on.
     */
    showMessage(text, details) {
      if (!state.ready) {
        state.pending?.resolve?.(false);
        state.pending = { kind: "message", value: text, details };
        return;
      }
      showMessageNow(text, details);
    },

    zoomBy(direction) {
      const position = pagePosition();
      state.zoomMode = "manual";
      state.zoom = stepZoom(state.zoom, direction);
      applyZoom();
      restorePagePosition(position);
      materialise();
      scheduleSharpen();
    },

    setZoomMode(mode) {
      state.zoomMode = mode === "fit-page" ? "fit-page" : "fit-width";
      recomputeFit();
      materialise();
      scheduleSharpen();
    },

    toggleGuides(force) {
      state.guides = force === undefined ? !state.guides : Boolean(force);
      const body = doc()?.body;
      if (body) body.dataset.guides = String(state.guides);
      publish();
    },

    goToPage(number) {
      const box = scroller();
      if (!box || !state.sheets.length) return;
      const index = Math.min(Math.max(1, Math.trunc(Number(number) || 1)), state.sheets.length) - 1;
      box.scrollTop = index * state.pitch * state.zoom;
      materialise();
    },

    /**
     * Mark the first element matching `selector` on the pages and, unless `scroll` is false,
     * bring it into view. Returns the 1-based page it starts on, or 0 when nothing matches.
     *
     * The mark goes on the measured source too, so sheets drawn later carry it. Only drawn
     * documents can be marked: a printed (PDF image) deck has no elements to find.
     */
    reveal(selector, { scroll = true } = {}) {
      const document_ = doc();
      if (!document_ || state.pdf || !state.source) return 0;
      const roots = [state.source, ...state.sheets.map((sheet) => sheet.flow)];
      for (const root of roots) {
        for (const node of root.querySelectorAll(".pv-revealed")) {
          node.classList.remove("pv-revealed");
        }
      }
      let target = null;
      try {
        target = selector ? state.source.querySelector(selector) : null;
      } catch {
        return 0;
      }
      if (!target) return 0;
      target.classList.add("pv-revealed");
      let shown = null;
      for (const sheet of state.sheets) {
        if (sheet.kind === "cover" || !sheet.filled) continue;
        const copy = sheet.flow.querySelector(selector);
        copy?.classList.add("pv-revealed");
        shown ||= copy && { sheet, copy };
      }
      if (!shown) return 0;
      // Every sheet holds the whole flow shifted up by its own offset, so the element's
      // distance from the top of the flow is the same on all of them.
      const flowRoot = shown.sheet.flow.firstElementChild;
      const top =
        (shown.copy.getBoundingClientRect().top - flowRoot.getBoundingClientRect().top) /
        (state.zoom || 1);
      const content = state.sheets.filter((sheet) => sheet.kind !== "cover");
      let sheet = content[0];
      for (const candidate of content) if (candidate.offset <= top + 1) sheet = candidate;
      const box = scroller();
      if (scroll && box) {
        const sheetTop = state.sheets.indexOf(sheet) * state.pitch;
        const y = (sheetTop + state.geometry.marginTopPx + top - sheet.offset) * state.zoom;
        if (y < box.scrollTop || y > box.scrollTop + box.clientHeight - 48) {
          const reduce = document_.documentElement.dataset.reducedMotion === "reduce";
          box.scrollTo({ top: Math.max(0, y - 24), behavior: reduce ? "auto" : "smooth" });
        }
      }
      return sheet.number;
    },

    get pageCount() {
      return state.sheets.length;
    },

    destroy() {
      state.drawSequence += 1;
      clearTimeout(sharpenTimer);
      themeObserver.disconnect();
      view()?.removeEventListener("scroll", onScroll);
      if (onContentClick) doc()?.removeEventListener("click", onContentClick);
      resize?.disconnect();
      frame.remove();
    },
  };
}
