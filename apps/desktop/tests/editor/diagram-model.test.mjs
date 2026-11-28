import assert from "node:assert/strict";
import test from "node:test";
import {
  diagramModel,
  diagramSource,
  diagramTemplate,
  directions,
  newDiagramNode,
  shapes,
  validDiagramModel,
} from "../../editor-src/diagram-model.mjs";

test("flowchart templates and directional forms round-trip in both languages", () => {
  for (const [direction] of directions) {
    for (const fa of [false, true]) {
      for (const template of ["blank", "basic", "branch"]) {
        const model = diagramModel(diagramTemplate(template, direction, fa));
        assert.ok(model);
        assert.equal(model.direction, direction);
        assert.deepEqual(diagramModel(diagramSource(model)), model);
        assert.equal(validDiagramModel(model), template !== "blank");
      }
    }
  }
});

test("semicolons, comments, repeated shapes, chains, labels and connectors", () => {
  const source = [
    "%% lead",
    "graph TB; A((Start)); A[Start updated] --> B --> C",
    "B -. retry .-> C; C ==>|final| A %% trailing",
    "A --- B",
  ].join("\n");
  const model = diagramModel(source);
  assert.deepEqual(model.comments, ["%% lead", "%% trailing"]);
  assert.deepEqual(model.nodes[0], { id: "A", label: "Start updated", shape: "circle" });
  assert.deepEqual(
    model.edges.map(({ kind }) => kind),
    ["-->", "-->", "-.->", "==>", "---"],
  );
  assert.deepEqual(diagramModel(diagramSource(model)), model);
  const copy = newDiagramNode(model, model.nodes[0].label, model.nodes[0].shape);
  assert.equal(copy.shape, "circle");
  model.nodes.push(copy);
  assert.deepEqual(diagramModel(diagramSource(model)), model);
});

test("every shape can be serialized and then edited", () => {
  const model = diagramModel("flowchart LR");
  for (const shape of Object.keys(shapes))
    model.nodes.push(newDiagramNode(model, "آزمایش " + shape, shape));
  assert.deepEqual(diagramModel(diagramSource(model)), model);
  model.nodes[1].label = "";
  assert.equal(validDiagramModel(model), false);
});

test("unsupported and ambiguous syntax stays outside the form", () => {
  for (const code of [
    "sequenceDiagram\nA->>B: Hello",
    "gantt\nsection Task",
    "flowchart TD\nsubgraph Group\nA\nend",
    "flowchart TD\nA:::class",
    "flowchart TD\n%%{init: {}}%%\nA",
    "flowchart TD\nA --> |label| B",
    "flowchart TD\nA -->|label| B --> C",
    "flowchart TD\nA-->B-->C",
    "flowchart TD\nA --> ???",
    'flowchart TD\nA["incomplete]',
    "flowchart TD\nA --> [B]",
  ])
    assert.equal(diagramModel(code), null, code);
});
