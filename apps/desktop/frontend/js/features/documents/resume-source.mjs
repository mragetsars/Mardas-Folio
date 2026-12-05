import { jsonTree } from "./json-source.mjs";

const marker = "mardas-resume";
const existingFields = ["name", "label", "summary", "email"];
const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
export const isVersionedResume = (data) => data?.kind === marker && data.version === 1;

export function isResumeDate(value, calendar) {
  if (!value) return true;
  if (typeof value !== "string" || !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)) return false;
  const [year, month = 1, day = 1] = value.split("-").map(Number);
  if (calendar === "persian")
    return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= (month <= 6 ? 31 : 30);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    year > 0 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isResumeLink(value, { contact = false } = {}) {
  if (!value) return true;
  if (contact && /^(?:mailto:[^@\s:?&#]+@[^@\s:?&#]+|tel:\+?[0-9(). -]+)$/u.test(value))
    return true;
  if (typeof value !== "string" || !/^https?:\/\/[^/]/i.test(value) || /[\s\\]/u.test(value))
    return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function newResumeSource() {
  return (
    JSON.stringify(
      { kind: marker, version: 1, basics: { name: "", label: "", summary: "" }, sections: [] },
      null,
      2,
    ) + "\n"
  );
}

export function resumeData(source) {
  if (typeof source !== "string" || source.length > 4 * 1024 * 1024) return null;
  try {
    const data = JSON.parse(source.replace(/^\uFEFF/, ""));
    if (!isObject(data) || !isObject(data.basics)) return null;
    if (Object.hasOwn(data, "kind") || Object.hasOwn(data, "version"))
      return isVersionedResume(data) ? data : null;
    return existingFields.some((key) => typeof data.basics[key] === "string") ? data : null;
  } catch {
    return null;
  }
}

export function resumeSkills(data) {
  const hidden = new Set(
    Array.isArray(data?.publication?.hiddenSections) ? data.publication.hiddenSections : [],
  );
  const skills = isVersionedResume(data)
    ? (Array.isArray(data.sections) ? data.sections : [])
        .filter((section) => section?.kind === "skills" && !hidden.has(section.id))
        .flatMap((section) => (Array.isArray(section.entries) ? section.entries : []))
        .filter((entry) => entry?.hidden !== true)
        .flatMap((entry) =>
          Array.isArray(entry?.keywords) && entry.keywords.length ? entry.keywords : [entry],
        )
    : data?.skills;
  if (!Array.isArray(skills)) return [];
  return skills
    .map((skill) => (typeof skill === "string" ? skill : skill?.title || skill?.name))
    .filter((name) => typeof name === "string" && name.trim());
}

function member(root, key) {
  return root?.children?.findLast((child) => child.key === String(key))?.node;
}

function patchMember(source, parent, key, raw) {
  const old = member(parent, key);
  if (old) return source.slice(0, old.from) + raw + source.slice(old.to);
  const end = parent.children.at(-1)?.node.to ?? parent.from + 1;
  const separator = parent.children.length ? ", " : "";
  return source.slice(0, end) + separator + JSON.stringify(key) + ": " + raw + source.slice(end);
}

function patch(source, path, transform) {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = source.slice(bom.length);
  const key = path.at(-1);
  try {
    const parent = path.slice(0, -1).reduce(member, jsonTree(text));
    if (parent?.type !== "object") return null;
    const current = member(parent, key);
    const raw = transform(text, current);
    return raw === null ? null : bom + patchMember(text, parent, key, raw);
  } catch {
    return null;
  }
}

export function setResumeField(source, path, value) {
  return patch(source, path, () => JSON.stringify(value));
}

// Reuse source slices for retained entries, including unknown fields and large numbers.
export function editResumeItems(source, path, edit) {
  return patch(source, path, (text, current) => {
    if (current && current.type !== "array") return null;
    const items = (current?.children ?? []).map(({ node }) => text.slice(node.from, node.to));
    const result = edit(items);
    return result ? "[" + result.join(", ") + "]" : null;
  });
}
