import { MAX_CELL_MARKDOWN } from "./sheet-source.mjs";

// A sheet can contain hundreds of cells. Give each visible one the regular
// Markdown surface and keep the selected editor alive during toolbar actions,
// scrolling and expansion. Offscreen cells retain their caret and scroll.
export function createSheetEditors({
  viewport,
  cellEditor,
  writable,
  placing,
  t,
  locale,
  carets,
  update,
  activate,
}) {
  const cells = new Map();
  const mounted = new Set();
  let visible;
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const tile = target.closest(".sheet-cell-tile");
      if (!tile) continue;
      const scroll = target.closest(".cm-scroller") || target;
      const more = scroll.scrollHeight > scroll.clientHeight + 1;
      tile.dataset.more = String(more);
      if (more) tile.setAttribute("aria-description", t("sheetCellMoreHelp"));
      else tile.removeAttribute("aria-description");
    }
  });

  function mount(record) {
    if (mounted.has(record)) return record;
    const { item, tile, label } = record;
    const inspector = document.createElement("section");
    inspector.className = "sheet-inspector sheet-cell-writer";
    inspector.dataset.placement = "inline";
    inspector.dir = locale === "fa" ? "rtl" : "ltr";
    inspector.inert = Boolean(placing);
    const field = document.createElement("div");
    field.className = "sheet-control sheet-cell-editor";
    const markdown = document.createElement("textarea");
    markdown.className = "sheet-cell-source";
    markdown.maxLength = MAX_CELL_MARKDOWN;
    markdown.dir = "auto";
    markdown.value = item.markdown || "";
    markdown.readOnly = !writable || Boolean(placing);
    markdown.placeholder = t("sheetCellPlaceholder");
    markdown.setAttribute("aria-label", label);
    field.append(markdown);
    inspector.append(field);
    tile.append(inspector);
    function changed() {
      const value = record.adapter?.value ?? markdown.value;
      if (update(item, value, record.isolate)) return;
      queueMicrotask(() => {
        if (record.inspector === inspector)
          (record.adapter || markdown).value = item.markdown || "";
      });
    }
    markdown.addEventListener("input", changed);
    const adapter = cellEditor(markdown, {
      onChange: changed,
      label,
      placeholder: markdown.placeholder,
    });
    field.classList.toggle("sheet-cell-editor-rich", Boolean(adapter));
    const scroller = field.querySelector(".cm-scroller") || markdown;
    const content = field.querySelector(".cm-content") || markdown;
    // The grid has a single tab stop. Enter and pointer input focus the text.
    content.tabIndex = -1;
    Object.assign(record, { inspector, field, markdown, adapter, scroller, content });
    mounted.add(record);
    const caret = carets.get(item.id);
    if (caret) {
      (adapter || markdown).setSelectionRange(caret.from, caret.to);
      scroller.scrollTop = caret.scroll;
      scroller.scrollLeft = caret.left;
    }
    sizes.observe(scroller);
    sizes.observe(content);
    function enter(event) {
      if (!writable || placing || !field.contains(event.target)) return;
      if (!activate(item)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    field.addEventListener("pointerdown", enter, true);
    field.addEventListener("focusin", enter);
    return record;
  }

  function release(record) {
    if (!mounted.delete(record)) return;
    const { item, adapter, markdown, inspector, scroller, content } = record;
    const active = adapter || markdown;
    carets.set(item.id, {
      from: active.selectionStart,
      to: active.selectionEnd,
      scroll: scroller.scrollTop,
      left: scroller.scrollLeft,
    });
    sizes.unobserve(scroller);
    sizes.unobserve(content);
    adapter?.destroy();
    inspector.remove();
    cells.set(record.tile, { item, label: record.label, tile: record.tile });
  }

  return {
    register(item, tile, label) {
      cells.set(tile, { item, tile, label: label + " · " + t("sheetCellMarkdown") });
    },
    start() {
      if (cells.size <= 12 || typeof IntersectionObserver !== "function") {
        cells.forEach(mount);
        return;
      }
      visible = new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            const record = cells.get(target);
            if (!record) continue;
            if (isIntersecting) mount(record);
            else if (!target.matches('[aria-current="true"], :focus-within')) release(record);
          }
        },
        { root: viewport, rootMargin: "200px" },
      );
      for (const tile of cells.keys()) visible.observe(tile);
    },
    get(tile) {
      return mount(cells.get(tile));
    },
    theme(mode) {
      for (const { adapter } of mounted) adapter?.setTheme(mode);
    },
    refreshAssets() {
      for (const { adapter } of mounted) adapter?.refreshAssets();
    },
    destroy() {
      visible?.disconnect();
      sizes.disconnect();
      for (const record of mounted) release(record);
      cells.clear();
    },
  };
}
