import test from "node:test";
import assert from "node:assert/strict";

import {
  entrySelector,
  printsEntry,
  printsSection,
  resumeReview,
  sectionSelector,
} from "../../frontend/js/features/documents/resume-review.mjs";
import {
  describeResumeMeasure,
  scaledResumePayload,
} from "../../frontend/js/features/documents/resume-output.mjs";

const t = (key) => key;

function resume(sections, extra = {}) {
  return {
    kind: "mardas-resume",
    version: 1,
    basics: { name: "Ava Matrix", email: "ava@example.com" },
    sections,
    ...extra,
  };
}

test("only entries the engine prints count towards the printed position", () => {
  assert.equal(printsEntry({ title: "Engineer" }), true);
  assert.equal(printsEntry({ current: true }), true);
  assert.equal(printsEntry({ highlights: ["", "Shipped"] }), true);
  assert.equal(printsEntry({ title: "   ", highlights: [" "] }), false);
  assert.equal(printsEntry({ title: "Engineer", hidden: true }), false);

  const section = {
    id: "work-1",
    kind: "work",
    entries: [{ title: "Hidden", hidden: true }, { title: "" }, { title: "Shown" }],
  };
  const data = resume([section]);
  assert.equal(sectionSelector(data, section), 'section[aria-labelledby="resume-section-work-1"]');
  assert.equal(entrySelector(data, section, 0), "");
  assert.equal(entrySelector(data, section, 1), "");
  assert.equal(
    entrySelector(data, section, 2),
    'section[aria-labelledby="resume-section-work-1"] [data-resume-entry="2"], ' +
      'section[aria-labelledby="resume-section-work-1"] > div.folio-resume-entry:not([data-resume-entry]):nth-of-type(1)',
  );
});

test("hidden or empty sections print nothing and have no place on the page", () => {
  const hidden = { id: "a", kind: "work", entries: [{ title: "Engineer" }] };
  const empty = { id: "b", kind: "skills", entries: [{ hidden: true, title: "Go" }] };
  const data = resume([hidden, empty], { publication: { hiddenSections: ["a"] } });
  assert.equal(printsSection(data, hidden), false);
  assert.equal(printsSection(data, empty), false);
  assert.equal(sectionSelector(data, hidden), "");
  assert.equal(entrySelector(data, hidden, 0), "");
});

test("selectors quote section identifiers instead of trusting them", () => {
  const section = { id: 'x"] , body', kind: "custom", entries: [{ title: "One" }] };
  assert.equal(
    sectionSelector(resume([section]), section),
    'section[aria-labelledby="resume-section-x\\"] , body"]',
  );
});

test("the review lists missing details with where to fix each one", () => {
  const data = resume(
    [
      { id: "w", kind: "work", entries: [{ organization: "Acme" }, { title: "", summary: "x" }] },
      { id: "e", kind: "education", entries: [] },
      { id: "s", kind: "skills", entries: [{ title: "Go", hidden: true }] },
    ],
    { basics: { name: "" } },
  );
  const items = resumeReview(data, { t, language: 0 });
  const summary = items.map((item) => [item.severity, item.text, item.target]);
  assert.deepEqual(summary, [
    ["missing", "resumeReviewName", { pane: "profile", focus: "name" }],
    ["missing", "resumeReviewContact", { pane: "profile", focus: "email" }],
    [
      "missing",
      "resumeReviewDates",
      { pane: "sections", sectionIndex: 0, entryIndex: 0, focus: "startDate" },
    ],
    [
      "missing",
      "resumeReviewUntitled",
      { pane: "sections", sectionIndex: 0, entryIndex: 1, focus: "entry-title" },
    ],
    [
      "missing",
      "resumeReviewDates",
      { pane: "sections", sectionIndex: 0, entryIndex: 1, focus: "startDate" },
    ],
    [
      "missing",
      "resumeReviewEmptySection",
      { pane: "sections", sectionIndex: 1, entryIndex: 0, focus: "add-entry" },
    ],
    [
      "note",
      "resumeReviewHidden",
      { pane: "sections", sectionIndex: 2, entryIndex: 0, focus: "entry-visibility" },
    ],
  ]);
});

test("the review names sections and entries in the résumé's own quotation marks", () => {
  const data = resume([{ id: "w", kind: "work", entries: [{ title: "مهندس" }] }]);
  const text = (key) => (key === "resumeReviewDates" ? "%s بدون تاریخ" : key);
  const [dates] = resumeReview(data, { t: text, language: 1 });
  assert.equal(dates.text, "«مهندس» بدون تاریخ");
});

test("a failed one-page fit is reported only once printing has said so", () => {
  const data = resume([{ id: "w", kind: "skills", entries: [{ title: "Go" }] }]);
  assert.deepEqual(resumeReview(data, { t }), []);
  assert.deepEqual(resumeReview(data, { t, measured: { fit: "one-page", fits: true } }), []);
  const [fit] = resumeReview(data, { t, measured: { fit: "one-page", fits: false, pages: 2 } });
  assert.deepEqual(fit.target, { pane: "publication", focus: "page-fit" });
  assert.deepEqual(resumeReview({ basics: { name: "" } }, { t }), [], "legacy résumés");
});

test("review recognizes complete titleless content, custom contacts, and explicit periods", () => {
  const data = resume(
    [
      {
        id: "p",
        kind: "summary",
        structure: "paragraph",
        entries: [{ summary: "Fictional bio." }],
      },
      { id: "b", kind: "interests", structure: "bullets", entries: [{ summary: "Open data" }] },
      { id: "s", kind: "skills", structure: "skills", entries: [{ keywords: ["Go", "SQL"] }] },
      { id: "w", kind: "work", entries: [{ title: "Engineer", period: "Winter 2024" }] },
      { id: "f", kind: "custom", entries: [{ fields: [{ label: "DOI", value: "10.1/example" }] }] },
    ],
    { basics: { displayName: "Alex Sample", contacts: [{ url: "mailto:alex@example.com" }] } },
  );
  assert.deepEqual(resumeReview(data, { t }), []);
  assert.ok(data.sections.every((section) => printsSection(data, section)));
  data.basics.contacts[0].hidden = true;
  assert.deepEqual(resumeReview(data, { t })[0].target, { pane: "profile", focus: "email" });
});

test("the printed page takes the measured scale the export prints at", () => {
  const payload = { css: { layout: ".a{}" }, content_html: "<p>x</p>" };
  assert.equal(scaledResumePayload(payload, 1), payload);
  const scaled = scaledResumePayload(payload, 0.875);
  assert.equal(scaled.css.layout, ".a{}\n.folio-resume { --resume-scale: 0.875; }");
  assert.equal(payload.css.layout, ".a{}", "the engine payload is not changed");
});

test("the print check is described as measured, never as an estimate", () => {
  const strings = {
    resumeOutputOnePage: "full size",
    resumeOutputOnePageFlow: "one page",
    resumeOutputPages: "pages %s",
    resumeOutputFitted: "fits at %s pt (%p)",
    resumeOutputOverflow: "min %s pt, pages %n",
  };
  const words = (key) => strings[key];
  const describe = (result) => describeResumeMeasure(result, { t: words, locale: "en" });
  assert.deepEqual(describe({ fit: "one-page", fits: true, scale: 1, pages: 1 }), {
    tone: "ok",
    text: "full size",
  });
  assert.deepEqual(describe({ fit: "one-page", fits: true, scale: 0.9, font_pt: 9.45, pages: 1 }), {
    tone: "ok",
    text: "fits at 9.5 pt (90%)",
  });
  assert.deepEqual(
    describe({ fit: "one-page", fits: false, scale: 0.7, pages: 2, minimum_text_pt: 8 }),
    { tone: "warning", text: "min 8 pt, pages 2" },
  );
  assert.equal(describe({ fit: "none", pages: 1 }).text, "one page");
  assert.equal(describe({ fit: "none", pages: 3 }).text, "pages 3");
});
