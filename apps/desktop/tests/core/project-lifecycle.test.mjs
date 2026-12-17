import test from "node:test";
import assert from "node:assert/strict";
import {
  createProjectSession,
  attachProjectMembership,
} from "../../frontend/js/core/project-lifecycle.mjs";

test("closing a project detaches open documents but keeps their buffers and dirty edits", () => {
  const project = { path: "/books/novel", book: { enabled: true } };
  const chapter = {
    path: "/books/novel/chapters/one.md",
    content: "unsaved chapter edit",
    savedContent: "saved chapter",
    projectPath: project.path,
    projectRelativePath: "chapters/one.md",
    projectSha256: "revision",
  };
  const documents = [chapter];
  const session = createProjectSession(() => documents);
  session.apply(project);
  session.setDiagnostics([{ code: "BOOK" }]);
  chapter.bibliographyDiagnostics = [{ code: "BIB-OLD" }];
  const context = session.capture();

  assert.equal(session.reset(), project);

  assert.equal(session.project, null);
  assert.equal(session.generation, 2);
  assert.equal(session.isCurrent(context), false);
  assert.deepEqual(session.diagnostics, []);
  assert.deepEqual(chapter.bibliographyDiagnostics, []);
  assert.equal(documents.length, 1);
  assert.equal(chapter.content, "unsaved chapter edit");
  assert.equal(chapter.savedContent, "saved chapter");
  assert.equal(chapter.path, "/books/novel/chapters/one.md");
  assert.equal("projectPath" in chapter, false);
  assert.equal("projectRelativePath" in chapter, false);
  assert.equal("projectSha256" in chapter, false);
});

test("closing an empty project session is safe and still invalidates stale requests", () => {
  const session = createProjectSession(() => []);
  assert.equal(session.reset(), null);
  assert.equal(session.generation, 1);
  assert.equal(session.capture(), null);
});

test("a refreshed manifest reattaches files without changing dirty buffers or read revisions", () => {
  const hash = "a".repeat(64);
  const chapter = {
    path: "C:\\Books\\Thesis\\one.md",
    content: "Unsaved edits",
    savedContent: "Original",
    revision: "old:" + hash,
    projectPath: "/old",
    projectRelativePath: "old.md",
    projectSha256: "old",
  };
  const unrelated = {
    path: "C:/Books/Thesis-extra/one.md",
    content: "Outside",
    projectPath: "/old",
    projectRelativePath: "old.md",
    projectSha256: "old",
  };
  const session = createProjectSession(() => [chapter, unrelated]);
  const project = {
    path: "c:/books/thesis/",
    files: [{ path: "one.md", sha256: "new-disk-hash" }],
    diagnostics: [{ severity: "warning", message: "Title missing" }],
  };
  session.apply({ path: project.path });
  const previous = session.capture();
  chapter.bibliographyDiagnostics = [{ code: "STALE" }];
  session.apply(project);
  assert.equal(session.project, project);
  assert.equal(session.generation, 2);
  assert.equal(session.isCurrent(previous), false);
  assert.deepEqual(session.diagnostics, project.diagnostics);
  assert.deepEqual(chapter.bibliographyDiagnostics, []);
  assert.equal(chapter.content, "Unsaved edits");
  assert.equal(chapter.savedContent, "Original");
  assert.equal(chapter.revision, "old:" + hash);
  assert.equal(chapter.projectPath, project.path);
  assert.equal(chapter.projectRelativePath, "one.md");
  assert.equal(chapter.projectSha256, hash);
  assert.equal(unrelated.projectPath, undefined);
  assert.equal(unrelated.projectRelativePath, undefined);
  assert.equal(unrelated.projectSha256, undefined);
  assert.equal(unrelated.content, "Outside");
});

test("membership removal leaves drafts intact and never invents an optimistic revision", () => {
  const draft = { content: "Draft", projectPath: "/old", projectRelativePath: "old.md" };
  attachProjectMembership(draft, { path: "/book", files: [] });
  assert.deepEqual(draft, { content: "Draft" });
  const document = { path: "/book/one.md", revision: null };
  attachProjectMembership(document, {
    path: "/book",
    files: [{ path: "one.md", sha256: "disk-hash" }],
  });
  assert.equal(document.projectSha256, "");
  attachProjectMembership(document, null);
  assert.equal(document.projectPath, undefined);
});

test("book chapter membership is scoped to the current project's canonical path", () => {
  const session = createProjectSession(() => []);
  session.apply({ path: "C:/Books/Thesis", book: { chapters: [{ path: "chapter.md" }] } });
  assert.equal(
    session.isBookChapter({
      projectPath: "c:\\books\\thesis",
      projectRelativePath: "chapter.md",
    }),
    true,
  );
  assert.equal(
    session.isBookChapter({
      projectPath: "C:/Books/Other",
      projectRelativePath: "chapter.md",
    }),
    false,
  );
});
