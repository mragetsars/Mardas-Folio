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

/** Typing pauses for this long before the page is redrawn. */
const SETTLE_MS = 400;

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
  { t, locale, preview, measure, supports, failure, onMeasure, onNavigate },
) {
  host.replaceChildren();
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
  host.append(header, status, stage);
  const deck = createPageDeck(stage, { onContentClick: clicked });

  let timer = 0;
  let sequence = 0;
  let running = false;
  let active = true;
  let wanted = null;
  // The newest text asked for, and the text whose page and print check were last completed.
  let latest = null;
  let displayed = null;
  let settled = null;
  let selector = "";
  let appliedScale = 1;
  let lastMeasure = null;
  // One pane serves every open résumé. `shown` is the document it belongs to; after a switch the
  // next page is drawn at once instead of after a typing pause.
  let shown = null;
  let switched = false;

  function clicked(event) {
    if (!active || latest !== displayed || event.defaultPrevented) return;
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
    status.textContent = text;
    status.dataset.tone = tone;
    host.dataset.busy = String(tone === "busy");
  }

  async function draw(payload, scale, content, isCurrent) {
    appliedScale = scale;
    await deck.render(scaledResumePayload(payload, scale), { isCurrent });
    if (!isCurrent()) return;
    displayed = content;
    if (selector) deck.reveal(selector, { scroll: false });
  }

  async function run() {
    timer = 0;
    if (running || !active || wanted === null) return;
    const content = wanted;
    wanted = null;
    running = true;
    const id = ++sequence;
    const current = () => id === sequence && wanted === null && active;
    try {
      setStatus(t("resumeOutputUpdating"), "busy");
      let payload;
      try {
        payload = await preview(content);
      } catch (error) {
        if (!current()) return;
        const problem = failure?.(error) || {};
        deck.showMessage(problem.message || t("resumeOutputFailed"), problem.details);
        setStatus(t("resumeOutputFailed"), "error");
        lastMeasure = null;
        settled = content;
        onMeasure?.(null);
        return;
      }
      if (!current()) return;
      // The last measured scale is the best guess until this text has been measured.
      await draw(payload, lastMeasure?.scale || 1, content, current);
      if (!current()) return;
      if (supports && !supports("resume.measure")) {
        settled = content;
        setStatus("", "");
        return;
      }
      setStatus(t("resumeOutputMeasuring"), "busy");
      let result;
      try {
        result = await measure(content);
      } catch {
        if (!current()) return;
        lastMeasure = null;
        settled = content;
        onMeasure?.(null);
        setStatus(t("resumeOutputMeasureFailed"), "warning");
        return;
      }
      if (!current()) return;
      lastMeasure = result;
      if ((result?.scale || 1) !== appliedScale)
        await draw(payload, result?.scale || 1, content, current);
      if (!current()) return;
      settled = content;
      const summary = describeResumeMeasure(result, { t, locale });
      setStatus(summary.text, summary.tone);
      onMeasure?.(result);
    } catch {
      if (current()) {
        settled = content;
        lastMeasure = null;
        setStatus(t("resumeOutputFailed"), "error");
        onMeasure?.(null);
      }
    } finally {
      running = false;
      // Text that arrived while this ran, or that this run was interrupted before finishing.
      if (active && wanted === null && latest !== null && latest !== settled && !timer)
        wanted = latest;
      if (wanted !== null && !timer && active) run();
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
      sequence += 1;
      clearTimeout(timer);
      timer = 0;
      wanted = null;
      latest = null;
      settled = null;
      lastMeasure = null;
      appliedScale = 1;
      switched = true;
      deck.showMessage("");
      setStatus(t("resumeOutputUpdating"), "busy");
    },

    /** Redraw for `content` once typing pauses. */
    update(content) {
      if (content === latest) return;
      latest = content;
      if (content === settled && !running) {
        clearTimeout(timer);
        timer = 0;
        wanted = null;
        return;
      }
      wanted = content;
      clearTimeout(timer);
      timer = setTimeout(run, switched ? 0 : SETTLE_MS);
      switched = false;
    },

    /** Mark the element matching `selector` on the page and scroll it into view. */
    reveal(next) {
      selector = next || "";
      return deck.reveal(selector);
    },

    /** Stop or resume drawing while the pane is out of sight. */
    setActive(value) {
      active = Boolean(value);
      if (!active || running || timer) return;
      if (wanted === null && latest !== null && latest !== settled) wanted = latest;
      if (wanted !== null) run();
    },

    get measured() {
      return lastMeasure;
    },

    destroy() {
      active = false;
      sequence += 1;
      clearTimeout(timer);
      deck.destroy();
    },
  };
}
