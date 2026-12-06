import { createResumeInspector } from "../documents/resume-view.mjs";
import { createSheetDesign } from "../documents/sheet-design.mjs";

/**
 * The Studio's design of a structured document: the presentation a Sheet or a résumé carries
 * inside its own file.
 *
 * Templates, page size, print type, cell styling, images, the watermark, fitting and
 * pagination are edited here and nowhere else; the Editor keeps content and structure. The
 * shell supplies the document as `{ model, apply, editable }`: `apply(next, isolate)` writes
 * a new source into the same document (and its undo history) the Editor uses, and returns
 * false when it cannot.
 */
export function createDocumentDesign(root, { t, confirm, pickAsset, sheet = {} }) {
  const body = root.querySelector("[data-design-body]");
  const help = root.querySelector("[data-design-help]");
  let target = null;
  let locale = "en";
  const sheetHost = document.createElement("div");
  sheetHost.className = "studio-sheet-design";
  const resumeHost = document.createElement("div");
  resumeHost.className = "studio-resume-design";
  const sheetDesign = createSheetDesign(sheetHost, { t, ...sheet });
  const resumeDesign = createResumeInspector(resumeHost, {
    t,
    current: () => target?.model,
    editable: () => Boolean(target?.editable),
    apply: (next, isolate) => (target ? target.apply(next, isolate) : false),
    sourceMode: () => {},
    confirm,
    pickAsset: () => (target ? pickAsset(target.model) : null),
    context: { pane: "publication", navigate: () => {} },
  });

  function draw(force = false) {
    if (!target) return;
    if (target.kind === "sheet") {
      if (body.firstElementChild !== sheetHost) body.replaceChildren(sheetHost);
      sheetDesign.render({
        model: target.model,
        apply: target.apply,
        locale,
        editable: target.editable,
        context: target.context,
      });
    } else {
      if (body.firstElementChild !== resumeHost) body.replaceChildren(resumeHost);
      resumeDesign.render(target.model, locale, undefined, force);
    }
  }

  return {
    /** Show the design of `next` ({ kind, model, apply, editable, context }), or hide it. */
    show(next, nextLocale) {
      locale = nextLocale || locale;
      const changed = target?.model !== next?.model || target?.kind !== next?.kind;
      target = next;
      root.hidden = !next;
      if (!next) {
        body.replaceChildren();
        return;
      }
      help.textContent = t(
        next.kind === "sheet" ? "studioDesignSheetHelp" : "studioDesignResumeHelp",
      );
      draw(changed);
    },
    /** Redraw after the document changed outside the panel. */
    refresh() {
      draw(true);
    },
    get model() {
      return target?.model ?? null;
    },
  };
}
