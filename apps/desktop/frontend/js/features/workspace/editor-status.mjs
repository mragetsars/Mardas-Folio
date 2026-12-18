import { createDocumentMetrics, structuredText } from "../../core/document-metrics.mjs";
import { extractOutline, textMetrics } from "../../core/markdown-analysis.mjs";
import { createOutlineNavigator } from "../../ui/outline-navigator.mjs";

export function createEditorStatus({
  query: $,
  t,
  locale,
  readEditor,
  cellPosition,
  onCursor,
  goToLine,
}) {
  const documentMetrics = createDocumentMetrics();
  let outlineNavigator;
  let outlineLocale;
  let binding;
  let metricsTimer;
  let currentOutline = [];
  function schedule() {
    clearTimeout(metricsTimer);
    metricsTimer = setTimeout(update, 140);
  }

  function positionText(position, number = new Intl.NumberFormat(locale())) {
    return (
      t("lineShort") +
      " " +
      number.format(position.line) +
      ", " +
      t("columnShort") +
      " " +
      number.format(position.column)
    );
  }

  function updateCellCursor() {
    const position = cellPosition();
    const cursor = $("#cursor-status");
    cursor.hidden = !position;
    if (position) cursor.textContent = positionText(position);
  }

  function update() {
    clearTimeout(metricsTimer);
    const { model, editor, mode, sheet } = readEditor();
    // In Document mode the status shows semantic text. Source mode shows the JSON cursor.
    const structured = mode === "write" && model?.kind === "json";
    const position =
      editor.lineAtOffset?.() || textMetrics(model?.content || "", editor.selectionStart);
    const metrics = documentMetrics(model, position, structured ? structuredText : null);
    const cursor = $("#cursor-status");
    const number = new Intl.NumberFormat(locale());
    const positionLabel = positionText(metrics, number);
    const heading =
      model && !structured && mode === "write"
        ? currentOutline.findLast((item) => item.line <= metrics.line)
        : null;
    const section = $("#editor-section-status");
    section.hidden = !heading;
    section.textContent = heading?.title || "";
    section.title = positionLabel;
    cursor.hidden = structured || Boolean(heading);
    cursor.textContent = positionLabel;
    if (sheet) updateCellCursor();
    $("#word-status").textContent =
      `${number.format(metrics.words)} ${t("wordsLabel")} · ${number.format(metrics.characters)} ${t("charactersLabel")}`;
    outlineNavigator?.setActiveLine(metrics.line, { scroll: true });
    onCursor();
  }

  function setOutline(model) {
    const outline = extractOutline(model?.content || "");
    currentOutline = outline;
    $("#outline-count").textContent = new Intl.NumberFormat(locale()).format(outline.length);
    if (!outlineNavigator)
      outlineNavigator = createOutlineNavigator({
        container: $("#outline-list"),
        onNavigate: (line) => goToLine(line),
      });
    if (outlineLocale !== locale()) {
      outlineLocale = locale();
      outlineNavigator.setLabels({
        empty: t("noOutline"),
        noMatches: t("noOutlineMatches"),
        label: t("documentOutline"),
        expand: t("expandOutline"),
        collapse: t("collapseOutline"),
      });
    }
    outlineNavigator.setItems(outline, { documentId: model?.id || "empty" });
  }

  function bind() {
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    $("#outline-filter")?.addEventListener(
      "input",
      (event) => {
        outlineNavigator?.setFilter(event.target.value);
        $("#outline-collapse-all").disabled = Boolean(event.target.value);
      },
      { signal },
    );
    $("#outline-expand-all")?.addEventListener("click", () => outlineNavigator?.expandAll(), {
      signal,
    });
    $("#outline-collapse-all")?.addEventListener("click", () => outlineNavigator?.collapseAll(), {
      signal,
    });
    $("#outline-follow")?.addEventListener(
      "change",
      (event) => outlineNavigator?.setFollow(event.target.checked),
      { signal },
    );
  }

  return { bind, setOutline, schedule, update, updateCellCursor };
}
