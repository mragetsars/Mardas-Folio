import { createJsonView } from "./json-view.mjs";
import { createResumeDocumentView } from "./resume-native-view.mjs";
import { createSheetView } from "./sheet-view.mjs";
import { documentCapabilities, documentKinds } from "./document-type.mjs";

/** Bind view instances to the matching panels without coupling the shell to their markup. */
export function createDocumentSurfaces({
  query,
  session,
  structuredOptions,
  importReferenceResumeDraft,
  askConfirmation,
  assets,
  sheetCellEditor,
  syncEditingTools,
  copyText,
}) {
  const { t } = structuredOptions;
  const $ = query;
  const jsonView = createJsonView($("#json-document"), structuredOptions);
  const resumeView = createResumeDocumentView($("#resume-document"), {
    ...structuredOptions,
    importReference: importReferenceResumeDraft,
    pickAsset: () => assets().importResume(),
    confirm: (title, message) =>
      askConfirmation({
        title,
        message,
        confirmLabel: title,
        danger: true,
      }),
    toolbar: $("#resume-tools"),
  });
  const sheetView = createSheetView($("#sheet-document"), {
    ...structuredOptions,
    confirm: (key) =>
      askConfirmation({
        title: t(key),
        message: t("sheetDeleteConfirm"),
        confirmLabel: t(key),
        danger: true,
      }),
    cellEditor: sheetCellEditor,
    onWriterChange: syncEditingTools,
    importImage: () => assets().importSheet(),
    copyText,
    toolbar: $("#sheet-tools"),
    status: $("#sheet-feedback"),
  });

  const views = { sheet: sheetView, resume: resumeView, json: jsonView };

  const entries = Object.values(documentKinds)
    .filter((kind) => kind.surface)
    .map(({ surface, tools }) => ({
      surface,
      view: views[surface],
      panel: query("#" + surface + "-document"),
      toolbar: tools ? query("#" + surface + "-tools") : null,
    }));
  return {
    render(model, mode, locale, active) {
      const target = mode === "write" && documentCapabilities(model)?.surface;
      const selected = entries.find((entry) => entry.surface === target);
      for (const entry of entries) {
        entry.panel.hidden = entry !== selected;
        if (entry.toolbar) entry.toolbar.hidden = entry !== selected;
      }
      session.mount(active ? (selected?.view ?? null) : null, model, locale);
      return Boolean(selected);
    },
    hasFields(model) {
      return Boolean(documentCapabilities(model)?.fields);
    },
    refreshAssets() {
      for (const { view } of entries) view.refreshAssets?.();
    },
    setTheme(theme) {
      for (const { view } of entries) view.setTheme?.(theme);
    },
    focus() {
      const entry = entries.find(({ view }) => view === session.current);
      if (!entry) return;
      const focus =
        entry.panel.querySelector("input,button,summary") || entry.toolbar?.querySelector("button");
      focus?.focus();
    },
  };
}
