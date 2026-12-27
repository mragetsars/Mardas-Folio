import { documentKinds, draftTypes } from "../../core/document-kinds.mjs";

export function creationCommands({
  t,
  startDocument,
  importReferenceResumeDraft,
  createUntitledDocument,
  openNewTab,
  chooseAuthoringFiles,
}) {
  return [
    ...draftTypes
      .map((type) => [type, documentKinds[type]])
      .map(([type, { label, aliases }]) => ({
        id: "new-" + type,
        label: t(label),
        symbol: "plus",
        keywords: "new create ساخت جدید " + aliases,
        priority: 52,
        run: () => startDocument(type),
      })),
    {
      id: "import-resume",
      symbol: "file",
      label: t("resumeImportReference"),
      keywords: "import json resume cv وارد کردن رزومه",
      run: importReferenceResumeDraft,
    },
    {
      id: "new",
      symbol: "plus",
      label: t("commandNewDocument"),
      keywords: "new document markdown",
      shortcut: "Ctrl N",
      priority: 100,
      run: () => createUntitledDocument(),
    },
    {
      id: "new-tab",
      symbol: "home",
      label: t("newTab"),
      keywords: "new tab start recent documents",
      shortcut: "Ctrl T",
      priority: 97,
      run: () => openNewTab(),
    },
    {
      id: "open",
      symbol: "file",
      label: t("commandOpenDocument"),
      keywords: "open file markdown text note sheet resume json",
      shortcut: "Ctrl O",
      priority: 95,
      run: () => chooseAuthoringFiles(),
    },
  ];
}
