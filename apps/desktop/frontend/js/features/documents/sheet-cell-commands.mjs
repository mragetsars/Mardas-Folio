import { createSheetTableForm, editableTailTable } from "./sheet-table-form.mjs";

/** Commands belong to one mounted cell. A picker must never update a replacement writer. */
export function bindCellCommands({
  writer,
  record,
  select,
  model,
  number,
  t,
  status,
  button,
  focusEditor,
  commitPendingDrafts,
  importImage,
  ready,
  commit,
}) {
  const { inspector, field, markdown, adapter: cellAdapter } = record;
  const input = cellAdapter || markdown;
  const text = () => input.value;
  const setText = (value) => {
    input.value = value;
  };
  let tableOrigin;
  function format(command, prefix, suffix = "") {
    if (cellAdapter?.runCommand) {
      cellAdapter.focus();
      record.isolate = true;
      try {
        cellAdapter.runCommand(command);
      } finally {
        record.isolate = false;
      }
      return;
    }
    const end = markdown.selectionEnd;
    const selection = markdown.selectionStart;
    const start =
      suffix || !selection ? selection : markdown.value.lastIndexOf("\n", selection - 1) + 1;
    const content = markdown.value.slice(start, end);
    const next =
      markdown.value.slice(0, start) + prefix + content + suffix + markdown.value.slice(end);
    if (!commit(next)) return;
    markdown.value = next;
    markdown.focus();
    markdown.setSelectionRange(start + prefix.length, end + prefix.length);
  }
  function closeTable(trigger, didInsert = false) {
    const builder = inspector.querySelector(".sheet-table-builder");
    builder?.remove();
    if (builder?.dataset.restoreInline) {
      select.writerPlacement = "";
      writer.layout();
    }
    tableOrigin = null;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    if (didInsert) focusEditor();
    else
      (trigger.hasAttribute("data-parked")
        ? document.getElementById("format-overflow-button")
        : trigger
      ).focus();
  }
  function openTable(trigger, existing) {
    if (inspector.querySelector(".sheet-table-builder")) {
      const active = tableOrigin;
      closeTable(active);
      if (active !== trigger) openTable(trigger, existing);
      return;
    }
    const openingContent = text();
    const builder = createSheetTableForm({
      t,
      number,
      existing,
      onClose: () => closeTable(trigger),
      onInsert: (table) => {
        const content = text();
        if (existing && content !== openingContent) return "sheetTableDraftChanged";
        let next;
        if (existing) {
          next = content.slice(0, existing.start) + table + content.slice(existing.end);
        } else {
          const trailing = content.match(/\n*$/)[0].length;
          const gap = content ? "\n".repeat(Math.max(0, 2 - trailing)) : "";
          next = content + gap + table + "\n";
        }
        if (!commit(next)) return false;
        setText(next);
        (cellAdapter || markdown).setSelectionRange(next.length, next.length);
        closeTable(trigger, true);
        return true;
      },
    });
    builder.id = "sheet-table-builder";
    field.before(builder);
    if (inspector.dataset.placement === "inline") {
      builder.dataset.restoreInline = "true";
      select.writerPlacement = "expanded";
      writer.layout();
    }
    tableOrigin = trigger;
    trigger.setAttribute("aria-controls", builder.id);
    trigger.setAttribute("aria-expanded", "true");
    builder.querySelector("th input")?.focus();
  }
  const editTable = button("sheetEditTable", () => {
    const existing = editableTailTable(text());
    if (existing) openTable(editTable, existing);
  });
  editTable.hidden = !editableTailTable(text());
  editTable.setAttribute("aria-expanded", "false");
  async function insertImage() {
    if (!importImage || !model.path) {
      format("image", "![", "](assets/image.png)");
      return;
    }
    if (!commitPendingDrafts()) return;
    const adapter = cellAdapter || markdown;
    const original = text();
    const from = adapter.selectionStart;
    const to = adapter.selectionEnd;
    const revision = model.content;
    try {
      const asset = await importImage();
      if (
        !asset?.relative_path ||
        !ready() ||
        revision !== model.content ||
        adapter.selectionStart !== from ||
        adapter.selectionEnd !== to
      )
        return;
      const alt = String(asset.name || "")
        .replaceAll(/[\\\[\]]/g, "\\$&")
        .replace(/\s+/gu, " ");
      const path = asset.relative_path.replace(/[<>\r\n]/g, encodeURIComponent);
      const image = `![${alt}](<${path}>)`;
      const next = original.slice(0, from) + image + original.slice(to);
      if (commit(next)) {
        setText(next);
        adapter.setSelectionRange(from + image.length);
        writer.focus();
      }
    } catch {
      if (ready()) status.textContent = t("sheetImageFailed");
    }
  }
  // The same toolbar and insert menu drive both Markdown editors.
  // The grid owns table forms, image imports and the sheet's transaction.
  writer.formattingState = () => cellAdapter?.getFormattingState?.();
  writer.run = (command, trigger) => {
    if (!ready()) return;
    if (command === "table") return openTable(trigger);
    if (command === "image") return void insertImage();
    if (cellAdapter) return format(command);
    const fallback = {
      bold: ["**", "**"],
      italic: ["_", "_"],
      strike: ["~~", "~~"],
      "bullet-list": ["- "],
      "ordered-list": ["1. "],
      "math-inline": ["$", "$"],
      highlight: ["==", "=="],
      link: ["[", "](https://)"],
      "task-list": ["- [ ] "],
    };
    const markup = fallback[command];
    if (markup) format(command, ...markup);
    else status.textContent = t("sheetFormattingUnavailable");
  };

  function dismissTable() {
    inspector.querySelector(".sheet-table-builder")?.remove();
    if (tableOrigin) {
      tableOrigin.removeAttribute("aria-controls");
      tableOrigin.removeAttribute("aria-expanded");
      tableOrigin = null;
    }
  }
  return { editTable, dismissTable };
}
