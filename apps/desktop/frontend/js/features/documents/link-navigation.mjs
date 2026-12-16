import { previewDocumentText, resolveMarkdownLink } from "../../adapters/authoring-api.mjs";
import { pathKey } from "../../core/documents.mjs";

export function isDocumentLink(href) {
  return (
    typeof href === "string" &&
    (/^#[^#]+$/.test(href) ||
      (!/^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(href) && /\.(?:md|markdown)(?:#.*)?$/i.test(href)))
  );
}

export function createDocumentLinkNavigation({
  getTarget,
  getProjectPath,
  canFollow,
  whenPreviewVacated,
  navigate,
  goToLine,
  closeReview,
  toast,
  errorPayload,
  t,
}) {
  let generation = 0;
  let listeners;

  async function jumpToAnchor({ model }, fragment, current) {
    await whenPreviewVacated();
    if (!current()) return;
    const result = await previewDocumentText({ path: model.path, content: model.content });
    if (!current()) return;
    const entries = result.source_map || result.document?.source_map || [];
    const heading = entries.find(({ id }) => id === fragment);
    if (heading?.line > 0) goToLine(heading.line);
    else toast(t("linkedHeadingMissing"), "warning");
  }

  async function follow(href, { fromBook = false } = {}) {
    let target = getTarget();
    if (!target || !canFollow(href)) return;
    const sequence = ++generation;
    const current = () => sequence === generation && target?.current();
    const { model } = target;
    try {
      if (href.startsWith("#")) {
        if (!fromBook) await jumpToAnchor(target, decodeURIComponent(href.slice(1)), current);
        return;
      }
      if (!model.path) {
        toast(t("linkedMarkdownNeedsSave"), "warning");
        return;
      }
      const projectPath =
        model.projectPath && pathKey(model.projectPath) === pathKey(getProjectPath())
          ? model.projectPath
          : undefined;
      const resolved = await resolveMarkdownLink(model.path, href, projectPath);
      if (!current()) return;
      if (fromBook) closeReview();
      if (pathKey(resolved.path) !== pathKey(model.path)) {
        const opened = await navigate(resolved, projectPath);
        target = getTarget();
        if (!opened || target?.model !== opened || !current()) return;
      }
      if (resolved.fragment && pathKey(target.model.path) === pathKey(resolved.path)) {
        await jumpToAnchor(target, resolved.fragment, current);
      }
    } catch (error) {
      if (!current()) return;
      const payload = errorPayload(error);
      const code =
        payload?.application_code || payload?.error?.data?.application_code || payload?.code;
      toast(
        t(code === "MARDAS-LINK-NOT-FOUND" ? "linkedMarkdownMissing" : "linkedMarkdownUnavailable"),
        "warning",
      );
    }
  }

  function bindReview(container) {
    listeners?.abort();
    listeners = new AbortController();
    container.addEventListener(
      "click",
      (event) => {
        const link = event.target.closest?.("a[data-mardas-markdown-href]");
        if (!link) return;
        event.preventDefault();
        void follow(link.dataset.mardasMarkdownHref, { fromBook: true });
      },
      { signal: listeners.signal },
    );
  }

  return { follow, bindReview };
}
