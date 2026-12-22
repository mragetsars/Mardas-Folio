import { canPlaceCell, gridTracks, MAX_SHEET_TRACKS } from "./sheet-source.mjs";

function trackWeights(text) {
  return gridTracks(
    text
      .replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) % 16))
      .replaceAll("٫", ".")
      .trim()
      .split(/[,،\s]+/)
      .map(Number),
  );
}

function validCount(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_SHEET_TRACKS;
}

/** Keep the proposed grid in its controls until the document accepts it. */
export function createSheetGridDraft(row, column, cells, onChange) {
  const axes = [row, column];
  for (const { count, field, weights } of axes) {
    Object.assign(count, { min: "1", max: String(MAX_SHEET_TRACKS), required: true });
    const saved = [...weights];
    count.addEventListener("input", () => {
      const value = count.valueAsNumber;
      if (validCount(value)) {
        field.value = Array.from({ length: value }, (_, index) => saved[index] ?? 1).join(" ");
      }
      onChange();
    });
    field.addEventListener("input", () => {
      const values = trackWeights(field.value);
      if (values) {
        saved.splice(0, values.length, ...values);
        count.value = String(values.length);
      }
      onChange();
    });
  }

  return () => {
    const tracks = [];
    for (const { count, field } of axes) {
      const countValue = count.valueAsNumber;
      if (!validCount(countValue))
        return { problem: { control: count, message: "sheetInvalidCounts" } };
      const weights = trackWeights(field.value);
      if (weights?.length !== countValue)
        return { problem: { control: field, message: "sheetInvalidTracks" } };
      tracks.push(weights);
    }
    const [rows, columns] = tracks;
    const layout = { rows, columns };
    const fits = cells.every((cell) => canPlaceCell(cell, [], layout));
    return { layout, problem: fits ? null : { message: "sheetGridWouldCrop" } };
  };
}
