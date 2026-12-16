import { pathIdentity } from "../../core/path-identity.mjs";
import { optionalLocalStorage } from "../../adapters/storage.mjs";

export const SESSION_STORAGE_KEY = "mardas.desktop.authoring-session.v1";
export const MAX_SESSION_PATHS = 10;

export function normalizeSession(value) {
  const rawPaths = Array.isArray(value?.paths) ? value.paths : [];
  const seen = new Set();
  const paths = [];
  for (const path of rawPaths) {
    if (typeof path !== "string" || !path.trim()) continue;
    const normalized = path.trim();
    const key = pathIdentity(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    paths.push(normalized);
    if (paths.length >= MAX_SESSION_PATHS) break;
  }
  const activePath =
    typeof value?.activePath === "string" && value.activePath.trim()
      ? value.activePath.trim()
      : null;
  // Older sessions can name a tab past the saved path limit.
  if (activePath && !seen.has(pathIdentity(activePath))) {
    if (paths.length === MAX_SESSION_PATHS) paths.pop();
    paths.push(activePath);
  }
  const projectPath =
    typeof value?.projectPath === "string" && value.projectPath.trim()
      ? value.projectPath.trim()
      : null;
  return { paths, activePath, projectPath };
}

export function readSession(storage = undefined) {
  const localStorage = optionalLocalStorage(storage);
  try {
    return normalizeSession(JSON.parse(localStorage?.getItem(SESSION_STORAGE_KEY) || "{}"));
  } catch {
    return { paths: [], activePath: null, projectPath: null };
  }
}

export function writeSession(documents, activeDocument, projectPath = null, storage = undefined) {
  const session = normalizeSession({
    paths: (Array.isArray(documents) ? documents : [])
      .map((document) => document.path)
      .filter(Boolean),
    activePath: activeDocument?.path ?? null,
    projectPath,
  });
  const localStorage = optionalLocalStorage(storage);
  try {
    localStorage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Session persistence is optional; document recovery remains independent.
  }
  return session;
}

/** Recover the old tabs while leaving a newer selection in charge. */
export async function restoreAuthoringSession({
  openProject,
  clearProject,
  openPaths,
  activatePath,
  getActivation,
}) {
  const { projectPath, paths, activePath } = readSession();
  let activation = getActivation();
  if (projectPath) {
    const opening = openProject(projectPath, {
      announce: false,
      openFirstChapter: false,
      background: true,
    });
    activation = getActivation();
    try {
      await opening;
    } catch {
      if (activation === getActivation()) {
        const clearing = clearProject();
        activation = getActivation();
        await clearing;
      }
    }
  }
  if (!paths.length) return;
  const activate = activation === getActivation();
  const opening = openPaths(paths, { catalogue: false, background: true, activate });
  activation = getActivation();
  await opening;
  if (activate && activePath && activation === getActivation()) await activatePath(activePath);
}
