import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve("eslint"))("espree");

const root = fileURLToPath(new URL("../../", import.meta.url));

function moduleDependencies(source, { dynamicOnly = false } = {}) {
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module" });
  const nodes = [ast];
  const imports = new Set();
  while (nodes.length) {
    const node = nodes.pop();
    const specifier = node.source?.value;
    if (typeof specifier === "string" && (!dynamicOnly || node.type === "ImportExpression"))
      imports.add(specifier);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) nodes.push(...value.filter((entry) => entry?.type));
      else if (value?.type) nodes.push(value);
    }
  }
  return imports;
}

function findCycle(graph) {
  const active = new Set();
  const finished = new Set();
  function visit(path) {
    if (finished.has(path)) return null;
    if (active.has(path)) {
      const chain = [...active];
      return [...chain.slice(chain.indexOf(path)), path];
    }
    active.add(path);
    for (const dependency of graph.get(path)) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    active.delete(path);
    finished.add(path);
    return null;
  }
  for (const path of graph.keys()) {
    const cycle = visit(path);
    if (cycle) return cycle;
  }
  return null;
}

test("source dependency check follows re-exports and fixed dynamic imports", () => {
  const source = 'export { x } from "./x.mjs"; import("./y.mjs"); import(foo);';
  assert.deepEqual([...moduleDependencies(source)], ["./y.mjs", "./x.mjs"]);
  assert.deepEqual([...moduleDependencies(source, { dynamicOnly: true })], ["./y.mjs"]);
  assert.deepEqual(
    findCycle(
      new Map([
        ["one", ["two"]],
        ["two", ["one"]],
      ]),
    ),
    ["one", "two", "one"],
  );
  assert.equal(
    findCycle(
      new Map([
        ["one", ["two"]],
        ["two", []],
      ]),
    ),
    null,
  );
});

test("ESLint enforces desktop dependency boundaries", async () => {
  const eslint = new ESLint({ cwd: root });
  const fixtures = [
    ["core/example.mjs", "./i18n.mjs", "../adapters/storage.mjs"],
    ["core/example.mjs", "./path-names.mjs", "../features/export/selection.mjs"],
    ["ui/example.mjs", "../core/path-names.mjs", "../adapters/tauri.mjs"],
    ["features/books/example.mjs", "../../adapters/book-api.mjs", "../../main.mjs"],
    ["preview/example.mjs", "../core/path-names.mjs", "../main.mjs"],
    ["adapters/example.mjs", "../core/path-names.mjs", "../main.mjs"],
  ];
  for (const [file, allowed, forbidden] of fixtures) {
    const filePath = `frontend/js/${file}`;
    const [valid] = await eslint.lintText(`import ${JSON.stringify(allowed)};`, { filePath });
    const [invalid] = await eslint.lintText(`import ${JSON.stringify(forbidden)};`, { filePath });
    assert.equal(valid.errorCount, 0, `${file} importing ${allowed}`);
    assert.deepEqual(
      invalid.messages.map(({ ruleId }) => ruleId),
      ["no-restricted-imports"],
      `${file} importing ${forbidden}`,
    );
  }
});

test("desktop source modules honor dependency boundaries and contain no cycles", async () => {
  const eslint = new ESLint({ cwd: root });
  const paths = ["frontend/js", "editor-src"].flatMap((folder) =>
    readdirSync(resolve(root, folder), { recursive: true })
      .filter((path) => path.endsWith(".mjs") && !path.split(sep).includes("vendor"))
      .map((path) => resolve(root, folder, path)),
  );
  const { dependencies: declared } = JSON.parse(
    readFileSync(resolve(root, "package.json"), "utf8"),
  );
  const known = new Set(paths);
  const graph = new Map();
  for (const path of paths) {
    const source = readFileSync(path, "utf8");
    const modulePath = relative(root, path).split(sep).join("/");
    const dependencies = [];
    for (const specifier of moduleDependencies(source)) {
      if (!specifier.startsWith(".")) {
        // A transitive dependency can disappear from node_modules when the lockfile changes.
        const parts = specifier.split("/");
        const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
        assert.ok(Object.hasOwn(declared, name), modulePath + " directly imports " + name);
        continue;
      }
      const target = resolve(dirname(path), specifier);
      if (known.has(target)) dependencies.push(target);
      else {
        assert.ok(target.startsWith(resolve(root, "frontend/js/vendor") + sep), modulePath);
        assert.ok(statSync(target).isFile(), modulePath + " imports " + specifier);
      }
    }
    for (const dependency of dependencies) {
      const target = relative(root, dependency).split(sep).join("/");
      const edge = `${modulePath} -> ${target}`;
      if (modulePath.startsWith("editor-src/")) {
        assert.ok(!target.startsWith("frontend/js/features/"), edge);
      }
      if (modulePath.startsWith("frontend/js/features/documents/")) {
        assert.doesNotMatch(target, /^frontend\/js\/features\/(workspace|library)\//, edge);
      }
      if (modulePath.startsWith("frontend/js/features/")) {
        assert.notEqual(target, "frontend/js/adapters/tauri.mjs", edge);
      }
    }
    graph.set(path, dependencies);
    // ESLint's static import rule can check the same specifiers as a dynamic import.
    for (const specifier of moduleDependencies(source, { dynamicOnly: true })) {
      const [result] = await eslint.lintText(`import ${JSON.stringify(specifier)};`, {
        filePath: path,
      });
      assert.equal(result.errorCount, 0, `${relative(root, path)} importing ${specifier}`);
    }
  }
  const cycle = findCycle(graph);
  assert.equal(cycle, null, cycle?.map((path) => relative(root, path)).join(" -> "));
});
