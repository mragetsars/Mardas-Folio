import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SESSION_PATHS,
  SESSION_STORAGE_KEY,
  readSession,
  writeSession,
} from "../../frontend/js/features/documents/session.mjs";

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("authoring session stores unique saved paths and active path", () => {
  const store = storage();
  writeSession(
    [{ path: "C:\\A.md" }, { path: "c:/a.md" }, { path: null }, { path: "/b.md" }],
    { path: "/b.md" },
    "C:\\Project",
    store,
  );
  assert.deepEqual(readSession(store), {
    paths: ["C:\\A.md", "/b.md"],
    activePath: "/b.md",
    projectPath: "C:\\Project",
  });
});

test("older or malformed session data does not prevent later session writes", () => {
  const store = storage();
  store.setItem(SESSION_STORAGE_KEY, "[");
  assert.deepEqual(readSession(store), { paths: [], activePath: null, projectPath: null });

  const paths = Array.from(
    { length: MAX_SESSION_PATHS + 2 },
    (_, index) => `/project/سند-${index}.md`,
  );
  store.setItem(SESSION_STORAGE_KEY, JSON.stringify({ paths: [null, 4, " ", ...paths] }));
  assert.deepEqual(readSession(store), {
    paths: paths.slice(0, MAX_SESSION_PATHS),
    activePath: null,
    projectPath: null,
  });
  const selected = { path: "/project/تازه.md" };
  assert.deepEqual(writeSession([selected], selected, null, store), readSession(store));
});

test("writing a session survives unavailable storage and a failed write", () => {
  const store = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
  };
  const expected = { paths: ["/project/a.md"], activePath: "/project/a.md", projectPath: null };
  const document = { path: expected.activePath };
  for (const storage of [null, store]) {
    assert.deepEqual(readSession(storage), { paths: [], activePath: null, projectPath: null });
    assert.deepEqual(writeSession([document], document, null, storage), expected);
  }
});

test("the selected saved tab survives the session limit and older sessions", () => {
  const store = storage();
  const paths = Array.from(
    { length: MAX_SESSION_PATHS + 2 },
    (_, index) => `/project/سند-${index}.md`,
  );
  const active = { path: paths.at(-1) };
  const expected = {
    paths: [...paths.slice(0, MAX_SESSION_PATHS - 1), active.path],
    activePath: active.path,
    projectPath: null,
  };
  writeSession(
    paths.map((path) => ({ path })),
    active,
    null,
    store,
  );
  assert.deepEqual(readSession(store), expected);
  store.setItem(
    SESSION_STORAGE_KEY,
    JSON.stringify({ paths: paths.slice(0, MAX_SESSION_PATHS), activePath: active.path }),
  );
  assert.deepEqual(readSession(store), expected);
});
