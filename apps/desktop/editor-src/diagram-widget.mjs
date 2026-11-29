import { Facet, Transaction } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { codeBodyText } from "./code-block-tools.mjs";
import { diagramModel } from "./diagram-model.mjs";
import { openDiagramEditor } from "./diagram-editor.mjs";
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
    this.model = readOnly ? null : diagramModel(source);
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
    return measuredDiagramHeights.get(this.source) ?? 240;
  }

  ignoreEvent() {
    return true;
  }

  toDOM(view) {
    const fa = document.documentElement.lang.startsWith("fa");
    const widget = document.createElement("section");
    widget.className = "cm-diagram";
    widget.dataset.diagramFrom = this.spec.from;
    const canvas = document.createElement("div");
    canvas.className = "cm-diagram-canvas";
    canvas.textContent = fa ? "در حال نمایش نمودار…" : "Rendering diagram…";
    widget.append(canvas);

    if (!this.readOnly) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "cm-diagram-edit cm-component-edit";
      const caption = document.createElement("span");
      caption.textContent = this.model
        ? fa
          ? "ویرایش نمودار"
          : "Edit Diagram"
        : fa
          ? "مشاهدهٔ کد"
          : "View source";
      edit.ariaLabel = edit.title = caption.textContent;
      edit.append(spriteIcon(this.model ? "pencil" : "code"), caption);
      edit.addEventListener("click", () => {
        if (view.state.readOnly || codeBodyText(view.state, this.spec) !== this.source) return;
        const base = view.state.doc;
        openDiagramEditor(view, {
          model: this.model,
          source: this.source,
          renderer: this.renderer,
          trigger: edit,
          apply: (replacement) => {
            if (view.state.readOnly || view.state.doc !== base) return false;
            if (replacement === this.source) return true;
            const body = replacement
              .split("\n")
              .map((line) => this.spec.bodyPrefix + line)
              .join("\n");
            view.dispatch({
              changes: {
                from: this.spec.bodyFrom,
                to: this.spec.bodyTo,
                insert: body + (this.spec.closeFrom == null ? "" : "\n"),
              },
              selection: { anchor: this.spec.from },
              scrollIntoView: true,
              annotations: [Transaction.userEvent.of("input.diagram"), isolateHistory.of("full")],
            });
            return true;
          },
        });
      });
      widget.prepend(edit);
      if (this.model) {
        canvas.addEventListener("dblclick", () => edit.click());
      }
    }

    const unavailable = fa ? "پیش‌نمایش نمودار در دسترس نیست." : "Diagram preview unavailable.";
    const blank = fa ? "برای افزودن گره، نمودار را باز کنید." : "Open the diagram to add a node.";
    if (this.model && !this.model.nodes.length) {
      canvas.textContent = blank;
      return widget;
    }

    requestAnimationFrame(async () => {
      if (!widget.isConnected) return;
      try {
        const svg = await this.renderer?.(this.source);
        if (!widget.isConnected) return;
        if (svg) {
          const width = svg.viewBox.baseVal.width;
          if (Number.isFinite(width) && width > 0) {
            svg.style.setProperty("--diagram-natural-width", width + "px");
            canvas.tabIndex = 0;
            canvas.setAttribute("aria-label", fa ? "پیش‌نمایش نمودار" : "Diagram preview");
          }
          canvas.replaceChildren(svg);
        } else canvas.textContent = unavailable;
      } catch {
        if (widget.isConnected) canvas.textContent = unavailable;
      }
      view.requestMeasure({
        read: () => (widget.isConnected ? widget.offsetHeight + 16 : 0),
        write: (height) => {
          if (!height) return;
          if (measuredDiagramHeights.size >= 48 && !measuredDiagramHeights.has(this.source))
            measuredDiagramHeights.delete(measuredDiagramHeights.keys().next().value);
          measuredDiagramHeights.set(this.source, height);
        },
      });
    });
    return widget;
  }
}
