import { pathKey } from "./documents.mjs";
import { captureProjectContext, projectContextCurrent } from "./request-context.mjs";

export function attachProjectMembership(model, project) {
  delete model.projectPath;
  delete model.projectRelativePath;
  delete model.projectSha256;
  if (!model.path || !project?.path) return;
  const root = String(project.path).replace(/[\\/]+$/, "");
  const file = (project.files || []).find(
    (item) => pathKey(`${root}/${item.path}`) === pathKey(model.path),
  );
  if (!file) return;
  model.projectPath = project.path;
  model.projectRelativePath = file.path;
  // The standalone revision hashes the bytes originally read. Keep that
  // revision even when the user has edited the buffer or the disk has changed.
  model.projectSha256 = String(model.revision || "").match(/:([a-f0-9]{64})$/i)?.[1] || "";
}

/** Own the project snapshot and membership without replacing open document buffers. */
export function createProjectSession(getDocuments) {
  let project = null;
  let generation = 0;
  let diagnostics = [];

  function apply(next) {
    project = next;
    generation += 1;
    diagnostics = Array.isArray(project?.diagnostics) ? project.diagnostics : [];
    for (const model of getDocuments()) {
      attachProjectMembership(model, project);
      model.bibliographyDiagnostics = [];
    }
    return project;
  }

  function contains(model) {
    const identity = pathKey(project?.path);
    return Boolean(identity && pathKey(model?.projectPath) === identity);
  }

  return {
    get project() {
      return project;
    },
    get path() {
      return project?.path ?? null;
    },
    get generation() {
      return generation;
    },
    get diagnostics() {
      return diagnostics;
    },
    apply,
    reset() {
      const previous = project;
      apply(null);
      return previous;
    },
    attach: (model) => attachProjectMembership(model, project),
    contains,
    isBookChapter(model) {
      const relativePath = pathKey(model?.projectRelativePath);
      return Boolean(
        relativePath &&
        contains(model) &&
        project.book?.chapters?.some(({ path }) => pathKey(path) === relativePath),
      );
    },
    setDiagnostics(entries) {
      diagnostics = project && Array.isArray(entries) ? entries : [];
    },
    capture: () => captureProjectContext(project?.path, generation),
    isCurrent: (context) =>
      projectContextCurrent(context, { projectPath: project?.path, projectGeneration: generation }),
  };
}
