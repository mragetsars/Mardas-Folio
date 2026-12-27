import {
  createDocument,
  documentDirty,
  markDocumentSaved,
  refreshDocumentFileState,
  updateDocumentContent,
} from "../../core/documents.mjs";
import { readProjectFile } from "../../adapters/project-api.mjs";

export function createProjectDocumentLoader({
  findDocument,
  addDocument,
  isLibraryMember,
  prepareSource,
  images,
}) {
  const reads = new Map();

  function read(project, generation, relativePath) {
    const key = `${generation}:${relativePath}`;
    let pending = reads.get(key);
    if (!pending) {
      pending = readProjectFile(project.path, relativePath).finally(() => reads.delete(key));
      reads.set(key, pending);
    }
    return pending;
  }

  function captureFile(path, model) {
    if (!model) return () => true;
    const { revision, savedContent } = model;
    return () =>
      findDocument(path) === model &&
      model.revision === revision &&
      model.savedContent === savedContent;
  }

  async function load({ project, generation, relativePath, current, beforeApply }) {
    const path = project.path.replace(/[\\/]+$/, "") + "/" + relativePath;
    if (!(await prepareSource(path)) || !current()) return null;

    const openingFile = captureFile(path, findDocument(path));
    const result = await read(project, generation, relativePath);
    if (!current() || !openingFile()) return null;

    const existing = findDocument(result.absolute_path);
    const sameFile = captureFile(result.absolute_path, existing);
    const file = project.files?.find(
      (item) => item.path === result.path || item.path === relativePath,
    );
    const kind = result.kind || file?.kind || "text";
    const model =
      existing ??
      createDocument({
        path: result.absolute_path,
        content: result.content,
        revision: result.revision,
        readOnly: result.read_only,
        kind,
      });
    if (!existing) model.libraryMember = isLibraryMember(model.path);
    const source =
      existing && documentDirty(existing) ? existing : { ...model, kind, content: result.content };
    const scope = await images.request(source);
    if (!current() || !sameFile() || !beforeApply(model)) return null;

    // A newer editor buffer may arrive while the image grant is pending.
    if (
      existing &&
      (result.content !== model.savedContent || result.sha256 !== model.projectSha256)
    ) {
      if (documentDirty(model)) {
        refreshDocumentFileState(model, { read_only: result.read_only });
        images.install(model, scope);
        return { model, conflict: true };
      }
      updateDocumentContent(model, result.content);
      markDocumentSaved(model, { ...result, path: result.absolute_path }, result.content);
    } else if (existing) {
      refreshDocumentFileState(model, result);
    }
    model.kind = kind;
    model.projectPath = project.path;
    model.projectRelativePath = result.path;
    model.projectSha256 = result.sha256;
    if (!existing) addDocument(model);
    images.install(model, scope);
    return { model, conflict: false };
  }

  return { load };
}
