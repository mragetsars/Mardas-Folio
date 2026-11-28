import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
import { editorDialog } from "./editor-dialog.mjs";
import {
  diagramItemLimit,
  diagramModel,
  diagramSource,
  diagramSourceLimit,
  directions,
  newDiagramNode,
  shapes,
  validDiagramModel,
} from "./diagram-model.mjs";

const normalize = (text) =>
  String(text).toLocaleLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک");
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

export function openDiagramEditor(view, { model, source, renderer, trigger, apply }) {
  const fa = document.documentElement.lang.startsWith("fa");
  const t = (en, persian) => (fa ? persian : en);
  const modal = editorDialog(view, t("Edit diagram", "ویرایش نمودار"), {
    returnFocus: trigger,
    hasDraft: () => code() !== source || sourceDirty || Boolean(labelEdit),
  });
  modal.dialog.classList.add("cm-editor-workspace", "cm-diagram-dialog");
  const state = {
    model: model && structuredClone(model),
    imported: source,
    canonical: model && diagramSource(model),
  };
  let draft = state;
  const history = draftHistory(state);
  const code = () => {
    if (!draft.model) return draft.imported;
    const next = diagramSource(draft.model);
    return next === draft.canonical ? draft.imported : next;
  };
  let selection = null;
  let connecting = false;
  let from = null;
  let revision = 0;
  let painted = null;
  let timer;
  let sourceDirty = false;
  let zoom = 1;
  let fit = true;
  let fitImported = false;
  let pan = null;
  let suppressClick = false;
  let rendered = null;
  let activeWorkspace = null;
  let labelEdit = null;

  function create(tag, cls, label) {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (label) element.textContent = label;
    return element;
  }

  function button(label, action, text = label) {
    const control = create("button", "button secondary", text);
    control.type = "button";
    control.title = control.ariaLabel = label;
    control.addEventListener("click", action);
    return control;
  }

  function labelControl(label, control) {
    const wrapper = create("label");
    wrapper.append(create("span", "", label), control);
    return wrapper;
  }

  function selectControl(label, value, choices, update) {
    const select = create("select");
    for (const [id, caption] of choices) select.add(new Option(caption, id));
    select.value = value;
    select.addEventListener("change", () => update(select.value));
    return labelControl(label, select);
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

  const workspace = create("div", "cm-diagram-workspace");
  const toolbar = create("div", "cm-diagram-toolbar");
  const workflow = create("div", "cm-diagram-tools");
  const historyTools = create("div", "cm-diagram-tools");
  const add = button(t("Add node", "افزودن گره"), () => addNode(), t("+ Add node", "+ افزودن گره"));
  const connect = button(t("Connect nodes", "اتصال گره‌ها"), () => setConnection(!connecting));
  const undo = button(
    t("Undo diagram change", "واگردانی تغییر نمودار"),
    () => travel(false),
    t("Undo", "واگردانی"),
  );
  const redo = button(
    t("Redo diagram change", "انجام دوبارهٔ تغییر نمودار"),
    () => travel(true),
    t("Redo", "انجام دوباره"),
  );
  const expand = button(
    t("Expand workspace", "گسترش فضای ویرایش"),
    () => {
      const expanded = modal.dialog.classList.toggle("cm-editor-expanded");
      expand.setAttribute("aria-pressed", String(expanded));
      if (fit) requestAnimationFrame(() => resize(true));
    },
    "⛶",
  );
  expand.setAttribute("aria-pressed", "false");
  workflow.append(add, connect);
  historyTools.append(undo, redo, expand);

  const searchArea = create("div", "cm-diagram-search");
  const search = create("input");
  search.type = "search";
  search.placeholder = search.ariaLabel = t("Find nodes or connections", "یافتن گره یا اتصال");
  const results = create("div", "cm-diagram-results");
  results.hidden = true;
  searchArea.append(search, results);
  toolbar.append(workflow, historyTools, searchArea);

  const split = create("div", "cm-diagram-split");
  const surface = create("div", "cm-diagram-surface");
  const viewport = create("div", "cm-diagram-viewport");
  viewport.dir = "ltr";
  viewport.tabIndex = 0;
  viewport.ariaLabel = t("Diagram canvas", "بوم نمودار");
  viewport.setAttribute("role", "region");
  const world = create("div", "cm-diagram-world");
  viewport.append(world);
  const bar = create("div", "cm-diagram-viewport-bar");
  const zoomTools = create("div", "cm-diagram-tools cm-diagram-zoom");
  const zoomValue = create("output");
  zoomValue.ariaLabel = t("Canvas zoom", "بزرگ‌نمایی بوم");
  const zoomOut = button(t("Zoom out", "کوچک‌نمایی"), () => zoomSelection(zoom / 1.25), "−");
  const zoomIn = button(t("Zoom in", "بزرگ‌نمایی"), () => zoomSelection(zoom * 1.25), "+");
  const fitButton = button(
    t("Fit to canvas", "جا دادن در بوم"),
    () => {
      fit = true;
      resize(true);
    },
    t("Fit", "جا دادن"),
  );
  const reset = button(
    t("Reset zoom to 100%", "بازنشانی بزرگ‌نمایی به ۱۰۰٪"),
    () => zoomSelection(1),
    "1:1",
  );
  const panButton = button(
    t("Pan canvas", "پیمایش بوم"),
    () => {
      const active = viewport.classList.toggle("cm-diagram-panning");
      panButton.setAttribute("aria-pressed", String(active));
      viewport.focus();
    },
    t("Pan", "پیمایش"),
  );
  panButton.setAttribute("aria-pressed", "false");
  zoomTools.append(zoomOut, zoomValue, zoomIn, fitButton, reset, panButton);
  const count = create("span", "cm-diagram-count");
  const propsButton = button(
    t("Toggle properties", "نمایش یا پنهان‌کردن ویژگی‌ها"),
    () => {
      properties.hidden = !properties.hidden;
      propsButton.setAttribute("aria-expanded", String(!properties.hidden));
      if (fit) requestAnimationFrame(() => resize(true));
    },
    t("Properties", "ویژگی‌ها"),
  );
  propsButton.setAttribute("aria-expanded", "true");
  bar.append(zoomTools, count, propsButton);

  const instruction = create("div", "cm-diagram-instruction");
  instruction.setAttribute("role", "status");
  // The dialog itself owns the outer form. Keep Enter local to this control.
  const labelField = create("input");
  labelField.type = "text";
  labelField.dir = "auto";
  labelField.maxLength = 500;
  const inlineLabel = labelControl("", labelField);
  const saveLabel = button(t("Save label", "ذخیرهٔ برچسب"), () => finishLabel(true), "✓");
  const cancelLabel = button(
    t("Cancel label edit", "لغو ویرایش برچسب"),
    () => finishLabel(false),
    "×",
  );
  const labelTools = create("div", "cm-diagram-tools");
  labelTools.append(saveLabel, cancelLabel);
  const floating = create("div", "cm-diagram-label-editor");
  floating.append(inlineLabel, labelTools);
  floating.hidden = true;
  surface.append(viewport, instruction, bar, floating);
  const properties = create("aside", "cm-diagram-properties");
  properties.ariaLabel = t("Diagram properties", "ویژگی‌های نمودار");
  split.append(surface, properties);
  workspace.append(toolbar, split);

  const sourcePane = create("section", "cm-diagram-source");
  sourcePane.hidden = Boolean(model);
  const currentSource = create("textarea", "cm-source-current");
  currentSource.dir = "ltr";
  currentSource.rows = 4;
  currentSource.readOnly = true;
  currentSource.value = source;
  const sourceInput = create("textarea", "cm-source-import");
  sourceInput.dir = "ltr";
  sourceInput.spellcheck = false;
  sourceInput.maxLength = diagramSourceLimit;
  sourceInput.rows = 4;
  sourceInput.placeholder = t("Paste a flowchart here", "کد فلوچارت را اینجا بچسبانید");
  const sourceStatus = create("p");
  sourceStatus.setAttribute("role", "status");
  const sourceActions = create("div", "cm-diagram-tools");
  const importButton = button(t("Import Mermaid", "ورود Mermaid"), importSource);
  const copyButton = button(t("Copy current Mermaid", "کپی Mermaid فعلی"), async () => {
    try {
      await navigator.clipboard.writeText(code());
      sourceStatus.textContent = t("Copied.", "کپی شد.");
    } catch {
      currentSource.select();
      sourceStatus.textContent = t(
        "Clipboard unavailable. Select the source to copy it.",
        "کلیپ‌بورد در دسترس نیست. کد را انتخاب و کپی کنید.",
      );
    }
  });
  if (model) sourceActions.append(importButton);
  sourceActions.append(copyButton);
  sourcePane.append(
    create(
      "p",
      "",
      model
        ? t(
            "Import a flowchart or copy the current draft.",
            "فلوچارت وارد کنید یا پیش‌نویس را کپی کنید.",
          )
        : t(
            "This diagram is outside the visual flowchart grammar. The original source is preserved.",
            "این نمودار خارج از ساختار قابل ویرایش فلوچارت است. کد اصلی حفظ می‌شود.",
          ),
    ),
    labelControl(t("Current Mermaid", "Mermaid فعلی"), currentSource),
    ...(model ? [labelControl(t("Mermaid to import", "Mermaid برای ورود"), sourceInput)] : []),
    sourceActions,
    sourceStatus,
  );
  const sourceToggle = button(t("Mermaid source", "کد Mermaid"), () =>
    setSourcePane(sourcePane.hidden),
  );
  if (model) modal.footer.prepend(sourceToggle);
  modal.apply.hidden = !model;
  sourceToggle.classList.add("cm-editor-source-toggle");
  sourceInput.addEventListener("input", () => {
    sourceDirty = Boolean(sourceInput.value);
    sourceStatus.textContent = "";
  });

  function setSourcePane(show) {
    if (show && labelEdit) finishLabel(true, false);
    sourcePane.hidden = !show;
    workspace.hidden = show;
    sourceToggle.setAttribute("aria-pressed", String(show));
    if (show) currentSource.focus();
    else viewport.focus({ preventScroll: true });
  }

  function atLimit(extra = 1) {
    return draft.model.nodes.length + draft.model.edges.length + extra > diagramItemLimit;
  }

  function addNode(parent = null) {
    if (atLimit(parent ? 2 : 1)) return;
    const node = newDiagramNode(draft.model, t("New node", "گره جدید"));
    draft.model.nodes.push(node);
    if (parent) draft.model.edges.push({ from: parent, to: node.id, label: "", kind: "-->" });
    setConnection(false);
    choose("nodes", node.id, { focus: true, reveal: true });
    changed();
  }

  function selected() {
    if (!selection) return null;
    return selection.kind === "nodes"
      ? draft.model.nodes.find((node) => node.id === selection.key)
      : draft.model.edges[selection.key];
  }

  function nodeCaption(id) {
    return draft.model.nodes.find((node) => node.id === id)?.label || id;
  }

  function edgeCaption(edge) {
    const endpoints = nodeCaption(edge.from) + " → " + nodeCaption(edge.to);
    return edge.label ? endpoints + " · " + edge.label : endpoints;
  }

  function getPick(kind, key) {
    return [...world.querySelectorAll("[data-diagram-pick]")].find(
      (element) =>
        element.dataset.diagramPick === kind && element.dataset.diagramKey === String(key),
    );
  }

  function reflect() {
    const items = [...world.querySelectorAll("[data-diagram-pick]")];
    const preferred = selection && getPick(selection.kind, selection.key);
    for (const item of items) {
      const selectedItem = item === preferred;
      item.setAttribute("aria-pressed", String(selectedItem));
      item.classList.toggle(
        "cm-diagram-from",
        item.dataset.diagramPick === "nodes" && item.dataset.diagramKey === from,
      );
      item.setAttribute("tabindex", item === (preferred || items[0]) ? "0" : "-1");
    }
    viewport.classList.toggle("cm-diagram-connecting", connecting);
  }

  function choose(kind, key, { focus = false, reveal = false } = {}) {
    selection = { kind, key };
    if (!selected()) selection = null;
    if (properties.hidden) {
      properties.hidden = false;
      propsButton.setAttribute("aria-expanded", "true");
      if (fit) requestAnimationFrame(() => resize(true));
    }
    drawProperties();
    reflect();
    if (reveal) {
      activeWorkspace = selection;
      revealSelection();
    }
    if (focus) {
      const input = properties.querySelector("input");
      input?.focus({ preventScroll: true });
      input?.select();
    }
  }

  function revealSelection() {
    if (!activeWorkspace || sourcePane.hidden === false) return;
    const target = getPick(activeWorkspace.kind, activeWorkspace.key);
    if (!target) return;
    activeWorkspace = null;
    const element = target.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    if (
      element.left < frame.left ||
      element.right > frame.right ||
      element.top < frame.top ||
      element.bottom > frame.bottom
    ) {
      viewport.scrollBy(
        element.x + element.width / 2 - frame.x - frame.width / 2,
        element.y + element.height / 2 - frame.y - frame.height / 2,
      );
    }
  }

  function setConnection(active) {
    connecting = active;
    from = null;
    connect.setAttribute("aria-pressed", String(active));
    instruction.textContent = active
      ? t("Select the starting node.", "گره مبدأ را انتخاب کنید.")
      : "";
    reflect();
  }

  function pick(kind, key, focus = false) {
    if (connecting) {
      if (kind !== "nodes") return;
      if (from === null) {
        from = key;
        instruction.textContent = t(
          "From " + nodeCaption(key) + " · Select the destination. Esc cancels.",
          "مبدأ " + nodeCaption(key) + " · مقصد را انتخاب کنید. Esc لغو می‌کند.",
        );
        reflect();
        return;
      }
      if (atLimit()) return;
      draft.model.edges.push({ from, to: key, label: "", kind: "-->" });
      setConnection(false);
      choose("edges", draft.model.edges.length - 1);
      changed();
      return;
    }
    choose(kind, key, { focus, reveal: true });
  }

  function drawProperties() {
    properties.replaceChildren();
    const entry = selected();
    const heading = create(
      "h3",
      "",
      entry
        ? selection.kind === "nodes"
          ? t("Node", "گره")
          : t("Connection", "اتصال")
        : t("Flowchart", "فلوچارت"),
    );
    properties.append(heading);
    if (!entry) {
      properties.append(
        selectControl(
          t("Direction", "جهت"),
          draft.model.direction,
          directions.map(([key, en, persian]) => [
            key === "TD" && draft.model.direction === "TB" ? "TB" : key,
            t(en, persian),
          ]),
          (direction) => {
            draft.model.direction = direction;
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
    const kind = selection.kind;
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
      const nodes = draft.model.nodes.map(({ id, label }) => [id, label]);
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
        const node = newDiagramNode(draft.model, entry.label, entry.shape);
        draft.model.nodes.push(node);
        choose(kind, node.id, { focus: true, reveal: true });
      } else {
        draft.model.edges.push({ ...entry });
        choose(kind, draft.model.edges.length - 1, { focus: true, reveal: true });
      }
      changed();
    });
    duplicate.disabled = atLimit();
    const remove = button(t("Delete", "حذف"), () => {
      if (kind === "nodes") {
        draft.model.nodes = draft.model.nodes.filter(({ id }) => id !== entry.id);
        draft.model.edges = draft.model.edges.filter(
          ({ from, to }) => from !== entry.id && to !== entry.id,
        );
      } else draft.model.edges.splice(selection.key, 1);
      selection = activeWorkspace = null;
      setConnection(false);
      drawProperties();
      viewport.focus({ preventScroll: true });
      changed();
    });
    remove.classList.add("cm-diagram-delete");
    if (
      kind === "nodes" &&
      draft.model.edges.some(({ from, to }) => from === entry.id || to === entry.id)
    ) {
      remove.title = t("Delete node and its connections", "حذف گره و اتصال‌های آن");
    }
    row.append(
      duplicate,
      remove,
      button(t("Deselect", "لغو انتخاب"), () => {
        selection = activeWorkspace = null;
        drawProperties();
        reflect();
        viewport.focus({ preventScroll: true });
      }),
    );
    properties.append(row);
  }

  function viewAnchor(px = viewport.clientWidth / 2, py = viewport.clientHeight / 2) {
    const svg = rendered?.getBoundingClientRect();
    if (!svg?.width || !svg.height) return null;
    const frame = viewport.getBoundingClientRect();
    return {
      px,
      py,
      x: (frame.left + px - svg.left) / svg.width,
      y: (frame.top + py - svg.top) / svg.height,
    };
  }

  function resize(center = false, anchor = viewAnchor()) {
    if (!rendered || !viewport.clientWidth || !viewport.clientHeight) return;
    const [, , width, height] = rendered.viewBox.baseVal
      ? [
          rendered.viewBox.baseVal.x,
          rendered.viewBox.baseVal.y,
          rendered.viewBox.baseVal.width,
          rendered.viewBox.baseVal.height,
        ]
      : [0, 0, 640, 400];
    if (!width || !height) return;
    if (fit && center)
      zoom = Math.min(
        1.25,
        (viewport.clientWidth - 48) / width,
        (viewport.clientHeight - 48) / height,
      );
    rendered.style.width = Math.ceil(width * zoom) + "px";
    rendered.style.height = Math.ceil(height * zoom) + "px";
    zoomValue.value = Math.round(zoom * 100) + "%";
    zoomOut.disabled = zoom <= 0.1;
    zoomIn.disabled = zoom >= 4;
    if (center) {
      viewport.scrollLeft = (world.scrollWidth - viewport.clientWidth) / 2;
      viewport.scrollTop = (world.scrollHeight - viewport.clientHeight) / 2;
    } else if (anchor) {
      const svg = rendered.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      viewport.scrollLeft += svg.left + anchor.x * svg.width - frame.left - anchor.px;
      viewport.scrollTop += svg.top + anchor.y * svg.height - frame.top - anchor.py;
    }
    positionLabel();
  }

  function setZoom(value, anchor = viewAnchor()) {
    if (!rendered) return;
    fit = false;
    zoom = Math.min(4, Math.max(0.1, value));
    resize(false, anchor);
  }

  function zoomSelection(value) {
    const target = selection && getPick(selection.kind, selection.key)?.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    const anchor =
      target &&
      viewAnchor(
        target.left + target.width / 2 - frame.left,
        target.top + target.height / 2 - frame.top,
      );
    if (anchor) {
      anchor.px = viewport.clientWidth / 2;
      anchor.py = viewport.clientHeight / 2;
    }
    setZoom(value, anchor ?? undefined);
  }

  function paint(svg, source) {
    const previous = document.activeElement?.closest("[data-diagram-pick]");
    const key = previous?.dataset.diagramKey;
    const kind = previous?.dataset.diagramPick;
    const first = !rendered;
    const anchor = viewAnchor();
    rendered = svg;
    painted = source;
    for (const [type, selector] of [
      ["nodes", ".md2pdf-mermaid-node[data-node-id]"],
      ["edges", ".md2pdf-mermaid-edge"],
    ]) {
      const items = [...svg.querySelectorAll(selector)];
      if (type === "edges" && items.length !== draft.model.edges.length) continue;
      items.forEach((item, index) => {
        const id = type === "nodes" ? item.dataset.nodeId : index;
        const entry =
          type === "nodes"
            ? draft.model.nodes.find((node) => node.id === id)
            : draft.model.edges[id];
        if (!entry) return;
        item.dataset.diagramPick = type;
        item.dataset.diagramKey = String(id);
        item.setAttribute("role", "button");
        item.setAttribute("aria-label", type === "nodes" ? entry.label : edgeCaption(entry));
        if (type === "edges") {
          const hit = item.querySelector("path")?.cloneNode();
          if (hit) {
            hit.removeAttribute("marker-end");
            hit.classList.add("cm-diagram-edge-hit");
            item.prepend(hit);
          }
        }
      });
    }
    svg.setAttribute("role", "group");
    world.replaceChildren(svg);
    reflect();
    resize(first || fitImported, anchor);
    fitImported = false;
    revealSelection();
    if (kind) (getPick(kind, key) || viewport).focus({ preventScroll: true });
  }

  async function preview(version, source) {
    try {
      const svg = await renderer?.(source);
      if (version !== revision || !modal.dialog.open) return;
      if (!svg) throw new Error("Preview unavailable");
      paint(svg, source);
      modal.apply.disabled = Boolean(labelEdit);
      modal.message.textContent = "";
    } catch {
      if (version !== revision || !modal.dialog.open) return;
      modal.message.textContent = t(
        "Preview unavailable. The last valid diagram is retained.",
        "پیش‌نمایش در دسترس نیست. آخرین نمودار معتبر حفظ شده است.",
      );
    } finally {
      if (version === revision) {
        viewport.removeAttribute("aria-busy");
        modal.progress.textContent = "";
      }
    }
  }

  function changed(group, delay = 150) {
    if (!draft.model) return;
    const version = ++revision;
    clearTimeout(timer);
    const next = code();
    history.record(draft, group);
    undo.disabled = !history.canUndo;
    redo.disabled = !history.canRedo;
    add.disabled = atLimit();
    connect.disabled = !draft.model.nodes.length || atLimit();
    count.textContent = t(
      draft.model.nodes.length + " nodes · " + draft.model.edges.length + " connections",
      draft.model.nodes.length + " گره · " + draft.model.edges.length + " اتصال",
    );
    modal.dirty.hidden = next === source;
    currentSource.value = next;
    modal.apply.disabled = true;
    modal.message.textContent = modal.progress.textContent = "";
    viewport.removeAttribute("aria-busy");
    if (!draft.model.nodes.length) {
      modal.message.textContent = t(
        "Add a node to apply the flowchart.",
        "برای اعمال فلوچارت یک گره اضافه کنید.",
      );
      if (!rendered)
        world.textContent = t(
          "Add your first node to start the flowchart.",
          "برای شروع فلوچارت اولین گره را اضافه کنید.",
        );
      return;
    }
    if (!validDiagramModel(draft.model) || next.length > diagramSourceLimit) {
      modal.message.textContent = t(
        "Check the labels and diagram size. The last valid preview is retained.",
        "برچسب‌ها و اندازهٔ نمودار را بررسی کنید. آخرین پیش‌نمایش معتبر حفظ شده است.",
      );
      return;
    }
    viewport.setAttribute("aria-busy", "true");
    modal.progress.textContent = t("Updating preview…", "در حال به‌روزرسانی پیش‌نمایش…");
    timer = setTimeout(() => void preview(version, next), delay);
  }

  function travel(forward) {
    if (labelEdit) finishLabel(true, false);
    const next = history.step(forward);
    if (!next) return;
    draft = next;
    if (!selected() || selection?.kind === "edges") selection = null;
    setConnection(false);
    drawProperties();
    if (search.value) drawResults();
    changed();
    if (document.activeElement === document.body) viewport.focus({ preventScroll: true });
  }

  async function importSource() {
    const input = sourceInput.value;
    const candidate = diagramModel(input);
    if (!candidate || !validDiagramModel(candidate)) {
      sourceStatus.textContent = t(
        "Import a supported flowchart with at least one node. The draft is intact.",
        "یک فلوچارت پشتیبانی‌شده با دست‌کم یک گره وارد کنید. پیش‌نویس حفظ شد.",
      );
      return;
    }
    const version = revision;
    importButton.disabled = true;
    let svg;
    try {
      svg = await renderer?.(input);
    } catch {
      svg = null;
    }
    importButton.disabled = false;
    if (!modal.dialog.open || version !== revision || sourceInput.value !== input) return;
    if (!svg) {
      sourceStatus.textContent = t(
        "The imported flowchart could not be rendered.",
        "امکان رندر فلوچارت واردشده نبود.",
      );
      return;
    }
    draft = { model: candidate, imported: input, canonical: diagramSource(candidate) };
    fitImported = fit;
    sourceDirty = false;
    sourceInput.value = "";
    selection = activeWorkspace = null;
    setConnection(false);
    drawProperties();
    setSourcePane(false);
    changed(undefined, 0);
  }

  function drawResults() {
    const query = normalize(search.value.trim());
    results.replaceChildren();
    results.hidden = !query;
    if (!query) return;
    let matches = 0;
    for (const [kind, entries] of Object.entries({
      nodes: draft.model.nodes,
      edges: draft.model.edges,
    })) {
      entries.forEach((entry, index) => {
        const key = kind === "nodes" ? entry.id : index;
        const label = kind === "nodes" ? entry.label : edgeCaption(entry);
        if (!normalize(label + " " + key).includes(query)) return;
        matches++;
        if (matches > 12) return;
        const control = button(label, () => {
          choose(kind, key, { reveal: true });
          results.hidden = true;
          (getPick(kind, key) || viewport).focus({ preventScroll: true });
        });
        control.className = "cm-diagram-result";
        results.append(control);
      });
    }
    if (!matches)
      results.append(create("p", "", t("No matching elements.", "عنصر منطبقی پیدا نشد.")));
    if (matches > 12)
      results.append(
        create(
          "p",
          "",
          t(
            "Refine the search to see more matches.",
            "برای نمایش موارد دیگر جست‌وجو را دقیق‌تر کنید.",
          ),
        ),
      );
  }

  search.addEventListener("input", drawResults);
  search.addEventListener("focus", drawResults);
  searchArea.addEventListener("focusout", (event) => {
    if (!searchArea.contains(event.relatedTarget)) results.hidden = true;
  });
  search.addEventListener("keydown", (event) => {
    if (results.hidden || !["Enter", "ArrowDown", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") results.hidden = true;
    else if (event.key === "Enter") results.querySelector("button")?.click();
    else results.querySelector("button")?.focus();
  });

  function pickTarget(target, focus) {
    if (!target || painted !== code()) return;
    const { diagramPick: kind, diagramKey: key } = target.dataset;
    pick(kind, kind === "nodes" ? key : Number(key), focus);
  }

  function positionLabel() {
    if (!labelEdit || floating.hidden) return;
    const target = getPick(labelEdit.kind, labelEdit.key);
    if (!target) return;
    const frame = surface.getBoundingClientRect();
    const visible = viewport.getBoundingClientRect();
    const bounds = target.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2 - frame.left - floating.offsetWidth / 2;
    const below = bounds.bottom + 8 - frame.top;
    const y =
      below + floating.offsetHeight < visible.height
        ? below
        : bounds.top - floating.offsetHeight - 8 - frame.top;
    floating.style.left = Math.max(8, Math.min(x, visible.width - floating.offsetWidth - 8)) + "px";
    floating.style.top =
      Math.max(8, Math.min(y, visible.height - floating.offsetHeight - 8)) + "px";
  }

  function finishLabel(save, restoreFocus = true) {
    if (!labelEdit) return;
    const { kind, key, entry } = labelEdit;
    labelEdit = null;
    floating.hidden = true;
    modal.apply.disabled = painted !== code();
    if (save && entry.label !== labelField.value) {
      entry.label = labelField.value;
      drawProperties();
      changed();
    }
    if (restoreFocus) (getPick(kind, key) || viewport).focus({ preventScroll: true });
  }

  function openLabel() {
    const entry = selected();
    if (!entry || (selection.kind === "edges" && entry.kind === "---")) return;
    if (labelEdit) finishLabel(true, false);
    labelEdit = { ...selection, entry };
    inlineLabel.firstElementChild.textContent =
      selection.kind === "nodes"
        ? t("Edit node label", "ویرایش نام گره")
        : t("Edit connection label", "ویرایش برچسب اتصال");
    labelField.value = entry.label;
    floating.hidden = false;
    modal.apply.disabled = true;
    positionLabel();
    labelField.focus({ preventScroll: true });
    labelField.select();
  }

  labelField.addEventListener("keydown", (event) => {
    if (!["Escape", "Enter"].includes(event.key) || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    finishLabel(event.key === "Enter");
  });
  viewport.addEventListener("scroll", positionLabel, { passive: true });
  viewport.addEventListener(
    "wheel",
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || !event.deltaY || !rendered) return;
      event.preventDefault();
      const frame = viewport.getBoundingClientRect();
      setZoom(
        zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15),
        viewAnchor(event.clientX - frame.left, event.clientY - frame.top),
      );
    },
    { passive: false },
  );
  viewport.addEventListener("click", (event) => {
    if (suppressClick) return;
    const target = event.target.closest("[data-diagram-pick]");
    if (labelEdit && target !== getPick(labelEdit.kind, labelEdit.key)) finishLabel(true, false);
    pickTarget(target, false);
  });
  viewport.addEventListener("dblclick", (event) => {
    const target = event.target.closest("[data-diagram-pick]");
    if (!target || connecting || suppressClick || painted !== code()) return;
    pickTarget(target, false);
    openLabel();
  });
  viewport.addEventListener("keydown", (event) => {
    const current = event.target.closest("[data-diagram-pick]");
    if (current && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      pickTarget(current, event.key === "Enter" && !connecting);
    } else if (current && ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const items = [...world.querySelectorAll("[data-diagram-pick]")];
      const direction = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1;
      items[(items.length + items.indexOf(current) + direction) % items.length]?.focus();
    } else if (event.key === "+" || event.key === "-") {
      event.preventDefault();
      setZoom(zoom * (event.key === "+" ? 1.25 : 0.8));
    }
  });
  viewport.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (
      event.button !== 0 ||
      (!viewport.classList.contains("cm-diagram-panning") &&
        event.target.closest("[data-diagram-pick]"))
    )
      return;
    pan = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!pan || pan.id !== event.pointerId) return;
    const x = event.clientX - pan.x;
    const y = event.clientY - pan.y;
    if (!suppressClick && Math.abs(x) + Math.abs(y) < 5) return;
    if (!suppressClick) viewport.setPointerCapture(event.pointerId);
    suppressClick = true;
    fit = false;
    viewport.scrollLeft = pan.left - x;
    viewport.scrollTop = pan.top - y;
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    viewport.addEventListener(name, () => {
      pan = null;
    });
  const observer = new ResizeObserver(() => {
    if (fit) resize(true);
  });
  observer.observe(viewport);

  modal.dialog.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && labelEdit) {
      event.preventDefault();
      finishLabel(false);
      return;
    }
    if (event.key === "Escape" && connecting && sourcePane.hidden) {
      event.preventDefault();
      setConnection(false);
      return;
    }
    if ([sourceInput, currentSource, search, labelField].includes(event.target) || !draft.model)
      return;
    const shortcut = draftHistoryShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    travel(shortcut === "redo");
  });
  modal.dialog.addEventListener("close", () => {
    clearTimeout(timer);
    revision++;
    observer.disconnect();
  });
  workspace.hidden = !model;
  modal.body.append(workspace, sourcePane);
  modal.open(() => {
    if (modal.apply.disabled || !draft.model) return false;
    if (apply(code()) !== false) return true;
    modal.message.textContent = t(
      "The document changed. Reopen the diagram to apply edits.",
      "سند تغییر کرده است. برای اعمال تغییرات، نمودار را دوباره باز کنید.",
    );
    return false;
  });
  modal.apply.disabled = true;
  if (model) {
    drawProperties();
    setConnection(false);
    changed(undefined, 0);
    (model.nodes.length ? viewport : add).focus();
  } else currentSource.focus();
  return true;
}
