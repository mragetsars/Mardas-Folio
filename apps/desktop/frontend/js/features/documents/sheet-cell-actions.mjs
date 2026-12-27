import {
  cellPlacement,
  canPlaceCell,
  newSheetCell,
  MAX_SHEET_CELLS,
  findCellPosition,
  duplicateSheetCell,
} from "./sheet-source.mjs";

export function createSheetCellActions({
  page,
  layout,
  commitPendingDrafts,
  status,
  t,
  select,
  render,
  model,
  locale,
  find,
  placing,
  ready,
  publish,
  focusEditor,
  clipboard,
  copyText,
  focusSelectedTile,
  total,
  placementMessage,
  confirm,
  getCell,
  getCellIndex,
}) {
  function moveTarget(row, column) {
    const origin = cellPlacement(getCell());
    return (
      (row !== origin.row || column !== origin.column) &&
      canPlaceCell({ ...getCell(), ...origin, row, column }, page.cells, layout)
    );
  }

  function choosePosition() {
    if (!commitPendingDrafts()) return;
    if (
      !layout.rows.some((_, row) => layout.columns.some((_, column) => moveTarget(row, column)))
    ) {
      status.textContent = t("sheetNoMoveTargets");
      return;
    }
    select.writing = null;
    select.placing = true;
    render(model, locale, true);
    find(".sheet-slot[data-move-target]")?.focus();
  }

  function placeAt(row, column) {
    if (!placing || !ready() || !moveTarget(row, column)) return;
    Object.assign(getCell(), { row, column });
    select.placing = false;
    if (publish()) find('.sheet-cell-tile[aria-current="true"]')?.focus();
  }

  function stopChoosingPosition() {
    select.placing = false;
    render(model, locale, true);
    find('[data-sheet-action="sheetChoosePosition"]')?.focus();
  }

  function addCell(row, column) {
    if (!ready() || !commitPendingDrafts()) return;
    const added = newSheetCell(row, column);
    select.cell = added.id;
    page.cells.push(added);
    if (publish()) focusEditor();
  }

  function copyCell(item, cut = false) {
    const { id: _id, ...copy } = structuredClone(item);
    clipboard.cell = copy;
    const paste = find('[data-sheet-action="sheetPasteCell"]');
    if (paste) paste.disabled = false;
    // The text also goes to the system clipboard for other apps; the cell copy does not need it.
    Promise.resolve(copyText?.(item.markdown || "")).catch(() => {});
    if (!cut) {
      status.textContent = t("sheetCellCopied");
      return;
    }
    if (!ready()) return;
    const index = page.cells.indexOf(item);
    page.cells.splice(index, 1);
    select.cell = page.cells[Math.min(index, page.cells.length - 1)]?.id;
    clipboard.announcement = t("sheetCellCut");
    if (publish()) focusSelectedTile();
  }

  function pasteCell() {
    if (!clipboard.cell) {
      status.textContent = t("sheetNothingToPaste");
      return;
    }
    if (!ready() || total >= MAX_SHEET_CELLS) {
      status.textContent = t("sheetNoSpace");
      return;
    }
    const spot =
      findCellPosition(page.cells, layout, clipboard.cell) ||
      findCellPosition(page.cells, layout, {});
    if (!spot) {
      status.textContent = t("sheetNoSpace");
      return;
    }
    const sized = findCellPosition(page.cells, layout, clipboard.cell)
      ? {}
      : { row_span: 1, column_span: 1 };
    const pasted = { ...structuredClone(clipboard.cell), ...spot, ...sized };
    pasted.id = globalThis.crypto.randomUUID();
    page.cells.splice(getCellIndex() + 1, 0, pasted);
    select.cell = pasted.id;
    clipboard.announcement = `${t("sheetCellPasted")} · ${placementMessage(pasted)}`;
    if (publish()) focusSelectedTile();
  }

  function duplicateCell(item) {
    const slot = total < MAX_SHEET_CELLS && findCellPosition(page.cells, layout, item);
    if (!slot || !ready()) {
      status.textContent = t("sheetNoSpace");
      return;
    }
    const copy = duplicateSheetCell(item, slot);
    page.cells.splice(page.cells.indexOf(item) + 1, 0, copy);
    select.cell = copy.id;
    if (publish()) focusSelectedTile();
  }

  async function removeCell(item) {
    if (item.markdown && !(await confirm("sheetDeleteCell"))) return;
    if (!ready()) return;
    const index = page.cells.indexOf(item);
    page.cells.splice(index, 1);
    select.cell = page.cells[Math.min(index, page.cells.length - 1)]?.id;
    if (publish())
      (
        find(".sheet-cell-tile[aria-current=true]") || find('[data-sheet-action="sheetAddCell"]')
      )?.focus();
  }
  return {
    moveTarget,
    choosePosition,
    placeAt,
    stopChoosingPosition,
    addCell,
    copyCell,
    pasteCell,
    duplicateCell,
    removeCell,
  };
}
