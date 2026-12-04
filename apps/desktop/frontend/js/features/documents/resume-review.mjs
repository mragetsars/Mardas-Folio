/**
 * What the Résumé editor can say about a résumé without printing it: which entries print, where
 * each section and entry is on the printed page, and what is still missing.
 *
 * The rules mirror `render_resume` in the engine: a hidden section, a hidden entry and an entry
 * with nothing in it print nothing, and a section with no printing entries prints no heading.
 */

import { sectionLabels } from "../library/resume.mjs";

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const filled = (value) => typeof value === "string" && value.trim() !== "";
const someFilled = (values) => Array.isArray(values) && values.some(filled);

/** Whether the engine prints anything for `entry`. */
export function printsEntry(entry) {
  if (!isObject(entry) || entry.hidden === true) return false;
  return (
    [
      "title",
      "organization",
      "url",
      "subtitle",
      "location",
      "startDate",
      "endDate",
      "summary",
    ].some((key) => filled(entry[key])) ||
    entry.current === true ||
    someFilled(entry.highlights) ||
    someFilled(entry.keywords)
  );
}

function hiddenSections(data) {
  const hidden = data?.publication?.hiddenSections;
  return Array.isArray(hidden) ? hidden : [];
}

/** Whether the engine prints `section` at all. */
export function printsSection(data, section) {
  return (
    isObject(section) &&
    typeof section.id === "string" &&
    !hiddenSections(data).includes(section.id) &&
    Array.isArray(section.entries) &&
    section.entries.some(printsEntry)
  );
}

const cssString = (value) => String(value).replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ");

/** The printed section, or "" when it does not print. */
export function sectionSelector(data, section) {
  if (!printsSection(data, section)) return "";
  return `section[aria-labelledby="${cssString(`resume-section-${section.id}`)}"]`;
}

/** The printed entry `index` of `section`, or "" when it does not print. */
export function entrySelector(data, section, index) {
  const parent = sectionSelector(data, section);
  if (!parent || !printsEntry(section.entries[index])) return "";
  const position = section.entries.slice(0, index + 1).filter(printsEntry).length;
  return `${parent} > div.folio-resume-entry:nth-of-type(${position})`;
}

/**
 * The things a reader of the export would miss, and the notes worth knowing before exporting.
 *
 * Each item names where to fix it: `{ pane, sectionIndex, entryIndex, focus }`. `measured` is the
 * last `resume.measure` result, so a failed one-page fit is reported only once printing says so.
 */
export function resumeReview(data, { language = 0, t, measured = null } = {}) {
  if (data?.kind !== "mardas-resume" || data.version !== 1) return [];
  const items = [];
  const basics = isObject(data.basics) ? data.basics : {};
  const quote = (text) => (language ? `«${text}»` : `“${text}”`);
  const add = (severity, key, target, value) =>
    items.push({
      severity,
      text: value === undefined ? t(key) : t(key).replace("%s", value),
      target,
    });
  if (!filled(basics.name)) add("missing", "resumeReviewName", { pane: "profile", focus: "name" });
  const profiles = Array.isArray(basics.profiles) ? basics.profiles : [];
  if (
    !["email", "phone", "url"].some((key) => filled(basics[key])) &&
    !profiles.some((item) => filled(item?.url))
  )
    add("missing", "resumeReviewContact", { pane: "profile", focus: "email" });
  const sections = Array.isArray(data.sections) ? data.sections : [];
  if (!sections.length)
    add("missing", "resumeReviewNoSections", { pane: "add-section", focus: "add-kind" });
  const hidden = hiddenSections(data);
  for (const [sectionIndex, section] of sections.entries()) {
    if (!isObject(section)) continue;
    const name = quote(
      (filled(section.title) && section.title.trim()) ||
        sectionLabels[section.kind]?.[language] ||
        t("resumeSectionList"),
    );
    const at = (entryIndex, focus) => ({ pane: "sections", sectionIndex, entryIndex, focus });
    if (hidden.includes(section.id))
      add("note", "resumeReviewHidden", { pane: "publication", focus: "visibility" }, name);
    const entries = Array.isArray(section.entries) ? section.entries : [];
    if (!entries.length) {
      add("missing", "resumeReviewEmptySection", at(0, "add-entry"), name);
      continue;
    }
    for (const [entryIndex, entry] of entries.entries()) {
      if (!isObject(entry)) continue;
      const titled = filled(entry.title) || filled(entry.organization);
      const label = titled ? quote((entry.title || entry.organization).trim()) : name;
      if (entry.hidden === true) {
        add("note", "resumeReviewHidden", at(entryIndex, "entry-visibility"), label);
        continue;
      }
      if (!titled) add("missing", "resumeReviewUntitled", at(entryIndex, "entry-title"), name);
      if (["work", "education"].includes(section.kind) && !filled(entry.startDate))
        add("missing", "resumeReviewDates", at(entryIndex, "startDate"), label);
    }
  }
  if (measured?.fit === "one-page" && measured.fits === false)
    add("missing", "resumeReviewFit", { pane: "publication", focus: "page-fit" });
  return items;
}
