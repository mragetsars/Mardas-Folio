/**
 * What the Résumé editor can say about a résumé without printing it: which entries print, where
 * each section and entry is on the printed page, and what is still missing.
 *
 * The rules mirror `render_resume` in the engine: a hidden section, a hidden entry and an entry
 * with nothing in it print nothing, and a section with no printing entries prints no heading.
 */

import { labels, sectionLabels } from "../library/resume.mjs";
import { isResumeDate, isResumeLink } from "./resume-source.mjs";

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const filled = (value) => typeof value === "string" && value.trim() !== "";
const someFilled = (values) => Array.isArray(values) && values.some(filled);
const records = (values) => (Array.isArray(values) ? values : []);
const filledRecord = (record) =>
  isObject(record) && [record.label, record.value, record.url].some(filled);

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
      "period",
      "summary",
    ].some((key) => filled(entry[key])) ||
    entry.current === true ||
    entry.expected === true ||
    someFilled(entry.highlights) ||
    someFilled(entry.keywords) ||
    records(entry.fields).some(filledRecord)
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
  return `${parent} [data-resume-entry="${index}"], ${parent} > div.folio-resume-entry:not([data-resume-entry]):nth-of-type(${position})`;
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
  const add = (severity, key, target, value) => {
    const text = labels[key]?.[language] || t(key);
    items.push({
      severity,
      text: value === undefined ? text : text.replace("%s", value),
      target,
    });
  };
  const profile = (focus) => ({ pane: "profile", focus });
  const publication = (focus) => ({ pane: "publication", focus });
  const checkLink = (value, target, options) => {
    if (filled(value) && !isResumeLink(value.trim(), options))
      add("error", "reviewInvalidLink", target);
  };
  if (!filled(basics.name) && !filled(basics.displayName))
    add("missing", "resumeReviewName", profile("name"));
  const profiles = records(basics.profiles);
  const contacts = records(basics.contacts);
  if (
    !["email", "phone", "url"].some((key) => filled(basics[key])) &&
    !profiles.some((item) => filled(item?.url)) &&
    !contacts.some((item) => item?.hidden !== true && [item?.value, item?.url].some(filled))
  )
    add("missing", "resumeReviewContact", profile("email"));
  if (filled(basics.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(basics.email.trim()))
    add("error", "reviewInvalidEmail", profile("email"));
  checkLink(basics.url, profile("url"));
  for (const [index, item] of profiles.entries()) checkLink(item?.url, profile(`url-${index}`));
  for (const [index, item] of contacts.entries())
    checkLink(item?.url, profile(`contact-url-${index}`), { contact: true });
  const settings = data.publication ?? {};
  if (settings.template !== "ats") {
    if (settings.photo?.enabled === true && !filled(settings.photo.path))
      add("missing", "reviewEmptyAsset", publication("photo-path"));
    if (
      settings.watermark?.enabled === true &&
      ![settings.watermark.path, settings.watermark.text].some(filled)
    )
      add("missing", "reviewEmptyWatermark", publication("watermark-path"));
  }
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
      add(
        "note",
        "resumeReviewHidden",
        { pane: "sections", sectionIndex, focus: "section-visibility" },
        name,
      );
    const entries = Array.isArray(section.entries) ? section.entries : [];
    if (!entries.length) {
      add("missing", "resumeReviewEmptySection", at(0, "add-entry"), name);
      continue;
    }
    for (const [entryIndex, entry] of entries.entries()) {
      if (!isObject(entry)) continue;
      const title = [entry.title, entry.organization].find(filled);
      const label = title ? quote(title.trim()) : name;
      checkLink(entry.url, at(entryIndex, "entry-url"));
      for (const [index, field] of records(entry.fields).entries())
        checkLink(field?.url, at(entryIndex, `record-field-url-${index}`));
      const { startDate, endDate, calendar } = entry;
      const validStart = isResumeDate(startDate?.trim?.() ?? startDate, calendar);
      const validEnd = isResumeDate(endDate?.trim?.() ?? endDate, calendar);
      if (!validStart) add("error", "reviewInvalidDate", at(entryIndex, "startDate"));
      if (!validEnd) add("error", "reviewInvalidDate", at(entryIndex, "endDate"));
      const from = filled(startDate) ? startDate.trim() : "";
      const through = filled(endDate) ? endDate.trim() : "";
      const precision = Math.min(from.length, through.length);
      if (
        (entry.current === true && (through || entry.expected === true)) ||
        (validStart &&
          validEnd &&
          precision &&
          through.slice(0, precision) < from.slice(0, precision))
      )
        add(
          "error",
          "reviewDateOrder",
          at(entryIndex, entry.current === true ? "current" : "endDate"),
        );
      if (entry.hidden === true) {
        add("note", "resumeReviewHidden", at(entryIndex, "entry-visibility"), label);
        continue;
      }
      const textual = ["paragraph", "bullets"].includes(section.structure) && filled(entry.summary);
      const grouped = section.structure === "skills" && someFilled(entry.keywords);
      const labeled = section.structure === "key-value" && filled(entry.subtitle);
      if (!title && !textual && !grouped && !labeled && !records(entry.fields).some(filledRecord))
        add("missing", "resumeReviewUntitled", at(entryIndex, "entry-title"), name);
      if (["work", "education"].includes(section.kind) && !from && !filled(entry.period))
        add("missing", "resumeReviewDates", at(entryIndex, "startDate"), label);
    }
  }
  if (measured?.fit === "one-page" && measured.fits === false)
    add("missing", "resumeReviewFit", { pane: "publication", focus: "page-fit" });
  return items;
}
