import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isResumeDate,
  monthLength,
  newResumeSource,
  removeResumeField,
  patchResumeFields,
  editResumeItems,
} from "../../frontend/js/features/documents/resume-source.mjs";
import { dateLabel, monthOffset } from "../../frontend/js/features/documents/resume-calendar.mjs";

test("an empty résumé starts with only the two identity lines", () => {
  const { basics, sections } = JSON.parse(newResumeSource());
  assert.deepEqual(basics, { name: "", label: "" });
  assert.deepEqual(sections, []);
});

test("removing optional contact fields preserves all unrelated source values", () => {
  const raw = '"id":90071992547409931231';
  for (const [fields, key] of [
    [['"url":"https://example.org"', raw], "url"],
    [[raw, '"phone":"123"'], "phone"],
    [[raw, '"email":"a@a.org"', '"name":"B"'], "email"],
  ]) {
    const src = '\uFEFF{"basics":{' + fields.join(", ") + "}}";
    const next = removeResumeField(src, ["basics", key]);
    assert.ok(next.startsWith("\uFEFF"));
    assert.ok(next.includes(raw));
    assert.deepEqual(
      Object.keys(JSON.parse(next.slice(1)).basics),
      Object.keys(JSON.parse(src.slice(1)).basics).filter((n) => n !== key),
    );
  }
  assert.equal(removeResumeField('{"basics":{"phone":""}}', ["basics", "phone"]), '{"basics":{}}');
});

test("reordering and setting a range preserve large numeric extension fields and hidden section IDs", () => {
  const source =
    '{"sections":[{"id":"work","entries":[{"id":123456789012345678901}]},{"id":"bio"}],"publication":{"hiddenSections":["work"]}}';
  const moved = editResumeItems(source, ["sections"], (items) => items.reverse());
  const changed = patchResumeFields(moved, ["sections", 1, "entries", 0], {
    calendar: "persian",
    startDate: "1403-12-30",
    current: true,
  });
  assert.ok(changed.includes('"id":123456789012345678901'));
  const data = JSON.parse(changed);
  assert.equal(data.sections[1].id, data.publication.hiddenSections[0]);
  assert.equal(data.sections[1].entries[0].startDate, "1403-12-30");
});

test("calendar accepts the shared résumé source dates", () => {
  const fixtures = new URL("../../../../tests/fixtures/resume_dates.json", import.meta.url);
  const cases = JSON.parse(readFileSync(fixtures, "utf8"));
  for (const { calendar, date, valid } of cases) {
    assert.equal(isResumeDate(date, calendar), valid, `${calendar} ${JSON.stringify(date)}`);
  }
});

test("calendar respects leap days, weekday alignment and source precision", () => {
  assert.equal(monthLength(1403, 12, "persian"), 30);
  assert.equal(isResumeDate("1403-12-30", "persian"), true);
  assert.equal(isResumeDate("1404-12-30", "persian"), false);
  assert.equal(isResumeDate("1403-07-31", "persian"), false);
  assert.equal(isResumeDate("2000-02-29", "gregorian"), true);
  assert.equal(isResumeDate("1900-02-29", "gregorian"), false);
  assert.equal(monthOffset(1403, 1, "persian"), 4);
  assert.equal(monthOffset(1404, 1, "persian"), 6);
  assert.equal(monthOffset(2024, 3, "gregorian"), 5);
  assert.equal(dateLabel("2020", "gregorian", "en"), "2020");
  assert.equal(dateLabel("2020-09", "gregorian", "en"), "September 2020");
  assert.equal(dateLabel("1403-01-01", "persian", "fa"), "۱ فروردین ۱۴۰۳");
});
