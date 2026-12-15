import { sidecarRequest, startSidecarRequest } from "./sidecar-api.mjs";

export function createBookProject({
  parentPath,
  folderName,
  title,
  language = "fa-IR",
  direction = "auto",
}) {
  return sidecarRequest("book.create", {
    parent_path: parentPath,
    folder_name: folderName,
    title,
    language,
    direction,
  });
}

export function addBookChapter({
  projectPath,
  title,
  expectedConfigSha256,
  position = null,
  content = null,
}) {
  const params = {
    project_path: projectPath,
    title,
    expected_config_sha256: expectedConfigSha256,
  };
  if (position !== null && position !== undefined) params.position = position;
  if (content !== null && content !== undefined) params.content = content;
  return sidecarRequest("book.add_chapter", params);
}

export function duplicateBookChapter({
  projectPath,
  relativePath,
  title = null,
  expectedConfigSha256,
}) {
  return sidecarRequest("book.duplicate_chapter", {
    project_path: projectPath,
    relative_path: relativePath,
    title,
    expected_config_sha256: expectedConfigSha256,
  });
}

export function reorderBookChapters({ projectPath, orderedPaths, expectedConfigSha256 }) {
  return sidecarRequest("book.reorder_chapters", {
    project_path: projectPath,
    ordered_paths: orderedPaths,
    expected_config_sha256: expectedConfigSha256,
  });
}

export function removeBookChapter({ projectPath, relativePath, expectedConfigSha256 }) {
  return sidecarRequest("book.remove_chapter", {
    project_path: projectPath,
    relative_path: relativePath,
    expected_config_sha256: expectedConfigSha256,
  });
}

export function startBookValidation(projectPath) {
  return startSidecarRequest("book.validate", { project_path: projectPath });
}

export function startBookPreview(projectPath) {
  return startSidecarRequest("book.preview", { project_path: projectPath });
}

export function startBookExport({ projectPath, outputPath, replaceExisting = false }) {
  return startSidecarRequest("book.export", {
    project_path: projectPath,
    output_path: outputPath,
    ...(replaceExisting ? { replace_existing: true } : { create_only: true }),
  });
}
