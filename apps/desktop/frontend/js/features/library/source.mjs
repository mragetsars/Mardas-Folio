import { isMarkdownPath, extension } from "../../core/path-names.mjs";
import { pickProjectDirectory } from "../../adapters/project-api.mjs";
import { pickLibraryFiles } from "../../adapters/authoring-api.mjs";
import { pathKey } from "../../core/documents.mjs";
import { openProject } from "../../adapters/project-api.mjs";
import { readLocalDocumentFile } from "../../adapters/authoring-api.mjs";
import { documentType, documentKinds } from "../documents/document-type.mjs";
import { describe } from "./catalog.mjs";
export async function readShelfSource(item, path) {
  if (item.type === "book") {
    const project = await openProject(path);
    if (!project.book) throw new Error();
    return {
      path: project.path,
      title: String(project.book.title || project.name).slice(0, 240),
      detail: "",
      author: "",
    };
  }
  const result = await readLocalDocumentFile(path);
  if (documentKinds[item.type]?.accepts === "json" && documentType(result).type !== item.type)
    throw new Error();
  const data = describe({ ...result, libraryType: item.type });
  return { ...data, path: result.path };
}

export function createLibraryLocator({ captureAuthoringContext, authoringOpenRequests, toast, t }) {
  return async function locate(item, rows) {
    const current = captureAuthoringContext();
    const paths = await authoringOpenRequests.choose(
      item.type === "book" ? async () => [await pickProjectDirectory()] : pickLibraryFiles,
    );
    if (!paths?.length || !paths[0]) return null;
    const path = paths[0];
    if (
      paths.length !== 1 ||
      rows.some((r) => r.id !== item.id && pathKey(r.path) === pathKey(path))
    ) {
      toast(t("shelfInvalidLink"), "error");
      return null;
    }
    try {
      const accepts = documentKinds[item.type]?.accepts;
      if (accepts === "markdown" && !isMarkdownPath(path)) throw new Error();
      if (["txt", "json"].includes(accepts) && extension(path) !== accepts) throw new Error();
      if (
        item.type === "document" &&
        !isMarkdownPath(path) &&
        !(extension(item.path) === "json" && extension(path) === "json")
      )
        throw new Error();
      const source = await readShelfSource(item, path);
      return current() ? source : null;
    } catch {
      if (current()) toast(t("shelfInvalidLink"), "error");
      return null;
    }
  };
}
