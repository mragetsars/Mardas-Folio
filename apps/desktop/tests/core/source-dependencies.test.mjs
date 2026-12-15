import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve("eslint"))("espree");

function moduleDependencies(source) {
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module" });
  const nodes = [ast];
  const imports = new Set();
  while (nodes.length) {
    const node = nodes.pop();
    const specifier = node.source?.value;
    if (typeof specifier === "string" && specifier.startsWith(".")) imports.add(specifier);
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
  assert.deepEqual(
    [...moduleDependencies('export { x } from "./x.mjs"; import("./y.mjs"); import(foo);')],
    ["./y.mjs", "./x.mjs"],
  );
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

test("desktop source modules form an acyclic dependency graph", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const paths = ["frontend/js", "editor-src"].flatMap((folder) =>
    readdirSync(resolve(root, folder), { recursive: true })
      .filter((path) => path.endsWith(".mjs") && !path.split(sep).includes("vendor"))
      .map((path) => resolve(root, folder, path)),
  );
  const known = new Set(paths);
  const graph = new Map(
    paths.map((path) => [
      path,
      [...moduleDependencies(readFileSync(path, "utf8"))]
        .map((specifier) => resolve(dirname(path), specifier))
        .filter((dependency) => known.has(dependency)),
    ]),
  );
  const cycle = findCycle(graph);
  assert.equal(cycle, null, cycle?.map((path) => relative(root, path)).join(" -> "));
});
