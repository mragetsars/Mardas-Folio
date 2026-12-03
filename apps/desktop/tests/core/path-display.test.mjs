import test from "node:test";
import assert from "node:assert/strict";
import { compactDocumentLocation, displayFilePath } from "../../frontend/js/core/path-display.mjs";

test("locations preserve distinguishing folders without repeating a document filename", () => {
  assert.equal(
    compactDocumentLocation("E:\\Downloads\\Browser.Chrome\\README.md"),
    "Downloads / Browser.Chrome",
  );
  assert.equal(compactDocumentLocation("/home/writer/پروژه/فصل‌ها/یادداشت.md"), "پروژه / فصل‌ها");
  assert.equal(
    compactDocumentLocation(
      "\\\\wsl.localhost\\Ubuntu\\home\\writer\\Codes\\Notes\\Mardas Folio\\README.md",
    ),
    "Notes / Mardas Folio",
  );
});

test("project-relative locations use path boundaries and Windows identity rules", () => {
  assert.equal(
    compactDocumentLocation("C:\\Work\\Book\\chapters\\one.md", { projectPath: "c:/work/book" }),
    "chapters",
  );
  assert.equal(
    compactDocumentLocation("/work/book/chapter/one.md", { projectPath: "/work/book" }),
    "chapter",
  );
  assert.equal(compactDocumentLocation("/work/book/one.md", { projectPath: "/work/book" }), "book");
  assert.equal(
    compactDocumentLocation("/work/book-two/chapters/one.md", { projectPath: "/work/book" }),
    "book-two / chapters",
  );
});

test("extended Windows and UNC paths are display-normalized without mutating the input", () => {
  const source = "\\\\?\\C:\\Users\\writer\\Documents\\note.md";
  assert.equal(compactDocumentLocation(source), "writer / Documents");
  assert.equal(source, "\\\\?\\C:\\Users\\writer\\Documents\\note.md");
  assert.equal(
    compactDocumentLocation("\\\\?\\UNC\\server\\share\\book\\chapter.md"),
    "share / book",
  );
});

test("full paths shown to the user keep Windows drive and UNC paths copyable", () => {
  assert.equal(displayFilePath("\\\\?\\C:\\Test Cases\\گزارش.pdf"), "C:\\Test Cases\\گزارش.pdf");
  assert.equal(
    displayFilePath("\\\\?\\UNC\\server\\share\\note.txt"),
    "\\\\server\\share\\note.txt",
  );
  assert.equal(displayFilePath("/home/test/گزارش.pdf"), "/home/test/گزارش.pdf");
});

test("root-level files and unsaved documents retain meaningful fallback values", () => {
  assert.equal(compactDocumentLocation("C:\\note.md"), "C:/");
  assert.equal(compactDocumentLocation("/note.md"), "/");
  assert.equal(compactDocumentLocation("note.md"), "");
  assert.equal(compactDocumentLocation(null), "");
});
