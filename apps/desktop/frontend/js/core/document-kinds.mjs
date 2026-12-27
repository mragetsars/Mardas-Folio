// Project membership determines persistence separately from content capabilities.
export const documentKinds = Object.freeze({
  article: {
    storage: "markdown",
    suffix: ".md",
    icon: "article",
    shelfOrder: 5,
    label: "shelfNewArticle",
    aliases: "markdown article مقاله مارک‌داون",
    publish: true,
    accepts: "markdown",
  },
  note: {
    storage: "text",
    suffix: ".txt",
    icon: "note",
    shelfOrder: 3,
    label: "shelfNewNote",
    aliases: "note text یادداشت متن",
    publish: true,
    writeOnly: true,
    accepts: "txt",
  },
  sheet: {
    storage: "json",
    suffix: ".sheet.json",
    icon: "table",
    shelfOrder: 2,
    label: "shelfNewSheet",
    aliases: "sheet grid برگه شیت شبکه",
    publish: true,
    surface: "sheet",
    accepts: "json",
    tools: true,
    defaultMode: "write",
  },
  resume: {
    storage: "json",
    suffix: ".json",
    icon: "resume",
    shelfOrder: 4,
    label: "shelfNewResume",
    aliases: "resume cv رزومه",
    publish: true,
    surface: "resume",
    fields: true,
    accepts: "json",
    tools: true,
    defaultMode: "write",
  },
  json: { surface: "json" },
  text: {},
});
for (const kind of Object.values(documentKinds)) Object.freeze(kind);

export const draftTypes = Object.freeze(
  Object.keys(documentKinds).filter((k) => documentKinds[k].storage),
);
export const shelfTypes = Object.freeze([
  "book",
  ...draftTypes.slice().sort((a, b) => documentKinds[a].shelfOrder - documentKinds[b].shelfOrder),
]);
export const validType = (type) => type === "document" || shelfTypes.includes(type);
export const typeIcons = Object.freeze(
  Object.fromEntries([["book", "book"], ...draftTypes.map((k) => [k, documentKinds[k].icon])]),
);
export function validDocumentPath(type, path, creating) {
  const kind = documentKinds[type];
  if (!kind?.suffix || type === "article" || (!creating && type === "sheet")) return true;
  const name = String(path).toLowerCase();
  // The engine reserves this compound suffix for Sheets, regardless of JSON content.
  if (type === "resume" && name.endsWith(documentKinds.sheet.suffix)) return false;
  return name.endsWith(kind.suffix);
}
