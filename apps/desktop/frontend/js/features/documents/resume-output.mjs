/**
 * The printed résumé beside its editor.
 *
 * The page is the engine's own published page (`preview.document_page`), laid out on paper by
 * the page deck. How many pages it prints on, and the scale one-page fitting prints it at, come
 * from `resume.measure`, which prints the résumé exactly as the PDF export does. The deck then
 * draws the page at that scale, so the page beside the form is the page the export prints, and
 * the status line claims a fit only once that print check has confirmed it.
 */

import { createPageDeck } from "../../preview/page-deck.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { labels } from "../library/resume.mjs";

const TYPING_PAUSE_MS = 180;
const PRINT_PAUSE_MS = 650;

function node(tag, className = "", text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** The payload with the measured one-page scale applied, as the exporter applies it. */
export function scaledResumePayload(payload, scale) {
  if (!payload || !(scale > 0 && scale < 1)) return payload;
  const css = { ...(payload.css || {}) };
  css.layout = `${css.layout || ""}\n.folio-resume { --resume-scale: ${Number(scale)}; }`;
  return { ...payload, css };
}

/** What a `resume.measure` result says about the printed pages, in words. */
export function describeResumeMeasure(result, { t, locale }) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const pages = number.format(result?.pages || 0);
  if (result?.fit === "one-page") {
    if (!result.fits)
      return {
        tone: "warning",
        text: t("resumeOutputOverflow")
          .replace("%s", number.format(result.minimum_text_pt || 8))
          .replace("%n", pages),
      };
    if (result.scale < 1)
      return {
        tone: "ok",
        text: t("resumeOutputFitted")
          .replace("%s", number.format(result.font_pt))
          .replace("%p", percent.format(result.scale)),
      };
    return { tone: "ok", text: t("resumeOutputOnePage") };
  }
  return {
    tone: "ok",
    text:
      result?.pages === 1
        ? t("resumeOutputOnePageFlow")
        : t("resumeOutputPages").replace("%s", pages),
  };
}

/**
 * Mount the output pane in `host`. `preview(content)` and `measure(content)` call the engine;
 * `failure(error)` turns an engine error into `{ message, details }` for the deck.
 */
export function createResumeOutput(
  host,
  { t, locale, preview, measure, capture, supports, failure, onMeasure, onNavigate, onExpand },
) {
  host.replaceChildren();
  const language = Number(locale === "fa");
  const local = (key) => labels[key][language];
  const number = new Intl.NumberFormat(locale);
  const rtl = Boolean(language);
  const header = node("header", "resume-output-header");
  const title = node("h2", "", t("resumeOutput"));
  title.id = "resume-output-title";
  header.append(title);
  const status = node("p", "resume-output-status");
  status.setAttribute("role", "status");
  status.id = "resume-output-status";
  const stage = node("div", "resume-output-stage");
  stage.setAttribute("aria-label", t("resumeOutputLabel"));
  host.setAttribute("aria-labelledby", title.id);
  const toolbar = node("div", "resume-preview-tools");
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", t("resumeOutput"));
  const makeButton = (id, icon, name, run) => {
    const button = node("button", "button secondary icon-button resume-preview-control");
    button.type = "button";
    button.dataset.resumePreview = id;
    button.title = name;
    button.setAttribute("aria-label", name);
    button.append(spriteIcon(icon));
    button.addEventListener("click", run);
    return button;
  };
  const navigation = node("div", "resume-preview-group");
  const previous = makeButton(
    "previous",
    rtl ? "chevron-right" : "chevron-left",
    t("previousPage"),
    () => {
      deck.goToPage(visible.currentPage - 1);
    },
  );
  const next = makeButton("next", rtl ? "chevron-left" : "chevron-right", t("nextPage"), () => {
    deck.goToPage(visible.currentPage + 1);
  });
  const pageIndicator = node("span", "resume-preview-count");
  const pageNumber = node("input", "resume-page-number");
  pageNumber.inputMode = "numeric";
  pageNumber.dataset.resumePreview = "page-number";
  pageNumber.setAttribute("aria-label", local("resumePageNumber"));
  const pageTotal = node("span");
  pageIndicator.append(pageNumber, pageTotal);
  navigation.append(previous, pageIndicator, next);
  const zoom = node("div", "resume-preview-group");
  const shrink = makeButton("zoom-out", "zoom-out", t("zoomOut"), () => deck.zoomBy(-1));
  const grow = makeButton("zoom-in", "zoom-in", t("zoomIn"), () => deck.zoomBy(1));
  const zoomIndicator = node("span", "resume-preview-zoom");
  zoomIndicator.dir = "ltr";
  zoom.append(shrink, zoomIndicator, grow);
  const fit = node("div", "resume-preview-group");
  const fitWidth = makeButton("fit-width", "fit-width", t("fitWidth"), () =>
    deck.setZoomMode("fit-width"),
  );
  const fitPage = makeButton("fit-page", "fit-page", t("fitPage"), () =>
    deck.setZoomMode("fit-page"),
  );
  const locate = makeButton("locate", "focus", local("locateResumeSelection"), () =>
    deck.reveal(selector),
  );
  fit.append(fitWidth, fitPage, locate);
  toolbar.append(navigation, zoom, fit);
  const expand = makeButton("expand", "layout", local("expandResumePreview"), () =>
    onExpand?.(!expanded),
  );
  expand.classList.add("resume-preview-expand");
  const expandLabel = node("span", "", local("expandResumePreview"));
  expandLabel.setAttribute("aria-hidden", "true");
  expand.append(expandLabel);
  expand.setAttribute("aria-expanded", "false");
  header.append(expand);
  host.append(header, toolbar, status, stage);
  let visible = { pageCount: 0, currentPage: 1, zoom: 1, zoomMode: "auto" };
  let expanded = false;
  let selector = "";
  const deck = createPageDeck(stage, { onContentClick: clicked, onState: showInspection });
  showInspection(visible);

  function choosePage() {
    const value = pageNumber.value
      .trim()
      .replace(/[٠-٩۰-۹]/gu, (digit) => String(digit.charCodeAt(0) % 16));
    if (/^\d+$/.test(value)) deck.goToPage(Number(value));
    pageNumber.value = visible.pageCount ? number.format(visible.currentPage) : "";
  }
  pageNumber.addEventListener("change", choosePage);
  pageNumber.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      choosePage();
    }
  });

  function showInspection(state) {
    visible = state;
    const { pageCount, currentPage, zoom: scale, zoomMode } = visible;
    pageNumber.disabled = !pageCount;
    if (document.activeElement !== pageNumber)
      pageNumber.value = pageCount ? number.format(currentPage) : "";
    pageTotal.textContent = pageCount
      ? local("resumePageTotal").replace("%n", number.format(pageCount))
      : "—";
    zoomIndicator.textContent = pageCount ? number.format(Math.round(scale * 100)) + "%" : "—";
    previous.disabled = !pageCount || currentPage <= 1;
    next.disabled = !pageCount || currentPage >= pageCount;
    for (const control of [shrink, grow, fitWidth, fitPage]) control.disabled = !pageCount;
    locate.disabled = !pageCount || !selector;
    fitWidth.setAttribute("aria-pressed", String(zoomMode === "fit-width" || zoomMode === "auto"));
    fitPage.setAttribute("aria-pressed", String(zoomMode === "fit-page"));
  }

  let timer = 0;
  let running = false;
  let active = true;
  let job = null;
  let displayed = null;
  let appliedScale = 1;
  let lastMeasure = null;
  // One pane serves every open résumé. `shown` is the document it belongs to; after a switch the
  // next page is drawn at once instead of after a typing pause.
  let shown = null;
  let switched = false;

  function clicked(event) {
    if (!active || job !== displayed || event.defaultPrevented) return;
    const target = event.target;
    if (!target.closest?.(".pv-flow") || target.ownerDocument.getSelection()?.isCollapsed === false)
      return;
    const identity = [
      ["#resume-name", "name"],
      [".folio-resume-role", "label"],
      [".folio-resume-headline", "headline"],
      [".folio-resume-contacts", "email"],
      ['section[aria-labelledby="resume-summary"]', "summary"],
    ];
    for (const [selector, field] of identity) {
      if (target.closest(selector)) {
        onNavigate?.({ field });
        return;
      }
    }
    const section = target.closest('section[aria-labelledby^="resume-section-"]');
    if (!section) return;
    const id = section.getAttribute("aria-labelledby").slice("resume-section-".length);
    const entry = target.closest("[data-resume-entry], .folio-resume-entry");
    const index = entry?.dataset.resumeEntry;
    const position = entry && [...section.querySelectorAll(".folio-resume-entry")].indexOf(entry);
    onNavigate?.({ id, index: index === undefined ? undefined : Number(index), position });
  }

  function setStatus(text, tone = "") {
    if (status.textContent !== text) status.textContent = text;
    status.dataset.tone = tone;
    host.dataset.busy = String(tone === "busy");
  }

  async function draw(payload, scale, revision, isCurrent) {
    appliedScale = scale;
    await deck.render(scaledResumePayload(payload, scale), { isCurrent });
    if (!isCurrent()) return;
    displayed = revision;
    if (selector) deck.reveal(selector, { scroll: false });
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = active
      ? setTimeout(() => {
          timer = 0;
          run();
        }, delay)
      : 0;
  }

  async function run() {
    if (running || !active || !job || job.done || timer) return;
    const revision = job;
    const {
      content,
      context,
      payload,
      controller: { signal },
    } = revision;
    const current = () => active && job === revision && !signal.aborted;
    running = true;
    try {
      if (!payload) {
        const page = await preview(content, { signal, context });
        if (!current()) return;
        await draw(page, appliedScale, revision, current);
        if (!current()) return;
        revision.payload = page;
        if (supports && !supports("resume.measure")) {
          revision.done = true;
          setStatus("");
        } else {
          setStatus(local("resumePrintPending"));
          schedule(PRINT_PAUSE_MS);
        }
        return;
      }
      setStatus(t("resumeOutputMeasuring"), "busy");
      const result = await measure(content, { signal, context });
      if (!current()) return;
      if ((result?.scale || 1) !== appliedScale)
        await draw(payload, result?.scale || 1, revision, current);
      if (!current()) return;
      revision.done = true;
      revision.payload = null;
      lastMeasure = result;
      const summary = describeResumeMeasure(result, { t, locale });
      setStatus(summary.text, summary.tone);
      onMeasure?.(result);
    } catch (error) {
      if (current()) {
        revision.done = true;
        revision.payload = null;
        lastMeasure = null;
        if (payload) setStatus(t("resumeOutputMeasureFailed"), "warning");
        else {
          const problem = failure?.(error) || {};
          deck.showMessage(problem.message || t("resumeOutputFailed"), problem.details);
          setStatus(t("resumeOutputFailed"), "error");
        }
        onMeasure?.(null);
      }
    } finally {
      running = false;
      if (active && job && !job.done && !timer) run();
    }
  }

  return {
    /**
     * Show the page of `document` from now on. Another résumé's page, print check and scale are
     * dropped at once: left up until this one's page was drawn, they put a different person's
     * résumé beside this form and its print check in this one's review.
     */
    show(document) {
      if (document === shown) return;
      shown = document;
      job?.controller.abort();
      job = null;
      displayed = null;
      clearTimeout(timer);
      timer = 0;
      lastMeasure = null;
      appliedScale = 1;
      switched = true;
      deck.showMessage("");
      setStatus(t("resumeOutputUpdating"), "busy");
    },

    /** Redraw for `content` once typing pauses; discrete edits redraw immediately. */
    update(content, { urgent = false } = {}) {
      const context = capture?.(shown);
      const key = JSON.stringify(context);
      if (content === job?.content && key === job.key) return;
      job?.controller.abort();
      job = {
        content,
        context,
        key,
        controller: new AbortController(),
        payload: null,
        done: false,
      };
      lastMeasure = null;
      setStatus(t("resumeOutputUpdating"), "busy");
      schedule(switched || urgent ? 0 : TYPING_PAUSE_MS);
      switched = false;
    },

    /** Mark the element matching `selector` on the page and scroll it into view. */
    reveal(next, options) {
      selector = next || "";
      locate.disabled = !visible.pageCount || !selector;
      return deck.reveal(selector, options);
    },

    setExpanded(value, { focus = false } = {}) {
      expanded = Boolean(value);
      const name = local(expanded ? "returnResumeEditor" : "expandResumePreview");
      expand.title = name;
      expand.setAttribute("aria-label", name);
      expand.setAttribute("aria-expanded", String(expanded));
      expandLabel.textContent = name;
      expand.replaceChildren(spriteIcon(expanded ? "pencil" : "layout"), expandLabel);
      if (focus) expand.focus();
    },

    /** Stop or resume drawing while the pane is out of sight. */
    setActive(value) {
      if (active === Boolean(value)) return;
      active = Boolean(value);
      if (!active) {
        clearTimeout(timer);
        timer = 0;
        job?.controller.abort();
      } else if (job && !job.done) {
        job.controller = new AbortController();
        schedule(job.payload ? PRINT_PAUSE_MS : 0);
      }
    },

    get measured() {
      return lastMeasure;
    },

    destroy() {
      active = false;
      job?.controller.abort();
      clearTimeout(timer);
      deck.destroy();
    },
  };
}
