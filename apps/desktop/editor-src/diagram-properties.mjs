import { directions, shapes, newDiagramNode } from "./diagram-model.mjs";
const shapeGlyphs = {
  rect: "▭",
  round: "▢",
  diamond: "◇",
  circle: "○",
  stadium: "⬬",
  database: "⛁",
  hexagon: "⬡",
  subroutine: "▣",
  parallelogram: "▱",
  reverseParallelogram: "▱",
};
const connectors = [
  ["-->", "Arrow", "پیکان"],
  ["---", "Line", "خط"],
  ["-.->", "Dotted arrow", "پیکان نقطه‌چین"],
  ["==>", "Thick arrow", "پیکان ضخیم"],
];

export function createDiagramProperties({
  clearSelection,
  properties,
  selected,
  create,
  t,
  changed,
  button,
  addNode,
  atLimit,
  choose,
  setConnection,
  viewport,
  reflect,
  history,
  labelControl,
  getDraft,
  getSelection,
}) {
  function drawProperties() {
    properties.replaceChildren();
    const entry = selected();
    const heading = create(
      "h3",
      "",
      entry
        ? getSelection().kind === "nodes"
          ? t("Node", "گره")
          : t("Connection", "اتصال")
        : t("Flowchart", "فلوچارت"),
    );
    properties.append(heading);
    if (!entry) {
      properties.append(
        selectControl(
          t("Direction", "جهت"),
          getDraft().model.direction,
          directions.map(([key, en, persian]) => [
            key === "TD" && getDraft().model.direction === "TB" ? "TB" : key,
            t(en, persian),
          ]),
          (direction) => {
            getDraft().model.direction = direction;
            changed();
          },
        ),
      );
      properties.append(
        create(
          "p",
          "",
          t("Select a node or connection to edit it.", "گره یا اتصال را برای ویرایش انتخاب کنید."),
        ),
      );
      return;
    }
    const kind = getSelection().kind;
    const label = textControl(
      kind === "nodes" ? t("Node label", "نام گره") : t("Connection label", "برچسب اتصال"),
      entry.label,
      (value) => {
        entry.label = value;
      },
    );
    label.querySelector("input").disabled = kind === "edges" && entry.kind === "---";
    properties.append(label);
    if (kind === "nodes") {
      const palette = create("fieldset", "cm-diagram-shapes");
      palette.append(create("legend", "", t("Shape", "شکل")));
      for (const [shape, [, , en, persian]] of Object.entries(shapes)) {
        const option = button(
          t(en, persian),
          () => {
            entry.shape = shape;
            for (const control of palette.querySelectorAll("button"))
              control.setAttribute("aria-pressed", String(control === option));
            changed();
          },
          shapeGlyphs[shape],
        );
        option.dataset.shape = shape;
        option.setAttribute("aria-pressed", String(entry.shape === shape));
        palette.append(option);
      }
      const related = button(t("Add connected node", "افزودن گره متصل"), () => addNode(entry.id));
      related.disabled = atLimit(2);
      properties.append(palette, related);
    } else {
      const nodes = getDraft().model.nodes.map(({ id, label }) => [id, label]);
      properties.append(
        selectControl(t("From", "مبدأ"), entry.from, nodes, (id) => {
          entry.from = id;
          changed();
        }),
        selectControl(t("To", "مقصد"), entry.to, nodes, (id) => {
          entry.to = id;
          changed();
        }),
        selectControl(
          t("Connector", "نوع اتصال"),
          entry.kind,
          connectors.map(([id, en, persian]) => [id, t(en, persian)]),
          (value) => {
            entry.kind = value;
            if (value === "---") entry.label = "";
            const input = label.querySelector("input");
            input.value = entry.label;
            input.disabled = value === "---";
            changed();
          },
        ),
      );
    }
    const row = create("div", "cm-diagram-tools cm-diagram-property-actions");
    const duplicate = button(t("Duplicate", "تکثیر"), () => {
      if (atLimit()) return;
      if (kind === "nodes") {
        const node = newDiagramNode(getDraft().model, entry.label, entry.shape);
        getDraft().model.nodes.push(node);
        choose(kind, node.id, { focus: true, reveal: true });
      } else {
        getDraft().model.edges.push({ ...entry });
        choose(kind, getDraft().model.edges.length - 1, { focus: true, reveal: true });
      }
      changed();
    });
    duplicate.disabled = atLimit();
    const remove = button(t("Delete", "حذف"), () => {
      if (kind === "nodes") {
        getDraft().model.nodes = getDraft().model.nodes.filter(({ id }) => id !== entry.id);
        getDraft().model.edges = getDraft().model.edges.filter(
          ({ from, to }) => from !== entry.id && to !== entry.id,
        );
      } else getDraft().model.edges.splice(getSelection().key, 1);
      clearSelection();
      setConnection(false);
      drawProperties();
      viewport.focus({ preventScroll: true });
      changed();
    });
    remove.classList.add("cm-diagram-delete");
    if (
      kind === "nodes" &&
      getDraft().model.edges.some(({ from, to }) => from === entry.id || to === entry.id)
    ) {
      remove.title = t("Delete node and its connections", "حذف گره و اتصال‌های آن");
    }
    row.append(
      duplicate,
      remove,
      button(t("Deselect", "لغو انتخاب"), () => {
        clearSelection();
        drawProperties();
        reflect();
        viewport.focus({ preventScroll: true });
      }),
    );
    properties.append(row);
  }

  function textControl(label, value, update) {
    const input = create("input");
    input.dir = "auto";
    input.maxLength = 500;
    input.value = value;
    input.addEventListener("input", () => {
      update(input.value);
      changed(input);
    });
    input.addEventListener("blur", () => history.endGroup());
    return labelControl(label, input);
  }

  function selectControl(label, value, choices, update) {
    const select = create("select");
    for (const [id, caption] of choices) select.add(new Option(caption, id));
    select.value = value;
    select.addEventListener("change", () => update(select.value));
    return labelControl(label, select);
  }
  return { drawProperties };
}
