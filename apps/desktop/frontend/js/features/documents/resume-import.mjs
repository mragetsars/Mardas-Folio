import { jsonTree } from "./json-source.mjs";

import { MAX_RESUME_BYTES as sourceLimit } from "../../core/document-limits.mjs";
const sectionLimit = 100;
const entryLimit = 1000;
const badText = /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u;
const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const contactKeys = ["location", "phone", "email", "github"];
const fixedSections = [
  ["summary", "Summary", "paragraph"],
  ["skills", "Skills", "skills"],
  ["experience", "Experience", "entries"],
  ["education", "Education", "entries"],
  ["projects", "Projects", "bullets"],
  ["languages", "Languages", "languages"],
  ["activities", "Activities and Interests", "paragraph"],
];
const titleKinds = new Map([
  ["summary", "summary"],
  ["professional summary", "summary"],
  ["خلاصه", "summary"],
  ["خلاصه حرفه‌ای", "summary"],
  ["experience", "work"],
  ["professional experience", "work"],
  ["work experience", "work"],
  ["سوابق کاری", "work"],
  ["education", "education"],
  ["تحصیلات", "education"],
  ["سوابق تحصیلی", "education"],
  ["projects", "projects"],
  ["پروژه‌ها", "projects"],
  ["academic activities", "activities"],
  ["فعالیت‌های دانشگاهی", "activities"],
  ["activities and interests", "interests"],
  ["فعالیت‌ها و علایق", "interests"],
]);
const fallbackTitles = {
  paragraph: ["Text", "متن"],
  skills: ["Skills", "مهارت‌ها"],
  entries: ["Experience", "سوابق"],
  activities: ["Activities", "فعالیت‌ها"],
  timeline: ["Timeline", "خط زمانی"],
  bullets: ["List", "فهرست"],
  languages: ["Languages", "زبان‌ها"],
};

export class ReferenceResumeError extends Error {
  constructor(code, path = "$") {
    super(code);
    this.code = code;
    this.path = path;
  }
}

function assertUniqueKeys(node, path = "$") {
  if (!node.children) return;
  const keys = new Set();
  for (const { key, node: item } of node.children) {
    if (keys.has(key)) throw new ReferenceResumeError("duplicateKey", path);
    keys.add(key);
    assertUniqueKeys(item, node.type === "array" ? `${path}[${key}]` : childPath(path, key));
  }
}

function childPath(path, key) {
  if (/^[A-Za-z0-9_-]+$/.test(key) && key.length <= 64) return `${path}.${key}`;
  // Keep the remaining JSON location explicit without copying arbitrary text into notices.
  return `${path}[…]`;
}

function parseReference(source) {
  if (typeof source !== "string") throw new ReferenceResumeError("invalidJson");
  if (source.length > sourceLimit || new TextEncoder().encode(source).length > sourceLimit)
    throw new ReferenceResumeError("size");
  const text = source.replace(/^\uFEFF/, "");
  try {
    return { data: JSON.parse(text), text };
  } catch {
    throw new ReferenceResumeError("invalidJson");
  }
}

function object(value, path) {
  if (!isObject(value)) throw new ReferenceResumeError("invalidValue", path);
  return value;
}

function string(value, path) {
  if (typeof value !== "string" || badText.test(value))
    throw new ReferenceResumeError("invalidValue", path);
  return value;
}

function array(value, path, limit = entryLimit) {
  if (!Array.isArray(value)) throw new ReferenceResumeError("invalidValue", path);
  if (value.length > limit) throw new ReferenceResumeError("size", path);
  return value;
}

function textList(value, path) {
  return array(value, path).map((text, index) => string(text, `${path}[${index}]`));
}

function supportedKeys(data, keys, path, issues) {
  for (const key of Object.keys(data)) {
    if (!keys.includes(key)) issues.push({ code: "unsupportedField", path: childPath(path, key) });
  }
}

function hasSafeWebLink(value) {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\p{White_Space}\\\x00-\x1f\ufeff]/u.test(value))
    return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function importBasics(data, issues) {
  const contact = object(data.contact, "$.contact");
  supportedKeys(contact, contactKeys, "$.contact", issues);
  const basics = { name: string(data.name, "$.name"), label: string(data.role, "$.role") };
  for (const name of ["location", "phone", "email"]) {
    if (Object.hasOwn(contact, name)) basics[name] = string(contact[name], `$.contact.${name}`);
  }
  if (Object.hasOwn(contact, "github")) {
    const github = string(contact.github, "$.contact.github");
    if (hasSafeWebLink(github)) basics.profiles = [{ label: "GitHub", url: github }];
    else if (github.trim()) issues.push({ code: "unsupportedLink", path: "$.contact.github" });
  }
  return basics;
}

function recordEntry(value, type, path, issues) {
  const record = object(value, path);
  if (type === "languages") {
    supportedKeys(record, ["name", "level"], path, issues);
    return {
      title: string(record.name, `${path}.name`),
      subtitle: string(record.level, `${path}.level`),
    };
  }
  const entry = { title: string(record.title, `${path}.title`) };
  if (type === "activities" || type === "timeline")
    entry.subtitle = string(record.subtitle, `${path}.subtitle`);
  if (type === "timeline") {
    supportedKeys(record, ["title", "subtitle", "period"], path, issues);
    // Keep an ambiguous or localized range as authored. Leave structured dates unset.
    entry.period = string(record.period, `${path}.period`);
  } else {
    supportedKeys(
      record,
      type === "activities" ? ["title", "subtitle", "bullets"] : ["title", "bullets"],
      path,
      issues,
    );
    entry.highlights = textList(record.bullets, `${path}.bullets`);
  }
  return entry;
}

function importSection(section, path, index, language, issues) {
  const type = string(section.type, `${path}.type`);
  if (!Object.hasOwn(fallbackTitles, type)) {
    issues.push({ code: "unsupportedSection", path: `${path}.type` });
    return null;
  }
  const defaultTitle = fallbackTitles[type][Number(/^fa(?:-|$)/i.test(language))];
  const title = string(section.title, `${path}.title`);
  const kind =
    type === "skills" || type === "languages"
      ? type
      : titleKinds.get(title.trim().toLowerCase()) || "custom";
  const result = {
    id: `import-${index + 1}`,
    kind,
    title: title.trim() ? title : defaultTitle,
    structure: ["paragraph", "bullets", "skills"].includes(type) ? type : "entries",
  };
  if (type === "paragraph") {
    supportedKeys(section, ["type", "title", "content"], path, issues);
    result.entries = [{ summary: string(section.content, `${path}.content`) }];
  } else if (type === "skills") {
    supportedKeys(section, ["type", "title", "columns"], path, issues);
    const columns = array(section.columns, `${path}.columns`);
    result.entries = columns.map((column, i) => ({
      keywords: textList(column, `${path}.columns[${i}]`),
    }));
    result.layout = columns.length > 1 ? "columns" : "list";
    if (columns.length > 1) result.columns = Math.min(columns.length, 3);
  } else {
    supportedKeys(section, ["type", "title", "items"], path, issues);
    const items = array(section.items, `${path}.items`);
    result.entries = items.map((item, i) => {
      const itemPath = `${path}.items[${i}]`;
      return type === "bullets"
        ? { summary: string(item, itemPath) }
        : recordEntry(item, type, itemPath, issues);
    });
    if (type === "timeline") result.layout = "timeline";
  }
  return result;
}

function inspectAssets(data, issues) {
  for (const kind of ["photo", "watermark"]) {
    if (!Object.hasOwn(data, kind)) continue;
    const path = `$.${kind}`;
    const asset = object(data[kind], path);
    supportedKeys(asset, ["enabled", "path"], path, issues);
    if (typeof asset.enabled !== "boolean")
      throw new ReferenceResumeError("invalidValue", `${path}.enabled`);
    if (asset.enabled) issues.push({ code: "reselectAsset", path });
  }
}

/**
 * Convert the two unversioned reference schemas into a new native draft.
 * The reference file remains the owner of any unsupported fields or asset paths.
 */
export function importReferenceResume(source) {
  const { data, text } = parseReference(source);
  if (
    !isObject(data) ||
    Object.hasOwn(data, "kind") ||
    Object.hasOwn(data, "version") ||
    Object.hasOwn(data, "basics") ||
    !["name", "role", "contact"].every((key) => Object.hasOwn(data, key))
  )
    return null;
  const typed = Object.hasOwn(data, "sections");
  if (!typed && !fixedSections.some(([key]) => Object.hasOwn(data, key))) return null;
  try {
    assertUniqueKeys(jsonTree(text));
  } catch (error) {
    if (error instanceof ReferenceResumeError) throw error;
    throw new ReferenceResumeError("size");
  }
  const issues = [];
  const basics = importBasics(data, issues);
  const headerKeys = ["name", "role", "contact"];
  const lang = typed ? string(data.language, "$.language") : "en";
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(lang))
    throw new ReferenceResumeError("invalidValue", "$.language");
  let sections;
  if (typed) {
    supportedKeys(data, [...headerKeys, "language", "sections", "photo", "watermark"], "$", issues);
    inspectAssets(data, issues);
    sections = array(data.sections, "$.sections", sectionLimit)
      .map((item, i) => {
        const path = `$.sections[${i}]`;
        return importSection(object(item, path), path, i, lang, issues);
      })
      .filter(Boolean);
  } else {
    supportedKeys(data, [...headerKeys, ...fixedSections.map(([key]) => key)], "$", issues);
    issues.push({ code: "reselectAsset", path: "$.watermark" });
    sections = fixedSections.flatMap(([key, title, type], index) => {
      if (!Object.hasOwn(data, key)) return [];
      const contentKey = type === "paragraph" ? "content" : type === "skills" ? "columns" : "items";
      return [
        importSection({ type, title, [contentKey]: data[key] }, `$.${key}`, index, lang, issues),
      ];
    });
  }
  if (sections.reduce((count, section) => count + section.entries.length, 0) > entryLimit)
    throw new ReferenceResumeError("size", "$.sections");
  const native = {
    kind: "mardas-resume",
    version: 1,
    lang,
    basics,
    sections,
  };
  // Compact fallback keeps a valid large input from expanding just because of indentation.
  let converted = JSON.stringify(native, null, 2) + "\n";
  if (new TextEncoder().encode(converted).length > sourceLimit) {
    converted = JSON.stringify(native) + "\n";
    if (new TextEncoder().encode(converted).length > sourceLimit)
      throw new ReferenceResumeError("size");
  }
  return { source: converted, issues };
}
