import { previewDocumentText } from "../../adapters/authoring-api.mjs";
import { bibliographyIndex } from "../../adapters/project-api.mjs";
import { extractCitationKeys } from "../../core/markdown-analysis.mjs";

export function createBibliographyRequests({
  readTarget,
  contextIsCurrent,
  onStandalone,
  onProject,
  onError,
}) {
  let generation = 0;
  let timer;
  let entries = [];

  function invalidate() {
    generation += 1;
    clearTimeout(timer);
    timer = undefined;
  }

  async function refresh() {
    invalidate();
    const target = readTarget();
    if (!target) return;
    const { model, context, projectPath, query } = target;
    const revision = generation;
    const isCurrent = () => revision === generation && contextIsCurrent(context);

    try {
      if (projectPath) {
        const used = extractCitationKeys(model.content);
        const result = await bibliographyIndex({ projectPath, query, citedKeys: used });
        if (isCurrent()) {
          entries = Array.isArray(result.entries) ? result.entries : [];
          onProject(model, result, used);
        }
      } else {
        if (model.citationContentVersion !== model.contentVersion && model.content.trim()) {
          const result = await previewDocumentText({ path: model.path, content: model.content });
          if (!isCurrent()) return;
          model.citationEntries = result.document?.citation_entries || [];
          model.citationContentVersion = model.contentVersion;
        }
        onStandalone(model);
      }
    } catch (error) {
      if (isCurrent()) onError(error);
    }
  }

  function schedule() {
    invalidate();
    const target = readTarget();
    if (!target) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (contextIsCurrent(target.context)) void refresh();
    }, 220);
  }

  return {
    refresh,
    schedule,
    invalidate,
    get entries() {
      return entries;
    },
    resetProject() {
      invalidate();
      entries = [];
    },
  };
}
