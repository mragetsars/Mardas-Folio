import { sidecarRequest, startSidecarRequest } from "./sidecar-api.mjs";
import { invoke } from "./tauri.mjs";

export { cancelSidecarRequest } from "./sidecar-api.mjs";

export function pickProjectDirectory() {
  return invoke("pick_project_directory");
}

export function openProject(path) {
  return sidecarRequest("project.open", { path });
}

export function refreshProject(path) {
  return sidecarRequest("project.refresh", { path });
}

export function readProjectFile(projectPath, relativePath) {
  return sidecarRequest("project.read", {
    project_path: projectPath,
    relative_path: relativePath,
  });
}

export function saveProjectFile({ projectPath, relativePath, content, expectedSha256 }) {
  return sidecarRequest("project.save", {
    project_path: projectPath,
    relative_path: relativePath,
    content,
    expected_sha256: expectedSha256,
  });
}

export function startProjectSearch({
  projectPath,
  query,
  regex = false,
  caseSensitive = false,
  maxResults = 200,
}) {
  return startSidecarRequest("project.search", {
    project_path: projectPath,
    query,
    regex,
    case_sensitive: caseSensitive,
    max_results: maxResults,
  });
}

export function bibliographyIndex({ projectPath, query = "", citedKeys = [], maxResults = 500 }) {
  const filter = query.trim();
  return sidecarRequest("bibliography.index", {
    project_path: projectPath,
    ...(filter ? { query: filter } : {}),
    cited_keys: citedKeys,
    max_results: maxResults,
  });
}
