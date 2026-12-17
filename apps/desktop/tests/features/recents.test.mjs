import test from "node:test";
import assert from "node:assert/strict";
import {
  addRecent,
  createRecentDocuments,
  RECENT_STORAGE_KEY,
  normalizeRecents,
  removeRecent,
  writeRecents,
} from "../../frontend/js/features/documents/recents.mjs";
import { librarySourceContains } from "../../frontend/js/features/library/catalog.mjs";
import { openedAgo, recentType } from "../../frontend/js/features/workspace/new-tab.mjs";
test("a recent document is forgotten by path identity", () => {
  const items = [
    { path: "C:\\Docs\\A.md", openedAt: 3 },
    { path: "/tmp/b.md", openedAt: 2 },
  ];
  assert.deepEqual(removeRecent(items, "c:\\docs\\a.md"), [{ path: "/tmp/b.md", openedAt: 2 }]);
  assert.deepEqual(removeRecent(items, "/tmp/missing.md"), items);
});
test("the new tab names a recent file's type from the Library, then from its name", () => {
  assert.equal(recentType("/notes/today.txt"), "note");
  assert.equal(recentType("/cv/ava.resume.json"), "resume");
  assert.equal(recentType("/data/GUIDE.en.sheet.json"), "sheet");
  assert.equal(recentType("/data/other.json"), "");
  assert.equal(recentType("/data/other.json", "sheet"), "sheet");
  assert.equal(recentType("/report.md", "unknown"), "article");
});
test("the new tab says how long ago a file was opened", () => {
  const now = Date.UTC(2026, 11, 6, 12);
  assert.equal(openedAgo(now - 20_000, "en", now), "this minute");
  assert.equal(openedAgo(now - 5 * 60_000, "en", now), "5 minutes ago");
  assert.equal(openedAgo(now - 26 * 3_600_000, "en", now), "yesterday");
  assert.equal(openedAgo(now - 3 * 86_400_000, "fa", now), "۳ روز پیش");
});
test("deduplicate and order", () => {
  const items = normalizeRecents([
    { path: "C:\\Docs\\A.md", openedAt: 1 },
    { path: "c:\\docs\\a.md", openedAt: 4 },
    { path: "/tmp/b.md", openedAt: 2 },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].openedAt, 4);
});
test("bounded recents", () => {
  let items = [];
  for (let i = 0; i < 12; i++) items = addRecent(items, `/tmp/${i}.md`, i + 1);
  assert.equal(items.length, 8);
  assert.equal(items[0].path, "/tmp/11.md");
});
test("storage failures are non-fatal", () => {
  const storage = {
    setItem() {
      throw new Error("quota");
    },
  };
  assert.deepEqual(writeRecents([{ path: "/saved.md", openedAt: 1 }], storage), [
    { path: "/saved.md", openedAt: 1 },
  ]);
});

test("forgetting a deleted Book removes its descendants without touching similarly named paths", () => {
  const items = [
    { path: "C:/Books/کتاب/فصل.md", openedAt: 4 },
    { path: "C:/Books/کتاب/extra/notes.txt", openedAt: 3 },
    { path: "C:/Books/کتاب-old/keep.md", openedAt: 2 },
    { path: "C:/Books/keep.md", openedAt: 1 },
  ];
  const stored = new Map([[RECENT_STORAGE_KEY, JSON.stringify(items)]]);
  const recents = createRecentDocuments({
    getItem: (key) => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
  });
  const book = { type: "book", path: "c:/books/کتاب/" };
  recents.forgetMatching((path) => librarySourceContains(book, path));

  assert.deepEqual(recents.list(), items.slice(2));
  assert.deepEqual(JSON.parse(stored.get(RECENT_STORAGE_KEY)), items.slice(2));
});
