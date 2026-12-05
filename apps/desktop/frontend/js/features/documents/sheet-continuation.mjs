import {
  MAX_SHEET_CELLS,
  MAX_SHEET_PAGES,
  canPlaceCell,
  cellPlacement,
  duplicateSheetCell,
  newSheetPage,
  sheetLayout,
} from "./sheet-source.mjs";

function sameOwnSettings(left, right) {
  return ["layout", "appearance"].every(
    (key) => JSON.stringify(left[key] ?? {}) === JSON.stringify(right[key] ?? {}),
  );
}

/** Stage exact, engine-measured pieces in continuation rounds, preserving existing cells. */
export function applySheetContinuations(sheet, pageId, plans) {
  const pageIndex = sheet.pages.findIndex((page) => page.id === pageId);
  if (pageIndex < 0 || !Array.isArray(plans)) return null;

  const source = sheet.pages[pageIndex];
  const byCell = new Map(plans.map((plan) => [plan.cellId, plan]));
  if (byCell.size !== plans.length) return null;
  let oversized = 0;
  let continued = 0;
  const rounds = [];
  for (const cell of source.cells) {
    const plan = byCell.get(cell.id);
    if (!plan) continue;
    const { pieces } = plan;
    if (
      !Array.isArray(pieces) ||
      !pieces.length ||
      pieces.some((piece) => typeof piece !== "string") ||
      pieces.join("") !== (cell.markdown ?? "")
    ) {
      return null;
    }
    byCell.delete(cell.id);
    oversized += plan.oversized?.length ?? 0;
    continued += pieces.length - 1;
    for (let index = 1; index < pieces.length; index += 1) {
      (rounds[index - 1] ??= []).push({ cell, markdown: pieces[index] });
    }
  }
  if (byCell.size) return null;
  const total = sheet.pages.reduce((sum, page) => sum + page.cells.length, 0);
  if (total + continued > MAX_SHEET_CELLS) return null;
  if (!continued) return { sheet, added: 0, continued, oversized };

  const result = structuredClone(sheet);
  const first = result.pages[pageIndex];
  const piecesByCell = new Map(plans.map(({ cellId, pieces }) => [cellId, pieces[0]]));
  for (const cell of first.cells) {
    if (piecesByCell.has(cell.id)) cell.markdown = piecesByCell.get(cell.id);
  }

  let added = 0;
  for (const [index, round] of rounds.entries()) {
    const at = pageIndex + index + 1;
    let destination = result.pages[at];
    const reusable =
      destination &&
      !destination.title &&
      sameOwnSettings(first, destination) &&
      round.every(({ cell }) =>
        canPlaceCell(cellPlacement(cell), destination.cells, sheetLayout(result, destination)),
      );
    if (!reusable) {
      if (result.pages.length >= MAX_SHEET_PAGES) return null;
      destination = newSheetPage([]);
      if (first.layout) destination.layout = structuredClone(first.layout);
      if (first.appearance) destination.appearance = structuredClone(first.appearance);
      result.pages.splice(at, 0, destination);
      added += 1;
    }
    for (const { cell, markdown } of round) {
      destination.cells.push(duplicateSheetCell(cell, { markdown }));
    }
  }

  return { sheet: result, added, continued, oversized };
}
