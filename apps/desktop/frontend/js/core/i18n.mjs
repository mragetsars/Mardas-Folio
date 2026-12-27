import { documentTabMessages } from "./messages/document-tabs.mjs";
import { bookMessages } from "./messages/book.mjs";
import { publicationOptionMessages } from "./messages/publication-options.mjs";
import { resumeMessages } from "./messages/resume.mjs";
import { sheetMessages } from "./messages/sheet.mjs";
import { documentSearchMessages } from "./messages/document-search.mjs";
import { projectSearchMessages } from "./messages/project-search.mjs";
import { updateMessages } from "./messages/updater.mjs";
import { settingsMessages } from "./messages/settings.mjs";
import { commonMessages } from "./messages/common.mjs";
import { libraryMessages } from "./messages/library.mjs";
import { publishingMessages } from "./messages/publishing.mjs";
import { workspaceMessages } from "./messages/workspace.mjs";
import { authoringMessages } from "./messages/authoring.mjs";

const catalogs = [
  documentTabMessages,
  bookMessages,
  publicationOptionMessages,
  resumeMessages,
  sheetMessages,
  documentSearchMessages,
  projectSearchMessages,
  updateMessages,
  settingsMessages,
  commonMessages,
  libraryMessages,
  publishingMessages,
  workspaceMessages,
  authoringMessages,
];
function messagesFor(locale) {
  return Object.freeze(Object.assign({}, ...catalogs.map((catalog) => catalog[locale])));
}
const messages = { fa: messagesFor("fa"), en: messagesFor("en") };

export function supportedLocale(value) {
  return String(value || "")
    .toLowerCase()
    .startsWith("fa")
    ? "fa"
    : "en";
}

export function createTranslator(locale = "fa") {
  let current = supportedLocale(locale);
  return {
    get locale() {
      return current;
    },
    set locale(value) {
      current = supportedLocale(value);
    },
    t(key) {
      return messages[current][key] ?? messages.en[key] ?? key;
    },
  };
}
