/**
 * The HTML and LaTeX an export writes, each shown for what it is.
 *
 * A PDF has pages, so the page deck draws pages. An HTML publication has none:
 * it is a web page that reflows to the window it is opened in, so it is drawn
 * here in a frame at the width of a chosen screen, from the composition the
 * exported file is written from. LaTeX is source that a TeX installation
 * typesets; this view shows that source and what compiling it needs, and draws
 * no pages it did not typeset.
 */

import { typesetPreviewMath } from "./math.mjs";
import { sanitizePageHtml } from "./page-deck.mjs";

/** Screen widths the HTML preview offers, in CSS pixels. */
export const HTML_VIEWPORTS = Object.freeze({ wide: 1280, tablet: 820, phone: 390 });

/** Above this many characters the LaTeX source is shown as plain text, uncoloured. */
const MAX_HIGHLIGHTED = 400_000;

const FRAME_CSS = `
html { scrollbar-width: thin; }
a[aria-disabled="true"] { cursor: default; }
.heading-anchor, a.heading-anchor { display: none !important; }
`;

/** The scale that fits a `width`-pixel screen into `available` pixels, never enlarging. */
export function viewportScale(width, available) {
  if (!(width > 0) || !(available > 0)) return 1;
  return Math.min(1, available / width);
}

/**
 * Split LaTeX into comment, command and text runs.
 *
 * Only what helps a reader find their place: commands and comments. A `%`
 * escaped as `\%` is text, not a comment.
 */
export function latexTokens(source) {
  const tokens = [];
  const pattern = /(\\(?:[A-Za-z@]+\*?|.))|((?<!\\)%[^\n]*)/g;
  let last = 0;
  for (const match of String(source).matchAll(pattern)) {
    if (match.index > last) tokens.push({ kind: "text", value: source.slice(last, match.index) });
    tokens.push({ kind: match[1] ? "command" : "comment", value: match[0] });
    last = match.index + match[0].length;
  }
  if (last < source.length) tokens.push({ kind: "text", value: source.slice(last) });
  return tokens;
}

function formatBytes(size, locale) {
  const value = Number(size) || 0;
  const format = (number, unit) =>
    `${new Intl.NumberFormat(locale, { maximumFractionDigits: number < 10 ? 1 : 0 }).format(number)} ${unit}`;
  if (value < 1024) return format(value, "B");
  if (value < 1024 * 1024) return format(value / 1024, "KB");
  return format(value / (1024 * 1024), "MB");
}

export function createPublicationView(host, { t, locale = () => "en", onViewport } = {}) {
  const ownerDocument = host.ownerDocument;
  const root = ownerDocument.createElement("div");
  root.className = "pub-view";
  host.replaceChildren(root);

  const message = ownerDocument.createElement("div");
  message.className = "pub-message";
  message.setAttribute("role", "status");

  const screen = ownerDocument.createElement("div");
  screen.className = "pub-screen";
  const frame = ownerDocument.createElement("iframe");
  frame.className = "pub-frame";
  frame.style.cssText = "display:block;border:0;background:#fff";
  screen.append(frame);

  const latex = ownerDocument.createElement("div");
  latex.className = "pub-latex";

  const state = { kind: "", viewport: "wide", sequence: 0, payload: null };
  let resizeFrame = 0;

  function show(kind) {
    state.kind = kind;
    root.dataset.kind = kind;
    const child = kind === "html" ? screen : kind === "latex" ? latex : message;
    if (root.firstChild !== child || root.childNodes.length !== 1) root.replaceChildren(child);
  }

  function layoutScreen() {
    if (state.kind !== "html") return;
    const width = HTML_VIEWPORTS[state.viewport] || HTML_VIEWPORTS.wide;
    const box = root.getBoundingClientRect();
    // The desk keeps a gutter round the screen, as it does round a sheet.
    const gutter = 24;
    const scale = viewportScale(width, Math.max(1, box.width - gutter * 2));
    const height = Math.max(240, (box.height - gutter * 2) / scale);
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.style.transform = scale < 1 ? `scale(${scale})` : "";
    frame.style.transformOrigin = "top left";
    screen.style.width = `${Math.round(width * scale)}px`;
    screen.style.height = `${Math.round(height * scale)}px`;
    screen.dataset.scaled = String(scale < 1);
  }

  const resize = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(layoutScreen);
  });
  resize.observe(root);

  function frameDocument() {
    const document_ = frame.contentDocument;
    if (!document_) return null;
    if (!document_.getElementById("pub-engine")) {
      document_.open();
      document_.write(
        '<!doctype html><html><head><meta charset="utf-8">' +
          '<style id="pub-engine"></style><style id="pub-frame"></style></head><body></body></html>',
      );
      document_.close();
    }
    return document_;
  }

  async function showHtml(payload, { isCurrent = () => true } = {}) {
    const sequence = ++state.sequence;
    const current = () => sequence === state.sequence && isCurrent();
    state.payload = payload;
    show("html");
    frame.title = t("htmlPreviewFrame");
    layoutScreen();
    const document_ = frameDocument();
    if (!document_) return;
    document_.getElementById("pub-engine").textContent = [
      payload?.css?.fonts || "",
      payload?.css?.pygments || "",
      payload?.css?.style || "",
      payload?.css?.palette || "",
      payload?.css?.layout || "",
      payload?.css?.web || "",
    ].join("\n");
    document_.getElementById("pub-frame").textContent = FRAME_CSS;
    const html = document_.documentElement;
    html.lang = String(payload?.lang || "en");
    html.dir = payload?.direction === "rtl" ? "rtl" : "ltr";
    document_.title = String(payload?.title || "");
    const body = document_.body;
    body.className = String(payload?.body_classes || "");
    body.dir = html.dir;
    const main = document_.createElement("main");
    main.className = "md2pdf-document";
    const article = document_.createElement("article");
    article.className = "md2pdf-article";
    article.append(sanitizePageHtml(document_, payload?.content_html));
    // The preview strips every input from document HTML. Recreate only the reader's
    // fixed radio buttons and switch, using no attributes from the source document.
    const reader = article.querySelector(":scope > .folio-reader");
    if (reader) {
      const choices = reader.querySelectorAll(":scope > [role=radiogroup] > label");
      ["narrow", "standard", "wide"].forEach((value, index) => {
        const input = document_.createElement("input");
        Object.assign(input, { type: "radio", name: "folio-width", value, checked: index === 1 });
        choices[index]?.prepend(input);
      });
      const toggle = document_.createElement("input");
      toggle.type = "checkbox";
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-label", html.lang.startsWith("fa") ? "حالت تیره" : "Dark mode");
      reader.querySelector(":scope > .folio-theme")?.prepend(toggle);
    }
    main.append(article);
    body.replaceChildren(sanitizePageHtml(document_, payload?.watermark_html), main);
    if (payload?.math?.typeset_at_export !== false) {
      await typesetPreviewMath(article, {
        isCurrent: current,
        errorLabel: t("mathRenderFailed"),
      });
    }
  }

  function fact(label, value) {
    const term = ownerDocument.createElement("dt");
    term.textContent = label;
    const detail = ownerDocument.createElement("dd");
    detail.textContent = value;
    return [term, detail];
  }

  function showLatex(payload) {
    state.sequence += 1;
    state.payload = payload;
    show("latex");
    const language = locale();
    const number = new Intl.NumberFormat(language);
    const facts = ownerDocument.createElement("dl");
    facts.className = "pub-latex-facts";
    facts.append(
      ...fact(t("latexCompiler"), "XeLaTeX"),
      ...fact(t("latexLines"), number.format(Number(payload?.lines) || 0)),
      ...fact(t("latexSize"), formatBytes(payload?.size_bytes, language)),
    );
    if (payload?.assets?.length)
      facts.append(...fact(t("latexCompanions"), number.format(payload.assets.length)));

    const needs = ownerDocument.createElement("div");
    needs.className = "pub-latex-needs";
    const list = (label, values) => {
      if (!values?.length) return null;
      const line = ownerDocument.createElement("p");
      const name = ownerDocument.createElement("strong");
      name.textContent = label;
      const items = ownerDocument.createElement("span");
      items.dir = "ltr";
      items.textContent = values.join(", ");
      line.append(name, " ", items);
      return line;
    };
    for (const line of [
      list(t("latexPackages"), payload?.packages),
      list(t("latexFonts"), payload?.fonts),
    ]) {
      if (line) needs.append(line);
    }
    // What the writer could not carry into LaTeX, or decides at compile time.
    for (const warning of payload?.warnings || []) {
      const line = ownerDocument.createElement("p");
      line.className = "pub-latex-warning";
      line.dir = "auto";
      line.textContent = warning;
      needs.append(line);
    }

    const source = ownerDocument.createElement("pre");
    source.className = "pub-latex-source";
    source.dir = "ltr";
    source.tabIndex = 0;
    source.setAttribute("aria-label", t("latexSource"));
    const code = ownerDocument.createElement("code");
    const text = String(payload?.source || "");
    if (text.length > MAX_HIGHLIGHTED) code.textContent = text;
    else {
      const fragment = ownerDocument.createDocumentFragment();
      for (const token of latexTokens(text)) {
        if (token.kind === "text") {
          fragment.append(token.value);
          continue;
        }
        const span = ownerDocument.createElement("span");
        span.className = `pub-tex-${token.kind}`;
        span.textContent = token.value;
        fragment.append(span);
      }
      code.append(fragment);
    }
    source.append(code);
    latex.replaceChildren(facts, needs, source);
  }

  function showMessage(text, details = []) {
    state.sequence += 1;
    state.payload = null;
    show("message");
    const lead = ownerDocument.createElement("p");
    lead.textContent = text;
    message.replaceChildren(lead);
    for (const line of details || []) {
      const detail = ownerDocument.createElement("p");
      detail.className = "pub-message-detail";
      detail.textContent = line;
      message.append(detail);
    }
  }

  function setViewport(name) {
    if (!HTML_VIEWPORTS[name] || name === state.viewport) return;
    state.viewport = name;
    layoutScreen();
    // MathJax measured the old width; laying it out again keeps formulas inside the column.
    onViewport?.(name);
  }

  return {
    showHtml,
    showLatex,
    showMessage,
    setViewport,
    get viewport() {
      return state.viewport;
    },
    get kind() {
      return state.kind;
    },
    get source() {
      return state.kind === "latex" ? String(state.payload?.source || "") : "";
    },
    destroy() {
      resize.disconnect();
      cancelAnimationFrame(resizeFrame);
      state.sequence += 1;
    },
  };
}
