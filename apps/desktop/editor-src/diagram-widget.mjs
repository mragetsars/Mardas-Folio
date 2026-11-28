import { Facet, Transaction } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { draftHistory, draftHistoryShortcut } from "./draft-history.mjs";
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
import { codeBodyText } from "./code-block-tools.mjs";
import { spriteIcon } from "../frontend/js/ui/icons.mjs";

export const diagramRenderer = Facet.define({ combine: (values) => values[0] || null });
const measuredDiagramHeights = new Map();

export class DiagramWidget extends WidgetType {
  constructor(source, spec, renderer, readOnly) {
    super();
    this.source = source;
    this.spec = spec;
    this.renderer = renderer;
    this.readOnly = readOnly;
    this.initialModel = diagramModel(source);
  }

  eq(other) {
    return (
      this.source === other.source &&
      this.spec.openerFrom === other.spec.openerFrom &&
      this.spec.bodyFrom === other.spec.bodyFrom &&
      this.spec.bodyTo === other.spec.bodyTo &&
      this.spec.closeFrom === other.spec.closeFrom &&
      this.spec.bodyPrefix === other.spec.bodyPrefix &&
      this.renderer === other.renderer &&
      this.readOnly === other.readOnly
    );
  }

  get estimatedHeight() {
    return (
      measuredDiagramHeights.get(this.source) ??
      Math.max(140, Math.min(540, 100 + (this.initialModel?.nodes.length || 2) * 24))
    );
  }
  ignoreEvent() {
    return true;
  }

  toDOM(view) {
    const fa = document.documentElement.lang.startsWith("fa");
    const t = (en, persian) => (fa ? persian : en);
    const widget = document.createElement("section");
    widget.className = "cm-diagram";
    widget.dataset.diagramFrom = this.spec.from;
    const header = document.createElement("header");
    header.textContent = t("Mermaid diagram", "نمودار Mermaid");
    const canvas = document.createElement("div");
    canvas.className = "cm-diagram-canvas";
    canvas.textContent = t("Rendering diagram…", "در حال نمایش نمودار…");
    canvas.style.minBlockSize = Math.max(100, this.estimatedHeight - 75) + "px";
    let model = this.initialModel ? structuredClone(this.initialModel) : null;
    let history;
    let previewRevision = 0;
    let renderedSource;
    let sourceDirty = false;
    let sourceRevision = 0;
    let previewTimer;
    let selection = null;
    let connecting = false;
    let startNode = null;
    const previewStatus = document.createElement("p");
    previewStatus.className = "cm-diagram-note";
    previewStatus.setAttribute("role", "status");
    previewStatus.classList.add("cm-diagram-preview-status");
    const reflectCanvas = () => {
      for (const item of canvas.querySelectorAll("[data-diagram-pick]")) {
        const kind = item.dataset.diagramPick;
        const index = Number(item.dataset.diagramIndex);
        item.setAttribute(
          "aria-pressed",
          String(
            (selection?.kind === kind && selection.index === index) ||
              (kind === "nodes" && model.nodes[index]?.id === startNode),
          ),
        );
      }
    };
    const render = async (source = this.source) => {
      const revision = ++previewRevision;
      try {
        const svg = await this.renderer?.(source);
        if (revision !== previewRevision) return false;
        if (svg) {
          const previous = document.activeElement?.closest?.("[data-diagram-pick]");
          const focusKey = previous && canvas.contains(previous) ? previous.dataset : null;
          canvas.replaceChildren(svg);
          renderedSource = source;
          previewStatus.textContent = "";
          canvas.style.minBlockSize = "";
          if (model && !this.readOnly) {
            svg.setAttribute("role", "group");
            for (const [kind, selector] of [
              ["nodes", ".md2pdf-mermaid-node[data-node-id]"],
              ["edges", ".md2pdf-mermaid-edge"],
            ]) {
              const elements = Array.from(svg.querySelectorAll(selector));
              if (kind === "edges" && elements.length !== model.edges.length) continue;
              elements.forEach((item, position) => {
                const index =
                  kind === "nodes"
                    ? model.nodes.findIndex(({ id }) => id === item.getAttribute("data-node-id"))
                    : position;
                if (index < 0) return;
                const entry = model[kind][index];
                const label =
                  kind === "nodes"
                    ? entry.label
                    : [
                        model.nodes.find(({ id }) => id === entry.from)?.label,
                        model.nodes.find(({ id }) => id === entry.to)?.label,
                        entry.label,
                      ]
                        .filter(Boolean)
                        .join(" → ");
                item.setAttribute("aria-label", label);
                item.setAttribute("role", "button");
                item.setAttribute("tabindex", "0");
                item.dataset.diagramPick = kind;
                item.dataset.diagramIndex = String(index);
                if (kind === "edges") {
                  const target = item.querySelector("path")?.cloneNode();
                  if (target) {
                    target.removeAttribute("marker-end");
                    target.classList.add("cm-diagram-edge-hit");
                    item.prepend(target);
                  }
                }
                if (focusKey?.diagramPick === kind && focusKey.diagramIndex === String(index))
                  item.focus({ preventScroll: true });
              });
            }
            reflectCanvas();
          }
          if (source === this.source && !widget.querySelector(".cm-diagram-controls[open]")) {
            view.requestMeasure({
              read: () => (widget.isConnected ? widget.offsetHeight + 16 : 0),
              write: (height) => {
                if (!height) return;
                if (measuredDiagramHeights.size >= 48 && !measuredDiagramHeights.has(source))
                  measuredDiagramHeights.delete(measuredDiagramHeights.keys().next().value);
                measuredDiagramHeights.set(source, height);
              },
            });
          }
          view.requestMeasure();
          return true;
        }
        if (source === this.source && !canvas.querySelector("svg")) {
          canvas.textContent = t("No diagram to preview.", "نموداری برای پیش‌نمایش وجود ندارد.");
          canvas.style.minBlockSize = "";
        }
        view.requestMeasure();
        return false;
      } catch {
        if (revision !== previewRevision) return false;
        previewStatus.textContent = t(
          "Could not load the diagram preview.",
          "پیش‌نمایش نمودار بارگیری نشد.",
        );
        view.requestMeasure();
        return false;
      }
    };
    void render();
    widget.append(header, canvas, previewStatus);
    if (this.readOnly) return widget;
    const sourcePanel = document.createElement("details");
    sourcePanel.className = "cm-editor-source";
    const sourceSummary = document.createElement("summary");
    sourceSummary.textContent = t("Import or view Mermaid", "ورود یا مشاهدهٔ Mermaid");
    const sourceInput = document.createElement("textarea");
    sourceInput.rows = 4;
    sourceInput.dir = "ltr";
    sourceInput.spellcheck = false;
    sourceInput.maxLength = diagramSourceLimit;
    sourceInput.ariaLabel = t("Mermaid source", "کد Mermaid");
    sourceInput.value = this.source;
    sourceInput.readOnly = !model;
    const sourceStatus = document.createElement("p");
    sourceStatus.setAttribute("role", "status");
    const codeActions = document.createElement("div");
    codeActions.className = "cm-diagram-tools";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = t("Copy current Mermaid", "کپی Mermaid فعلی");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(model ? draftSource() : this.source);
        sourceStatus.textContent = t("Copied.", "کپی شد.");
      } catch {
        if (!sourceDirty) sourceInput.select();
        sourceStatus.textContent = t("Clipboard unavailable.", "دسترسی به کلیپ‌بورد ممکن نیست.");
      }
    });
    codeActions.append(copy);
    sourcePanel.append(sourceSummary, sourceInput, codeActions, sourceStatus);
    sourcePanel.addEventListener("toggle", () => view.requestMeasure());
    if (!model) {
      const note = document.createElement("p");
      note.className = "cm-diagram-note";
      note.textContent = t(
        "Visual editing is available for supported flowcharts.",
        "ویرایش بصری برای فلوچارت‌های پشتیبانی‌شده در دسترس است.",
      );
      widget.append(note, sourcePanel);
      return widget;
    }
    const editor = document.createElement("details");
    let editorDrawn = false;
    editor.className = "cm-diagram-controls";
    const summary = document.createElement("summary");
    summary.textContent = t("Edit diagram", "ویرایش نمودار");
    const items = document.createElement("div");
    const direction = document.createElement("div");
    direction.className = "cm-diagram-direction";
    const tools = document.createElement("div");
    tools.className = "cm-diagram-tools";
    const instruction = document.createElement("span");
    instruction.setAttribute("role", "status");
    const visualTools = document.createElement("div");
    visualTools.className = "cm-diagram-tools-panel";
    visualTools.hidden = true;
    visualTools.append(tools, instruction);
    widget.insertBefore(visualTools, canvas);
    const groups = {};
    for (const [key, label] of [
      ["nodes", t("Nodes", "گره‌ها")],
      ["edges", t("Connections", "اتصال‌ها")],
    ]) {
      const group = document.createElement("details");
      group.className = "cm-diagram-group";
      group.open = key === "nodes";
      const header = document.createElement("summary");
      const body = document.createElement("div");
      header.textContent = label;
      const count = document.createElement("span");
      header.append(count);
      group.append(header, body);
      groups[key] = { body, count };
      items.append(group);
      group.addEventListener("toggle", () => view.requestMeasure());
    }
    items.prepend(direction);
    const footer = document.createElement("footer");
    editor.append(summary, items, sourcePanel, footer);
    widget.append(editor);
    const button = (parent, label, action, icon) => {
      const item = document.createElement("button");
      item.type = "button";
      item.ariaLabel = item.title = label;
      if (icon) item.append(spriteIcon(icon));
      if (icon !== "trash") item.append(label);
      else item.classList.add("cm-diagram-delete");
      item.addEventListener("click", action);
      parent.append(item);
      return item;
    };
    const field = (parent, label, control) => {
      const wrapper = document.createElement("label");
      wrapper.textContent = label;
      wrapper.append(control);
      parent.append(wrapper);
    };
    const text = (value, apply) => {
      const input = document.createElement("input");
      input.value = value;
      input.dir = "auto";
      input.maxLength = 500;
      input.addEventListener("input", () => apply(input.value, input));
      input.addEventListener("blur", () => history.endGroup());
      return input;
    };
    const select = (choices, active, apply) => {
      const control = document.createElement("select");
      for (const [key, label] of choices) control.add(new Option(label, key));
      control.value = active;
      control.addEventListener("change", () => apply(control.value));
      return control;
    };
    const originalModelSource = diagramSource(model);
    let importedSource = this.source;
    let importedModelSource = originalModelSource;
    history = draftHistory({ model, importedSource, importedModelSource });
    function draftSource() {
      const code = diagramSource(model);
      return code === importedModelSource ? importedSource : code;
    }
    const queuePreview = (input) => {
      clearTimeout(previewTimer);
      const version = ++previewRevision;
      const code = draftSource();
      apply.disabled = true;
      history.record({ model, importedSource, importedModelSource }, input);
      undo.disabled = !history.canUndo;
      redo.disabled = !history.canRedo;
      if (!sourceDirty) sourceInput.value = code;
      message.textContent = "";
      for (const item of canvas.querySelectorAll("[data-diagram-pick]"))
        item.removeAttribute("tabindex");
      if (!validDiagramModel(model) || code.length > diagramSourceLimit) {
        message.textContent = t(
          "Check the labels and keep at least one node.",
          "برچسب‌ها را بررسی کنید و دست‌کم یک گره نگه دارید.",
        );
        return;
      }
      previewTimer = setTimeout(async () => {
        if (version !== previewRevision || !editor.open) return;
        const success = await render(code);
        if (version + 1 !== previewRevision || !editor.open) return;
        apply.disabled = !success;
        if (!success)
          message.textContent = t(
            "The draft could not be previewed.",
            "امکان پیش‌نمایش این تغییرات نبود.",
          );
      }, 180);
    };
    const restore = (forward) => {
      const snapshot = history.step(forward);
      if (!snapshot) return;
      ({ model, importedSource, importedModelSource } = snapshot);
      selection = null;
      setConnecting(false);
      draw();
      queuePreview();
    };
    const setConnecting = (enabled) => {
      connecting = enabled;
      startNode = null;
      connect.setAttribute("aria-pressed", String(connecting));
      canvas.classList.toggle("cm-diagram-connecting", connecting);
      instruction.textContent = connecting
        ? t("Choose the first node.", "گره مبدأ را انتخاب کن.")
        : "";
      reflectCanvas();
    };
    const reflectSelection = () => {
      for (const [kind, group] of Object.entries(groups)) {
        group.body.classList.toggle("cm-diagram-filtered", selection?.kind === kind);
        Array.from(group.body.querySelectorAll(".cm-diagram-fields")).forEach((row, index) => {
          row.classList.toggle(
            "cm-diagram-field-selected",
            selection?.kind === kind && selection.index === index,
          );
        });
        if (selection) group.body.parentElement.open = selection.kind === kind;
      }
      showAll.hidden = !selection;
      reflectCanvas();
      view.requestMeasure();
    };
    const pick = (target, focus) => {
      const kind = target.dataset.diagramPick;
      const index = Number(target.dataset.diagramIndex);
      if (!model[kind]?.[index] || renderedSource !== draftSource()) return;
      if (!editor.open) {
        editor.open = true;
        draw();
      }
      if (connecting) {
        if (kind !== "nodes") return;
        const id = model.nodes[index].id;
        if (!startNode) {
          startNode = id;
          instruction.textContent = t("Choose the destination node.", "گره مقصد را انتخاب کن.");
          reflectCanvas();
          return;
        }
        if (model.nodes.length + model.edges.length >= diagramItemLimit) return;
        model.edges.push({ from: startNode, to: id, kind: "-->", label: "" });
        selection = { kind: "edges", index: model.edges.length - 1 };
        setConnecting(false);
        draw();
        queuePreview();
      } else {
        selection = { kind, index };
        reflectSelection();
      }
      if (focus)
        groups[selection.kind].body.querySelector(".cm-diagram-field-selected input")?.focus();
    };
    canvas.addEventListener("click", (event) => {
      const target = event.target.closest("[data-diagram-pick]");
      if (target) pick(target, event.detail > 1);
    });
    canvas.addEventListener("keydown", (event) => {
      const target = event.target.closest("[data-diagram-pick]");
      if (target && ["Enter", " "].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        pick(target, !connecting);
      } else if (event.key === "Escape" && connecting) {
        event.stopPropagation();
        setConnecting(false);
      }
    });
    const addNode = () => {
      if (model.nodes.length + model.edges.length >= diagramItemLimit) return;
      model.nodes.push(newDiagramNode(model, t("New node", "گره جدید")));
      selection = { kind: "nodes", index: model.nodes.length - 1 };
      draw();
      const label = groups.nodes.body.querySelector(".cm-diagram-field-selected input");
      label?.focus();
      label?.select();
      queuePreview();
    };
    const addNodeButton = button(tools, t("Add node", "افزودن گره"), addNode, "plus");
    const undo = button(tools, t("Undo draft", "واگردانی پیش‌نویس"), () => restore(false));
    const redo = button(tools, t("Redo draft", "انجام دوبارهٔ پیش‌نویس"), () => restore(true));
    undo.disabled = redo.disabled = true;
    const connect = button(
      tools,
      t("Connect nodes", "اتصال گره‌ها"),
      () => setConnecting(!connecting),
      "link",
    );
    connect.setAttribute("aria-pressed", "false");
    const showAll = button(tools, t("Show all properties", "نمایش همهٔ ویژگی‌ها"), () => {
      selection = null;
      reflectSelection();
    });
    showAll.hidden = true;
    const draw = () => {
      editorDrawn = true;
      direction.replaceChildren();
      for (const [key, { body, count }] of Object.entries(groups)) {
        body.replaceChildren();
        count.textContent = String(model[key].length);
      }
      field(
        direction,
        t("Direction", "جهت"),
        select(
          directions.map(([key, en, persian]) => [
            key === "TD" && model.direction === "TB" ? "TB" : key,
            t(en, persian),
          ]),
          model.direction,
          (value) => {
            model.direction = value;
            queuePreview();
          },
        ),
      );
      const atLimit = model.nodes.length + model.edges.length >= diagramItemLimit;
      addNodeButton.disabled = atLimit;
      for (const node of model.nodes) {
        const row = document.createElement("div");
        row.className = "cm-diagram-fields";
        field(
          row,
          t("Node label", "نام گره"),
          text(node.label, (value, input) => {
            node.label = value;
            groups.edges.body.querySelectorAll("select[data-endpoint] option").forEach((option) => {
              if (option.value === node.id) option.textContent = value || node.id;
            });
            queuePreview(input);
          }),
        );
        field(
          row,
          t("Shape", "شکل"),
          select(
            Object.entries(shapes).map(([key, [, , en, persian]]) => [key, t(en, persian)]),
            node.shape,
            (value) => {
              node.shape = value;
              queuePreview();
            },
          ),
        );
        const duplicate = button(row, t("Duplicate node", "تکثیر گره"), () => {
          model.nodes.push(newDiagramNode(model, node.label, node.shape));
          selection = { kind: "nodes", index: model.nodes.length - 1 };
          draw();
          groups.nodes.body.querySelector(".cm-diagram-field-selected input")?.focus();
          queuePreview();
        });
        duplicate.disabled = atLimit;
        button(
          row,
          t("Remove node", "حذف گره"),
          () => {
            model.nodes = model.nodes.filter((item) => item !== node);
            model.edges = model.edges.filter(({ from, to }) => from !== node.id && to !== node.id);
            selection = null;
            setConnecting(false);
            draw();
            queuePreview();
          },
          "trash",
        );
        groups.nodes.body.append(row);
      }
      for (const edge of model.edges) {
        const row = document.createElement("div");
        row.className = "cm-diagram-fields";
        const choices = model.nodes.map(({ id, label }) => [id, label]);
        for (const [key, title] of [
          ["from", t("From", "از")],
          ["to", t("To", "به")],
        ]) {
          const control = select(choices, edge[key], (value) => {
            edge[key] = value;
            queuePreview();
          });
          control.dataset.endpoint = key;
          field(row, title, control);
        }
        const label = text(edge.label, (value, input) => {
          edge.label = value;
          queuePreview(input);
        });
        label.disabled = edge.kind === "---";
        field(
          row,
          t("Connector", "نوع اتصال"),
          select(
            [
              ["-->", t("Arrow", "پیکان")],
              ["-.->", t("Dotted arrow", "پیکان نقطه‌چین")],
              ["==>", t("Thick arrow", "پیکان ضخیم")],
              ["---", t("Line", "خط")],
            ],
            edge.kind,
            (value) => {
              edge.kind = value;
              label.disabled = value === "---";
              if (label.disabled) edge.label = label.value = "";
              queuePreview();
            },
          ),
        );
        field(row, t("Label", "برچسب"), label);
        const duplicate = button(row, t("Duplicate connection", "تکثیر اتصال"), () => {
          model.edges.push({ ...edge });
          selection = { kind: "edges", index: model.edges.length - 1 };
          draw();
          groups.edges.body.querySelector(".cm-diagram-field-selected select")?.focus();
          queuePreview();
        });
        duplicate.disabled = atLimit;
        button(
          row,
          t("Remove connection", "حذف اتصال"),
          () => {
            model.edges = model.edges.filter((item) => item !== edge);
            selection = null;
            draw();
            queuePreview();
          },
          "trash",
        );
        groups.edges.body.append(row);
      }
      const add = button(
        groups.edges.body,
        t("Add connection", "افزودن اتصال"),
        () => {
          model.edges.push({
            from: model.nodes[0].id,
            to: (model.nodes[1] || model.nodes[0]).id,
            kind: "-->",
            label: "",
          });
          draw();
          queuePreview();
        },
        "plus",
      );
      add.disabled = !model.nodes.length || atLimit;
      connect.disabled = !model.nodes.length || atLimit;
      reflectSelection();
    };
    const message = document.createElement("p");
    message.setAttribute("role", "alert");
    footer.append(message);
    button(footer, t("Cancel", "لغو"), () => {
      editor.open = false;
    });
    const apply = button(
      footer,
      t("Apply diagram changes", "اعمال تغییرات نمودار"),
      () => {
        if (view.state.readOnly || codeBodyText(view.state, this.spec) !== this.source) return;
        if (apply.disabled) return;
        const replacement = draftSource();
        if (replacement === this.source) {
          editor.open = false;
          return;
        }
        const insert =
          replacement
            .split("\n")
            .map((line) => this.spec.bodyPrefix + line)
            .join("\n") + (this.spec.closeFrom == null ? "" : "\n");
        view.dispatch({
          changes: { from: this.spec.bodyFrom, to: this.spec.bodyTo, insert },
          selection: { anchor: this.spec.from },
          scrollIntoView: true,
          annotations: [Transaction.userEvent.of("input.diagram"), isolateHistory.of("full")],
        });
        view.focus();
      },
      "check",
    );
    apply.className = "cm-diagram-apply";
    const importSource = button(codeActions, t("Import Mermaid", "ورود Mermaid"), async () => {
      const code = sourceInput.value.trim();
      const candidate = diagramModel(code);
      if (!candidate || !validDiagramModel(candidate)) {
        sourceStatus.textContent = t(
          "Use a supported flowchart with at least one node.",
          "یک فلوچارت پشتیبانی‌شده با دست‌کم یک گره وارد کنید.",
        );
        return;
      }
      const version = previewRevision;
      const inputRevision = sourceRevision;
      importSource.disabled = true;
      let svg;
      try {
        svg = await this.renderer?.(code);
      } catch {
        // The existing draft remains intact if the offline engine is unavailable.
      }
      importSource.disabled = false;
      if (version !== previewRevision || inputRevision !== sourceRevision || !editor.open) return;
      if (!svg) {
        sourceStatus.textContent = t(
          "The flowchart could not be previewed.",
          "امکان پیش‌نمایش فلوچارت نبود.",
        );
        return;
      }
      model = candidate;
      importedSource = code;
      importedModelSource = diagramSource(candidate);
      sourceDirty = false;
      sourceStatus.textContent = t("Flowchart imported.", "فلوچارت وارد شد.");
      selection = null;
      setConnecting(false);
      draw();
      queuePreview();
    });
    sourceInput.addEventListener("input", () => {
      sourceDirty = true;
      sourceRevision += 1;
      sourceStatus.textContent = "";
    });
    widget.addEventListener("keydown", (event) => {
      if (!editor.open || event.target === sourceInput) return;
      const shortcut = draftHistoryShortcut(event);
      if (!shortcut) return;
      event.preventDefault();
      event.stopPropagation();
      restore(shortcut === "redo");
    });
    editor.addEventListener("toggle", () => {
      visualTools.hidden = !editor.open;
      if (editor.open) {
        if (!editorDrawn) draw();
        apply.disabled = !validDiagramModel(model);
      } else {
        editorDrawn = false;
        clearTimeout(previewTimer);
        selection = null;
        setConnecting(false);
        model = structuredClone(this.initialModel);
        importedSource = this.source;
        importedModelSource = originalModelSource;
        history = draftHistory({ model, importedSource, importedModelSource });
        sourceDirty = false;
        sourceInput.value = this.source;
        sourcePanel.open = false;
        undo.disabled = redo.disabled = true;
        sourceStatus.textContent = "";
        message.textContent = "";
        void render();
        view.requestMeasure();
      }
    });
    return widget;
  }
}
