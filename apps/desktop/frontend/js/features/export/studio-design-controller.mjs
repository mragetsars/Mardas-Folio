import { createDocument, updateDocumentContent } from "../../core/documents.mjs";
import { documentType } from "../documents/document-type.mjs";

export function createStudioDesignController({
  panel,
  currentPath,
  getLocale,
  getOptions,
  openDocument,
  readSource,
  pendingDocument,
  queueSave,
  onType,
}) {
  let generation = 0;

  async function render() {
    const request = ++generation;
    const path = currentPath();
    if (!path || !/\.json$/i.test(path)) {
      panel.show(null);
      return;
    }

    const current = () => request === generation && path === currentPath();
    let target = await openDocument(path);
    if (!current()) return;
    if (target === false) {
      panel.show(null);
      return;
    }
    if (!target) {
      try {
        let model = pendingDocument(path);
        if (!model) {
          const file = await readSource(path);
          if (!current()) return;
          model = createDocument({
            path: file.path || path,
            content: file.content,
            kind: file.kind || "json",
            revision: file.revision,
            readOnly: file.read_only,
          });
        }
        target = {
          model,
          editable: !model.readOnly && Boolean(model.revision),
          apply(next) {
            updateDocumentContent(model, next);
            return true;
          },
        };
      } catch {
        if (current()) {
          onType("json");
          panel.show(null);
        }
        return;
      }
    }

    const { model } = target;
    const { type: kind } = documentType(model);
    onType(kind);
    if (kind !== "sheet" && kind !== "resume") {
      panel.show(null);
      return;
    }
    panel.show(
      {
        model,
        kind,
        editable: target.editable,
        context: JSON.stringify(getOptions()),
        apply(next, isolate) {
          if (!current() || panel.model !== model || target.apply(next, isolate) === false)
            return false;
          queueSave(model);
          return true;
        },
      },
      getLocale(),
    );
  }

  return { render };
}
