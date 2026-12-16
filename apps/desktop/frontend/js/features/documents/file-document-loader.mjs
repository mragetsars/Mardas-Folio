import { isMarkdownPath } from "../../core/path-names.mjs";
import { createDocument } from "../../core/documents.mjs";
import { describe } from "../library/catalog.mjs";

export function createFileDocumentLoader({
  read,
  findDocument,
  addDocument,
  prepareSource,
  attachProject,
  allowImages,
  library,
}) {
  async function load(path, { catalogue }) {
    let model = findDocument(path);
    let readFromDisk = false;
    if (!model) {
      if (!(await prepareSource(path))) return null;
      const result = await read(path);
      path = result.path;
      readFromDisk = true;
      model = findDocument(path);
      if (!model) {
        model = createDocument({
          path,
          content: result.content,
          revision: result.revision,
          readOnly: result.read_only,
          kind: result.kind || (isMarkdownPath(path) ? "markdown" : "text"),
        });
        model.libraryType = describe(model, { type: library.typeFor(path) })?.type;
        model.libraryMember = library.contains(path);
        attachProject(model);
        addDocument(model);
      }
    }

    await allowImages(model);
    if (findDocument(path) !== model) return null;
    if (catalogue) await library.remember(model);
    // Save As and close can change the tab's ownership while a grant or shelf write is pending.
    return findDocument(path) === model ? { model, path, readFromDisk } : null;
  }

  return { load };
}
