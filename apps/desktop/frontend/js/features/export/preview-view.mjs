import { diagnosticLines } from "../../core/diagnostics.mjs";
import { createPageDeck } from "../../preview/page-deck.mjs";
import { HTML_VIEWPORTS, createPublicationView } from "../../preview/publication-view.mjs";

export function createStudioPreviewView({
  root,
  t,
  getLocale,
  getSelection,
  loadPage,
  isDirty,
  isCurrent,
  markClean,
  errorPayload,
  onRetry,
  notify,
}) {
  const query = (selector) => root.querySelector(selector);
  const pages = query("#export-preview");
  const publication = query("#export-publication");
  const retry = query("#export-preview-retry");
  const viewportButtons = [...root.querySelectorAll(".preview-viewports [data-viewport]")];
  let deck;
  let publicationView;
  let stateKey = "";
  let notePayload = null;
  let currentPage = 0;
  let binding;

  function setState(key) {
    stateKey = key;
    query("#export-preview-state").textContent = key ? t(key) : "";
    if (key !== "previewFailedShort" && root.ownerDocument.activeElement === retry)
      query("#export-preview-title").focus({ preventScroll: true });
    retry.hidden = key !== "previewFailedShort";
  }

  function renderNote(payload) {
    notePayload = payload;
    const lines = [];
    if (payload?.format === "html") {
      const width = HTML_VIEWPORTS[publicationView?.viewport] || HTML_VIEWPORTS.wide;
      lines.push(t("htmlPreviewPublication").replace("%s", String(width)));
    } else if (payload?.format === "latex") lines.push(t("latexPreviewSource"));
    else if (payload && getSelection().format === "html") lines.push(t("htmlPreviewLayout"));
    else if (payload && !payload.pdf_id) lines.push(t("previewPaginationApproximate"));
    if (payload?.degraded) lines.push(t("previewEngineOutdated"));
    query("#export-preview-note").hidden = lines.length === 0;
    query("#export-preview-note-copy").textContent = lines.join(" · ");
  }

  function syncSource() {
    const { sourcePath, draftId } = getSelection();
    const hasSource = Boolean(sourcePath);
    query("#export-preview-empty").hidden = hasSource;
    const help = query("#export-empty-help");
    help.dataset.i18n = draftId ? "exportPreviewDraftHelp" : "exportPreviewEmptyHelp";
    help.textContent = t(help.dataset.i18n);
    query("#preview-use-draft").hidden = !draftId;
    pages.setAttribute("aria-hidden", String(!hasSource));
    pages.querySelector("iframe")?.setAttribute("tabindex", hasSource ? "0" : "-1");
    return hasSource;
  }

  function renderToolbar({ pageCount, currentPage: selected, zoom, zoomMode, guides }) {
    currentPage = selected;
    const hasPages = Boolean(pageCount);
    query("#preview-zoom-level").textContent = hasPages ? Math.round((zoom || 1) * 100) + "%" : "—";
    query("#preview-page-count").textContent = hasPages ? selected + " / " + pageCount : "—";
    query("#preview-fit-width").setAttribute("aria-pressed", String(zoomMode === "fit-width"));
    query("#preview-fit-page").setAttribute("aria-pressed", String(zoomMode === "fit-page"));
    query("#preview-guides").setAttribute("aria-pressed", String(Boolean(guides)));
    for (const selector of [
      "#preview-zoom-out",
      "#preview-zoom-in",
      "#preview-fit-width",
      "#preview-fit-page",
      "#preview-guides",
    ]) {
      query(selector).disabled = !hasPages;
    }
    for (const [selector, atEnd] of [
      ["#preview-prev-page", selected <= 1],
      ["#preview-next-page", selected >= pageCount],
    ]) {
      const button = query(selector);
      button.disabled = !hasPages;
      button.setAttribute("aria-disabled", String(!hasPages || atEnd));
    }
  }

  function getDeck() {
    deck ??= createPageDeck(pages, {
      onState: renderToolbar,
      loadPdfPage: loadPage,
      onPdfPageError(id) {
        if (!isDirty() && notePayload?.pdf_id === id) setState("previewFailedShort");
      },
    });
    return deck;
  }

  function getPublication() {
    publicationView ??= createPublicationView(publication, { t, locale: getLocale });
    return publicationView;
  }

  function viewFor(kind) {
    return kind === "pages" ? getDeck() : getPublication();
  }

  function showKind(kind) {
    root.dataset.previewKind = kind;
    pages.hidden = kind !== "pages";
    publication.hidden = kind === "pages";
    viewFor(kind);
    syncSource();
  }

  function showMessage(kind, key, sequence) {
    if (!isCurrent(sequence)) return;
    markClean(sequence);
    setState("");
    renderNote(null);
    viewFor(kind).showMessage(t(key));
  }

  function fail(kind, error, sequence) {
    if (!isCurrent(sequence)) return;
    markClean(sequence);
    setState("previewFailedShort");
    const payload = errorPayload(error);
    renderNote(null);
    viewFor(kind).showMessage(payload?.message || t("previewFailed"), diagnosticLines(payload));
  }

  async function paint(kind, result, sequence) {
    if (!isCurrent(sequence)) return;
    try {
      const view = viewFor(kind);
      const context = { isCurrent: () => isCurrent(sequence) };
      if (kind === "pages") await view.render(result, context);
      else if (result?.format === "latex") view.showLatex(result);
      else await view.showHtml(result, context);
      if (!isCurrent(sequence)) return;
      markClean(sequence);
      renderNote(result);
      setState("");
    } catch (error) {
      fail(kind, error, sequence);
    }
  }

  function showExistingMessage(key) {
    const message = t(key);
    deck?.showMessage(message);
    publicationView?.showMessage(message);
  }

  function translate() {
    setState(stateKey);
    renderNote(notePayload);
    if (!deck && !publicationView) return false;
    const hasSource = syncSource();
    pages.querySelector("iframe")?.setAttribute("title", t("exportPreview"));
    if (!hasSource) showExistingMessage("previewChooseSource");
    return hasSource;
  }

  function movePage(delta, button) {
    if (button.getAttribute("aria-disabled") !== "true" && deck?.pageCount)
      deck.goToPage(currentPage + delta);
  }

  function setViewport(name) {
    if (!HTML_VIEWPORTS[name]) return;
    getPublication().setViewport(name);
    for (const button of viewportButtons)
      button.setAttribute("aria-pressed", String(button.dataset.viewport === name));
    renderNote(notePayload);
  }

  async function copyLatex() {
    const source = publicationView?.source;
    if (!source) return;
    try {
      await navigator.clipboard.writeText(source);
      notify(t("copied"));
    } catch {
      notify(t("clipboardUnavailable"), "error");
    }
  }

  function bind() {
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    for (const [selector, action] of [
      ["#preview-zoom-in", () => getDeck().zoomBy(1)],
      ["#preview-zoom-out", () => getDeck().zoomBy(-1)],
      ["#preview-fit-width", () => getDeck().setZoomMode("fit-width")],
      ["#preview-fit-page", () => getDeck().setZoomMode("fit-page")],
      ["#preview-guides", () => getDeck().toggleGuides()],
      ["#preview-prev-page", (event) => movePage(-1, event.currentTarget)],
      ["#preview-next-page", (event) => movePage(1, event.currentTarget)],
      ["#preview-copy-latex", () => void copyLatex()],
    ]) {
      query(selector).addEventListener("click", action, { signal });
    }
    for (const button of viewportButtons) {
      button.addEventListener("click", () => setViewport(button.dataset.viewport), { signal });
    }
    retry.addEventListener("click", onRetry, { signal });
  }

  return {
    bind,
    fail,
    paint,
    setState,
    showKind,
    showMessage,
    syncSource,
    translate,
    reset() {
      setState("");
      renderNote(null);
      showExistingMessage(getSelection().sourcePath ? "previewUpdating" : "previewChooseSource");
    },
  };
}
