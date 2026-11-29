import test from "node:test";
import assert from "node:assert/strict";
import { compactTabTitle, tabLocations } from "../../frontend/js/features/documents/tab-label.mjs";

const width = (value) => Array.from(new Intl.Segmenter().segment(value)).length;

test("tab titles retain a readable middle-truncated head and meaningful filename ending", () => {
  assert.equal(compactTabTitle("New report 13", 13, width), "New report 13");
  assert.equal(compactTabTitle("GUIDE.en.md", 11, width), "GUIDE.en.md");
  assert.equal(
    compactTabTitle("Editorial-handoff-release-14.fa.md", 18, width),
    "Editorial…14.fa.md",
  );
  const grapheme = "👩🏽‍💻";
  assert.equal(
    compactTabTitle(grapheme + " notes for archive.fa.md", 12, width),
    grapheme + " n…ve.fa.md",
  );
});

test("equal file names show the shortest parent that distinguishes their paths", () => {
  const models = [
    { id: "draft", title: "Report.md" },
    { id: "a", title: "Report.md", path: "C:\\Archive\\2026\\Report.md" },
    { id: "b", title: "Report.md", path: "C:\\Drafts\\2026\\Report.md" },
    { id: "c", title: "Report.md", path: "C:\\2024\\Report.md" },
    { id: "guide", title: "Guide.md", path: "C:\\Guide.md" },
  ];
  assert.deepEqual(
    [...tabLocations(models)],
    [
      ["a", "Archive/2026"],
      ["b", "Drafts/2026"],
      ["c", "2024"],
    ],
  );
});
