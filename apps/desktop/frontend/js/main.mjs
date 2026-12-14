import { DEFAULT_WORKSPACE_LAYOUT as cleanLayout } from "./features/workspace/workspace-layout.mjs";
import { createJsonView } from "./features/documents/json-view.mjs";
import { createResumeDocumentView } from "./features/documents/resume-native-view.mjs";
import {
  importReferenceResume,
  ReferenceResumeError,
} from "./features/documents/resume-import.mjs";
import { createSheetView } from "./features/documents/sheet-view.mjs";
import { createShelf } from "./features/library/shelf.mjs";
import { describe, draftFor, resumeData } from "./features/library/catalog.mjs";
import { sheetData } from "./features/documents/sheet-source.mjs";
import { createDocumentPersistence } from "./features/documents/persistence.mjs";
import { createDocumentTabs } from "./features/documents/tabs.mjs";
import { createBookChapters } from "./features/books/chapters.mjs";
import { createBookOperations } from "./features/books/operations.mjs";
import { createBookCreation } from "./features/books/creation.mjs";
import { createExportController } from "./features/export/controller.mjs";
import { createPreviewSanitizer } from "./preview/sanitize.mjs";
import { prepareEditorDiagram } from "./features/workspace/editor-diagram.mjs";
import { createNotifications } from "./ui/notifications.mjs";
import { spriteIcon } from "./ui/icons.mjs";
import { createUpdater } from "./features/settings/updater.mjs";
import { createSettingsController } from "./features/settings/controller.mjs";
import { createCommandPalette } from "./ui/command-palette.mjs";
import { createWorkspacePanes } from "./features/workspace/panes.mjs";
import { createProjectWorkspace } from "./features/workspace/project.mjs";
import { displayFilePath } from "./core/path-display.mjs";
import { basename } from "./core/path-names.mjs";
import {
  defaultOutputPath,
  outputPicker,
  validateExportSelection,
} from "./features/export/export-request.mjs";
import { createTranslator, readLocalePreference, writeLocalePreference } from "./core/i18n.mjs";
import {
  onboardingIntentPresentation,
  onboardingPrimaryActionKey,
  normalizeOnboardingIntent,
} from "./core/onboarding.mjs";
import { PRESETS, presetById } from "./features/export/presets.mjs";
import { bindExportResizer } from "./features/export/resizer.mjs";
import { createExportOptionsPanel } from "./features/export/export-options-panel.mjs";
import { createDocumentDesign } from "./features/export/document-design.mjs";
import {
  addRecent,
  readRecents,
  removeRecent,
  writeRecents,
} from "./features/documents/recents.mjs";
import { invoke, listen } from "./adapters/tauri.mjs";
import {
  createDocument,
  documentDirty,
  findDocumentByPath,
  markDocumentSaved,
  pathKey,
  updateDocumentContent,
} from "./core/documents.mjs";
import {
  readRecoveries,
  recoveryForPath,
  removeRecovery,
  saveRecovery,
} from "./features/documents/recovery.mjs";
import { readSession, writeSession } from "./features/documents/session.mjs";
import {
  bodyStartOffset,
  extractCitationKeys,
  extractOutline,
  parseFrontMatter,
  textMetrics,
  upsertFrontMatter,
} from "./core/markdown-analysis.mjs";
import { prefixSelectedLines, replaceSelection, wrapSelection } from "./core/editor-commands.mjs";
import { createFindSession, replaceAllLiteral } from "./core/find-replace.mjs";
import {
  documentImageAlts,
  documentImageSources,
  localImageDestination,
} from "./core/document-assets.mjs";
import { createEditorAdapter } from "./features/documents/editor-adapter.mjs";
import { mountDocumentContent } from "./preview/document-content.mjs";
import { safeOnlineImageURL } from "./preview/online-images.mjs";
import { interpolatePosition } from "./core/content-position.mjs";
import {
  captureDocumentContext,
  captureProjectContext,
  documentContextCurrent,
  projectContextCurrent,
} from "./core/request-context.mjs";
import { createSaveCoordinator } from "./core/save-coordinator.mjs";
import { createOutlineNavigator } from "./ui/outline-navigator.mjs";
import { createDocumentMetrics, structuredText } from "./core/document-metrics.mjs";
import { authoringShortcutKey } from "./core/keyboard-shortcuts.mjs";
import { positionHeaderPopup } from "./features/workspace/header-popup.mjs";
import { createConfirmationQueue } from "./core/confirmation-queue.mjs";
import { createSingleFlight } from "./core/single-flight.mjs";
import { diagnosticLines, inlineDiagnosticsForDocument } from "./core/diagnostics.mjs";
import {
  DEFAULT_PREFERENCES,
  DOCUMENT_ZOOM_MIN,
  DOCUMENT_ZOOM_MAX,
  applyPreferences,
  editorModeForView,
  nextDocumentZoom,
  previewVisibleForView,
  readPreferences,
  writePreferences,
} from "./features/settings/preferences.mjs";
import { templateContent, templateList } from "./core/templates.mjs";
import { readWorkspaceLayout } from "./features/workspace/workspace-layout.mjs";
import { createNewTabPage } from "./features/workspace/new-tab.mjs";
import { documentNavigationEntries } from "./core/document-navigation.mjs";
import { createNavigationPicker } from "./ui/navigation-picker.mjs";
import { fitToolbarGroups } from "./core/toolbar-overflow.mjs";
import { createModalManager, focusableElements } from "./ui/modal-manager.mjs";
import { createPageDeck } from "./preview/page-deck.mjs";
import { HTML_VIEWPORTS, createPublicationView } from "./preview/publication-view.mjs";
import { typesetPreviewMath } from "./preview/math.mjs";
import { bibliographyIndex, openProject, readProjectFile } from "./adapters/project-api.mjs";
import {
  resetProjectSession,
  applyProjectSession,
  attachProjectMembership,
} from "./core/project-lifecycle.mjs";
import {
  importDocumentAsset,
  listDocumentAssets,
  previewDocumentPage,
  previewPdf,
  previewPdfPage,
  previewPublication,
  previewDocumentText,
  measureSheet,
  continueSheetCell,
  readDocument,
  readTextDocument,
  resolveMarkdownLink,
  saveDocument,
  validateDocumentText,
} from "./adapters/authoring-api.mjs";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = {
  locale: readLocalePreference(undefined, "en"),
  presetId: "automatic",
  sourcePath: "",
  // The workspace document the Studio last took as its source, so that Publishing can follow
  // a newly selected document without replacing a file chosen in the Studio itself.
  publishedDocumentId: null,
  studioDraftId: null,
  outputPath: "",
  outputFormat: "pdf",
  activeRequestId: null,
  cancelledExportRequestId: null,
  outputResult: null,
  bookOutputPath: null,
  recents: readRecents(),
  documents: [],
  activeDocumentId: null,
  // The document a new tab was opened from: closing the new tab returns to it.
  newTabReturnId: null,
  tabOrder: [],
  documentActivationSequence: 0,
  previewTimer: null,
  recoveryTimers: new Map(),
  previewSequence: 0,
  validationSequence: 0,
  assetSequence: 0,
  pendingRecovery: null,
  recoveryQueue: [],
  activeSidebar: "frontmatter",
  project: null,
  projectGeneration: 0,
  projectRequestSequence: 0,
  projectFileRequests: new Map(),
  documentOpenRequests: new Map(),
  projectSearchSequence: 0,
  activeProjectSearchRequestId: null,
  bibliographySequence: 0,
  bibliographyEntries: [],
  projectDiagnostics: [],
  activeBookRequestId: null,
  activeBookCompletion: null,
  bookCancellationHandoff: null,
  bookRequestSequence: 0,
  chapterModalMode: null,
  chapterModalPath: null,
  previewSyncing: false,
  preferences: readPreferences(),
  workspaceLayout: readWorkspaceLayout(),
  compactDrawer: null,
  onboardingStep: 0,
  onboardingIntent: null,
  engineMethods: null,
  updateStatus: null,
  updateCheck: null,
  updateInstalling: false,
  updatePreparing: false,
  updateDownloaded: 0,
  updateTotal: 0,
};
let editorAdapter = null;
let outlineNavigator = null;
let outlineLocale = null;
const documentMetrics = createDocumentMetrics();
let modalManager = null;
let navigationPicker = null;
const documentImageScopes = new WeakMap();
const onlineImageOrigins = new WeakMap();
let imageScopeTimer = null;
let resumeImportPending = false;
const saveCoordinator = createSaveCoordinator({ isDirty: documentDirty });
const findSession = createFindSession();
const askConfirmation = createConfirmationQueue(presentConfirmation);
const translator = createTranslator(state.locale);
const t = (key) => translator.t(key);

const jsonView = createJsonView($("#json-document"), {
  t,
  current: activeDocument,
  editable: documentEditable,
  apply: applyEditorContent,
  sourceMode: () => setViewMode("source"),
});
const resumeView = createResumeDocumentView($("#resume-document"), {
  t,
  current: activeDocument,
  editable: documentEditable,
  apply: applyStructuredContent,
  undo: (command) => currentEditor().runCommand?.(command),
  sourceMode: () => setViewMode("source"),
  importReference: importReferenceResumeDraft,
  pickAsset: importResumeAsset,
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
  t,
  current: activeDocument,
  editable: documentEditable,
  apply: applyStructuredContent,
  undo: (command) => currentEditor().runCommand?.(command),
  sourceMode: () => setViewMode("source"),
  confirm: (key) =>
    askConfirmation({
      title: t(key),
      message: t("sheetDeleteConfirm"),
      confirmLabel: t(key),
      danger: true,
    }),
  renderContext: () => JSON.stringify(previewOptions()),
  // Tiles show the engine's HTML for the visible cells, in the application's own type.
  renderSheet: async (content) => {
    const result = await previewDocumentText({
      path: activeDocument()?.path,
      untitled: "untitled.sheet.json",
      content,
      options: previewOptions(),
    });
    return safePreviewHtml(result?.body_html || "", "sheet-canvas-");
  },
  typeset: (container, isCurrent) =>
    typesetPreviewMath(container, { isCurrent, errorLabel: t("previewMathFailed") }),
  cellEditor: sheetCellEditor,
  importImage: importSheetImage,
  copyText: (text) => copyToClipboard(text),
  toolbar: $("#sheet-tools"),
});
// Set once the editor bundle has loaded: the factory and the options every editor shares.
let markdownEditorFactory = null;
let sharedEditorOptions = null;
let visibleStructuredView = null;
let visibleStructuredModel = null;

/** Mount the same Markdown tools in the one active Sheet cell. */
function sheetCellEditor(textarea, { onChange, label, placeholder }) {
  if (!markdownEditorFactory || !sharedEditorOptions) return null;
  const adapter = markdownEditorFactory(textarea, {
    ...sharedEditorOptions,
    locale: state.locale,
    strings: editorStrings(),
    theme: document.documentElement.dataset.theme,
    mode: "live",
    typewriter: false,
    // Escape, then Tab, leaves the cell editor in the Sheet's own focus order.
    onLeaveEditor: (backwards) => moveFocusOutOfEditor(backwards, textarea.parentElement),
    onChange,
  });
  adapter.setAriaLabel?.(label);
  adapter.setTextPresentation?.({ wrap: true, prompt: placeholder });
  return adapter;
}
const { toast } = createNotifications({ query: $, t });
const { updateUi, initializeUpdater, checkUpdates, installAvailableUpdate } = createUpdater({
  state,
  query: $,
  t,
  toast,
  errorText,
  isDirty: documentDirty,
  confirm: askConfirmation,
  save: (model) => saveCoordinator.save(model, () => persistDocumentModel(model)),
  refreshAuthoring: () => updateAuthoringMode(activeDocument()),
});
const { openSettings, closeSettings, submitSettings, resetSettings } = createSettingsController({
  state,
  query: $,
  getModalManager: () => modalManager,
  applyInterfacePreferences,
  setLocale,
  t,
  toast,
});
const {
  renderCommandPalette,
  openCommandPalette,
  closeCommandPalette,
  commandKeydown,
  resetCommandSelection,
} = createCommandPalette({
  query: $,
  queryAll: $$,
  getModalManager: () => modalManager,
  commandDefinitions,
  t,
  toast,
  errorText,
});
const {
  applyWorkspaceLayout,
  applyNavigatorContext,
  activateNavigator,
  isCompactDrawer,
  workspacePaneOpen,
  setWorkspacePaneOpen,
  toggleWorkspacePane,
  resetWorkspacePaneSizes,
  closeCompactDrawer,
  beginPaneResize,
  resizePaneWithKeyboard,
} = createWorkspacePanes({
  state,
  query: $,
  queryAll: $$,
  activeDocument,
  isMarkdownModel,
  focusDocument,
});

const {
  chooseProjectDirectory,
  loadProject,
  refreshActiveProject,
  renderProjectWorkspace,
  cancelActiveProjectSearch,
  runProjectSearch,
} = createProjectWorkspace({
  state,
  query: $,
  activeDocument,
  openProjectRelativeFile,
  invalidateBookTaskForProjectChange: () => invalidateBookTaskForProjectChange(),
  applyProjectPayload,
  onBookOpened: (payload) => library.rememberBook(payload.project || payload),
  renderFileNavigator: () => renderFileNavigator(),
  showView,
  activateSidebar,
  closeCompactDrawer,
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
});

const {
  saveActiveDocument,
  persistDocumentModel,
  requestCloseDocument,
  requestCloseDocuments,
  scheduleRecovery,
} = createDocumentPersistence({
  state,
  query: $,
  commitDrafts: (model = activeDocument()) =>
    (model !== activeDocument() || commitAuthoringDrafts()) && commitMetadataDraft(model),
  activeDocument,
  isMarkdownModel,
  saveCoordinator,
  activateDocument,
  focusDocument,
  saveRecent,
  onSaved: (model) => library.remember({ ...model, content: model.savedContent }),
  persistSession,
  renderWorkspace,
  renderDocumentTabs: () => renderDocumentTabs(),
  refreshActiveProject,
  setSaveState,
  askConfirmation,
  t,
  toast,
  errorText,
  errorPayload,
});
const {
  orderedTabs,
  renderDocumentTabs,
  revealActiveTab,
  renderFileNavigator,
  bind: bindDocumentTabs,
  cycle: cycleDocuments,
  closePopup: closeTabPopup,
} = createDocumentTabs({
  state,
  query: $,
  activeDocument,
  activateDocument,
  requestCloseDocuments,
  closeCompactDrawer,
  closeNewTab: () => void closeNewTab(),
  persistSession,
  t,
});
const { openChapterModal, closeChapterModal, bookProject, submitChapterModal, bookChapterRow } =
  createBookChapters({
    state,
    query: $,
    getModalManager: () => modalManager,
    activeDocument,
    currentProjectContext,
    projectContextIsCurrent,
    applyProjectPayload,
    openProjectRelativeFile,
    askConfirmation,
    setTruncatableText,
    t,
    toast,
    errorText,
  });
const {
  setBookOperationStatus,
  syncBookOperationControls,
  cancelActiveBookOperation,
  invalidateBookTaskForProjectChange,
  renderBookOutputResult,
  openBookOutput,
  validateActiveBook,
  previewActiveBook,
  exportActiveBook,
} = createBookOperations({
  state,
  query: $,
  queryAll: $$,
  getModalManager: () => modalManager,
  bookProject,
  currentProjectContext,
  projectContextIsCurrent,
  applyProjectPayload,
  askConfirmation,
  saveDocument: (model) =>
    saveCoordinator.save(model, () => persistDocumentModel(model, { refreshProjectOnSave: false })),
  refreshAuthoring: () => updateAuthoringMode(activeDocument()),
  renderProblems: () => renderProblems(activeDocument()),
  activateSidebar,
  safePreviewHtml: (...args) => safePreviewHtml(...args),
  requestId,
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
});
const {
  folderNameFromTitle,
  openNewBookModal,
  closeNewBookModal,
  chooseBookParent,
  submitNewBookProject,
} = createBookCreation({
  state,
  query: $,
  getModalManager: () => modalManager,
  invalidateBookTaskForProjectChange,
  applyProjectPayload,
  onBookOpened: (payload) => library.rememberBook(payload.project || payload),
  showView,
  activateSidebar,
  openProjectRelativeFile,
  t,
  toast,
  errorText,
});
const {
  setExportStatus,
  renderExportStatus,
  invalidateExportStatus,
  setExportProgress,
  syncExportControls,
  validateExportDocument,
  exportDocument,
  cancelExport,
  openResult,
  updateExportMessage,
} = createExportController({
  state,
  query: $,
  t,
  toast,
  errorText,
  errorPayload,
  requestId,
  askConfirmation,
  exportSelectionValid,
  hasInvalidOptions: () => exportOptions.hasInvalidOptions(),
  exportOverrides,
  hideExportResult,
  showExportResult,
  saveRecent,
  releaseEngineForJob,
  refreshPreviewIfDirty: () => {
    if (exportPreviewDirty) schedulePdfPreview(0);
  },
});
const { safePreviewHtml } = createPreviewSanitizer({ t });

function currentEditor() {
  return editorAdapter || $("#markdown-editor");
}

function commitAuthoringDrafts() {
  return (
    visibleStructuredView?.commitPendingDrafts?.() !== false &&
    editorAdapter?.commitPendingDrafts?.() !== false
  );
}

function releaseStructuredView() {
  visibleStructuredView?.deactivate?.();
  visibleStructuredView = null;
  visibleStructuredModel = null;
}

function requestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function activeDocument() {
  return state.documents.find((document) => document.id === state.activeDocumentId) ?? null;
}

function documentEditable() {
  const model = activeDocument();
  return Boolean(
    model &&
    !model.readOnly &&
    !state.updateInstalling &&
    !state.bookPreparing &&
    effectiveViewMode() !== "read",
  );
}

function supportsDocumentView(model) {
  return Boolean(model && (isMarkdownModel(model) || ["text", "txt", "json"].includes(model.kind)));
}
function effectiveViewMode() {
  const model = activeDocument();
  if (isNoteModel(model)) return "write";
  if (!supportsDocumentView(model)) return "source";
  return (
    model.viewMode ||
    (["sheet", "resume"].includes(model.libraryType) ? "write" : state.preferences.viewMode)
  );
}
function contentViewVisible() {
  return Boolean(
    activeDocument() && isMarkdownModel(activeDocument()) && state.preferences.sidePreview,
  );
}

function focusDocument() {
  if (document.body.dataset.view === "library") library.focusNew();
  else if (!activeDocument()) newTabPage.focus();
  else if (visibleStructuredView?.focus) visibleStructuredView.focus();
  else if (!$("#sheet-document").hidden) $("#sheet-tools").querySelector("select,button")?.focus();
  else if (!$("#resume-document").hidden)
    (
      $("#resume-document").querySelector("[data-resume-focus=name]") ||
      $("#resume-document").querySelector("[aria-current=true],button") ||
      $("#resume-tools").querySelector("button")
    )?.focus();
  else if (!$("#json-document").hidden)
    $("#json-document").querySelector("input,button,summary")?.focus();
  else currentEditor().focus();
}

function activeProjectPath() {
  return state.project?.path ?? null;
}

function requestContext(model = activeDocument()) {
  return captureDocumentContext(model, activeProjectPath());
}

function contextIsCurrent(context, options = {}) {
  return documentContextCurrent(
    context,
    {
      documents: state.documents,
      activeDocumentId: state.activeDocumentId,
      projectPath: activeProjectPath(),
    },
    options,
  );
}

function currentProjectContext() {
  return captureProjectContext(activeProjectPath(), state.projectGeneration);
}

function projectContextIsCurrent(context) {
  return projectContextCurrent(context, {
    projectPath: activeProjectPath(),
    projectGeneration: state.projectGeneration,
  });
}

function isMarkdownModel(model) {
  return !model || ["markdown", "md"].includes(String(model.kind || "markdown").toLowerCase());
}

function isNoteModel(model) {
  return Boolean(
    model &&
    ["text", "txt"].includes(model.kind) &&
    (model.libraryType === "note" || /\.txt$/i.test(model.path || "")),
  );
}

function isMarkdownPath(path) {
  return /\.(?:md|markdown)$/i.test(String(path || ""));
}

function setLocale(value) {
  state.locale = writeLocalePreference(value);
  translator.locale = state.locale;
  document.documentElement.lang = state.locale;
  document.documentElement.dir = state.locale === "fa" ? "rtl" : "ltr";
  $$("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  $$("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = t(element.dataset.i18nPlaceholder);
  });
  $$("[data-i18n-title]").forEach((element) => {
    const label = t(element.dataset.i18nTitle);
    element.title = label;
    if (element.matches("button")) element.setAttribute("aria-label", label);
  });
  $$("[data-i18n-aria-label]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
  });
  editorAdapter?.setAriaLabel?.(t("markdownEditor"));
  editorAdapter?.setLocale?.(state.locale, editorStrings());
  renderDocumentViewControls();
  const localeSetting = $("#setting-locale");
  if (localeSetting) localeSetting.value = state.locale;
  renderPresets();
  renderExportFiles();
  renderExportStatus();
  library.translate();
  renderWorkspace();
  // The settings browser is built from translated strings, so it is rebuilt
  // rather than patched when the interface language changes.
  renderAdvancedOptions();
  renderSummary();
  retranslateExportPreview();
  if (modalManager?.isOpen($("#command-modal"))) renderCommandPalette();
}

let exportReturnArea = "library";
function showView(name) {
  closeTabPopup();
  toggleWorkspaceLayoutMenu(false);
  toggleWorkspaceExportMenu(false);
  if (name !== "export" && document.body.dataset.view === "export") {
    // The engine keeps its one printed preview for a while after the Studio closes: it
    // reuses it when the same source and settings come back, and replaces it otherwise.
    // An idle timer returns the memory and temporary file if neither happens.
    previewExit = Promise.all([previewExit, releaseEngineForJob()]);
    clearTimeout(previewIdleTimer);
    previewIdleTimer = setTimeout(() => void releasePreviewCache(), PREVIEW_IDLE_RELEASE_MS);
  }
  // Leaving the workspace is a newer intent than any pending file activation.
  if (name !== "workspace") state.documentActivationSequence += 1;
  const previous = document.body.dataset.view;
  if (previous === "workspace" && name !== "workspace") releaseStructuredView();
  if (name === "export" && previous !== "export") exportReturnArea = previous || "library";
  for (const button of $$(".area-nav [data-area]")) {
    if (button.dataset.area === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  $("#document-actions-menu").open = false;
  $$(".view").forEach((element) => element.classList.remove("active"));
  $(`#${name}-view`)?.classList.add("active");
  document.body.dataset.view = name;
  if (name !== "workspace" && state.preferences.focusMode) updatePreference({ focusMode: false });
  if (name === "workspace") applyWorkspaceLayout();
  if (name === "library") library.render();
  $("#app-main")?.focus({ preventScroll: true });
  syncExportToastPlacement();
}

/** Keep notifications in the setup column above the export controls. */
function syncExportToastPlacement() {
  if (document.body.dataset.view !== "export") return;
  const region = $("#toast-region");
  const dock = $("#export-view .export-dock");
  if (!region || !dock) return;
  const { left, right, top, width } = dock.getBoundingClientRect();
  const inlineStart = document.documentElement.dir === "rtl" ? window.innerWidth - right : left;
  region.style.setProperty("--export-toast-start", `${inlineStart}px`);
  region.style.setProperty("--export-toast-width", `${width}px`);
  if (getComputedStyle(dock).visibility === "hidden") {
    region.style.removeProperty("--export-toast-bottom");
    return;
  }
  region.style.setProperty(
    "--export-toast-bottom",
    `${Math.ceil(Math.max(12, window.innerHeight - top + 12))}px`,
  );
}

/**
 * Map a Markdown image path to a URL the webview may load.
 *
 * Only paths that resolve inside the open document's own directory are turned
 * into asset URLs; the native side grants a bounded inventory of image files.
 * HTTPS sources require an explicit host grant for this document session;
 * other remote and absolute sources remain outside the local asset scope.
 */
function resolveEditorAsset(source) {
  const online = safeOnlineImageURL(source);
  if (online)
    return onlineImageOrigins.get(activeDocument())?.has(new URL(online).origin) ? online : null;
  const raw = localImageDestination(source);
  if (!raw) return null;
  const model = activeDocument();
  if (!model?.path) return null;
  const granted = documentImageScopes.get(model);
  if (granted?.path !== model.path || !granted.sources.has(raw)) return null;
  const separator = model.path.includes("\\") ? "\\" : "/";
  const directory = model.path.slice(0, model.path.lastIndexOf(separator));
  if (!directory) return null;

  const normalized = raw;
  // A path that climbs out of the document directory is outside the scope the
  // native side allowed, so it would fail to load anyway.
  if (normalized.startsWith("/") || normalized.split("/").includes("..")) return null;
  const absolute = `${directory}${separator}${normalized}`;
  try {
    return globalThis.__TAURI__?.core?.convertFileSrc?.(absolute) || null;
  } catch {
    return null;
  }
}

function onlineImageOptions(model = activeDocument()) {
  const alts = documentImageAlts(model?.content);
  return {
    altFor: (source) => alts.get(source) || "",
    isAllowed(source) {
      const url = safeOnlineImageURL(source);
      return Boolean(url && onlineImageOrigins.get(model)?.has(new URL(url).origin));
    },
    onRequest(_origin, source) {
      const url = safeOnlineImageURL(source);
      if (!model || !state.documents.includes(model) || !url) return false;
      const origins = onlineImageOrigins.get(model) || new Set();
      origins.add(new URL(url).origin);
      onlineImageOrigins.set(model, origins);
      // Update sibling images from this host in every view of this document.
      // The grant lives only in this document's in-memory session.
      requestAnimationFrame(() => {
        if (activeDocument() !== model) return;
        editorAdapter?.refreshAssets?.();
        sheetView.refreshAssets?.();
        renderPreview(model);
      });
      return true;
    },
    strings: editorStrings(),
  };
}

/**
 * Apply the current view mode.
 *
 * Activity and layout are independent: Write/Source choose editing, Read
 * reviews the same content. Side preview compares either editing view with it.
 */
function applyViewMode() {
  toggleHeadingMenu(false);
  toggleInsertMenu(false);
  toggleFormatOverflowMenu(false);
  toggleWritingAppearance(false);
  const mode = effectiveViewMode();
  const model = activeDocument();
  const markdown = Boolean(model && isMarkdownModel(model));
  editorAdapter?.setMode?.(markdown ? editorModeForView(mode) : "source");
  editorAdapter?.setReadOnly?.(
    !model ||
      model.readOnly ||
      mode === "read" ||
      state.updateInstalling ||
      Boolean(state.bookPreparing),
  );

  const showPreview = markdown && previewVisibleForView(mode, state.preferences.sidePreview);
  if (state.workspaceLayout.previewOpen !== showPreview) {
    state.workspaceLayout = { ...state.workspaceLayout, previewOpen: showPreview };
    applyWorkspaceLayout({ persist: true });
  }

  for (const button of $$("button[data-view-mode]")) {
    const selected = button.dataset.viewMode === mode;
    button.setAttribute("aria-checked", String(selected));
    button.tabIndex = selected ? 0 : -1;
    button.classList.toggle("selected", selected);
    button.disabled =
      !model || (!supportsDocumentView(model) && button.dataset.viewMode !== "source");
  }
  const sidePreview = $("#workspace-toggle-preview");
  if (sidePreview) {
    sidePreview.disabled = mode === "read" || !markdown;
    sidePreview.setAttribute("aria-pressed", String(showPreview));
  }
  $("#workspace-focus").disabled = !model;
  const surface = $(".editor-pane");
  if (surface) surface.dataset.viewMode = mode;
  if ($("#reading-surface")) $("#reading-surface").hidden = mode !== "read";
  const structured = mode === "write" && model?.kind === "json";
  const sheet = structured && model.libraryType === "sheet";
  const resume =
    structured && !sheet && (model.libraryType === "resume" || Boolean(resumeData(model.content)));
  $("#sheet-document").hidden = !sheet;
  $("#resume-document").hidden = !resume;
  // Their tools take the place of Markdown formatting in the shared toolbar row.
  $("#sheet-tools").hidden = !sheet;
  $("#resume-tools").hidden = !resume;
  $("#json-document").hidden = !structured || sheet || resume;
  let documentView = null;
  if (document.body.dataset.view === "workspace") {
    if (sheet) documentView = sheetView;
    else if (resume) documentView = resumeView;
  }
  if (visibleStructuredView !== documentView || visibleStructuredModel !== model) {
    releaseStructuredView();
    if (documentView) {
      visibleStructuredView = documentView;
      visibleStructuredModel = model;
    }
  }
  if (documentView) documentView.render(model, state.locale);
  else if (structured && !sheet && !resume) jsonView.render(model, state.locale);
  $(".editor-surface").inert = !model;
  $(".editor-surface").classList.toggle("structured-buffer", structured);
  $(".editor-surface").classList.toggle(
    "text-document",
    mode === "write" && Boolean(model) && !markdown && !structured,
  );
  $("#workspace-view")?.setAttribute("data-view-mode", mode);
  updateAuthoringMode(model);
  if (markdown) loadFrontMatterForm(model);
  updateEditorMetrics();
  if (!$("#find-bar").classList.contains("hidden")) updateFindMatches();
  renderContentStatus();
}

function setViewMode(mode) {
  const model = activeDocument();
  if (!model || isNoteModel(model) || !["write", "source"].includes(mode)) return;
  if (mode === "write" && !supportsDocumentView(model)) return;
  if (mode === effectiveViewMode() || !commitAuthoringDrafts()) return;
  model.viewMode = mode;
  applyViewMode();
  renderDocumentViewControls();
  if (contentViewVisible()) schedulePreview(120, { entering: true });
  focusDocument();
}

function toggleSidePreview({ keepFocus = false } = {}) {
  updatePreference({ sidePreview: !state.preferences.sidePreview });
  if (contentViewVisible()) schedulePreview(120, { entering: true });
  if (!keepFocus) focusDocument();
}

function applyInterfacePreferences({ persist = false } = {}) {
  if (persist) state.preferences = writePreferences(state.preferences);
  state.preferences = applyPreferences(document.documentElement, state.preferences);
  renderDocumentViewControls();
  // The editor keeps its own light/dark state so CodeMirror's floating panels
  // match the workspace.
  editorAdapter?.setTheme?.(document.documentElement.dataset.theme);
  sheetView.setTheme(document.documentElement.dataset.theme);
  editorAdapter?.setTypewriter?.(state.preferences.typewriter);
  $("#workspace-focus")?.setAttribute("aria-pressed", String(state.preferences.focusMode));
  applyViewMode();
  for (const autoPreview of $$("[data-content-auto]"))
    autoPreview.checked = Boolean(state.preferences.autoPreview);
}

function updatePreference(next, { persist = true } = {}) {
  state.preferences = { ...state.preferences, ...next };
  if (persist) state.preferences = writePreferences(state.preferences);
  applyInterfacePreferences();
}

function renderDocumentViewControls() {
  if ($("#writing-font")) $("#writing-font").value = state.preferences.writingFont;
  if ($("#writing-density")) $("#writing-density").value = state.preferences.writingDensity;
  for (const selector of ["#writing-font", "#writing-density"])
    if ($(selector)) $(selector).disabled = effectiveViewMode() === "source";
  if ($("#writing-zoom")) $("#writing-zoom").value = String(state.preferences.documentZoom);
  if ($("#writing-zoom-label"))
    $("#writing-zoom-label").textContent = `${state.preferences.documentZoom}%`;
  const zoom = state.preferences.documentZoom;
  const reset = $("#document-zoom-reset");
  if (reset) {
    reset.textContent = `${zoom}%`;
    reset.setAttribute(
      "aria-label",
      `${t("documentTextSize")}: ${zoom}%. ${t("resetDocumentZoom")}`,
    );
    reset.title = `${t("resetDocumentZoom")} (Ctrl+0)`;
  }
  const smaller = $("#document-zoom-out");
  const larger = $("#document-zoom-in");
  if (smaller) smaller.disabled = zoom <= DOCUMENT_ZOOM_MIN;
  if (larger) larger.disabled = zoom >= DOCUMENT_ZOOM_MAX;
  const width = $("#writing-width");
  if (width) {
    width.value = String(state.preferences.writingWidth);
    $("#document-width-label").textContent = state.preferences.writingWidth + "%";
  }
}

function updateDocumentView(next) {
  // A display adjustment does not reload the article, rerun the engine, or
  // touch Markdown. In particular a reader can resize text while scanning a
  // long document without losing the loaded result.
  state.preferences = writePreferences({ ...state.preferences, ...next });
  applyPreferences(document.documentElement, state.preferences);
  renderDocumentViewControls();
  editorAdapter?.refreshLayout?.();
}

function changeDocumentZoom(direction) {
  updateDocumentView({
    documentZoom:
      direction === 0 ? 100 : nextDocumentZoom(state.preferences.documentZoom, direction),
  });
}

function createDocumentFromTemplate(templateId = "blank") {
  const metadata = templateList().find((item) => item.id === templateId) || templateList()[0];
  const model = createDocument({ content: templateContent(templateId, state.locale) });
  model.title = t(metadata.titleKey);
  model.libraryType = "article";
  activateNewDraft(model);
  toast(t("templateCreated"), "success");
  return model;
}

function openHelp() {
  // The first control is the close button in the heading, which is where a
  // dialog should open. Naming the one at the far end scrolled past the title.
  modalManager.open($("#help-modal"));
}

function closeHelp() {
  modalManager.close($("#help-modal"));
}

async function saveSupportBundle() {
  try {
    const path = await invoke("pick_support_bundle_output");
    if (!path) {
      toast(t("supportBundleCancelled"));
      return;
    }
    const id = requestId("support");
    const result = await invoke("sidecar_request", {
      request_id: id,
      method: "system.support_bundle",
      params: { output_path: path },
    });
    toast(`${t("supportBundleSaved")} ${result?.output_path || path}`, "success");
  } catch (error) {
    toast(errorText(error), "error");
  }
}

function renderOnboardingIntent() {
  const presentation = onboardingIntentPresentation(state.onboardingIntent);
  const container = $("#onboarding-intent-summary");
  if (!container) return;
  container.classList.toggle("hidden", !presentation);
  if (!presentation) return;
  $("#onboarding-intent-icon").textContent = presentation.icon;
  $("#onboarding-intent-title").textContent = t(presentation.titleKey);
  $("#onboarding-intent-detail").textContent = t(presentation.detailKey);
}

function setOnboardingStep(step) {
  state.onboardingStep = Math.max(0, Math.min(2, Number(step) || 0));
  $$("[data-onboarding-step]").forEach((section) => {
    section.classList.toggle(
      "hidden",
      Number(section.dataset.onboardingStep) !== state.onboardingStep,
    );
  });
  $$("[data-onboarding-dot]").forEach((dot) => {
    dot.classList.toggle("active", Number(dot.dataset.onboardingDot) <= state.onboardingStep);
  });
  $("#onboarding-back").classList.toggle("hidden", state.onboardingStep === 0);
  $("#onboarding-next").textContent = t(
    onboardingPrimaryActionKey(state.onboardingStep, state.onboardingIntent),
  );
  renderOnboardingIntent();
}

function openOnboarding({ force = false } = {}) {
  if (!force && state.preferences.onboardingComplete) return false;
  state.onboardingIntent = null;
  setOnboardingStep(0);
  modalManager.open($("#onboarding-modal"), {
    initialFocus: "[data-onboarding-action='document']",
  });
  return true;
}

function completeOnboarding({ runIntent = false } = {}) {
  const intent = state.onboardingIntent;
  state.preferences = writePreferences({ ...state.preferences, onboardingComplete: true });
  applyInterfacePreferences();
  modalManager.close($("#onboarding-modal"));
  toast(t("tourCompleted"), "success");
  if (runIntent && intent === "document") createDocumentFromTemplate("blank");
  if (runIntent && intent === "book") openNewBookModal();
}

function onboardingNext() {
  if (state.onboardingStep < 2) {
    setOnboardingStep(state.onboardingStep + 1);
    return;
  }
  completeOnboarding({ runIntent: Boolean(state.onboardingIntent) });
}

function onboardingBack() {
  if (state.onboardingStep > 0) setOnboardingStep(state.onboardingStep - 1);
}

function commandDefinitions() {
  const hasDocument = document.body.dataset.view === "workspace" && Boolean(activeDocument());
  const canRender = hasDocument && isMarkdownModel(activeDocument());
  const canEdit = hasDocument && documentEditable() && isMarkdownModel(activeDocument());
  const history = editorAdapter?.getHistoryAvailability?.();
  return [
    ...[
      ["bold", "bold", "format-bold"],
      ["italic", "italic", "format-italic"],
      ["strike", "strikethrough", "format-strike"],
      ["link", "insertLinkAction", "link"],
      ["code", "code", "format-code"],
      ["highlight", "insertHighlight", "highlight"],
      ["bullet-list", "bulletList", "contents"],
      ["ordered-list", "orderedList", "list-ordered"],
      ["task-list", "taskList", "list-task"],
      ["quote", "blockQuote", "quote"],
      ["table", "insertTable", "table"],
      ["citation", "insertCitation", "quote"],
      ["code-block", "codeBlock", "source"],
      ["callout", "insertCallout", "callout"],
      ["rule", "horizontalRule", "rule"],
    ].map(([command, label, symbol]) => ({
      id: `format-${command}`,
      symbol,
      label: t(label),
      keywords: `${command} markdown insert درج قالب بندی ${
        {
          link: "لینک پیوند",
          table: "جدول insert table درج جدول",
          citation: "ارجاع استناد منبع citation reference",
          highlight: "برجسته مشخص کردن رنگی",
        }[command] || ""
      }`,
      priority: 45,
      enabled: canEdit,
      run: () => editorCommand(command),
    })),
    ...[1, 2, 3, 4, 5, 6].map((level) => ({
      id: `format-heading-${level}`,
      symbol: "format-heading",
      label: `${t("heading")} ${level}`,
      keywords: `heading h${level} عنوان`,
      priority: 43,
      enabled: canEdit,
      run: () => editorCommand(`heading-${level}`),
    })),
    {
      id: "insert-image",
      symbol: "image",
      label: t("insertImage"),
      keywords: "image photo تصویر عکس",
      priority: 45,
      enabled: canEdit,
      run: () => importAsset(),
    },
    {
      id: "quick-open",
      symbol: "folder",
      label: t("quickOpen"),
      keywords: "switch file document فایل سند",
      shortcut: "Ctrl P",
      priority: 94,
      run: () => navigationPicker.open("files"),
    },
    {
      id: "go-heading",
      symbol: "outline",
      label: t("goToHeading"),
      keywords: "heading outline section عنوان بخش",
      shortcut: "Ctrl Shift O",
      priority: 59,
      enabled: canRender,
      run: () => navigationPicker.open("headings"),
    },
    {
      id: "show-outline",
      symbol: "outline",
      label: t("showDocumentOutline"),
      keywords: "document outline contents ساختار سند فهرست عناوین",
      priority: 68,
      enabled: canRender,
      run: () => {
        activateNavigator("outline");
        $("#navigator-tab-outline").focus({ preventScroll: true });
      },
    },
    {
      id: "show-metadata",
      symbol: "file",
      label: t("showDocumentMetadata"),
      keywords: "metadata properties مشخصات فراداده عنوان نویسنده",
      priority: 60,
      enabled: canRender,
      run: () => {
        activateSidebar("frontmatter");
        $("#frontmatter-form input[name=title]").focus();
      },
    },
    {
      id: "replace",
      symbol: "search",
      label: t("replaceInDocument"),
      keywords: "find replace search substitution جایگزینی جایگزین جستجو",
      shortcut: "Ctrl H",
      priority: 62,
      enabled: hasDocument,
      run: () => openFind({ replace: true }),
    },
    ...["undo", "redo"].map((command) => ({
      id: command,
      symbol: command,
      label: t(command),
      keywords: command === "undo" ? "undo واگرد بازگشت" : "redo ازنو انجام دوباره",
      shortcut: command === "undo" ? "Ctrl Z" : "Ctrl Shift Z",
      priority: 62,
      enabled: hasDocument && documentEditable() && Boolean(history?.[command]),
      run: () => editorCommand(command),
    })),
    {
      id: "files-pane",
      symbol: "panel-left",
      label: t("toggleFiles"),
      keywords: "files explorer navigator فایل",
      priority: 38,
      run: () => toggleWorkspacePane("files"),
    },
    {
      id: "inspector-pane",
      symbol: "outline",
      label: t("toggleSidebar"),
      keywords: "inspector properties tools ابزارها",
      priority: 38,
      run: () => toggleWorkspacePane("sidebar"),
    },
    {
      id: "formatting-pane",
      symbol: "pencil",
      label: t("toggleFormatting"),
      keywords: "format toolbar tools قالب بندی",
      priority: 38,
      enabled: canEdit,
      run: () => toggleWorkspacePane("formatting"),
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
      keywords: "open file markdown",
      shortcut: "Ctrl O",
      priority: 95,
      run: () => chooseAuthoringFiles(),
    },
    {
      id: "project",
      symbol: "folder",
      label: t("commandOpenProject"),
      keywords: "open folder workspace project",
      priority: 80,
      run: () => chooseProjectDirectory(),
    },
    {
      id: "close-project",
      symbol: "close",
      label: t("closeProject"),
      keywords: "close project workspace folder",
      priority: 55,
      enabled: Boolean(state.project?.path),
      run: closeActiveProject,
    },
    {
      id: "book",
      symbol: "book",
      label: t("commandNewBook"),
      keywords: "book thesis chapters project",
      priority: 75,
      run: () => openNewBookModal(),
    },
    {
      id: "save",
      symbol: "save",
      label: t("commandSave"),
      keywords: "save write",
      shortcut: "Ctrl S",
      priority: 90,
      enabled: hasDocument,
      run: () => saveActiveDocument(),
    },
    {
      id: "save-as",
      symbol: "save-as",
      label: t("commandSaveAs"),
      keywords: "save as copy",
      shortcut: "Ctrl Shift S",
      priority: 70,
      enabled: hasDocument,
      run: () => saveActiveDocument({ saveAs: true }),
    },
    {
      id: "validate",
      symbol: "quality",
      label: t("commandValidate"),
      keywords: "check problems diagnostics",
      priority: 65,
      enabled: canRender,
      run: () => validateActiveDocument(),
    },
    {
      id: "export",
      symbol: "export",
      label: t("commandExport"),
      keywords: "pdf publish render خروجی",
      priority: 85,
      enabled: document.body.dataset.view !== "export",
      run: openWorkspaceExport,
    },
    {
      id: "export-file",
      symbol: "file",
      label: t("exportFile"),
      keywords: "export file external markdown",
      priority: 45,
      enabled: document.body.dataset.view !== "export",
      run: openFileExport,
    },
    {
      id: "find",
      symbol: "search",
      label: t("commandFind"),
      keywords: "find search جستجو پیدا کردن",
      shortcut: "Ctrl F",
      priority: 60,
      enabled: hasDocument,
      run: () => openFind({ replace: false }),
    },
    {
      id: "settings",
      symbol: "settings",
      label: t("commandSettings"),
      keywords: "preferences appearance accessibility",
      priority: 40,
      run: () => openSettings(),
    },
    {
      id: "support-bundle",
      symbol: "archive",
      label: t("commandSupportBundle"),
      keywords: "support diagnostics troubleshooting zip privacy",
      priority: 38,
      run: () => saveSupportBundle(),
    },
    {
      id: "updates",
      symbol: "update",
      label: t("commandCheckUpdates"),
      keywords: "update upgrade release version",
      priority: 37,
      run: () => {
        openSettings("settings-updates");
        setTimeout(() => checkUpdates(), 0);
      },
    },
    // The constructs with no button of their own, so the palette can reach
    // them by name as well as the Insert menu by picture.
    {
      id: "insert-footnote",
      symbol: "footnote",
      label: t("insertFootnote"),
      keywords: "footnote note reference پانویس",
      priority: 46,
      enabled: canEdit,
      run: () => editorCommand("footnote"),
    },
    {
      id: "insert-math-inline",
      symbol: "maths",
      label: t("insertMathInline"),
      keywords: "math formula equation latex فرمول ریاضی",
      priority: 45,
      enabled: canEdit,
      run: () => editorCommand("math-inline"),
    },
    {
      id: "insert-math-block",
      symbol: "maths-block",
      label: t("insertMathBlock"),
      keywords: "math display block equation فرمول",
      priority: 44,
      enabled: canEdit,
      run: () => editorCommand("math-block"),
    },
    {
      id: "insert-diagram",
      symbol: "diagram",
      label: t("insertDiagram"),
      keywords: "mermaid diagram graph chart نمودار",
      priority: 43,
      enabled: canEdit,
      run: () => editorCommand("mermaid"),
    },
    {
      id: "view-write",
      symbol: "pencil",
      label: t("viewWrite"),
      keywords: "write live formatted wysiwyg نوشتن",
      priority: 42,
      enabled: hasDocument && supportsDocumentView(activeDocument()),
      run: () => setViewMode("write"),
    },
    {
      id: "view-source",
      symbol: "source",
      label: t("viewSource"),
      keywords: "source raw markdown سورس",
      priority: 41,
      enabled: hasDocument,
      run: () => setViewMode("source"),
    },
    {
      id: "view-split",
      symbol: "panel-right",
      label: t("sidePreview"),
      keywords: "split preview compare دوستونه پیش نمایش پیش‌نمایش",
      priority: 40,
      enabled: canRender && effectiveViewMode() !== "read",
      run: toggleSidePreview,
    },
    {
      id: "view-guide",
      symbol: "help",
      label: t("viewGuide"),
      keywords: "view mode source read preview راهنمای نما",
      priority: 40,
      run: () => modalManager.open($("#view-guide-modal")),
    },
    {
      id: "typewriter",
      symbol: "typewriter",
      label: t("typewriterMode"),
      keywords: "typewriter scroll centre writing ماشین تحریر",
      priority: 39,
      run: () => updatePreference({ typewriter: !state.preferences.typewriter }),
    },
    {
      id: "focus-mode",
      symbol: "focus",
      label: t("focusMode"),
      keywords: "focus distraction free zen تمرکز",
      priority: 39,
      enabled: hasDocument,
      run: () => updatePreference({ focusMode: !state.preferences.focusMode }),
    },
    {
      id: "document-zoom-in",
      symbol: "zoom-in",
      label: t("increaseDocumentText"),
      keywords: "zoom text font larger اندازه متن بزرگ",
      shortcut: "Ctrl +",
      priority: 38,
      run: () => changeDocumentZoom(1),
    },
    {
      id: "document-zoom-out",
      symbol: "zoom-out",
      label: t("decreaseDocumentText"),
      keywords: "zoom text font smaller اندازه متن کوچک",
      shortcut: "Ctrl -",
      priority: 38,
      run: () => changeDocumentZoom(-1),
    },
    {
      id: "document-zoom-reset",
      symbol: "zoom-in",
      label: t("resetDocumentZoom"),
      keywords: "zoom text font reset اندازه متن",
      shortcut: "Ctrl 0",
      priority: 37,
      run: () => changeDocumentZoom(0),
    },
    {
      id: "document-width",
      symbol: "settings",
      label: t("writingWidth"),
      keywords: "document width full canvas عرض تمام",
      priority: 37,
      run: () => openSettings("settings-writing", "#setting-writing-width"),
    },
    {
      id: "help",
      symbol: "help",
      label: t("commandHelp"),
      keywords: "help shortcuts guide onboarding",
      shortcut: "F1",
      priority: 35,
      run: () => openHelp(),
    },
  ];
}

function errorPayload(error) {
  const raw = typeof error === "string" ? error : error?.message || String(error);
  try {
    const parsed = JSON.parse(raw);
    return parsed?.data || parsed?.error?.data || parsed;
  } catch {
    return { message: raw };
  }
}

function errorText(error) {
  const raw = typeof error === "string" ? error : error?.message || String(error);
  if (raw === "TAURI_UNAVAILABLE") return t("noTauri");
  const payload = errorPayload(error);
  const code = payload?.application_code || payload?.data?.application_code || payload?.code;
  if (code === "MARDAS-OUTPUT-EXISTS") return t("outputExistsChooseNew");
  if (code === "MARDAS-OUTPUT-SIDECAR-UNSUPPORTED") return t("outputSidecarUnsupported");
  try {
    const parsed = JSON.parse(raw);
    return parsed.message || parsed.error?.message || parsed.data?.message || raw;
  } catch {
    return raw;
  }
}

// ---------------------------------------------------------------------------
// Start Center and Quick Export
// ---------------------------------------------------------------------------
function publicationSourceType(path) {
  const source = path.toLowerCase();
  if (source.endsWith(".sheet.json")) return "sheet";
  if (source.endsWith(".json")) return "resume";
  return source.endsWith(".txt") ? "note" : "article";
}

function publicationPresetOptions() {
  return publicationSourceType(state.sourcePath) === "article"
    ? presetById(state.presetId).options
    : {};
}

function exportOptionApplies(key, group) {
  const type = publicationSourceType(state.sourcePath);
  const sheet = type === "sheet";
  const structured = type !== "article";
  if (
    structured &&
    (group === "contents" || group === "branding" || key === "cover" || key === "h1_page_break")
  )
    return false;
  if (structured && !sheet && ["citations", "maths"].includes(group)) return false;
  if (sheet && group === "page" && key !== "no_header_footer") return false;
  // The résumé template sets its own type sizes; it takes the body face and an overall size.
  if (type === "resume" && group === "typography" && !["body_size_pt", "body_font"].includes(key))
    return false;
  // Sheet cells keep their own heading steps for small areas.
  if (sheet && key === "type_scale") return false;
  // Shared publication tokens also drive HTML and XeLaTeX. Keep engine-only
  // diagnostics off text exports, which cannot write the PDF report sidecars.
  if (state.outputFormat !== "pdf") {
    if (group === "quality" || (group === "engine" && key !== "font_dir")) return false;
    if (key === "unsafe_html") return false;
  }
  if (sheet && key === "no_header_footer") return false;
  if (state.outputFormat === "latex" && (group === "maths" || key === "toc_page_break"))
    return false;
  if (state.outputFormat === "html" && key === "no_header_footer") return false;
  return true;
}

const exportOptions = createExportOptionsPanel({
  root: $("#export-view"),
  t,
  getPresetOptions: publicationPresetOptions,
  optionApplies: exportOptionApplies,
  onNavigateToGroup: openExportOptionGroup,
  onChange() {
    invalidateExportStatus();
    renderSummary();
    syncExportControls();
    schedulePdfPreview();
  },
  pickPath: (field) =>
    invoke(field.widget === "directory" ? "pick_project_directory" : "pick_document_asset"),
  onError: (error) => toast(errorText(error), "error"),
});

/*
 * Document design in the Studio: the presentation a Sheet or a résumé keeps in its own file.
 * A change goes into the same document the Editor holds (its history included) when that is
 * the active document, or straight into the file otherwise, and is saved before the preview
 * is drawn again, because the preview reads the saved file.
 */
const documentDesign = createDocumentDesign($("#export-document-design"), {
  t,
  confirm: (title, message) =>
    askConfirmation({ title, message, confirmLabel: title, danger: true }),
  pickAsset: importStudioResumeAsset,
  sheet: {
    measure: (content) =>
      measureSheet({ path: state.sourcePath, content, options: exportOverrides() }),
    continueCell: (content, pageId, cellId) =>
      continueSheetCell({
        path: state.sourcePath,
        content,
        pageId,
        cellId,
        options: exportOverrides(),
      }),
    supports: (method) => engineSupports(method),
  },
});
let studioDesignSequence = 0;
let studioDesignTimer = 0;
let studioDesignWrite = Promise.resolve();

async function renderStudioDesign() {
  const sequence = ++studioDesignSequence;
  const path = state.sourcePath;
  const kind = path ? publicationSourceType(path) : "";
  if (kind !== "sheet" && kind !== "resume") {
    documentDesign.show(null);
    return;
  }
  const isCurrent = () =>
    sequence === studioDesignSequence && state.sourcePath === path && !state.activeRequestId;
  const open = state.documents.find((item) => item.path && pathKey(item.path) === pathKey(path));
  if (open && open.id !== state.activeDocumentId) {
    // Open in another tab: design that document, so the Editor and the file stay one.
    await activateDocument(open.id, { focus: "background" });
    if (!isCurrent()) return;
    if (state.activeDocumentId !== open.id) {
      documentDesign.show(null);
      return;
    }
  }
  let target;
  if (open && open.id === state.activeDocumentId) {
    target = {
      model: open,
      editable: documentEditable(),
      apply(next, isolate) {
        if (activeDocument() !== open || applyStructuredContent(next, isolate) === false)
          return false;
        queueStudioDesignSave(open);
        return true;
      },
    };
  } else {
    // Not the document in the Editor: design the saved file itself.
    try {
      await studioDesignWrite;
      const content = await readExportSource(path);
      if (!isCurrent()) return;
      const model = { id: `studio:${path}`, path, content, studio: true };
      target = {
        model,
        editable: true,
        apply(next) {
          if (documentDesign.model !== model) return false;
          model.content = next;
          queueStudioDesignSave(model);
          return true;
        },
      };
    } catch {
      if (isCurrent()) documentDesign.show(null);
      return;
    }
  }
  const parsed =
    kind === "sheet" ? sheetData(target.model.content) : resumeData(target.model.content);
  if (!isCurrent()) return;
  documentDesign.show(
    parsed ? { ...target, kind, context: JSON.stringify(exportOverrides()) } : null,
    state.locale,
  );
}

function queueStudioDesignSave(model) {
  invalidateExportStatus();
  setExportPreviewState("previewUpdating");
  clearTimeout(studioDesignTimer);
  studioDesignTimer = setTimeout(() => {
    studioDesignWrite = studioDesignWrite.then(async () => {
      try {
        if (model.studio) await saveDocument({ path: model.path, content: model.content });
        else if (activeDocument() === model && documentDirty(model)) await saveActiveDocument();
      } catch (error) {
        toast(errorText(error), "error");
      }
      if (state.sourcePath && pathKey(state.sourcePath) === pathKey(model.path))
        schedulePdfPreview(0);
    });
  }, 350);
}

async function importStudioResumeAsset(model) {
  if (!model?.path) return null;
  const source = await invoke("pick_document_asset");
  if (!source || documentDesign.model !== model) return null;
  if (!/\.(?:png|jpe?g)$/i.test(source)) throw new Error("Unsupported résumé image type.");
  const asset = await importDocumentAsset(model.path, source);
  return documentDesign.model === model ? asset.relative_path : null;
}

function renderAdvancedOptions() {
  exportOptions.render();
}

let exportSettingsOrigin;

function openExportOptionGroup(group) {
  exportSettingsOrigin = group;
  setExportSettingsOpen(true, { focus: false });
  exportOptions.showGroup(group, { focus: true });
}

function setExportSettingsOpen(open, { focus = true } = {}) {
  $("#export-setup").hidden = open;
  $("#export-settings").hidden = !open;
  $("#export-open-settings").setAttribute("aria-expanded", String(open));
  $("#export-close-settings").hidden = !open;
  const title = $("#export-inspector-title");
  title.dataset.i18n = open ? "documentSettings" : "exportSetup";
  title.textContent = t(title.dataset.i18n);
  if (open) $("#export-settings").scrollTop = 0;
  if (focus) {
    const origin =
      exportSettingsOrigin &&
      $(`#export-shortcut-grid [data-export-group="${exportSettingsOrigin}"]`);
    (open ? $("#option-category") : origin || $("#export-open-settings")).focus();
  }
  if (!open) exportSettingsOrigin = null;
}

function setExportPane(pane) {
  $("#export-view").dataset.pane = pane;
  for (const button of $$("[data-export-pane]")) {
    button.setAttribute("aria-pressed", String(button.dataset.exportPane === pane));
  }
  syncExportToastPlacement();
}

function resetAdvancedOptions() {
  exportOptions.reset();
}

/**
 * Preview of the document as the chosen options will publish it.
 *
 * The engine composes the same page the exporter will print, with the same
 * option payload, so changing the palette or turning the contents off shows
 * here before a PDF is written. It is debounced because every keystroke in a
 * text option would otherwise start a render.
 */
let exportPreviewTimer = null;
let exportPreviewSequence = 0;
let exportPreviewRequestId = null;
let exportPreviewDirty = false;
let printedPreviewId = null;
let printedPreviewRevision = -1;
let previewPageRead = Promise.resolve();
let previewPageReadsPending = 0;
let previewExit = Promise.resolve();
const PREVIEW_IDLE_RELEASE_MS = 5 * 60 * 1000;
let previewIdleTimer = 0;
// The engine takes one job at a time, so previews queue behind each other
// rather than compete for it.
const exportPreviewFlight = createSingleFlight(() => drawExportPreview());

/**
 * Stand the preview down before a job the user actually asked for.
 *
 * The engine runs one job at a time and answers a second with SERVER_BUSY, so
 * a preview still rendering when "Create PDF" is pressed would fail the export.
 * The preview is speculative work; it yields.
 *
 * Chromium may still be finishing its current print operation, so wait for
 * the preview request to settle after asking it to cancel.
 */
async function releaseEngineForJob() {
  if (exportPreviewTimer || exportPreviewFlight.isRunning || previewPageReadsPending) {
    exportPreviewSequence += 1;
    exportPreviewDirty = true;
  }
  if (exportPreviewTimer) {
    clearTimeout(exportPreviewTimer);
    exportPreviewTimer = null;
  }
  await cancelExportPreviewRequest();
  await Promise.all([exportPreviewFlight.drain(), previewPageRead]);
}

async function cancelExportPreviewRequest() {
  const pending = exportPreviewRequestId;
  exportPreviewRequestId = null;
  if (!pending) return;
  try {
    await invoke("sidecar_cancel", { request_id: pending });
  } catch {
    // The superseded preview may already have completed.
  }
}

async function releasePreviewCache() {
  const id = printedPreviewId;
  printedPreviewId = null;
  if (id && state.engineMethods?.has("preview.pdf_release")) {
    try {
      await invoke("sidecar_request", {
        request_id: requestId("preview-release"),
        method: "preview.pdf_release",
        params: { pdf_id: id },
      });
    } catch {
      // A stopped engine owns no cached preview. A live one replaces it on its next print.
    }
  }
}

function loadExportPdfPage(id, page, isWanted, widthPx) {
  const revision = printedPreviewRevision;
  if (!exportPreviewIsCurrent(revision) || id !== printedPreviewId || state.activeRequestId)
    return Promise.resolve({});
  previewPageReadsPending += 1;
  const request = previewPageRead
    .then(() => {
      if (
        !exportPreviewIsCurrent(revision) ||
        id !== printedPreviewId ||
        state.activeRequestId ||
        !isWanted()
      )
        return {};
      return previewPdfPage(id, page, widthPx);
    })
    .finally(() => {
      previewPageReadsPending -= 1;
    });
  previewPageRead = request.catch(() => {});
  return request;
}

/* The export preview is the one surface the language sweep cannot reach.
 *
 * `setLocale` retranslates everything carrying `data-i18n`, but the deck draws
 * into an iframe and the status chip and the note under it are plain text set
 * from code. None of the three were ever redrawn, so a Persian user who opened
 * Quick Export was told "Choose a source file to see a preview." in English
 * for the rest of the session. Remembering what was drawn is what makes
 * redrawing it possible. */
let exportPreviewStateKey = "";
let exportPreviewNotePayload = null;

function setExportPreviewState(key) {
  exportPreviewStateKey = key || "";
  const label = $("#export-preview-state");
  label.textContent = key ? t(key) : "";
  const retry = $("#export-preview-retry");
  if (key !== "previewFailedShort" && document.activeElement === retry)
    $("#export-preview-title").focus({ preventScroll: true });
  retry.hidden = key !== "previewFailedShort";
}

function setExportPreviewHasSource(hasSource) {
  const emptyState = $("#export-preview-empty");
  if (emptyState) {
    emptyState.hidden = Boolean(hasSource);
    const draft = Boolean(state.studioDraftId);
    const title = $("#export-empty-help");
    title.dataset.i18n = draft ? "exportPreviewDraftHelp" : "exportPreviewEmptyHelp";
    title.textContent = t(title.dataset.i18n);
    $("#preview-use-draft").hidden = !draft;
  }
  $("#export-preview")?.setAttribute("aria-hidden", String(!hasSource));
  $("#export-preview iframe")?.setAttribute("tabindex", hasSource ? "0" : "-1");
}

/** Put the export preview back into the interface language. */
function retranslateExportPreview() {
  if (documentDesign.model) void renderStudioDesign();
  setExportPreviewState(exportPreviewStateKey);
  renderPreviewNote(exportPreviewNotePayload);
  if (!pageDeck && !publicationView) return;
  // With no source there is nothing to ask the engine for; with one, the
  // sheet itself carries translated furniture and has to be drawn again.
  setExportPreviewHasSource(Boolean(state.sourcePath));
  $("#export-preview iframe")?.setAttribute("title", t("exportPreview"));
  if (!state.sourcePath) {
    pageDeck?.showMessage(t("previewChooseSource"));
    publicationView?.showMessage(t("previewChooseSource"));
  } else schedulePdfPreview(0);
}

function schedulePdfPreview(delay = 100) {
  exportOptions.setEffectiveTypography(null);
  exportPreviewDirty = true;
  exportPreviewSequence += 1;
  void cancelExportPreviewRequest();
  clearTimeout(previewIdleTimer);
  if (exportPreviewTimer) clearTimeout(exportPreviewTimer);
  exportPreviewTimer = null;
  if (document.body.dataset.view !== "export" || state.activeRequestId) return;
  if (exportOptions.hasInvalidOptions()) {
    setExportPreviewState("previewInvalidOptions");
    return;
  }
  if (state.sourcePath) setExportPreviewState("previewUpdating");
  const revision = exportPreviewSequence;
  exportPreviewTimer = setTimeout(async () => {
    exportPreviewTimer = null;
    await Promise.all([previewExit, writePreviewFlight.drain()]);
    if (exportPreviewIsCurrent(revision) && !state.activeRequestId) void exportPreviewFlight.run();
  }, delay);
}

/** The paper deck, created the first time the export view needs it. */
let pageDeck = null;

function exportPreviewDeck() {
  const surface = $("#export-preview");
  if (!surface) return null;
  if (!pageDeck) {
    pageDeck = createPageDeck(surface, {
      onState: renderPreviewToolbar,
      loadPdfPage: loadExportPdfPage,
      onPdfPageError: (id) => {
        if (!exportPreviewDirty && exportPreviewNotePayload?.pdf_id === id)
          setExportPreviewState("previewFailedShort");
      },
    });
  }
  return pageDeck;
}

/**
 * Reflect the deck's state in its toolbar.
 *
 * The page count is the one number the export screen could never show before:
 * how long the document actually is once it is on paper.
 */
function renderPreviewToolbar(deckState) {
  const level = $("#preview-zoom-level");
  const counter = $("#preview-page-count");
  const hasPages = Boolean(deckState.pageCount);
  if (level) level.textContent = hasPages ? `${Math.round((deckState.zoom || 1) * 100)}%` : "—";
  if (counter) {
    counter.textContent = deckState.pageCount
      ? `${deckState.currentPage} / ${deckState.pageCount}`
      : "—";
  }
  $("#preview-fit-width")?.setAttribute("aria-pressed", String(deckState.zoomMode === "fit-width"));
  $("#preview-fit-page")?.setAttribute("aria-pressed", String(deckState.zoomMode === "fit-page"));
  $("#preview-guides")?.setAttribute("aria-pressed", String(Boolean(deckState.guides)));
  for (const id of [
    "#preview-zoom-out",
    "#preview-zoom-in",
    "#preview-fit-width",
    "#preview-fit-page",
    "#preview-guides",
  ]) {
    const button = $(id);
    if (button) button.disabled = !hasPages;
  }
  for (const [id, atEnd] of [
    ["#preview-prev-page", deckState.currentPage <= 1],
    ["#preview-next-page", deckState.currentPage >= deckState.pageCount],
  ]) {
    const button = $(id);
    button.disabled = !hasPages;
    button.setAttribute("aria-disabled", String(!hasPages || atEnd));
  }
}

function movePreviewPage(delta) {
  if (
    $(delta < 0 ? "#preview-prev-page" : "#preview-next-page").getAttribute("aria-disabled") ===
    "true"
  )
    return;
  const deck = exportPreviewDeck();
  if (!deck?.pageCount) return;
  const counter = $("#preview-page-count");
  const current =
    Number(
      String(counter?.textContent || "1")
        .split("/")[0]
        .trim(),
    ) || 1;
  deck.goToPage(current + delta);
}

/**
 * A note under the preview for the things it cannot show.
 *
 * An older engine can only supply body HTML; in that case the page furniture
 * is assumed rather than measured. Math is rendered locally in every preview.
 */
function renderPreviewNote(payload) {
  exportPreviewNotePayload = payload || null;
  const note = $("#export-preview-note");
  if (!note) return;
  const lines = [];
  if (payload?.format === "html") {
    const width = HTML_VIEWPORTS[publicationView?.viewport] || HTML_VIEWPORTS.wide;
    lines.push(t("htmlPreviewPublication").replace("%s", String(width)));
  } else if (payload?.format === "latex") lines.push(t("latexPreviewSource"));
  else if (payload && state.outputFormat === "html") lines.push(t("htmlPreviewLayout"));
  else if (payload && !payload.pdf_id) lines.push(t("previewPaginationApproximate"));
  if (payload?.degraded) lines.push(t("previewEngineOutdated"));
  note.hidden = lines.length === 0;
  $("#export-preview-note-copy").textContent = lines.join(" · ");
}

/**
 * Build a page payload from the body-only preview an older engine can give.
 *
 * `preview.document_page` was added with this screen. A desktop build carries a
 * compiled engine, so a rebuilt interface on an unrebuilt runtime is a normal
 * state — and answering it with the raw string "Unknown method:
 * preview.document_page" in the preview panel is not. The appearance the older
 * method does return is real; only the sheet geometry is assumed, and the note
 * says so.
 */
function pagePayloadFromBodyPreview(result) {
  const appearance = result?.appearance || {};
  return {
    degraded: true,
    title: result?.title || "",
    lang: "",
    direction: "",
    page: {},
    css: {
      fonts: "",
      pygments: result?.pygments_css || "",
      style: appearance.style_css || "",
      palette: appearance.palette_css || "",
      layout: "",
    },
    body_classes: appearance.body_classes || "",
    content_html: [
      result?.toc_html || "",
      result?.reference_lists_html || "",
      result?.body_html || "",
      result?.bibliography_html || "",
    ].join(""),
    watermark_html: "",
    cover: null,
    footer: { enabled: false, html: "" },
    math: { typeset_at_export: true, expressions: 0 },
  };
}

/**
 * Draw the preview, one at a time.
 *
 * Composing the page is Markdown work the engine cannot interrupt, and on a
 * long document it takes seconds. Sending the next preview while that one is
 * still running earns SERVER_BUSY and puts "Preview unavailable" on screen over
 * a document with nothing wrong with it — and the longer the document, the more
 * reliably it happened. Only the newest options matter, so a request that
 * arrives mid-render is remembered rather than sent, and runs once the engine
 * is free.
 */
async function drawExportPreview() {
  if (state.activeRequestId || document.body.dataset.view !== "export") return;
  const sequence = exportPreviewSequence;
  await previewPageRead;
  if (!exportPreviewIsCurrent(sequence) || state.activeRequestId) return;
  const kind = exportPreviewKind();
  setExportPreviewKind(kind);
  const deck = kind === "pages" ? exportPreviewDeck() : exportPublicationView();
  if (!deck) return;
  setExportPreviewHasSource(Boolean(state.sourcePath));
  if (!state.sourcePath) {
    await releasePreviewCache();
    if (!exportPreviewIsCurrent(sequence)) return;
    exportPreviewDirty = false;
    setExportPreviewState("");
    renderPreviewNote(null);
    deck.showMessage(t("previewChooseSource"));
    return;
  }
  if (state.outputFormat === "latex" && kind === "pages") {
    await releasePreviewCache();
    if (!exportPreviewIsCurrent(sequence)) return;
    exportPreviewDirty = false;
    setExportPreviewState("");
    renderPreviewNote(null);
    deck.showMessage(t("latexPreviewUnavailable"));
    return;
  }
  const id = `export-preview-${sequence}-${Date.now()}`;
  const path = state.sourcePath;
  const options = exportOverrides();
  exportPreviewRequestId = id;
  try {
    let result;
    if (kind !== "pages") {
      await releasePreviewCache();
      if (!exportPreviewIsCurrent(sequence) || state.activeRequestId) return;
      const content = await readExportSource(path);
      if (!exportPreviewIsCurrent(sequence)) return;
      result = await previewPublication({
        path,
        content,
        options,
        format: state.outputFormat,
        requestId: id,
      });
      if (!exportPreviewIsCurrent(sequence)) return;
      void paintPublicationPreview(deck, result, sequence);
      return;
    }
    if (state.outputFormat === "pdf" && state.engineMethods?.has("preview.pdf")) {
      result = await previewPdf({ path, options, requestId: id });
      printedPreviewId = result.pdf_id;
      printedPreviewRevision = sequence;
    } else {
      await releasePreviewCache();
      if (!exportPreviewIsCurrent(sequence) || state.activeRequestId) return;
      const content = await readExportSource(path);
      if (!exportPreviewIsCurrent(sequence)) return;
      const request = { path, content, options, requestId: id };
      result = engineSupports("preview.document_page")
        ? await previewDocumentPage(request)
        : pagePayloadFromBodyPreview(await previewDocumentText(request));
    }
    if (!exportPreviewIsCurrent(sequence)) return;
    exportOptions.setEffectiveTypography(result?.typography);
    // Layout and MathJax run in the webview. They must not keep the engine
    // flight occupied when the user changes files or starts a PDF job.
    void paintExportPreview(deck, result, sequence);
  } catch (error) {
    failExportPreview(deck, sequence, error);
  } finally {
    if (exportPreviewRequestId === id) exportPreviewRequestId = null;
  }
}

function exportPreviewIsCurrent(sequence) {
  return sequence === exportPreviewSequence && document.body.dataset.view === "export";
}

/** The saved text of the source being exported, as the engine will read it. */
async function readExportSource(path) {
  const file = await (/\.(?:md|markdown)$/i.test(path)
    ? readDocument(path)
    : readTextDocument(path));
  return typeof file === "string" ? file : String(file?.content ?? "");
}

/**
 * Which preview the chosen output gets.
 *
 * PDF is pages. HTML is a web page, drawn at a screen width; LaTeX is source.
 * An engine without `preview.publication` keeps the earlier behaviour: HTML
 * laid out as pages with a note saying so, and no LaTeX preview.
 */
function exportPreviewKind() {
  const format = state.outputFormat;
  if ((format === "html" || format === "latex") && engineSupports("preview.publication"))
    return format;
  return "pages";
}

function setExportPreviewKind(kind) {
  $("#export-preview-panel").dataset.previewKind = kind;
  $("#export-preview").hidden = kind !== "pages";
  $("#export-publication").hidden = kind === "pages";
}

/** The HTML and LaTeX view, created the first time the export view needs it. */
let publicationView = null;

function exportPublicationView() {
  const surface = $("#export-publication");
  if (!surface) return null;
  publicationView ??= createPublicationView(surface, { t, locale: () => state.locale });
  return publicationView;
}

function setPublicationViewport(name) {
  const view = exportPublicationView();
  if (!view || !HTML_VIEWPORTS[name]) return;
  view.setViewport(name);
  for (const button of document.querySelectorAll(".preview-viewports [data-viewport]"))
    button.setAttribute("aria-pressed", String(button.dataset.viewport === name));
  renderPreviewNote(exportPreviewNotePayload);
}

async function copyLatexSource() {
  const source = publicationView?.source;
  if (!source) return;
  try {
    await navigator.clipboard.writeText(source);
    toast(t("copied"));
  } catch {
    toast(t("clipboardUnavailable"), "error");
  }
}

async function paintPublicationPreview(view, result, sequence) {
  try {
    if (result?.format === "latex") view.showLatex(result);
    else await view.showHtml(result, { isCurrent: () => exportPreviewIsCurrent(sequence) });
    if (!exportPreviewIsCurrent(sequence)) return;
    exportPreviewDirty = false;
    renderPreviewNote(result);
    setExportPreviewState("");
  } catch (error) {
    failExportPreview(view, sequence, error);
  }
}

async function paintExportPreview(deck, result, sequence) {
  try {
    await deck.render(result, { isCurrent: () => exportPreviewIsCurrent(sequence) });
    if (!exportPreviewIsCurrent(sequence)) return;
    exportPreviewDirty = false;
    renderPreviewNote(result);
    setExportPreviewState("");
  } catch (error) {
    failExportPreview(deck, sequence, error);
  }
}

function failExportPreview(deck, sequence, error) {
  if (!exportPreviewIsCurrent(sequence)) return;
  exportPreviewDirty = false;
  setExportPreviewState("previewFailedShort");
  const payload = errorPayload(error);
  renderPreviewNote(null);
  deck.showMessage(payload?.message || t("previewFailed"), diagnosticLines(payload));
}

/**
 * The overrides this export will send.
 *
 * One control per option. Page size, appearance, language and contents used to
 * exist twice — once in a "basic settings" strip and again in the settings
 * panel — so the same value had two widgets that could disagree, and which one
 * won depended on merge order rather than on anything the user could see.
 */
function exportOverrides() {
  return exportOptions.overrides();
}

function renderPresets() {
  const select = $("#export-preset");
  select.replaceChildren(
    ...[presetById("automatic"), ...Object.values(PRESETS)].map(
      (preset) => new Option(t(preset.titleKey), preset.id),
    ),
  );
  select.value = state.presetId;
}

/**
 * Show the profile's values alongside the user's explicit choices.
 */
function selectPreset(id) {
  invalidateExportStatus();
  const preset = presetById(id);
  state.presetId = preset.id;
  $("#export-preset").value = preset.id;
  exportOptions.render();
  renderSummary();
  syncExportControls();
  schedulePdfPreview();
}

function renderSummary() {
  const container = $("#preset-summary");
  const preset = presetById(state.presetId);
  const options = exportOverrides();
  const changed = exportOptions.modifiedCount();
  const invalid = exportOptions.hasInvalidOptions();
  $("#export-invalid").hidden = !invalid;
  $("#export-invalid-message").textContent = invalid ? t("exportSettingsNeedAttention") : "";
  $("#export-preset-help").textContent = t(preset.descriptionKey);
  const count = $("#export-change-count");
  count.hidden = changed === 0;
  count.textContent = changed ? `${changed} ${t("changedCount")}` : "";
  const rows = [
    ["page", "page_size", t("pageSize"), options.page_size ? t(options.page_size) : t("inherit")],
    [
      "typography",
      "body_size_pt",
      t("pdfTypography"),
      options.body_size_pt !== undefined
        ? new Intl.NumberFormat(state.locale).format(options.body_size_pt) + " pt"
        : t("inherit"),
    ],
    [
      "typography",
      "paragraph_align",
      t("opt.paragraph_align"),
      options.paragraph_align ? t(options.paragraph_align) : t("inherit"),
    ],
    [
      "contents",
      "toc",
      t("toc"),
      options.toc === undefined ? t("inherit") : t(options.toc ? "enabled" : "disabled"),
    ],
    [
      "quality",
      "quality_profile",
      t("quality"),
      options.quality_profile === undefined
        ? t("inherit")
        : t(options.quality_profile === "strict-publication" ? "strict" : "standard"),
    ],
  ];
  container.replaceChildren(
    ...rows
      .filter(([group, key]) => exportOptionApplies(key, group))
      .map(([, , label, value]) => {
        const row = document.createElement("div");
        row.className = "summary-row";
        const caption = document.createElement("dt");
        caption.textContent = label;
        const detail = document.createElement("dd");
        setTruncatableText(detail, value);
        row.append(caption, detail);
        return row;
      }),
  );
}

function saveRecent(path) {
  if (!path) return;
  state.recents = writeRecents(addRecent(state.recents, path));
}

function hideExportResult() {
  state.outputResult = null;
  $("#export-result").hidden = true;
}

function showExportResult(path) {
  const resultPath = String(path || "").trim();
  const container = $("#export-result");
  if (!resultPath) return;
  container.title = resultPath;
  container.hidden = false;
}

function outputAvailable(format) {
  return format === "pdf" || state.engineFormats?.has(format);
}

function openExportFormat(selectFormat, { book = false, returnFocus } = {}) {
  const dialog = $("#export-format-modal");
  if (modalManager.isOpen(dialog)) return;
  const title = $("#export-format-title");
  const titleKey = book ? "exportBook" : "commandExport";
  title.dataset.i18n = titleKey;
  title.textContent = t(titleKey);
  const pdfButton = $("#export-format-pdf");
  const buttons = [...dialog.querySelectorAll("[data-publication-format]")];
  for (const button of buttons) {
    const format = button.dataset.publicationFormat;
    button.disabled = !outputAvailable(format);
    button.onclick = async () => {
      modalManager.close(dialog);
      try {
        await selectFormat(format);
      } catch (error) {
        toast(errorText(error), "error");
      }
    };
  }
  modalManager.open(dialog, {
    initialFocus: pdfButton,
    returnFocus,
    onClose: () => {
      for (const button of buttons) button.onclick = null;
    },
  });
}

function openFileExport() {
  if (!commitAuthoringDrafts()) return;
  openExportFormat((format) => openExportSource("", format));
}

const workspaceExports = new Set();

async function openWorkspaceExport(format = "pdf") {
  if (!commitAuthoringDrafts() || !commitMetadataDraft(activeDocument())) return;
  const model = activeDocument();
  const intent = state.documentActivationSequence;
  const current = () =>
    intent === state.documentActivationSequence && activeDocument()?.id === model?.id;
  if (model && workspaceExports.has(model.id)) return;
  if (model) workspaceExports.add(model.id);
  if (!model || !canPublishWorkspaceDocument(model)) {
    if (model) workspaceExports.delete(model.id);
    if (format === "pdf") openExportSource("", "pdf");
    return;
  }
  try {
    if (format === "markdown") {
      if (!isMarkdownModel(model)) return;
      const content = model.content;
      const base = (model.path || model.title || t("untitled")).replace(/\.(md|markdown)$/i, "");
      const output = await invoke("pick_markdown_output", { suggested_path: base + "-copy.md" });
      if (!output) return;
      if (!current()) {
        toast(t("headerExportContextChanged"));
        return;
      }
      const result = await saveDocument({ path: output, content });
      toast(t("exportFileSaved") + " · " + basename(result.path), "success");
      return;
    }
    if (!outputAvailable(format)) return;
    const source = await readyDocumentForExport(model, current);
    if (!source) return;
    openExportSource(source, format);
    state.publishedDocumentId = model.id;
  } catch (error) {
    toast(errorText(error), "error");
  } finally {
    workspaceExports.delete(model.id);
  }
}

function canPublishWorkspaceDocument(model) {
  if (!model) return false;
  return (
    isMarkdownModel(model) ||
    ["note", "sheet", "resume"].includes(model.libraryType) ||
    /\.txt$/i.test(model.path || "") ||
    (model.kind === "json" && Boolean(sheetData(model.content) || resumeData(model.content)))
  );
}

function toggleWorkspaceExportMenu(force) {
  const menu = $("#workspace-export-menu");
  if (force !== false) {
    const model = activeDocument();
    for (const option of menu.querySelectorAll(
      '[data-export-format]:not([data-export-format="pdf"])',
    )) {
      const format = option.dataset.exportFormat;
      option.disabled =
        format === "markdown"
          ? !model || !isMarkdownModel(model)
          : !canPublishWorkspaceDocument(model) || !outputAvailable(format);
    }
  }
  togglePopoverMenu("#workspace-export-menu", "#workspace-export-formats", force);
}

function renderExportFiles() {
  for (const option of $$("#output-format input")) {
    option.checked = option.value === state.outputFormat;
    option.disabled = !outputAvailable(option.value);
  }
  const label = $("#export-button [data-i18n]");
  label.dataset.i18n = { pdf: "exportPdf", html: "exportAsHtml", latex: "exportAsLatex" }[
    state.outputFormat
  ];
  label.textContent = t(label.dataset.i18n);
  const previewLabel = $("#export-preview-title span");
  previewLabel.dataset.i18n = {
    pdf: state.engineMethods?.has("preview.pdf") ? "exportPrintPreview" : "exportLayoutPreview",
    html: "exportWebPreview",
    latex: "preview",
  }[state.outputFormat];
  previewLabel.textContent = t(previewLabel.dataset.i18n);
  $("#export-preset").closest(".export-field").hidden =
    publicationSourceType(state.sourcePath) !== "article";
  for (const [kind, path] of [
    ["source", state.sourcePath],
    ["output", state.outputPath],
  ]) {
    const input = $(`#${kind}-path`);
    input.value = displayFilePath(path);
    input.title = input.value;
    input.closest(".export-file").dataset.selected = String(Boolean(path));
    setTruncatableText($(`#export-${kind}-name`), basename(path));
  }
  const choose = $("#choose-source");
  choose.classList.toggle("primary", !state.sourcePath);
  choose.classList.toggle("secondary", Boolean(state.sourcePath));
  choose.dataset.i18n = state.sourcePath ? "exportChange" : "exportChooseFile";
  choose.textContent = t(choose.dataset.i18n);
  if (state.sourcePath) choose.setAttribute("aria-label", t("exportChangeSource"));
  else choose.removeAttribute("aria-label");
  syncExportControls();
}

function openExportSource(path, format = state.outputFormat, draft = null) {
  if (state.activeRequestId) return;
  const entering = document.body.dataset.view !== "export";
  const changed = state.sourcePath !== path || state.outputFormat !== format;
  hideExportResult();
  if (changed) {
    exportPreviewSequence += 1;
    setExportPreviewState("");
    renderPreviewNote(null);
    pageDeck?.showMessage(t(path ? "previewUpdating" : "previewChooseSource"));
    publicationView?.showMessage(t(path ? "previewUpdating" : "previewChooseSource"));
  }
  state.sourcePath = path;
  state.outputFormat = format;
  state.studioDraftId = draft?.id ?? null;
  if (changed || !state.outputPath) state.outputPath = defaultOutputPath(path, format);
  exportOptions.render();
  renderSummary();
  renderExportFiles();
  void renderStudioDesign();
  setExportPreviewHasSource(Boolean(path));
  setExportStatus("idle");
  if (entering) {
    setExportPane("setup");
    setExportSettingsOpen(false, { focus: false });
    $("#export-setup").scrollTop = 0;
    showView("export");
    $(path ? "#export-title" : "#choose-source").focus({ preventScroll: true });
  }
  schedulePdfPreview(0);
}

async function chooseExportSource(event) {
  try {
    const fromPreview = event.currentTarget.id === "preview-choose-source";
    const path = await invoke("pick_publication_source");
    if (!path || state.activeRequestId || document.body.dataset.view !== "export") return;
    openExportSource(path);
    $(fromPreview ? "#export-preview-title" : "#choose-source").focus({ preventScroll: true });
  } catch (error) {
    toast(errorText(error), "error");
  }
}

async function chooseExportOutput() {
  if (!state.sourcePath) {
    toast(t("selectSourceFirst"), "error");
    return;
  }
  try {
    const { sourcePath, outputFormat } = state;
    const path = await invoke(outputPicker(outputFormat), {
      suggested_path: state.outputPath || defaultOutputPath(sourcePath, outputFormat),
    });
    if (path && sourcePath === state.sourcePath && outputFormat === state.outputFormat) {
      state.outputPath = path;
      renderExportFiles();
      invalidateExportStatus();
    }
  } catch (error) {
    toast(errorText(error), "error");
  }
}

function exportSelectionValid() {
  if (exportOptions.hasInvalidOptions()) return false;
  const errors = validateExportSelection({
    sourcePath: state.sourcePath,
    outputPath: state.outputPath,
    format: state.outputFormat,
  });
  if (!errors.length) return true;
  setExportStatus("error", "errorTitle", { message: errors.map((code) => t(code)).join(" ") });
  if (errors.some((code) => code === "source_required" || code === "source_markdown")) {
    setExportPane("setup");
    setExportSettingsOpen(false, { focus: false });
    $("#choose-source").focus();
  } else if (
    errors.some((code) =>
      ["output_required", "output_pdf", "output_format", "paths_differ"].includes(code),
    )
  ) {
    $("#choose-output").focus();
  }
  return false;
}

// ---------------------------------------------------------------------------
// Authoring workspace
// ---------------------------------------------------------------------------
function persistSession() {
  // A new tab is not restored: the next session reopens the document it replaced.
  const selected =
    activeDocument() ?? state.documents.find((model) => model.id === state.newTabReturnId);
  writeSession(orderedTabs(), selected ?? null, state.project?.path ?? null);
}

function setSaveState(kind) {
  const element = $("#save-state");
  if (!element) return;
  element.dataset.state = kind;
  const key = { dirty: "unsaved", saving: "saving", error: "headerSaveFailed", saved: "saved" }[
    kind
  ];
  element.textContent = t(key);
  const indicator = $("#document-file-status");
  indicator.hidden = kind === "saved" || !activeDocument() || isNoteModel(activeDocument());
  indicator.textContent = t(key);
  indicator.dataset.state = kind;
  const model = activeDocument();
  if (isNoteModel(model)) {
    const status = $("#note-save-status");
    const readOnly = model.readOnly && kind === "saved";
    const label = readOnly
      ? t("noteReadOnly")
      : kind === "dirty" && !model.path
        ? t("noteNotSaved")
        : element.textContent;
    status.dataset.state = readOnly ? "read-only" : kind;
    $("#note-edit-copy").disabled = kind === "saving";
    if (status.textContent !== label) status.textContent = label;
  }
  const button = $("#workspace-save");
  if (button) {
    button.dataset.state = kind;
    button.title = t("save") + " (Ctrl+S) · " + element.textContent;
    button.setAttribute("aria-busy", String(kind === "saving"));
    button.disabled = kind === "saving" || !activeDocument() || activeDocument().readOnly;
  }
}

function updateLineGutter() {
  const editor = currentEditor();
  const gutter = $("#line-gutter");
  if (editorAdapter?.usesNativeLineNumbers) {
    gutter.hidden = true;
    return;
  }
  gutter.hidden = false;
  const lines = Math.max(1, editor.value.split("\n").length);
  gutter.textContent = Array.from({ length: lines }, (_, index) => index + 1).join("\n");
  gutter.scrollTop = editor.scrollTop;
}

let metricsTimer;
let currentOutline = [];
function scheduleStructuredMetrics() {
  clearTimeout(metricsTimer);
  metricsTimer = setTimeout(updateEditorMetrics, 140);
}

function updateEditorMetrics() {
  clearTimeout(metricsTimer);
  const model = activeDocument();
  // In Document mode the status shows semantic text. Source mode shows the JSON cursor.
  const structured = effectiveViewMode() === "write" && model?.kind === "json";
  const position =
    editorAdapter?.lineAtOffset?.() ||
    textMetrics(model?.content || "", currentEditor().selectionStart);
  const metrics = documentMetrics(model, position, structured ? structuredText : null);
  const cursor = $("#cursor-status");
  const number = new Intl.NumberFormat(state.locale);
  const positionLabel = `${t("lineShort")} ${number.format(metrics.line)}, ${t("columnShort")} ${number.format(metrics.column)}`;
  const heading =
    model && !structured && effectiveViewMode() === "write"
      ? currentOutline.findLast((item) => item.line <= metrics.line)
      : null;
  const section = $("#editor-section-status");
  section.hidden = !heading;
  section.textContent = heading?.title || "";
  section.title = positionLabel;
  cursor.hidden = structured || Boolean(heading);
  cursor.textContent = positionLabel;
  $("#word-status").textContent =
    `${number.format(metrics.words)} ${t("wordsLabel")} · ${number.format(metrics.characters)} ${t("charactersLabel")}`;
  outlineNavigator?.setActiveLine(metrics.line, { scroll: true });
  updateFormattingState();
}

function updateFormattingState() {
  const flags = editorAdapter?.getFormattingState?.() || {};
  const history = editorAdapter?.getHistoryAvailability?.();
  const headingButton = $("#heading-menu-button");
  const heading = flags.heading
    ? `${t("heading")} ${new Intl.NumberFormat(state.locale).format(flags.heading)}`
    : t("paragraphText");
  headingButton.setAttribute("aria-label", heading);
  headingButton.title = heading;
  headingButton.querySelector(".paragraph-style-label").textContent = heading;
  for (const button of $$("[data-editor-command]")) {
    const command = button.dataset.editorCommand;
    if ((command === "undo" || command === "redo") && history) {
      button.disabled = !documentEditable() || !history[command];
    }
    if (Object.hasOwn(flags, command) && ["boolean", "string"].includes(typeof flags[command]))
      button.setAttribute("aria-pressed", String(flags[command]));
    else button.removeAttribute("aria-pressed");
  }
  if (isNoteModel(activeDocument())) {
    for (const command of ["undo", "redo"]) {
      const button = $(`#note-${command}`);
      button.hidden = !history;
      button.disabled = !documentEditable() || !history?.[command];
    }
  }
}

function renderOutline(model) {
  const outline = extractOutline(model?.content || "");
  currentOutline = outline;
  $("#outline-count").textContent = new Intl.NumberFormat(state.locale).format(outline.length);
  if (!outlineNavigator)
    outlineNavigator = createOutlineNavigator({
      container: $("#outline-list"),
      onNavigate: (line) => goToLine(line),
    });
  if (outlineLocale !== state.locale) {
    outlineLocale = state.locale;
    outlineNavigator.setLabels({
      empty: t("noOutline"),
      noMatches: t("noOutlineMatches"),
      label: t("documentOutline"),
      expand: t("expandOutline"),
      collapse: t("collapseOutline"),
    });
  }
  outlineNavigator.setItems(outline, { documentId: model?.id || "empty" });
  applyNavigatorContext();
}

const metadataDrafts = new WeakMap();
const metadataKeys = ["title", "subtitle", "author", "lang", "dir", "toc"];

function metadataFields(content) {
  const { fields, rawLines } = parseFrontMatter(content);
  const hasKey = (name) =>
    rawLines.some((line) => new RegExp(`^(?:${name}|"${name}"|'${name}'):`).test(line));
  return Object.fromEntries(
    metadataKeys.map((key) => {
      const field = fields[key];
      const automatic = key === "lang" || key === "dir";
      const choices = key === "lang" ? ["fa", "en", "auto"] : ["rtl", "ltr", "auto"];
      const available =
        !(key === "author" && hasKey("authors")) &&
        (!hasKey(key) ||
          (key === "toc"
            ? typeof field === "boolean"
            : typeof field === "string" &&
              !/[\r\n]/.test(field) &&
              (!automatic || choices.includes(field))));
      const value =
        key === "toc" ? field === true : available ? (field ?? (automatic ? "auto" : "")) : "";
      return [key, { available, value }];
    }),
  );
}

function syncMetadataDraftStatus(model) {
  const hasDraft = Boolean(model && metadataDrafts.get(model)?.size);
  $("#metadata-draft-status").hidden = !hasDraft;
  $("#metadata-cancel").hidden = !hasDraft;
  $("#metadata-apply").disabled = !hasDraft || !documentEditable();
}

function loadFrontMatterForm(model) {
  const form = $("#frontmatter-form");
  const fields = metadataFields(model?.content || "");
  const draft = model && metadataDrafts.get(model);
  let structured = false;
  for (const key of metadataKeys) {
    const input = form.elements.namedItem(key);
    const { available, value } = fields[key];
    const pending = draft?.get(key)?.value ?? value;
    if (key === "toc") input.checked = pending === true;
    else input.value = pending;
    input.disabled = !documentEditable() || !available;
    structured ||= !available;
  }
  $("#structured-metadata-note").hidden = !structured;
  $("#metadata-advanced").hidden = !parseFrontMatter(model?.content || "").present;
  syncMetadataDraftStatus(model);
}

function captureMetadataDraft(event) {
  const model = activeDocument();
  const input = event.target;
  const key = input.name;
  if (!model || input.disabled || !metadataKeys.includes(key)) return;
  const { value: current } = metadataFields(model.content)[key];
  const draft = metadataDrafts.get(model) ?? new Map();
  const baseline = draft.get(key)?.baseline ?? current;
  const value = key === "toc" ? input.checked : input.value;
  if (value === current) draft.delete(key);
  else draft.set(key, { baseline, value });
  metadataDrafts.set(model, draft);
  syncMetadataDraftStatus(model);
}

function commitMetadataDraft(model) {
  const draft = model && metadataDrafts.get(model);
  if (!draft?.size) return true;
  const fields = metadataFields(model.content);
  let content = model.content;
  for (const [key, { baseline, value }] of draft) {
    if (!fields[key].available || (fields[key].value !== baseline && fields[key].value !== value)) {
      toast(t("metadataConflict"), "warning");
      if (model === activeDocument()) activateSidebar("frontmatter");
      return false;
    }
    if (fields[key].value !== value) content = upsertFrontMatter(content, key, value);
  }
  if (model === activeDocument()) {
    if (!applyStructuredContent(content, true)) return false;
  } else {
    updateDocumentContent(model, content);
  }
  metadataDrafts.delete(model);
  if (model === activeDocument()) loadFrontMatterForm(model);
  return true;
}

function openAdvancedMetadata() {
  if (!commitMetadataDraft(activeDocument())) return;
  if (effectiveViewMode() === "source") setViewMode("write");
  const summary = $(".cm-md-frontmatter");
  if (effectiveViewMode() === "write" && summary && !summary.disabled) {
    if (summary.getAttribute("aria-expanded") !== "true") summary.click();
    else summary.focus();
    return;
  }
  goToLine(1);
  requestAnimationFrame(() => {
    if (effectiveViewMode() === "write") $(".cm-scroller")?.scrollTo({ top: 0 });
  });
  requestAnimationFrame(() => {
    const control = $(".cm-md-frontmatter");
    if (effectiveViewMode() === "write" && control && !control.disabled) control.click();
  });
}

function renderCitations(model) {
  const used = extractCitationKeys(model?.content || "");
  if (state.project?.path && model?.projectPath === state.project.path) {
    renderBibliographyEntries(state.bibliographyEntries, used);
    return;
  }
  const entries = Array.isArray(model?.preview?.document?.citation_entries)
    ? model.preview.document.citation_entries
    : [];
  const entryKeys = entries
    .map((entry) => entry.key || entry.id || entry.citation_key)
    .filter(Boolean);
  const keys = [...new Set([...used, ...entryKeys])].sort((a, b) =>
    String(a).localeCompare(String(b)),
  );
  $("#citation-count").textContent = String(keys.length);
  const list = $("#citation-list");
  list.replaceChildren();
  if (!keys.length) {
    list.innerHTML = `<div class="tool-empty">${t("noCitations")}</div>`;
    return;
  }
  for (const key of keys) {
    const button = document.createElement("button");
    button.className = "tool-item";
    button.type = "button";
    button.innerHTML = `<span class="citation-key"></span><small></small>`;
    button.querySelector(".citation-key").textContent = `@${key}`;
    button.querySelector("small").textContent = t(
      used.includes(key) ? "cited" : "bibliographyLibrary",
    );
    button.addEventListener("click", () => insertAtCursor(`[@${key}]`));
    list.append(button);
  }
}

function renderProblems(model) {
  const entries = [
    ...(Array.isArray(model?.diagnostics)
      ? model.diagnostics.map((item) => ({ item, scope: "document" }))
      : []),
    ...(Array.isArray(model?.bibliographyDiagnostics)
      ? model.bibliographyDiagnostics.map((item) => ({ item, scope: "document" }))
      : []),
    ...(state.project?.path && Array.isArray(state.projectDiagnostics)
      ? state.projectDiagnostics.map((item) => ({ item, scope: "project" }))
      : []),
  ];
  const seen = new Set();
  const distinct = entries.filter(({ item }) => {
    const key = JSON.stringify([item.code, item.path, item.line, item.column, item.message]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const diagnostics = distinct.map(({ item }) => item);
  editorAdapter?.setDiagnostics?.(inlineDiagnosticsForDocument(diagnostics, model));
  const count = new Intl.NumberFormat(state.locale).format(diagnostics.length);
  $("#problem-count").textContent = count;
  const status = $("#editor-problem-status");
  status.hidden = !model || !diagnostics.length;
  status.textContent = `${t("problems")} · ${count}`;
  const problemBadge = $("#sidebar-problem-badge");
  if (problemBadge) {
    problemBadge.textContent = diagnostics.length > 99 ? "99+" : String(diagnostics.length);
    problemBadge.classList.toggle("hidden", diagnostics.length === 0);
  }
  const list = $("#problem-list");
  list.replaceChildren();
  if (!diagnostics.length) {
    const pending =
      isMarkdownModel(model) &&
      model?.validationContentVersion !== model?.contentVersion &&
      model?.previewContentVersion !== model?.contentVersion;
    const note = document.createElement("div");
    note.className = "tool-empty";
    note.textContent = t(pending ? "contentChecksPending" : "noProblems");
    list.append(note);
    return;
  }
  for (const { item: diagnostic, scope } of distinct) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tool-item problem-${diagnostic.severity || "info"}`;
    button.innerHTML = `<span class="level"></span><span></span>`;
    button.querySelector(".level").textContent = diagnostic.code || "!";
    const label = scope === "project" ? t("projectDiagnosticScope") : t("documentDiagnosticScope");
    button.querySelector("span:last-child").textContent = [
      label,
      diagnostic.path,
      diagnostic.message || String(diagnostic),
    ]
      .filter(Boolean)
      .join(" · ");
    if (scope === "project" && diagnostic.path && state.project?.path) {
      button.addEventListener("click", () =>
        openProjectRelativeFile(diagnostic.path, {
          line: diagnostic.line || 1,
          column: diagnostic.column || 1,
        }),
      );
    } else if (diagnostic.line) {
      button.addEventListener("click", () => goToLine(diagnostic.line, diagnostic.column || 1));
    }
    list.append(button);
  }
}

function renderAssets(items = []) {
  const list = $("#asset-list");
  list.replaceChildren();
  if (!items.length) {
    list.innerHTML = `<div class="tool-empty">${t("noAssets")}</div>`;
    return;
  }
  for (const asset of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-item";
    button.innerHTML = `<span class="asset-kind"></span><span></span>`;
    button.querySelector(".asset-kind").textContent = String(asset.extension || "file").replace(
      ".",
      "",
    );
    button.querySelector("span:last-child").textContent = asset.relative_path || asset.name;
    button.addEventListener("click", () => insertAssetReference(asset));
    list.append(button);
  }
}

function updateWorkspaceExportLabel(model) {
  const relativePath = model?.projectRelativePath;
  const chapter =
    relativePath &&
    pathKey(model.projectPath) === pathKey(activeProjectPath()) &&
    state.project?.book?.chapters?.some(({ path }) => pathKey(path) === pathKey(relativePath));
  const key = chapter ? "exportChapterPdf" : "exportAsPdf";
  const button = $("#workspace-export");
  button.dataset.i18nTitle = key;
  button.dataset.i18nAriaLabel = key;
  button.title = t(key);
  button.setAttribute("aria-label", t(key));
  for (const selector of [
    "#workspace-export span",
    "#workspace-export-menu [data-export-format=pdf] span",
  ]) {
    const label = $(selector);
    label.dataset.i18n = key;
    label.textContent = t(key);
  }
}

function updateAuthoringMode(model) {
  const hasDocument = Boolean(model);
  $("#workspace-view").dataset.empty = String(!hasDocument);
  document.documentElement.dataset.focusMode = String(hasDocument && state.preferences.focusMode);
  $(".document-toolbar").inert = !hasDocument;
  const markdown = isMarkdownModel(model);
  const note = isNoteModel(model);
  editorAdapter?.setAriaLabel?.(
    t(note ? "noteEditor" : markdown ? "markdownEditor" : "textResourceEditor"),
  );
  updateNotePresentation(note ? model : null);
  const editable =
    hasDocument &&
    !model.readOnly &&
    !state.updateInstalling &&
    !state.bookPreparing &&
    effectiveViewMode() !== "read";
  $("#workspace-save").disabled = !hasDocument || model.readOnly || model.saveState === "saving";
  $("#workspace-save-as").disabled = !hasDocument;
  updateWorkspaceExportLabel(model);
  for (const element of $$(
    "[data-editor-command], #workspace-import-asset, #import-asset, #refresh-assets",
  )) {
    element.disabled = !editable || !markdown;
  }
  for (const selector of [
    "#workspace-validate",
    "#refresh-preview",
    "#auto-preview",
    "#refresh-reading",
    "#reading-auto-preview",
  ]) {
    $(selector).disabled = !hasDocument || !markdown;
  }
  for (const name of ["outline", "frontmatter", "assets", "citations"]) {
    const button = $(`[data-sidebar="${name}"]`);
    if (button) button.disabled = !hasDocument || !markdown;
  }
  applySidebarContext();
  if (markdown) loadFrontMatterForm(activeDocument());
  $("#workspace-view")?.classList.toggle("plain-text-mode", hasDocument && !markdown);
  $("#insert-menu-button").disabled = !editable || !markdown;
  $("#editor-preview-toggle").hidden = !markdown;
  $("#workspace-show-outline").hidden = !markdown;
  $("#workspace-toggle-formatting").hidden = !editable || !markdown;
  editorAdapter?.setReadOnly?.(
    !model ||
      model.readOnly ||
      effectiveViewMode() === "read" ||
      state.updateInstalling ||
      Boolean(state.bookPreparing),
  );
}

function updateNotePresentation(note) {
  const workspace = $("#workspace-view");
  workspace.classList.toggle("note-mode", Boolean(note));
  $("#save-state").hidden = Boolean(note);
  $("#note-editor-controls").hidden = !note;
  $("#note-save-status").hidden = !note;
  $("#note-edit-copy").hidden = !note?.readOnly;
  const wrap = note ? note.noteWrap !== false : null;
  if (wrap == null) delete workspace.dataset.noteWrap;
  else workspace.dataset.noteWrap = String(wrap);
  $("#note-wrap").setAttribute("aria-pressed", String(wrap !== false));
  editorAdapter?.setTextPresentation?.({
    wrap,
    prompt:
      note && !note.readOnly
        ? t("notePrompt")
        : isMarkdownModel(activeDocument()) && documentEditable()
          ? t("articlePrompt")
          : "",
  });
}

/**
 * A date the reader of this interface can read.
 *
 * `toLocaleString()` with no argument formats for the machine's locale, so a
 * Persian interface on an English system said "11/15/2023, 1:43:20 AM" — the
 * one piece of text in the recovery dialog that never followed the language
 * the rest of it was in. Naming the interface's own locale gives the Persian
 * calendar and Persian digits where the interface is Persian.
 */
function formatMoment(value) {
  const moment = new Date(Number(value) || Date.now());
  const locale = state.locale === "fa" ? "fa-IR" : "en-GB";
  try {
    return moment.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return moment.toISOString().slice(0, 16).replace("T", " ");
  }
}

/**
 * The little text the editor draws itself.
 *
 * The bundled editor has no access to the interface's dictionary, so the label
 * on an image it could not load was English in a Persian document. The host
 * owns the words; the editor owns the drawing.
 */
function editorStrings() {
  return Object.fromEntries(
    [
      "imageNotFound",
      "remoteImageNotLoaded",
      "loadRemoteImages",
      "remoteImageLoading",
      "remoteImageFailed",
      "retryRemoteImage",
      "remoteImageBlocked",
    ].map((key) => [key, t(key)]),
  );
}

function bindEditorHistoryShortcuts(adapter) {
  if (adapter?.kind !== "codemirror" || !adapter.element) return;
  adapter.element.addEventListener(
    "keydown",
    (event) => {
      if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const command =
        key === "z"
          ? event.shiftKey
            ? "redo"
            : "undo"
          : key === "y" && !event.shiftKey
            ? "redo"
            : null;
      const succeeded = command ? adapter.runCommand(command) : false;
      if (succeeded) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true },
  );
}

/**
 * Ask the user to confirm something, in this application's own dialog.
 *
 * The three decisions that most deserve a considered answer — overwrite a file
 * that changed on disk, close a document with unsaved work, drop a chapter
 * from a book — were asked with `window.confirm`. That draws the platform's
 * dialog: another typeface, another button order, another focus model, a title
 * bar naming the webview, and nothing translated past the string it is handed.
 * On the one screen where the product's whole claim is that it will not
 * overwrite your file without asking, the asking was done by something that
 * did not look like the product.
 *
 * Cancel is what focus lands on and what every way out resolves to, because
 * every one of these questions has a destructive answer and a safe one.
 */
function presentConfirmation({
  title,
  message = "",
  confirmLabel,
  alternateLabel,
  danger = false,
}) {
  const modal = $("#confirm-modal");
  const accept = $("#confirm-accept");
  const cancel = $("#confirm-cancel");
  const alternate = $("#confirm-alternate");
  alternate.hidden = !alternateLabel;
  alternate.textContent = alternateLabel || "";
  if (!modal || !accept || !cancel) return Promise.resolve(false);
  $("#confirm-title").textContent = String(title || "");
  $("#confirm-message").textContent = String(message || "");
  accept.textContent = String(confirmLabel || t("confirm"));
  accept.classList.toggle("danger", Boolean(danger));
  accept.classList.toggle("primary", !danger);
  return new Promise((resolve) => {
    let answer = false;
    const finish = (value) => {
      answer = value;
      modalManager.close(modal);
    };
    const onAccept = () => finish(true);
    const onCancel = () => finish(false);
    const onAlternate = () => finish("alternate");
    alternate.addEventListener("click", onAlternate);
    accept.addEventListener("click", onAccept);
    cancel.addEventListener("click", onCancel);
    modalManager.open(modal, {
      initialFocus: "#confirm-cancel",
      onClose: () => {
        accept.removeEventListener("click", onAccept);
        cancel.removeEventListener("click", onCancel);
        alternate.removeEventListener("click", onAlternate);
        alternate.hidden = true;
        resolve(answer);
      },
    });
  });
}

/**
 * Write a label that may be wider than the box it is written into.
 *
 * Eighteen places in the workbench truncate with `text-overflow: ellipsis`,
 * and most of them hold a value the user needs whole: the path of the open
 * document, a chapter's file, a citation's title, a search hit's line. An
 * ellipsis with nothing behind it is a value that cannot be got at. The whole
 * string goes on the element's own `title`, which is where a pointer looks
 * and what a screen reader reads after the visible text.
 */
function setTruncatableText(element, value) {
  if (!element) return;
  const text = String(value ?? "");
  element.textContent = text;
  if (text) element.title = text;
  else element.removeAttribute("title");
}

/**
 * Show whether the active document is on the Library shelf. Opening a file
 * does not put it there; the header's Library button and the document menu
 * add it, change how it appears there, or take it off again.
 */
function renderLibraryMembership() {
  const model = activeDocument();
  const member = Boolean(model && library.entryFor(model));
  const trigger = $("#workspace-library");
  const label = t(member ? "libraryMemberHelp" : "libraryAdd");
  trigger.dataset.member = String(member);
  trigger.title = label;
  trigger.setAttribute("aria-label", label);
  trigger.disabled = !model;
  const manage = $("#workspace-library-manage");
  manage.querySelector("span").textContent = t(member ? "libraryEdit" : "libraryAdd");
  manage.disabled = !model;
  $("#workspace-library-remove").hidden = !member;
}

function manageLibraryEntry(returnFocus) {
  const model = activeDocument();
  $("#document-actions-menu").open = false;
  if (!model) return;
  library.manage(model, {
    restore: () => $(returnFocus)?.focus(),
    done: (outcome) => {
      renderWorkspace();
      persistSession();
      const message = { added: "libraryAdded", removed: "shelfRemoved" }[outcome];
      toast(t(message || "libraryUpdated"), "success");
    },
  });
}

async function removeFromLibrary() {
  const model = activeDocument();
  $("#document-actions-menu").open = false;
  if (!model || !(await library.remove(model))) return;
  renderWorkspace();
  persistSession();
  toast(t("shelfRemoved"), "success");
  $("#document-actions-menu > summary")?.focus();
}

function renderWorkspace() {
  const model = activeDocument();
  library.render();
  renderLibraryMembership();
  $("#workspace-empty-title").textContent = t("shelfTitle");
  $("#shelf-resume-fields").hidden =
    !model ||
    (model.libraryType !== "resume" && (model.kind !== "json" || !resumeData(model.content)));
  $("#shelf-resume-fields").disabled = !documentEditable();
  renderDocumentTabs();
  requestAnimationFrame(revealActiveTab);
  const editor = currentEditor();
  editor.retainDocuments?.(state.documents.map((document) => document.id));
  renderProjectWorkspace();
  renderBookWorkspace();
  if (!model) {
    newTabPage.render();
    closeFind({ restoreFocus: false });
    if (editor.setDocument) editor.setDocument(null, "");
    else editor.value = "";
    editor.disabled = true;
    setTruncatableText($("#editor-title"), t("untitled"));
    setTruncatableText($("#editor-path"), "");
    renderOutline(null);
    renderCitations(null);
    renderProblems(null);
    updateAuthoringMode(null);
    applyViewMode();
    renderPreviewMessage(t("previewEmpty"));
    return;
  }
  editor.disabled = model.readOnly;
  updateAuthoringMode(model);
  // The adapter owns each document's undo history, selection and scroll.
  // Initial selection is applied only when the adapter sees this ID first.
  const editorContent =
    model.kind === "json" ? model.content.replace(/\r\n?/g, "\n") : model.content;
  if (editor.setDocument)
    editor.setDocument(model.id, editorContent, {
      initialSelection: isNoteModel(model) ? 0 : bodyStartOffset(model.content),
      kind: isMarkdownModel(model) ? "markdown" : "text",
    });
  else if (editor.value !== editorContent) editor.value = editorContent;
  if (!$("#find-bar").classList.contains("hidden")) updateFindMatches();
  else editorAdapter?.setSearchMatches?.();
  setTruncatableText($("#editor-title"), model.title);
  setTruncatableText($("#editor-path"), model.path || t("untitled"));
  setSaveState(model.saveState || (documentDirty(model) ? "dirty" : "saved"));
  updateLineGutter();
  updateEditorMetrics();
  renderOutline(isMarkdownModel(model) ? model : null);
  if (isMarkdownModel(model)) loadFrontMatterForm(model);
  renderCitations(isMarkdownModel(model) ? model : null);
  renderProblems(model);
  applyViewMode();
  renderPreview(model);
}

/** A Sheet stores Markdown as decoded cell strings rather than raw JSON escapes. */
function imageSourcesForDocument(model) {
  if (model.libraryType !== "sheet") return documentImageSources(model.content);
  const pages = sheetData(model.content)?.pages;
  if (!Array.isArray(pages)) return [];
  const sources = new Set();
  for (const page of pages) {
    if (!Array.isArray(page?.cells)) continue;
    for (const cell of page.cells) {
      for (const source of documentImageSources(cell?.markdown)) {
        sources.add(source);
        if (sources.size === 4096) return [...sources];
      }
    }
  }
  return [...sources];
}

/**
 * Let the webview read images from a document's own directory.
 *
 * Grant the native scope's bounded set of local images before widgets load.
 */
async function allowDocumentImages(model) {
  if (!model?.path || isNoteModel(model)) return;
  const path = model.path;
  const sources = imageSourcesForDocument(model);
  try {
    await invoke("allow_document_images", { path, sources });
    if (model.path === path) {
      documentImageScopes.set(model, { path, sources: new Set(sources) });
      if (activeDocument() === model) {
        editorAdapter?.refreshAssets?.();
        sheetView.refreshAssets?.();
      }
    }
  } catch {
    // Images stay as Markdown text; nothing else about the document changes.
  }
}

function scheduleDocumentImages(model) {
  clearTimeout(imageScopeTimer);
  if (!model?.path) return;
  imageScopeTimer = setTimeout(() => {
    if (!state.documents.includes(model)) return;
    const granted = documentImageScopes.get(model);
    const sources = imageSourcesForDocument(model);
    if (
      granted?.path === model.path &&
      sources.length === granted.sources.size &&
      sources.every((source) => granted.sources.has(source))
    )
      return;
    void allowDocumentImages(model);
  }, 220);
}

async function activateDocument(id, { focus = "editor" } = {}) {
  const model = state.documents.find((document) => document.id === id);
  if (!model) return;
  if (state.activeDocumentId !== id && !commitAuthoringDrafts()) return;
  closeTabPopup();
  toggleHeadingMenu(false);
  toggleInsertMenu(false);
  toggleFormatOverflowMenu(false);
  const sequence = ++state.documentActivationSequence;
  await allowDocumentImages(model);
  if (sequence !== state.documentActivationSequence || !state.documents.includes(model)) return;
  if (state.activeDocumentId !== id && !commitAuthoringDrafts()) return;
  state.activeDocumentId = id;
  if (focus !== "background") showView("workspace");
  state.validationSequence += 1;
  state.assetSequence += 1;
  state.bibliographySequence += 1;
  persistSession();
  renderWorkspace();
  if (focus === "background") return;
  if (offerRecovery(model)) return;
  if (focus === "tab") {
    const tab = $$(".document-tab").find((element) => element.dataset.documentId === id);
    tab?.querySelector(".tab-activate")?.focus({ preventScroll: true });
  } else focusDocument();
  schedulePreview(80, { entering: true });
  if (model.path) refreshAssets();
}

function createUntitledDocument() {
  return activateNewDraft(createDocument({ content: "" }));
}

/**
 * A draft of one of the Library's types, kept for recovery from the start so it
 * stays on the Library shelf as a draft until it is saved. The Library's New
 * document and the new tab both start documents here.
 */
function createTypedDraft(type) {
  const seed = draftFor(type, t);
  const model = createDocument({ kind: seed.kind, content: seed.content });
  model.title = seed.title;
  model.libraryType = type;
  if (type === "sheet" || type === "resume") model.viewMode = "write";
  const recovery = saveRecovery(model);
  if (!recovery.ok) toast(t("shelfWriteError"), "error");
  return model;
}

/**
 * Show the new tab page in place of the selected document. The page is the
 * workspace with nothing selected; opening or starting a document from it
 * fills its place, and closing it returns to the document it was opened from.
 */
function openNewTab() {
  if (activeDocument()) {
    if (!commitAuthoringDrafts()) return;
    state.newTabReturnId = state.activeDocumentId;
    state.activeDocumentId = null;
    state.documentActivationSequence += 1;
  }
  showView("workspace");
  renderWorkspace();
  newTabPage.focus();
}

async function closeNewTab() {
  const tabs = orderedTabs();
  const back = tabs.find((model) => model.id === state.newTabReturnId) ?? tabs.at(-1);
  state.newTabReturnId = null;
  if (back) await activateDocument(back.id, { focus: "tab" });
  else {
    showView("library");
    library.focusNew();
  }
}

function activateNewDraft(model) {
  if (!commitAuthoringDrafts()) return null;
  state.documentActivationSequence += 1;
  state.documents.push(model);
  state.activeDocumentId = model.id;
  showView("workspace");
  renderWorkspace();
  scheduleRecovery();
  schedulePreview(120);
  focusDocument();
  return model;
}

async function importReferenceResumeDraft() {
  if (resumeImportPending) return;
  resumeImportPending = true;
  try {
    const path = await invoke("pick_publication_source");
    if (!path) return;
    const result = /\.json$/i.test(path)
      ? importReferenceResume((await readTextDocument(path)).content)
      : null;
    if (!result) {
      toast(t("resumeImportUnrecognized"), "error");
      return;
    }
    const model = createDocument({ kind: "json", content: result.source });
    model.title = t("resumeImportDraft");
    model.libraryType = "resume";
    model.viewMode = "write";
    const issueKeys = {
      reselectAsset: "resumeImportAsset",
      unsupportedField: "resumeImportField",
      unsupportedLink: "resumeImportLink",
      unsupportedSection: "resumeImportSection",
    };
    model.resumeImportIssues = result.issues
      .slice(0, 12)
      .map(({ code, path }) => t(issueKeys[code]).replace("%s", () => `\u2068${path}\u2069`));
    if (result.issues.length > 12) {
      const remaining = new Intl.NumberFormat(state.locale).format(result.issues.length - 12);
      model.resumeImportIssues.push(t("resumeImportMore").replace("%s", remaining));
    }
    if (activateNewDraft(model)) toast(t("resumeImportSuccess"), "success");
  } catch (error) {
    const errorKeys = {
      duplicateKey: "resumeImportDuplicate",
      invalidJson: "resumeImportInvalid",
      invalidValue: "resumeImportValue",
      size: "resumeImportSize",
    };
    const message =
      error instanceof ReferenceResumeError
        ? t(errorKeys[error.code]).replace("%s", () => `\u2068${error.path}\u2069`)
        : t("resumeImportReadFailed");
    toast(message, "error");
  } finally {
    resumeImportPending = false;
  }
}

async function openAuthoringPaths(paths, { catalogue = true, background = false } = {}) {
  const values = [...new Set((Array.isArray(paths) ? paths : [paths]).filter(Boolean))];
  if (!values.length) return;
  if (!background && !commitAuthoringDrafts()) return null;
  const sequence = ++state.documentActivationSequence;
  let intendedDocument = null;
  for (const path of values) {
    const existing = findDocumentByPath(state.documents, path);
    if (existing) {
      await allowDocumentImages(existing);
      if (state.documents.includes(existing)) {
        if (catalogue) await library.remember(existing);
        intendedDocument = existing;
        if (!background && sequence === state.documentActivationSequence) offerRecovery(existing);
      }
      continue;
    }
    try {
      const key = pathKey(path) || String(path);
      let request = state.documentOpenRequests.get(key);
      if (!request) {
        const readStandalone = isMarkdownPath(path) ? readDocument : readTextDocument;
        request = readStandalone(path).finally(() => state.documentOpenRequests.delete(key));
        state.documentOpenRequests.set(key, request);
      }
      const result = await request;
      const duplicate = findDocumentByPath(state.documents, result.path);
      const model =
        duplicate ||
        createDocument({
          path: result.path,
          content: result.content,
          revision: result.revision,
          readOnly: result.read_only,
          kind: result.kind || (isMarkdownPath(result.path) ? "markdown" : "text"),
        });
      model.libraryType = describe(model, { type: library.typeFor(model.path) })?.type;
      // An opened file is on the shelf only if the author put it there.
      model.libraryMember = library.contains(model.path);
      attachProjectMembership(model, state.project);
      if (!duplicate) state.documents.push(model);
      await allowDocumentImages(model);
      if (state.documents.includes(model)) {
        intendedDocument = model;
      }
      if (catalogue) await library.remember(model);
      saveRecent(model.path);
      if (
        !background &&
        sequence === state.documentActivationSequence &&
        state.documents.includes(model)
      )
        offerRecovery(model);
    } catch (error) {
      toast(errorText(error), "error");
    }
  }
  // Keep the owner of the visible buffer unchanged throughout every file read
  // and scope grant, including when several files are opened together.
  if (
    sequence === state.documentActivationSequence &&
    state.documents.includes(intendedDocument) &&
    (activeDocument() === intendedDocument || commitAuthoringDrafts())
  ) {
    state.activeDocumentId = intendedDocument.id;
    if (!background) showView("workspace");
    state.validationSequence += 1;
    state.assetSequence += 1;
    state.bibliographySequence += 1;
  }
  persistSession();
  renderWorkspace();
  if (!background) {
    schedulePreview(120);
    refreshAssets();
  }
  return sequence === state.documentActivationSequence ? intendedDocument : null;
}

async function chooseAuthoringFiles() {
  try {
    const paths = await invoke("pick_markdown_files");
    await openAuthoringPaths(paths || []);
  } catch (error) {
    toast(errorText(error), "error");
  }
}

async function openProjectRelativeFile(relativePath, { line = null, column = 1 } = {}) {
  const projectPath = state.project?.path;
  const projectGeneration = state.projectGeneration;
  if (!projectPath || !commitAuthoringDrafts()) return;
  const sequence = ++state.documentActivationSequence;
  try {
    const requestKey = `${projectGeneration}:${relativePath}`;
    let request = state.projectFileRequests.get(requestKey);
    if (!request) {
      request = readProjectFile(projectPath, relativePath).finally(() =>
        state.projectFileRequests.delete(requestKey),
      );
      state.projectFileRequests.set(requestKey, request);
    }
    const result = await request;
    if (state.project?.path !== projectPath || state.projectGeneration !== projectGeneration)
      return;
    if (sequence !== state.documentActivationSequence) return;
    const existing = findDocumentByPath(state.documents, result.absolute_path);
    let model = existing;
    const file = state.project.files?.find(
      (item) => item.path === result.path || item.path === relativePath,
    );
    const kind = result.kind || file?.kind || "text";
    if (!model) {
      model = createDocument({
        path: result.absolute_path,
        content: result.content,
        revision: result.revision,
        readOnly: result.read_only,
        kind,
      });
      model.libraryMember = library.contains(model.path);
      state.documents.push(model);
    }
    await allowDocumentImages(model);
    if (
      sequence !== state.documentActivationSequence ||
      !state.documents.includes(model) ||
      state.project?.path !== projectPath ||
      state.projectGeneration !== projectGeneration
    )
      return;
    if (activeDocument() !== model && !commitAuthoringDrafts()) return;
    // Recheck unsaved edits after the asynchronous grant. An existing document
    // may still be visible and editable while this request is pending.
    if (existing && result.content !== model.savedContent) {
      if (documentDirty(model)) {
        state.activeDocumentId = model.id;
        renderWorkspace();
        toast(t("projectFileConflict"), "error");
        return;
      }
      updateDocumentContent(model, result.content);
      markDocumentSaved(
        model,
        {
          path: result.absolute_path,
          revision: result.revision,
          read_only: result.read_only,
        },
        result.content,
      );
    }
    model.kind = kind;
    model.projectPath = projectPath;
    model.projectRelativePath = result.path;
    model.projectSha256 = result.sha256;
    state.activeDocumentId = model.id;
    showView("workspace");
    renderWorkspace();
    persistSession();
    schedulePreview(80);
    if (line) queueMicrotask(() => goToLine(line, column));
  } catch (error) {
    toast(errorText(error), "error");
  }
}

function applyProjectPayload(payload) {
  const project = payload?.project || payload;
  if (!project?.path) return null;
  if (pathKey(project.path) !== pathKey(state.project?.path)) {
    invalidateBookTaskForProjectChange();
    state.bookOutputPath = null;
  }
  applyProjectSession(state, project);
  persistSession();
  renderProjectWorkspace();
  renderBookWorkspace();
  renderProblems(activeDocument());
  return project;
}

function clearProjectState() {
  const bookHandoff = invalidateBookTaskForProjectChange();
  const searchHandoff = cancelActiveProjectSearch({ announce: false });
  resetProjectSession(state);
  updateAuthoringMode(activeDocument());
  persistSession();
  renderProjectWorkspace();
  renderBookWorkspace();
  renderCitations(activeDocument());
  renderProblems(activeDocument());
  renderWorkspace();
  void refreshAssets();
  return Promise.allSettled([bookHandoff, searchHandoff]);
}

function closeActiveProject() {
  if (!state.project?.path) return;
  const projectName = state.project.name || t("projectWorkspace");
  // Detach the UI and preserve open documents immediately. Search/book
  // cancellation can take a round trip through the engine, but a project
  // close should never feel like a hung command while that handoff completes.
  const cleanup = clearProjectState();
  showView("workspace");
  activateSidebar("project", { reveal: false });
  if (workspacePaneOpen("sidebar")) $("#sidebar-open-project")?.focus({ preventScroll: true });
  else focusDocument();
  toast(`${t("projectClosed")}: ${projectName}`, "success");
  return cleanup;
}

function renderBookWorkspace() {
  const book = bookProject();
  const empty = $("#book-empty");
  const tools = $("#book-tools");
  const list = $("#book-chapter-list");
  if (!empty || !tools || !list) return;
  const enabled = Boolean(book);
  empty.classList.toggle("hidden", enabled);
  tools.classList.toggle("hidden", !enabled);
  $("#close-book-project").hidden = !enabled;
  $("#book-chapter-count").textContent = String(book?.chapter_count || 0);
  list.replaceChildren();
  if (!book) {
    syncBookOperationControls();
    return;
  }
  $("#book-project-title").textContent = book.title || state.project.name || t("bookProject");
  $("#book-output-path").textContent = book.output || "dist/book.pdf";
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const activeRelativePath = activeDocument()?.projectRelativePath || null;
  const activeIndex = chapters.findIndex((chapter) => chapter.path === activeRelativePath);
  $("#book-summary-chapters").textContent = String(chapters.length);
  $("#book-current-chapter").textContent =
    activeIndex >= 0 ? `${activeIndex + 1}/${chapters.length}` : "—";
  list.replaceChildren(
    ...chapters.map((chapter, index) => bookChapterRow(chapter, index, chapters)),
  );
  renderBookOutputResult();
  syncBookOperationControls();
}

function bibliographyEntryAuthors(entry) {
  const authors = Array.isArray(entry?.authors) ? entry.authors : [];
  return authors
    .map((author) => author.display || [author.family, author.given].filter(Boolean).join(", "))
    .filter(Boolean)
    .join("; ");
}

function renderBibliographyEntries(entries, usedKeys = []) {
  state.bibliographyEntries = Array.isArray(entries) ? entries : [];
  const list = $("#citation-list");
  list.replaceChildren();
  $("#citation-count").textContent = String(state.bibliographyEntries.length);
  if (!state.bibliographyEntries.length) {
    list.innerHTML = `<div class="tool-empty">${t(state.project ? "noBibliography" : "noCitations")}</div>`;
    return;
  }
  for (const entry of state.bibliographyEntries) {
    const key = entry.key || entry.id;
    if (!key) continue;
    const cited = usedKeys.includes(key);
    const row = document.createElement("div");
    row.className = "tool-item citation-entry";
    row.dataset.cited = String(cited);
    row.innerHTML = `<span class="citation-key"></span><span class="citation-body"><strong></strong><small></small></span><span class="citation-state"></span><button class="citation-insert" type="button"></button>`;
    row.querySelector(".citation-key").textContent = `@${key}`;
    setTruncatableText(row.querySelector("strong"), entry.title || key);
    row.querySelector("small").textContent = [bibliographyEntryAuthors(entry), entry.year]
      .filter(Boolean)
      .join(" · ");
    row.querySelector(".citation-state").textContent = t(cited ? "cited" : "uncited");
    const insert = row.querySelector(".citation-insert");
    insert.textContent = t("insert");
    insert.title = t("insertCitation");
    insert.addEventListener("click", () => insertAtCursor(`[@${key}]`));
    list.append(row);
  }
}

async function refreshBibliography() {
  const model = activeDocument();
  const used = extractCitationKeys(model?.content || "");
  if (!state.project?.path || model?.projectPath !== state.project.path) {
    renderCitations(model);
    return;
  }
  const sequence = ++state.bibliographySequence;
  const context = requestContext(model);
  const projectPath = state.project.path;
  try {
    const result = await bibliographyIndex({
      projectPath,
      query: $("#citation-search").value.trim(),
      citedKeys: used,
      maxResults: 500,
    });
    if (sequence !== state.bibliographySequence || !contextIsCurrent(context)) return;
    renderBibliographyEntries(result.entries, used);
    if (model) {
      model.bibliographyDiagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
      renderProblems(model);
    }
  } catch (error) {
    if (sequence !== state.bibliographySequence || !contextIsCurrent(context)) return;
    toast(errorText(error), "error");
  }
}

function offerRecovery(model) {
  if (!model.path || documentDirty(model)) return false;
  if (
    state.pendingRecovery?.model === model ||
    state.recoveryQueue.some((item) => item.model === model)
  )
    return true;
  const recovery = recoveryForPath(model.path);
  if (!recovery || recovery.content === model.content) return false;
  showRecovery(model, recovery);
  return true;
}

function showRecovery(model, recovery) {
  const item = { model, recovery };
  if (state.pendingRecovery) {
    state.recoveryQueue.push(item);
    return;
  }
  state.pendingRecovery = item;
  $("#recovery-message").textContent =
    `${t("recoveryMessage")} ${formatMoment(recovery.updatedAt)}`;
  modalManager.open($("#recovery-modal"), {
    initialFocus: "#restore-recovery",
    escape: false,
  });
}

function resolveRecovery(restore) {
  const pending = state.pendingRecovery;
  if (!pending) return;
  if (restore) updateDocumentContent(pending.model, pending.recovery.content);
  else removeRecovery(pending.recovery.key);
  state.pendingRecovery = null;
  modalManager.close($("#recovery-modal"));
  activateDocument(pending.model.id);
  const next = state.recoveryQueue.shift();
  if (next) showRecovery(next.model, next.recovery);
}

function onEditorInput(content = currentEditor().value) {
  const model = activeDocument();
  if (!model) return;
  const wasDirty = documentDirty(model);
  updateDocumentContent(model, content);
  if (!isNoteModel(model)) scheduleDocumentImages(model);
  if (!$("#find-bar").classList.contains("hidden")) updateFindMatches();
  state.validationSequence += 1;
  state.bibliographySequence += 1;
  model.diagnostics = [];
  model.bibliographyDiagnostics = [];
  renderProblems(model);
  if (model.saveState !== "saving") model.saveState = null;
  const dirty = documentDirty(model);
  setSaveState(model.saveState || (dirty ? "dirty" : "saved"));
  if (visibleStructuredView) {
    if (wasDirty !== dirty) renderDocumentTabs();
    scheduleStructuredMetrics();
  } else {
    renderDocumentTabs();
    renderOutline(isNoteModel(model) ? null : model);
    renderCitations(isNoteModel(model) ? null : model);
    updateLineGutter();
    updateEditorMetrics();
    schedulePreview();
  }
  scheduleRecovery();
}

function renderContentStatus() {
  const model = activeDocument();
  const needsRefresh = Boolean(
    !state.preferences.autoPreview &&
    model?.preview &&
    model.previewContentVersion !== model.contentVersion,
  );
  const label = needsRefresh ? t("contentPreviewStale") : "";
  for (const status of $$("[data-content-status]")) {
    if (status.textContent !== label) status.textContent = label;
    status.dataset.stale = String(needsRefresh);
  }
}

function schedulePreview(delay = 650, { entering = false } = {}) {
  // Retire whatever is on screen or in flight: its result is already stale.
  state.previewSequence += 1;
  clearTimeout(state.previewTimer);
  const model = activeDocument();
  renderContentStatus();
  if (!contentViewVisible()) return;
  if (!model || !isMarkdownModel(model) || !model.content.trim()) {
    if (model) model.preview = null;
    renderPreview(model);
    $("#preview-loading")?.classList.add("hidden");
    $("#reading-loading")?.classList.add("hidden");
    return;
  }
  // Opening a content view is an explicit request for the current document.
  // Pausing only stops subsequent typing updates in either visible surface.
  if (!state.preferences.autoPreview && !entering && model.preview) {
    $("#preview-loading")?.classList.add("hidden");
    $("#reading-loading")?.classList.add("hidden");
    return;
  }
  renderPreview(model);
  state.previewTimer = setTimeout(() => void refreshPreview(), delay);
}

function previewOptions() {
  // The engine already applies project configuration and the buffer's front matter.
  // Keeping request overrides sparse preserves that documented precedence.
  return {};
}

function renderPreviewMessage(title, detail = "") {
  document.body.classList.remove("book-preview-mode");
  const container = $("#preview-document");
  const message = document.createElement("div");
  message.className = "empty-preview";
  const heading = document.createElement("strong");
  heading.textContent = String(title || "");
  message.append(heading);
  if (detail) {
    const description = document.createElement("small");
    description.textContent = String(detail);
    message.append(description);
  }
  container.replaceChildren(message);
  $("#reading-document")?.replaceChildren(message.cloneNode(true));
}

const readingScroll = new Map();
let readingDocumentId = null;

let pendingReadingLine = null;
let pendingMarkdownLinkNavigation = null;
let markdownLinkSequence = 0;

function applyPendingMarkdownLinkNavigation(container, model, { announceMissing = false } = {}) {
  const pending = pendingMarkdownLinkNavigation;
  if (!pending || !model?.path || pathKey(model.path) !== pending.pathKey) return false;
  if (!pending.fragment) {
    pendingMarkdownLinkNavigation = null;
    return true;
  }
  const target = [...container.querySelectorAll("[data-preview-source-id]")].find(
    (element) => element.dataset.previewSourceId === pending.fragment,
  );
  if (!target) {
    if (announceMissing) {
      pendingMarkdownLinkNavigation = null;
      toast(t("linkedHeadingMissing"), "warning");
    }
    return false;
  }
  pendingMarkdownLinkNavigation = null;
  target.scrollIntoView({ block: "start", behavior: "smooth" });
  if (effectiveViewMode() !== "read") {
    const line = Number(target.dataset.sourceLine);
    if (line > 0) goToLine(line);
  }
  return true;
}

function contentAnchors(container, model) {
  const frame = container.getBoundingClientRect();
  const anchors = [{ line: 1, top: 0 }];
  for (const heading of container.querySelectorAll(
    "h1[data-source-line],h2[data-source-line],h3[data-source-line],h4[data-source-line],h5[data-source-line],h6[data-source-line]",
  )) {
    const line = Number(heading.dataset.sourceLine);
    if (line > anchors.at(-1).line)
      anchors.push({
        line,
        top: heading.getBoundingClientRect().top - frame.top + container.scrollTop,
      });
  }
  anchors.push({ line: model.content.split("\n").length + 1, top: container.scrollHeight });
  return anchors;
}

function readingSourceLine() {
  const container = $("#reading-document");
  const model = activeDocument();
  return model && container
    ? Math.round(
        interpolatePosition(contentAnchors(container, model), container.scrollTop, "top", "line"),
      )
    : 1;
}

function renderReading(model) {
  if (effectiveViewMode() !== "read") return;
  const container = $("#reading-document");
  if (!container) return;
  if (readingDocumentId !== model?.id) {
    readingDocumentId = model?.id || null;
    for (const id of readingScroll.keys()) {
      if (!state.documents.some((item) => item.id === id)) readingScroll.delete(id);
    }
    container.scrollTop = readingScroll.get(readingDocumentId) || 0;
  }
  if (!model?.preview) {
    container.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "empty-preview";
    empty.textContent = model?.content.trim() ? t("renderingPreview") : t("previewEmpty");
    container.append(empty);
    return;
  }
  const previousScroll = readingScroll.get(model.id) ?? container.scrollTop;
  const payload = model.preview;
  mountDocumentContent(container, payload, {
    sanitize: safePreviewHtml,
    prefix: "reading-",
    sourceEntries: previewSourceEntries(model),
    onlineImages: onlineImageOptions(model),
    blockedImageLabel: (reason) =>
      t(reason === "remote" ? "remoteImageNotLoaded" : "imageBlockedOrMissing"),
  });
  container.scrollTop = previousScroll;
  applyPendingMarkdownLinkNavigation(container, model);
  const current = () => activeDocument()?.id === model.id && model.preview === payload;
  return typesetPreviewMath(container, {
    isCurrent: current,
    errorLabel: t("previewMathFailed"),
  }).then(() => {
    if (current() && pendingReadingLine?.id === model.id) {
      container.scrollTop = interpolatePosition(
        contentAnchors(container, model),
        pendingReadingLine.line,
      );
      pendingReadingLine = null;
    }
  });
}

function previewSourceEntries(model = activeDocument()) {
  const entries = Array.isArray(model?.preview?.source_map)
    ? model.preview.source_map
    : Array.isArray(model?.preview?.document?.source_map)
      ? model.preview.document.source_map
      : [];
  return entries
    .map((entry) => ({
      id: String(entry.id || ""),
      line: Number(entry.line) || 0,
      level: Number(entry.level) || 0,
      title: String(entry.title || ""),
    }))
    .filter((entry) => entry.id && entry.line > 0)
    .sort((left, right) => left.line - right.line);
}

function syncPreviewToEditorLine(line, { center = false } = {}) {
  const container = $("#preview-document");
  const entries = previewSourceEntries();
  if (!container || !entries.length) return;
  let active = entries[0];
  for (const entry of entries) {
    if (entry.line > line) break;
    active = entry;
  }
  const target =
    container.querySelector(`#${CSS.escape(`preview-${active.id}`)}`) ||
    container.querySelector(`[data-source-line="${active.line}"]`);
  if (!target) return;
  if (!target.classList.contains("source-active")) {
    container.querySelector(".source-active")?.classList.remove("source-active");
    target.classList.add("source-active");
  }
  if (center && !state.previewSyncing) {
    state.previewSyncing = true;
    const frame = container.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    container.scrollTo({
      top: container.scrollTop + rect.top - frame.top - (frame.height - rect.height) / 2,
      behavior: "smooth",
    });
    setTimeout(() => {
      state.previewSyncing = false;
    }, 180);
  }
}

function syncPreviewFromEditorScroll(scrollTop) {
  const editorElement = editorAdapter?.element || $("#markdown-editor");
  if (!editorElement || state.previewSyncing || !contentViewVisible()) return;
  // Wrapped rows and Markdown widgets do not correspond one-for-one with
  // source lines. The textarea fallback has no measured document map.
  const lineHeight = Number.parseFloat(getComputedStyle(editorElement).lineHeight) || 24;
  const visibleLine =
    editorAdapter?.firstVisibleLine?.() ??
    Math.max(1, Math.floor((Number(scrollTop) || 0) / lineHeight) + 1);
  syncPreviewToEditorLine(visibleLine);
}

function renderPreview(model) {
  renderContentStatus();
  if (effectiveViewMode() === "read") return renderReading(model);
  if (!contentViewVisible()) return;
  const container = $("#preview-document");
  if (!model?.preview) {
    renderPreviewMessage(t(model?.content.trim() ? "renderingPreview" : "previewEmpty"));
    return;
  }
  const payload = model.preview;
  mountDocumentContent(container, payload, {
    sanitize: safePreviewHtml,
    sourceEntries: previewSourceEntries(model),
    onlineImages: onlineImageOptions(model),
    onSourceJump: (line) => goToLine(line),
    sourceJumpLabel: (line) => `${t("goToSourceLine")} ${line}`,
    blockedImageLabel: (reason) =>
      t(reason === "remote" ? "remoteImageNotLoaded" : "imageBlockedOrMissing"),
  });
  syncPreviewFromEditorScroll(currentEditor().scrollTop || 0);
  applyPendingMarkdownLinkNavigation(container, model);
  return typesetPreviewMath(container, {
    isCurrent: () => activeDocument()?.id === model.id && model.preview === payload,
    errorLabel: t("previewMathFailed"),
  });
}

async function activateMarkdownDocumentLink(event) {
  const link = event.target?.closest?.("a[data-mardas-markdown-href]");
  const container = event.currentTarget;
  if (!link || !container?.contains(link)) return;
  event.preventDefault();
  if (link.dataset.opening === "true") return;
  const model = activeDocument();
  if (!model?.path || !isMarkdownModel(model)) {
    toast(t("linkedMarkdownNeedsSave"), "warning");
    return;
  }
  const sequence = ++markdownLinkSequence;
  link.dataset.opening = "true";
  const projectPath =
    model.projectPath &&
    state.project?.path &&
    pathKey(model.projectPath) === pathKey(state.project.path)
      ? state.project.path
      : undefined;
  try {
    const resolved = await resolveMarkdownLink(
      model.path,
      link.dataset.mardasMarkdownHref,
      projectPath,
    );
    if (sequence !== markdownLinkSequence || activeDocument()?.id !== model.id) return;
    pendingMarkdownLinkNavigation = {
      pathKey: pathKey(resolved.path),
      fragment: String(resolved.fragment || ""),
      sequence,
    };
    if (pathKey(resolved.path) === pathKey(model.path)) {
      if (!applyPendingMarkdownLinkNavigation(container, model)) {
        await refreshPreview();
        if (sequence !== markdownLinkSequence || activeDocument()?.id !== model.id) return;
        applyPendingMarkdownLinkNavigation(container, model, { announceMissing: true });
      }
      return;
    }

    if (container.id === "book-review-document") {
      modalManager.close($("#book-review-modal"));
    }
    if (projectPath && resolved.relative_path) {
      await openProjectRelativeFile(resolved.relative_path);
    } else {
      const existing = findDocumentByPath(state.documents, resolved.path);
      if (existing) await activateDocument(existing.id);
      else await openAuthoringPaths([resolved.path]);
    }
    if (sequence !== markdownLinkSequence) return;
    const targetDocument = activeDocument();
    if (!targetDocument?.path || pathKey(targetDocument.path) !== pathKey(resolved.path)) {
      pendingMarkdownLinkNavigation = null;
      return;
    }
    if (resolved.fragment) {
      await refreshPreview();
      if (sequence !== markdownLinkSequence || activeDocument()?.id !== targetDocument.id) return;
      const targetContainer =
        effectiveViewMode() === "read" ? $("#reading-document") : $("#preview-document");
      applyPendingMarkdownLinkNavigation(targetContainer, targetDocument, {
        announceMissing: true,
      });
    } else {
      pendingMarkdownLinkNavigation = null;
    }
  } catch (error) {
    if (sequence !== markdownLinkSequence) return;
    pendingMarkdownLinkNavigation = null;
    const payload = errorPayload(error);
    const code = payload?.application_code || payload?.data?.application_code || payload?.code;
    toast(
      code === "MARDAS-LINK-NOT-FOUND"
        ? t("linkedMarkdownMissing")
        : t("linkedMarkdownUnavailable"),
      "warning",
    );
  } finally {
    delete link.dataset.opening;
  }
}

/**
 * Redraw the authoring preview, one at a time.
 *
 * Same engine, same single job slot as the export preview: a second preview
 * sent while one is still composing is refused, and the refusal reached the
 * reader as "Preview could not be generated" over a healthy document. Typing
 * during a slow render is the ordinary way to hit that.
 */
const writePreviewFlight = createSingleFlight(() => drawWritePreview());

function refreshPreview() {
  return writePreviewFlight.run();
}

async function drawWritePreview() {
  const sequence = ++state.previewSequence;
  const model = activeDocument();
  if (!model || !isMarkdownModel(model) || !model.content.trim()) {
    if (model) model.preview = null;
    renderPreview(model);
    return;
  }
  const context = requestContext(model);
  $("#preview-loading").classList.remove("hidden");
  $("#reading-loading")?.classList.remove("hidden");
  try {
    await previewExit;
    if (sequence !== state.previewSequence || !contextIsCurrent(context)) return;
    const result = await previewDocumentText({
      path: model.path,
      content: model.content,
      options: previewOptions(),
    });
    if (sequence !== state.previewSequence || !contextIsCurrent(context)) return;
    model.preview = result;
    model.previewContentVersion = model.contentVersion;
    model.diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
    // Local typesetting must not retain the engine's single-flight slot.
    // Opening another document while MathJax starts still needs a new payload.
    void renderPreview(model);
    renderCitations(model);
    renderProblems(model);
    renderContentStatus();
  } catch (error) {
    if (sequence !== state.previewSequence || !contextIsCurrent(context)) return;
    const payload = errorPayload(error);
    model.diagnostics = payload?.details?.diagnostics || payload?.diagnostics || [];
    renderProblems(model);
    renderPreviewMessage(t("previewFailed"), errorText(error));
  } finally {
    if (sequence === state.previewSequence) {
      $("#preview-loading").classList.add("hidden");
      $("#reading-loading")?.classList.add("hidden");
    }
  }
}

async function validateActiveDocument() {
  const model = activeDocument();
  if (!model || !isMarkdownModel(model)) return;
  const sequence = ++state.validationSequence;
  const context = requestContext(model);
  try {
    const result = await validateDocumentText({
      path: model.path,
      content: model.content,
      options: previewOptions(),
    });
    if (sequence !== state.validationSequence || !contextIsCurrent(context)) return;
    model.diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
    model.validationContentVersion = model.contentVersion;
    renderProblems(model);
    activateSidebar("problems");
    toast(result.ok ? t("validMessage") : t("invalidMessage"), result.ok ? "success" : "error");
  } catch (error) {
    if (sequence !== state.validationSequence || !contextIsCurrent(context)) return;
    toast(errorText(error), "error");
  }
}

async function refreshAssets() {
  const model = activeDocument();
  if (!model?.path) {
    renderAssets([]);
    return;
  }
  const sequence = ++state.assetSequence;
  const context = requestContext(model);
  try {
    const result = await listDocumentAssets(model.path);
    if (sequence !== state.assetSequence || !contextIsCurrent(context, { requireContent: false }))
      return;
    await allowDocumentImages(model);
    if (sequence !== state.assetSequence || !contextIsCurrent(context, { requireContent: false }))
      return;
    renderAssets(Array.isArray(result.assets) ? result.assets : []);
  } catch (error) {
    if (sequence !== state.assetSequence || !contextIsCurrent(context, { requireContent: false }))
      return;
    renderAssets([]);
    toast(errorText(error), "error");
  }
}

async function importAsset() {
  if (!documentEditable()) return;
  const model = activeDocument();
  if (!model?.path || !isMarkdownModel(model)) {
    toast(t("saveBeforeAsset"), "error");
    return;
  }
  const context = requestContext(model);
  try {
    const source = await invoke("pick_document_asset");
    if (!documentEditable()) return;
    if (!source) return;
    if (!contextIsCurrent(context, { requireContent: false })) return;
    const asset = await importDocumentAsset(model.path, source);
    if (!contextIsCurrent(context, { requireContent: false })) return;
    await allowDocumentImages(model);
    if (!contextIsCurrent(context, { requireContent: false })) return;
    toast(t("assetImported"), "success");
    insertAssetReference(asset, model);
    await refreshAssets();
  } catch (error) {
    toast(errorText(error), "error");
  }
}

async function importSheetImage() {
  const model = activeDocument();
  if (!documentEditable() || !model?.path) {
    toast(t("saveBeforeAsset"), "error");
    return null;
  }
  const context = requestContext(model);
  const intent = state.documentActivationSequence;
  const current = () =>
    intent === state.documentActivationSequence &&
    documentEditable() &&
    contextIsCurrent(context, { requireContent: false });
  try {
    const source = await invoke("pick_document_asset");
    if (!source || !current()) return null;
    if (!/\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(source)) {
      toast(t("sheetImageType"), "error");
      return null;
    }
    const asset = await importDocumentAsset(model.path, source);
    if (!current()) return null;
    void refreshAssets();
    return asset;
  } catch (error) {
    if (current()) toast(errorText(error), "error");
    return null;
  }
}

async function importResumeAsset() {
  const model = activeDocument();
  if (!model?.path || !documentEditable()) return null;
  const context = requestContext(model);
  const source = await invoke("pick_document_asset");
  if (!source || !contextIsCurrent(context, { requireContent: false }) || !documentEditable())
    return null;
  if (!/\.(?:png|jpe?g)$/i.test(source)) throw new Error("Unsupported résumé image type.");
  const asset = await importDocumentAsset(model.path, source);
  return contextIsCurrent(context, { requireContent: false }) ? asset.relative_path : null;
}

function insertAssetReference(asset, model = activeDocument()) {
  if (!model || activeDocument()?.id !== model.id || !isMarkdownModel(model)) return;
  const extension = String(
    asset.extension || asset.name?.slice(asset.name.lastIndexOf(".")) || "",
  ).toLowerCase();
  const path = asset.relative_path || asset.name;
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif", ".bmp"].includes(extension)) {
    insertAtCursor(`![${asset.name || "Image"}](${path})`);
  } else if (extension === ".bib") {
    let content = upsertFrontMatter(model.content, "bibliography", [path]);
    content = upsertFrontMatter(content, "citations", true);
    applyEditorContent(content);
  }
}

function applySidebarContext() {
  const documentOnly = ["outline", "frontmatter", "assets", "citations"];
  const model = activeDocument();
  let name = state.activeSidebar;
  const independent = Boolean(
    model && state.project && pathKey(model.projectPath) !== pathKey(activeProjectPath()),
  );
  for (const tab of $$("#sidebar-tab-book, #sidebar-tab-project")) tab.disabled = independent;
  if (independent && ["book", "project"].includes(name)) {
    name = isMarkdownModel(model) ? "frontmatter" : "problems";
  } else if (!model && (documentOnly.includes(name) || name === "problems")) {
    name = "project";
  } else if (!isMarkdownModel(model) && documentOnly.includes(name)) {
    name = state.project && !independent ? "project" : "problems";
  }
  for (const button of $$("[data-sidebar]")) {
    const active = button.dataset.sidebar === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  }
  for (const panel of $$("[data-panel]")) {
    const active = panel.dataset.panel === name;
    panel.classList.toggle("active", active);
    panel.setAttribute("aria-hidden", String(!active));
    panel.inert = !active;
  }
  return name;
}

function activateSidebar(name, { reveal = true } = {}) {
  if (name === "outline") {
    activateNavigator("outline");
    return;
  }
  if (reveal && $(`[data-sidebar="${name}"]`)?.disabled) return;
  if (reveal && !workspacePaneOpen("sidebar")) {
    setWorkspacePaneOpen("sidebar", true);
    applyWorkspaceLayout({ persist: !isCompactDrawer("sidebar") });
  }
  state.activeSidebar = name;
  applySidebarContext();
  if (name === "assets") refreshAssets();
  if (name === "frontmatter") loadFrontMatterForm(activeDocument());
  if (name === "project") renderProjectWorkspace();
  if (name === "citations") refreshBibliography();
}

function goToLine(line, column = 1) {
  if (effectiveViewMode() === "read") {
    const target = $("#reading-document")?.querySelector(
      `[data-source-line="${Number(line) || 1}"]`,
    );
    if (target) {
      target.scrollIntoView({ block: "start", behavior: "instant" });
      $("#reading-document")?.focus({ preventScroll: true });
      return;
    }
    setViewMode("source");
  }
  const editor = currentEditor();
  if (editorAdapter) editorAdapter.goToLine(line, column);
  else {
    const lines = editor.value.split("\n");
    let offset = 0;
    for (let index = 0; index < Math.max(0, line - 1); index += 1)
      offset += lines[index].length + 1;
    offset += Math.max(0, column - 1);
    editor.focus();
    editor.setSelectionRange(offset, offset);
  }
  updateEditorMetrics();
  syncPreviewToEditorLine(Number(line) || 1, { center: true });
}

function findSnapshot() {
  return {
    documentId: activeDocument()?.id,
    text: currentEditor().value,
    query: $("#find-query").value,
  };
}

function updateFindMatches(options = {}) {
  const { matches, index } = findSession.refresh(findSnapshot(), options);
  const query = $("#find-query").value;
  const number = new Intl.NumberFormat(state.locale);
  $("#find-count").textContent = matches.length
    ? t("findOrdinal")
        .replace("%s", number.format(index + 1))
        .replace("%s", number.format(matches.length) + (matches.length === 10_000 ? "+" : ""))
    : query
      ? t("noFindResults")
      : t("findPrompt");
  $("#find-bar").dataset.noResults = String(Boolean(query) && !matches.length);
  $("#find-previous").disabled = $("#find-next").disabled = !matches.length;
  const current = matches[index];
  const protectedMatch = current && !replaceableFindRange(current);
  $("#replace-one").disabled = !current || protectedMatch || !documentEditable();
  const protectedCount =
    $("#toggle-replace").getAttribute("aria-expanded") === "true"
      ? matches.filter((match) => !replaceableFindRange(match)).length
      : 0;
  $("#replace-all").disabled = !matches.length || Boolean(protectedCount) || !documentEditable();
  $("#find-scope").textContent = protectedCount
    ? t("findProtectedCount").replace("%s", number.format(protectedCount))
    : t(protectedMatch ? "findProtectedHelp" : "findSourceHelp");
  $("#find-open-source").hidden = !protectedCount;
  editorAdapter?.setSearchMatches?.(matches, index);
  return matches;
}

function selectFindMatch(index, { direction = null } = {}) {
  const snapshot = findSnapshot();
  const match =
    direction === null
      ? findSession.select(snapshot, index)
      : findSession.move(snapshot, direction);
  if (!match) return;
  const editor = currentEditor();
  // Keep typing and Enter/Shift+Enter in the search field. Drawing a result
  // must not steal focus after the first matching character of the query.
  if (editor.selectSearchMatch) editor.selectSearchMatch(match.start, match.end);
  else editor.setSelectionRange(match.start, match.end);
  // The professional editor scrolls the selection into view itself, and knows
  // where a wrapped line actually sits. Only the plain-textarea fallback has to
  // be scrolled by hand — and asking the adapter *object* for a computed style,
  // as this once did, threw before the count below was ever updated, which took
  // find-and-replace navigation down with it.
  if (editorAdapter?.kind !== "codemirror") {
    const element = editorAdapter?.element || $("#markdown-editor");
    const line = editor.value.slice(0, match.start).split("\n").length;
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 24;
    editor.scrollTop = Math.max(0, (line - 4) * lineHeight);
  }
  updateFindMatches();
  updateEditorMetrics();
}

function showFindReplacement(replace) {
  $("#find-replace-row").classList.toggle("hidden", !replace);
  $("#toggle-replace").setAttribute("aria-expanded", String(replace));
}

function openFind({ replace = false } = {}) {
  if (!activeDocument()) return;
  // Search selects the actual Markdown, and replacement requires an explicit
  // visible editing surface rather than changing a hidden reader buffer.
  if (effectiveViewMode() === "read") setViewMode("source");
  $("#find-bar").classList.remove("hidden");
  $("#format-find").setAttribute("aria-expanded", "true");
  $("#note-find").setAttribute("aria-expanded", "true");
  showFindReplacement(replace);
  const editor = currentEditor();
  const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
  if (selected && !selected.includes("\n")) $("#find-query").value = selected;
  updateFindMatches({ reset: true });
  $("#find-query").focus();
  $("#find-query").select();
}

function closeFind({ restoreFocus = true } = {}) {
  $("#find-bar").classList.add("hidden");
  $("#format-find").setAttribute("aria-expanded", "false");
  $("#note-find").setAttribute("aria-expanded", "false");
  findSession.clear();
  editorAdapter?.setSearchMatches?.();
  if (restoreFocus) focusDocument();
}

function moveFind(direction) {
  selectFindMatch(null, { direction });
}

function replaceableFindRange({ start, end }) {
  if (!isMarkdownModel(activeDocument()) || effectiveViewMode() === "source") return true;
  return editorAdapter?.canReplaceVisualRange?.(start, end) === true;
}

function replaceCurrentMatch() {
  if (!documentEditable()) return;
  const previousFocus = document.activeElement?.matches?.("#find-query,#replace-query")
    ? document.activeElement
    : null;
  const editor = currentEditor();
  const match = findSession.current(findSnapshot());
  if (!match || !replaceableFindRange(match)) return;
  const replacement = $("#replace-query").value;
  applyEditorResult(replaceSelection(editor.value, match.start, match.end, replacement));
  updateFindMatches({ anchor: match.start + replacement.length });
  const { index } = findSession.refresh(findSnapshot());
  if (index >= 0) selectFindMatch(index);
  if (previousFocus)
    (previousFocus.disabled ? $("#replace-query") : previousFocus).focus({ preventScroll: true });
}

function replaceAllMatches() {
  if (!documentEditable()) return;
  const query = $("#find-query").value;
  if (!query) return;
  const replacement = $("#replace-query").value;
  const editor = currentEditor();
  const result = replaceAllLiteral(editor.value, query, replacement, (start, end) =>
    replaceableFindRange({ start, end }),
  );
  if (result.blocked) {
    $("#find-scope").textContent = t("findProtectedHelp");
    return;
  }
  if (!result.count) return;
  const cursor = Math.min(editor.selectionStart, result.text.length);
  if (editor.replaceRange)
    editor.replaceRange(0, editor.value.length, result.text, cursor, cursor, {
      focus: false,
      isolate: true,
    });
  else editor.value = result.text;
  onEditorInput();
  updateFindMatches();
  toast(
    t("findReplaced").replace("%s", new Intl.NumberFormat(state.locale).format(result.count)),
    "success",
  );
  $("#replace-query").focus({ preventScroll: true });
}

function applyEditorResult(result) {
  if (!documentEditable()) return;
  const editor = currentEditor();
  editor.value = result.text;
  editor.focus();
  editor.setSelectionRange(result.start, result.end);
  onEditorInput();
}

function applyEditorContent(content) {
  if (!documentEditable()) return;
  const editor = currentEditor();
  const cursor = Math.min(editor.selectionStart, content.length);
  editor.value = content;
  editor.setSelectionRange(cursor, cursor);
  onEditorInput(content);
}

/** Apply a single range transaction to preserve source caret and history. */
function applyStructuredContent(content, isolate) {
  if (!documentEditable()) return false;
  const editor = currentEditor();
  const previous = editor.value;
  const next = content.replace(/\r\n?/g, "\n");
  if (previous === next) return true;

  let from = 0;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (from < previousEnd && from < nextEnd && previous[from] === next[from]) from += 1;
  while (previousEnd > from && nextEnd > from && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }

  const mapOffset = (offset) => {
    if (offset <= from) return offset;
    if (offset >= previousEnd) return offset + nextEnd - previousEnd;
    return Math.min(offset, nextEnd);
  };
  return editor.replaceRange(
    from,
    previousEnd,
    next.slice(from, nextEnd),
    mapOffset(editor.selectionStart),
    mapOffset(editor.selectionEnd),
    { focus: false, isolate },
  );
}

function insertAtCursor(value) {
  const editor = currentEditor();
  applyEditorResult(
    replaceSelection(editor.value, editor.selectionStart, editor.selectionEnd, value),
  );
}

/**
 * Run a formatting command, wherever it was asked for.
 *
 * The professional editor owns the whole command vocabulary — toggling,
 * multi-line block edits, heading levels — and shares one undo history with
 * the keyboard. Only the plain-textarea fallback needs the string surgery
 * below, and it covers the subset that fallback can express.
 */
function editorCommand(command) {
  const model = activeDocument();
  if (!documentEditable() || !isMarkdownModel(model)) return;
  if (editorAdapter?.runCommand?.(command)) {
    onEditorInput();
    return;
  }
  const editor = currentEditor();
  let result;
  if (command === "bold")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "**",
      "**",
      "bold text",
    );
  if (command === "italic")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "_",
      "_",
      "italic text",
    );
  if (command === "link")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "[",
      "](https://)",
      "link text",
    );
  if (command === "code")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "`",
      "`",
      "code",
    );
  if (command === "heading")
    result = prefixSelectedLines(editor.value, editor.selectionStart, editor.selectionEnd, "## ");
  if (command === "citation")
    result = replaceSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "[@citation-key]",
      2,
    );
  if (command === "strike")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "~~",
      "~~",
      "struck text",
    );
  if (command === "bullet-list")
    result = prefixSelectedLines(editor.value, editor.selectionStart, editor.selectionEnd, "- ");
  if (command === "ordered-list")
    result = prefixSelectedLines(editor.value, editor.selectionStart, editor.selectionEnd, "1. ");
  if (command === "task-list")
    result = prefixSelectedLines(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "- [ ] ",
    );
  if (command === "quote")
    result = prefixSelectedLines(editor.value, editor.selectionStart, editor.selectionEnd, "> ");
  if (command === "image")
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "![",
      "](assets/image.png)",
      "alt text",
    );
  if (command === "rule")
    result = replaceSelection(editor.value, editor.selectionStart, editor.selectionEnd, "\n---\n");
  if (command === "code-block") {
    result = wrapSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "```\n",
      "\n```",
      "code",
    );
  }
  if (command === "table") {
    // A minimal GitHub table the user can extend, rather than a dialog to fill in.
    result = replaceSelection(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      "\n| A | B |\n| --- | --- |\n|  |  |\n",
    );
  }
  if (result) applyEditorResult(result);
}

// ---------------------------------------------------------------------------
// Editor menus
// ---------------------------------------------------------------------------

/**
 * The heading chooser.
 *
 * A single "H2" button could only ever apply one level, so every other heading
 * had to be typed by hand. The menu shows each level at its own weight, because
 * the decision being made is about size, not about a number.
 */
function togglePopoverMenu(menuSelector, buttonSelector, force) {
  const menu = $(menuSelector);
  const button = $(buttonSelector);
  if (!menu || !button) return;
  const open = force === undefined ? menu.classList.contains("hidden") : force;
  menu.classList.toggle("hidden", !open);
  button.setAttribute("aria-expanded", String(open));
  if (!open) return;
  closeTabPopup();
  for (const selector of [
    "#workspace-layout-menu",
    "#heading-menu",
    "#insert-menu",
    "#format-overflow-menu",
    "#writing-appearance",
  ]) {
    if (selector !== menuSelector) {
      const peer = $(selector);
      if (peer?.classList.contains("hidden")) continue;
      peer?.classList.add("hidden");
      $("[aria-controls='" + selector.slice(1) + "']")?.setAttribute("aria-expanded", "false");
    }
  }
  const anchor = button.getClientRects().length ? button : $("#format-overflow-button");
  positionToolbarPopover(menu, anchor);
  menu.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
}

function bindEditorMenuKeys(menu, trigger, close) {
  let search = "";
  let lastKey = 0;
  menu.addEventListener("keydown", (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(false);
      focusToolbarControl(trigger);
      return;
    }
    const items = [...menu.querySelectorAll("button:enabled")];
    const current = items.indexOf(document.activeElement);
    if (!items.length || current < 0) return;
    const movement = {
      Home: 0,
      End: items.length - 1,
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current + items.length - 1) % items.length,
    }[event.key];
    if (typeof movement === "number") {
      event.preventDefault();
      items[movement].focus();
    } else if (event.key.length === 1 && event.key.trim()) {
      event.preventDefault();
      const now = performance.now();
      search = (now - lastKey < 600 ? search : "") + event.key.toLocaleLowerCase();
      lastKey = now;
      const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      ordered
        .find((item) =>
          (item.getAttribute("aria-label") || item.textContent)
            .trim()
            .toLocaleLowerCase()
            .startsWith(search),
        )
        ?.focus();
    }
  });
  menu.addEventListener("focusout", ({ relatedTarget }) => {
    if (!relatedTarget || menu.contains(relatedTarget)) return;
    queueMicrotask(() => {
      if (!menu.contains(document.activeElement)) close(false);
    });
  });
}

function positionToolbarPopover(menu, anchor) {
  positionHeaderPopup(menu, anchor, { end: menu.id === "writing-appearance" });
}

function toggleWorkspaceLayoutMenu(force) {
  togglePopoverMenu("#workspace-layout-menu", "#workspace-layout-button", force);
}

function toggleHeadingMenu(force) {
  togglePopoverMenu("#heading-menu", "#heading-menu-button", force);
}

function toggleInsertMenu(force) {
  togglePopoverMenu("#insert-menu", "#insert-menu-button", force);
}

function toggleWritingAppearance(force) {
  togglePopoverMenu("#writing-appearance", "#writing-appearance-button", force);
  if (!$("#writing-appearance").classList.contains("hidden")) $("#writing-font")?.focus();
}

function focusToolbarControl(selector) {
  const button = $(selector);
  (button?.getClientRects().length ? button : $("#format-overflow-button"))?.focus({
    preventScroll: true,
  });
}

/* ---- The format bar keeps every control reachable -------------------------
 *
 * Nineteen controls in seven groups do not fit a narrow editor sheet. The bar
 * used to scroll them, with the scrollbar suppressed, so at 1280x900 in split
 * view five of them — quote, callout, table, code block, rule — were simply
 * not on screen and nothing said so. Groups that do not fit move into a menu
 * instead: the buttons are the same elements, so a command behaves the same
 * whether it is clicked on the bar, in the menu, from the palette or from its
 * shortcut.
 */

/** The bar, its trigger, its menu, and the groups allowed to move. */
function formatBarParts() {
  const bar = document.querySelector(".format-bar");
  const menu = $("#format-overflow-menu");
  const group = $("#format-overflow-group");
  if (!bar || !menu || !group) return null;
  return { bar, menu, group, trigger: $("#format-overflow-button") };
}

function toggleFormatOverflowMenu(force) {
  const parts = formatBarParts();
  if (!parts) return;
  togglePopoverMenu("#format-overflow-menu", "#format-overflow-button", force);
}

/**
 * Decide what fits and move the rest, after every change to the bar's width.
 *
 * The strip is measured rather than modelled. `.format-group-end` is sticky
 * and paints its own background, so a control it covers is still inside the
 * strip's box: not clipped, not visible, and not something a geometry check
 * can see. Asking the browser whether the strip overflows after each move
 * cannot disagree with the browser.
 */
function syncFormatBarOverflow() {
  const parts = formatBarParts();
  if (!parts) return;
  const movable = [
    ...parts.bar.querySelectorAll("[data-format-movable]"),
    ...parts.menu.querySelectorAll("[data-format-movable]"),
  ];
  const groups = movable.filter((node) => node.classList.contains("format-group"));
  if (!groups.length) return;

  const focused = document.activeElement;
  const focusOwned = groups.some((node) => node.contains(focused));

  const parked = fitToolbarGroups({
    count: groups.length,
    restore: () => {
      for (const node of movable) parts.bar.insertBefore(node, parts.group);
      parts.group.classList.add("hidden");
    },
    overflows: () => parts.bar.scrollWidth > parts.bar.clientWidth + 1,
    onOverflow: () => parts.group.classList.remove("hidden"),
    // Parked from the end backwards and prepended, so the menu reads in the
    // same order the strip did.
    park: (index) => {
      const node = groups[index];
      const previous = node.previousElementSibling;
      const divider = previous?.classList.contains("formatting-divider") ? previous : null;
      parts.menu.prepend(node);
      if (divider?.hasAttribute("data-format-movable")) parts.menu.insertBefore(divider, node);
    },
  });
  if (!parked.length) toggleFormatOverflowMenu(false);
  if (focusOwned && focused !== document.activeElement) {
    const next = focused.getClientRects().length ? focused : parts.trigger;
    next?.focus({ preventScroll: true });
  }
  syncToolbarTabStop(parts.bar);
}

function syncToolbarTabStop(bar, focused) {
  const controls = [...bar.querySelectorAll("button:enabled")].filter(
    (button) => button.getClientRects().length,
  );
  const current = controls.includes(focused)
    ? focused
    : (controls.find((button) => button.tabIndex === 0) ?? controls[0]);
  for (const button of bar.querySelectorAll("button"))
    button.tabIndex = button === current ? 0 : -1;
}

/**
 * Move focus to the control before or after the editor.
 *
 * Tab indents inside the document, so Escape arms the next Tab to leave
 * instead. Where it lands is the workbench's business rather than the
 * editor's: deciding it here means the workbench's own focus order, in both
 * directions, on every webview — the browsers' contenteditable release only
 * goes forwards and only when nothing else claimed the Escape first.
 */
function moveFocusOutOfEditor(backwards = false, surface = $(".editor-surface")) {
  if (!surface) return;
  const candidates = focusableElements(document.body).filter(
    (element) => !surface.contains(element) && element.offsetParent !== null,
  );
  if (!candidates.length) return;
  const before = [];
  const after = [];
  for (const element of candidates) {
    const where = surface.compareDocumentPosition(element);
    if (where & Node.DOCUMENT_POSITION_PRECEDING) before.push(element);
    else if (where & Node.DOCUMENT_POSITION_FOLLOWING) after.push(element);
  }
  // Wrapping matches what the browser does at either end of the document.
  const target = backwards ? before.at(-1) || after.at(-1) : after[0] || before[0];
  target?.focus();
}

/** Plain text of the current selection, or the whole document. */
function selectionOrDocument() {
  const editor = currentEditor();
  const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
  return selected || editor.value;
}

async function copyToClipboard(text, { html = null } = {}) {
  try {
    if (html && navigator.clipboard?.write && typeof ClipboardItem === "function") {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast(t("clipboardUnavailable"), "error");
    return false;
  }
}

/** Copy the rendered document as HTML, for pasting into a word processor. */
async function copyAsHtml() {
  const model = activeDocument();
  if (!model || !isMarkdownModel(model) || !model.content.trim()) {
    toast(t("previewEmpty"));
    return;
  }
  const context = requestContext(model);
  try {
    const result =
      model.preview && model.previewContentVersion === model.contentVersion
        ? model.preview
        : await previewDocumentText({
            path: model.path,
            content: model.content,
            options: previewOptions(),
          });
    if (!contextIsCurrent(context)) {
      toast(t("copyDocumentChanged"));
      return;
    }
    const article = document.createElement("div");
    article.append(
      safePreviewHtml(
        `${result.body_html || ""}${result.reference_lists_html || ""}${result.bibliography_html || ""}`,
        "clipboard-",
      ),
    );
    await typesetPreviewMath(article, {
      isCurrent: () => contextIsCurrent(context),
      errorLabel: t("previewMathFailed"),
    });
    if (!contextIsCurrent(context)) return;
    if (await copyToClipboard(article.textContent || "", { html: article.innerHTML }))
      toast(t("copied"), "success");
  } catch (error) {
    toast(errorText(error), "error");
  }
}

async function pasteAsPlainText() {
  const model = activeDocument();
  if (!documentEditable()) return;
  const context = requestContext(model);
  const intent = state.documentActivationSequence;
  const editor = currentEditor();
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  try {
    const text = await navigator.clipboard.readText();
    if (
      !contextIsCurrent(context) ||
      intent !== state.documentActivationSequence ||
      !documentEditable() ||
      editor.selectionStart !== start ||
      editor.selectionEnd !== end
    )
      return;
    if (text) applyEditorResult(replaceSelection(editor.value, start, end, text));
  } catch {
    toast(t("clipboardUnavailable"), "error");
  }
}

/**
 * The editor's own context menu.
 *
 * Right-clicking a document is expected to offer document actions — copy as
 * HTML, insert an image, export — rather than the webview's menu, which offers
 * "Reload" and "View source". Secondary and file-level actions live here so the
 * toolbar can stay short.
 */
function openEditorContextMenu(event) {
  closeEditorContextMenu();
  const model = activeDocument();
  const note = isNoteModel(model);
  const editable = documentEditable() && isMarkdownModel(model);
  const hasSelection = currentEditor().selectionStart !== currentEditor().selectionEnd;

  const items = [
    {
      key: "copy",
      label: t("copy"),
      enabled: hasSelection,
      run: () => copyToClipboard(selectionOrDocument()),
    },
    {
      key: "copyHtml",
      label: t("copyAsHtml"),
      enabled: isMarkdownModel(model) && Boolean(model?.content.trim()),
      run: copyAsHtml,
      hidden: note,
    },
    {
      key: "copyPlain",
      label: t(note ? "noteCopyAll" : "copyAsPlainText"),
      enabled: true,
      run: () => copyToClipboard(note ? currentEditor().value : selectionOrDocument()),
    },
    {
      key: "paste",
      label: t("pasteAsPlainText"),
      enabled: note ? documentEditable() : editable,
      run: pasteAsPlainText,
    },
    { separator: true },
    { key: "image", label: t("insertImage"), enabled: editable, run: importAsset, hidden: note },
    {
      key: "citation",
      label: t("insertCitation"),
      enabled: editable,
      run: () => editorCommand("citation"),
      hidden: note,
    },
    {
      key: "table",
      label: t("insertTable"),
      enabled: editable,
      run: () => editorCommand("table"),
      hidden: note,
    },
    { separator: true, hidden: note },
    {
      key: "validate",
      label: t("checkDocument"),
      enabled: isMarkdownModel(model),
      run: validateActiveDocument,
      hidden: note,
    },
    { key: "export", label: t("commandExport"), enabled: Boolean(model), run: openWorkspaceExport },
    {
      key: "reveal",
      label: t("showInFolder"),
      enabled: Boolean(model?.path),
      run: () => invoke("reveal_path", { path: model.path }).catch(() => {}),
    },
  ];

  const icons = {
    copy: "duplicate",
    copyHtml: "source",
    copyPlain: "file",
    paste: "insert",
    image: "image",
    citation: "citation",
    table: "table",
    validate: "quality",
    export: "export",
    reveal: "folder",
  };
  const menu = $("#editor-context-menu");
  if (!menu) return;
  menu.replaceChildren();

  for (const item of items) {
    if (item.hidden) continue;
    if (item.separator) {
      const rule = document.createElement("span");
      rule.className = "context-menu-separator";
      rule.setAttribute("role", "separator");
      menu.append(rule);
      continue;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "context-menu-item";
    button.dataset.contextAction = item.key;
    button.setAttribute("role", "menuitem");
    const label = document.createElement("span");
    label.textContent = item.label;
    button.tabIndex = -1;
    button.append(spriteIcon(icons[item.key]), label);
    button.disabled = !item.enabled;
    button.addEventListener("click", () => {
      closeEditorContextMenu();
      item.run();
    });
    menu.append(button);
  }
  menu.classList.remove("hidden");
  menu.setAttribute("aria-hidden", "false");

  // A menu that runs off the window is a menu with items nobody can reach.
  const box = menu.getBoundingClientRect();
  const rtl = document.documentElement.dir === "rtl";
  const start = rtl ? event.clientX - box.width : event.clientX;
  const alternate = rtl ? event.clientX : event.clientX - box.width;
  const left = start < 8 || start + box.width > window.innerWidth - 8 ? alternate : start;
  const top =
    event.clientY + box.height > window.innerHeight - 8
      ? event.clientY - box.height
      : event.clientY;
  menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - box.width - 8))}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.querySelector("button:not([disabled])")?.focus();
}

function closeEditorContextMenu() {
  const menu = $("#editor-context-menu");
  if (!menu || menu.classList.contains("hidden")) return;
  menu.classList.add("hidden");
  menu.setAttribute("aria-hidden", "true");
  menu.replaceChildren();
}

function applyFrontMatter(event) {
  event.preventDefault();
  commitMetadataDraft(activeDocument());
}

async function readyDocumentForExport(model, current) {
  if ((!model.path || documentDirty(model)) && !(await saveActiveDocument())) return null;
  if (!current()) {
    toast(t("headerExportContextChanged"));
    return null;
  }
  if (documentDirty(model)) {
    toast(t("exportNeedsCurrentSave"));
    return null;
  }
  return model.path;
}

// ---------------------------------------------------------------------------
// Runtime lifecycle and event wiring
// ---------------------------------------------------------------------------
/**
 * Ask the engine what it can do, once.
 *
 * The interface and the engine ship together, but they do not always run
 * together: a desktop build carries a compiled sidecar, and a rebuilt front end
 * on an unrebuilt runtime is a normal state during development and after a
 * partial update. Knowing which methods exist lets a feature stand down
 * gracefully instead of putting a protocol error on screen.
 */
async function engineCapabilities() {
  try {
    const capabilities = await invoke("sidecar_request", {
      request_id: requestId("capabilities"),
      method: "system.capabilities",
      params: {},
    });
    state.engineMethods = new Set(
      Array.isArray(capabilities?.methods) ? capabilities.methods.map(String) : [],
    );
    state.engineFormats = new Set(capabilities?.output_formats || ["pdf"]);
    renderExportFiles();
  } catch {
    // An engine that cannot describe itself is assumed to support everything;
    // the individual call will fail on its own terms if it does not.
    state.engineMethods = null;
  }
}

function engineSupports(method) {
  return !state.engineMethods || state.engineMethods.has(method);
}

async function engineHealth() {
  const element = $("#engine-state");
  try {
    const health = await invoke("sidecar_request", {
      request_id: requestId("health"),
      method: "system.health",
      params: {},
    });
    element.dataset.state = "ready";
    element.querySelector("span").dataset.i18n = "engineReady";
    element.querySelector("span").textContent = t("engineReady");
    element.dataset.i18nTitle = "engineReady";
    element.title = t("engineReady");
    $("#runtime-detail").textContent =
      `${health.engine_version || ""} · ${health.runtime?.platform || t("localRuntime")}`;
    await engineCapabilities();
  } catch (error) {
    element.dataset.state = "error";
    element.querySelector("span").dataset.i18n = "engineUnavailable";
    element.querySelector("span").textContent = t("engineUnavailable");
    element.dataset.i18nTitle = "engineUnavailable";
    element.title = t("engineUnavailable");
    $("#runtime-detail").textContent = t("sidecarUnavailableDetail");
    toast(errorText(error), "error");
  }
}

function bindEvents() {
  const utilities = $("#app-utilities");
  const more = utilities.querySelector("summary");
  const closeUtilities = ({ focus = false } = {}) => {
    utilities.open = false;
    if (focus) more.focus();
  };
  document.addEventListener("pointerdown", (event) => {
    if (utilities.open && !utilities.contains(event.target)) closeUtilities();
  });
  utilities.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !utilities.contains(event.relatedTarget)) closeUtilities();
  });
  utilities.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && utilities.open) {
      event.preventDefault();
      closeUtilities({ focus: true });
    }
  });
  // Fixed popovers belong to the viewport. Keeping them inside a size-query
  // container would change their containing block and clip them over a pane.
  for (const menu of $$(".popover-menu, #editor-context-menu")) document.body.append(menu);
  const layoutMenu = $("#workspace-layout-menu");
  const layoutTrigger = $("#workspace-layout-button");
  layoutTrigger.addEventListener("click", () => toggleWorkspaceLayoutMenu());
  layoutMenu.addEventListener("keydown", (event) => {
    const items = [...layoutMenu.querySelectorAll("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement);
    const leavesGroup =
      event.key === "Tab" && (event.shiftKey ? index === 0 : index === items.length - 1);
    if (event.key === "Escape" || leavesGroup) {
      event.preventDefault();
      toggleWorkspaceLayoutMenu(false);
      layoutTrigger.focus({ preventScroll: true });
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || !items.length) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  });
  document.addEventListener("focusin", (event) => {
    if (
      !layoutMenu.classList.contains("hidden") &&
      !layoutMenu.contains(event.target) &&
      event.target !== layoutTrigger
    ) {
      toggleWorkspaceLayoutMenu(false);
    }
  });
  $("#workspace-toggle-preview").addEventListener("click", () =>
    toggleSidePreview({ keepFocus: true }),
  );
  $("#workspace-reset-layout").addEventListener("click", () => {
    state.compactDrawer = null;
    state.workspaceLayout = { ...cleanLayout };
    updatePreference({ sidePreview: false, focusMode: false });
    applyWorkspaceLayout({ persist: true });
    toggleWorkspaceLayoutMenu(false);
    $("#workspace-layout-button").focus();
  });
  $("#workspace-reset-panel-sizes").addEventListener("click", resetWorkspacePaneSizes);
  $("#document-mode-help").addEventListener("click", () =>
    modalManager.open($("#view-guide-modal")),
  );
  $("#close-view-guide").addEventListener("click", () =>
    modalManager.close($("#view-guide-modal")),
  );
  function navigateArea(name) {
    if (name === document.body.dataset.view) return;
    if (!commitAuthoringDrafts()) return;
    if (name === "export" && !state.activeRequestId) {
      const active = activeDocument();
      const selected = active && active.id !== state.publishedDocumentId;
      if (canPublishWorkspaceDocument(active)) {
        const format = state.sourcePath ? state.outputFormat : "pdf";
        const matches = active.path && pathKey(active.path) === pathKey(state.sourcePath);
        if (!active.path && (selected || !state.sourcePath)) {
          openExportSource("", format, active);
          return;
        }
        if (active.path && (!state.sourcePath || selected || (matches && documentDirty(active)))) {
          void openWorkspaceExport(format);
          return;
        }
      }
      if (!state.sourcePath) {
        openExportSource("");
        return;
      }
    }
    showView(name);
    if (name === "workspace") {
      renderWorkspace();
      focusDocument();
      if (activeDocument()) {
        schedulePreview(80, { entering: true });
        void refreshAssets();
      }
    }
    if (name === "export" && state.sourcePath) {
      void renderStudioDesign();
      schedulePdfPreview(0);
    }
  }
  for (const button of $$(".area-nav [data-area]"))
    button.addEventListener("click", () => navigateArea(button.dataset.area));
  function chooseNewType() {
    navigateArea("library");
    if (document.body.dataset.view === "library") library.openNew();
  }
  // The active document is retained while browsing the shelf. Shortcuts on the
  // shelf must never operate on a background editor.
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        document.body.dataset.view === "workspace" ||
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        modalManager?.hasOpenModal() ||
        document.querySelector("dialog[open]")
      )
        return;
      const key = event.key.toLowerCase(),
        shelf = document.body.dataset.view === "library";
      if (key === "s" || (shelf && !event.shiftKey && ["n", "o", "f", "p"].includes(key))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (key === "n") chooseNewType();
        if (key === "o") $("#shelf-import").click();
        if (key === "f") $("#shelf-search").focus();
        if (key === "p") $("#workspace-quick-open").click();
      }
    },
    true,
  );
  $("#shelf-import").addEventListener("click", async () => {
    try {
      const paths = await invoke("pick_library_files");
      if (paths?.length) await openAuthoringPaths(paths);
    } catch (error) {
      toast(errorText(error), "error");
    }
  });
  $("#shelf-resume-fields").addEventListener("click", () => {
    const model = activeDocument();
    $("#document-actions-menu").open = false;
    if (!model) return;
    if (effectiveViewMode() === "write") focusDocument();
    else setViewMode("write");
  });
  $("#command-button").addEventListener("click", () => {
    closeUtilities({ focus: true });
    openCommandPalette();
  });
  $("#help-button").addEventListener("click", () => {
    closeUtilities({ focus: true });
    openHelp();
  });
  $("#settings-button").addEventListener("click", () => openSettings());
  for (const button of $$("button[data-view-mode]")) {
    button.addEventListener("click", () => setViewMode(button.dataset.viewMode));
    button.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = $$("button[data-view-mode]").filter((item) => !item.disabled);
      if (buttons.length < 2) return;
      const index = buttons.indexOf(button);
      const rtl = document.documentElement.dir === "rtl";
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : (index + ((event.key === "ArrowRight") !== rtl ? 1 : -1) + buttons.length) %
              buttons.length;
      setViewMode(buttons[next].dataset.viewMode);
      buttons[next].focus();
    });
  }
  $("#reset-advanced").addEventListener("click", resetAdvancedOptions);
  $("#export-preset").addEventListener("change", (event) => selectPreset(event.target.value));
  $("#export-open-settings").addEventListener("click", () => {
    exportSettingsOrigin = null;
    setExportSettingsOpen(true);
  });
  $("#export-fix-settings").addEventListener("click", () => {
    setExportPane("setup");
    setExportSettingsOpen(true, { focus: false });
    exportOptions.focusInvalidOption();
  });
  $("#export-close-settings").addEventListener("click", () => setExportSettingsOpen(false));
  $("#export-settings").addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (event.target === $("#option-search") && event.target.value) return;
    event.preventDefault();
    setExportSettingsOpen(false);
  });
  for (const button of $$("[data-export-pane]")) {
    button.addEventListener("click", () => setExportPane(button.dataset.exportPane));
  }
  $("#preview-zoom-in").addEventListener("click", () => exportPreviewDeck()?.zoomBy(1));
  $("#preview-zoom-out").addEventListener("click", () => exportPreviewDeck()?.zoomBy(-1));
  $("#preview-fit-width").addEventListener("click", () =>
    exportPreviewDeck()?.setZoomMode("fit-width"),
  );
  $("#preview-fit-page").addEventListener("click", () =>
    exportPreviewDeck()?.setZoomMode("fit-page"),
  );
  $("#preview-guides").addEventListener("click", () => exportPreviewDeck()?.toggleGuides());
  $("#preview-prev-page").addEventListener("click", () => movePreviewPage(-1));
  $("#preview-next-page").addEventListener("click", () => movePreviewPage(1));
  for (const button of $$(".preview-viewports [data-viewport]")) {
    button.addEventListener("click", () => setPublicationViewport(button.dataset.viewport));
  }
  $("#preview-copy-latex").addEventListener("click", () => void copyLatexSource());
  $("#export-preview-retry").addEventListener("click", () => schedulePdfPreview(0));
  $("#preview-use-draft").addEventListener("click", () => {
    if (activeDocument()?.id === state.studioDraftId) void openWorkspaceExport(state.outputFormat);
  });
  $("#export-back").addEventListener("click", () => {
    navigateArea(exportReturnArea);
    if (exportReturnArea === "library") library.focusNew();
  });
  $("#close-export-format").addEventListener("click", () =>
    modalManager.close($("#export-format-modal")),
  );
  $("#choose-source").addEventListener("click", chooseExportSource);
  $("#preview-choose-source").addEventListener("click", chooseExportSource);
  $("#output-format").addEventListener("change", (event) => {
    if (event.target.checked && outputAvailable(event.target.value))
      openExportSource(state.sourcePath, event.target.value);
  });
  $("#choose-output").addEventListener("click", chooseExportOutput);
  $("#validate-button").addEventListener("click", validateExportDocument);
  $("#export-form").addEventListener("submit", exportDocument);
  // Enter in a design field commits that field; it does not start an export.
  $("#export-document-design").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches("input:not([type=checkbox], [type=radio])"))
      event.preventDefault();
  });
  $("#cancel-button").addEventListener("click", cancelExport);
  $("#export-show-details").addEventListener("click", () =>
    modalManager.open($("#export-details-modal"), {
      initialFocus: "#export-close-details",
    }),
  );
  $("#export-close-details").addEventListener("click", () =>
    modalManager.close($("#export-details-modal")),
  );
  $("#open-pdf").addEventListener("click", () => openResult(false));
  $("#reveal-pdf").addEventListener("click", () => openResult(true));

  $("#workspace-toggle-files")?.addEventListener("click", () =>
    toggleWorkspacePane("files", { keepFocus: true }),
  );
  $("#workspace-toggle-formatting")?.addEventListener("click", () =>
    toggleWorkspacePane("formatting"),
  );
  $("#writing-appearance-button")?.addEventListener("click", () => toggleWritingAppearance());
  $("#writing-appearance-close")?.addEventListener("click", () => {
    toggleWritingAppearance(false);
    focusToolbarControl("#writing-appearance-button");
  });
  $("#writing-font")?.addEventListener("change", (event) =>
    updateDocumentView({ writingFont: event.target.value }),
  );
  $("#writing-density")?.addEventListener("change", (event) =>
    updateDocumentView({ writingDensity: event.target.value }),
  );
  $("#writing-zoom")?.addEventListener("input", (event) =>
    updateDocumentView({ documentZoom: Number(event.target.value) }),
  );
  $("#writing-appearance-reset")?.addEventListener("click", () =>
    updateDocumentView({
      documentZoom: 100,
      writingDensity: "comfortable",
      writingFont: "document",
      writingWidth: DEFAULT_PREFERENCES.writingWidth,
    }),
  );
  $("#writing-appearance")?.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    toggleWritingAppearance(false);
    focusToolbarControl("#writing-appearance-button");
  });
  const navigatorTabs = $$("[data-navigator-tab]");
  for (const button of navigatorTabs) {
    button.addEventListener("click", () => activateNavigator(button.dataset.navigatorTab));
    button.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = navigatorTabs.filter((tab) => !tab.disabled);
      const backwards =
        event.key === (document.documentElement.dir === "rtl" ? "ArrowRight" : "ArrowLeft");
      const index = tabs.indexOf(button);
      const next =
        event.key === "Home"
          ? tabs[0]
          : event.key === "End"
            ? tabs.at(-1)
            : tabs[(index + (backwards ? -1 : 1) + tabs.length) % tabs.length];
      if (next) {
        activateNavigator(next.dataset.navigatorTab);
        next.focus();
      }
    });
  }
  $("#outline-filter")?.addEventListener("input", (event) => {
    outlineNavigator?.setFilter(event.target.value);
    $("#outline-collapse-all").disabled = Boolean(event.target.value);
  });
  $("#outline-expand-all")?.addEventListener("click", () => outlineNavigator?.expandAll());
  $("#outline-collapse-all")?.addEventListener("click", () => outlineNavigator?.collapseAll());
  $("#outline-follow")?.addEventListener("change", (event) =>
    outlineNavigator?.setFollow(event.target.checked),
  );
  let lastTextWheel = 0;
  document.addEventListener(
    "wheel",
    (event) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        !event.deltaY ||
        !event.target.closest(
          ".editor-surface,.reading-document,.preview-document,#book-review-document",
        )
      )
        return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastTextWheel < 80) return;
      lastTextWheel = now;
      changeDocumentZoom(event.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );
  $("#document-zoom-out")?.addEventListener("click", () => changeDocumentZoom(-1));
  $("#document-zoom-in")?.addEventListener("click", () => changeDocumentZoom(1));
  $("#document-zoom-reset")?.addEventListener("click", () => changeDocumentZoom(0));
  $("#writing-readable").addEventListener("click", () =>
    updateDocumentView({ writingWidth: DEFAULT_PREFERENCES.writingWidth }),
  );
  $("#writing-full").addEventListener("click", () => updateDocumentView({ writingWidth: 100 }));
  $("#writing-width")?.addEventListener("input", (event) =>
    updateDocumentView({ writingWidth: Number(event.target.value) }),
  );
  $("#editor-commands").addEventListener("click", () => openCommandPalette());
  $("#editor-preview-toggle").addEventListener("click", () =>
    toggleSidePreview({ keepFocus: true }),
  );
  $("#editor-problem-status").addEventListener("click", () => {
    activateSidebar("problems");
    $("#sidebar-tab-problems").focus({ preventScroll: true });
  });
  const revealOutline = () => {
    toggleWorkspaceLayoutMenu(false);
    activateNavigator("outline");
    $("#navigator-tab-outline").focus({ preventScroll: true });
  };
  $("#workspace-show-outline").addEventListener("click", revealOutline);
  $("#editor-section-status").addEventListener("click", revealOutline);
  $("#workspace-quick-open")?.addEventListener("click", () => navigationPicker.open("files"));
  $("#navigator-new")?.addEventListener("click", createUntitledDocument);
  bindDocumentTabs();
  $("#tab-new-document")?.addEventListener("click", openNewTab);
  $("#navigator-open")?.addEventListener("click", chooseAuthoringFiles);
  $("#navigator-open-project")?.addEventListener("click", chooseProjectDirectory);
  $("#navigator-close")?.addEventListener("click", () => toggleWorkspacePane("files"));
  $("#inspector-close")?.addEventListener("click", () => toggleWorkspacePane("sidebar"));
  $("#workspace-focus")?.addEventListener("click", () => {
    toggleWorkspaceLayoutMenu(false);
    updatePreference({ focusMode: !state.preferences.focusMode });
    focusDocument();
  });
  $("#exit-focus-mode")?.addEventListener("click", () => {
    updatePreference({ focusMode: false });
    focusDocument();
  });
  $("#file-resizer")?.addEventListener("pointerdown", (event) => beginPaneResize(event, "files"));
  $("#file-resizer")?.addEventListener("keydown", (event) =>
    resizePaneWithKeyboard(event, "files"),
  );
  $("#reading-document")?.addEventListener("scroll", (event) => {
    if (
      readingDocumentId &&
      state.preferences.viewMode === "read" &&
      event.currentTarget.getClientRects().length
    ) {
      readingScroll.set(readingDocumentId, event.currentTarget.scrollTop);
      outlineNavigator?.setActiveLine(readingSourceLine(), { scroll: true });
    }
  });
  $("#document-actions-menu")?.addEventListener("click", (event) => {
    if (event.target.closest("button")) event.currentTarget.open = false;
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest("#document-actions-menu"))
      $("#document-actions-menu")?.removeAttribute("open");
  });
  let compactWorkspace = isCompactDrawer("files");
  window.addEventListener("resize", () => {
    const next = isCompactDrawer("files");
    if (next !== compactWorkspace) {
      const current = document.activeElement;
      state.compactDrawer = next
        ? $("#author-sidebar").contains(current)
          ? "sidebar"
          : $("#file-navigator").contains(current)
            ? "files"
            : null
        : null;
    }
    compactWorkspace = next;
    applyWorkspaceLayout();
    requestAnimationFrame(() => revealActiveTab(true));
    if (!layoutMenu.classList.contains("hidden")) positionToolbarPopover(layoutMenu, layoutTrigger);
    if (!$("#workspace-export-menu").classList.contains("hidden"))
      positionToolbarPopover($("#workspace-export-menu"), $("#workspace-export-formats"));
  });
  $("#workspace-library").addEventListener("click", () => manageLibraryEntry("#workspace-library"));
  $("#workspace-library-manage").addEventListener("click", () =>
    manageLibraryEntry("#document-actions-menu > summary"),
  );
  $("#workspace-library-remove").addEventListener("click", () => void removeFromLibrary());
  $("#workspace-save").addEventListener("click", () => saveActiveDocument());
  $("#workspace-save-as").addEventListener("click", () => saveActiveDocument({ saveAs: true }));
  $("#workspace-validate").addEventListener("click", validateActiveDocument);
  $("#workspace-export").addEventListener("click", () => void openWorkspaceExport());
  const exportTrigger = $("#workspace-export-formats");
  const exportMenu = $("#workspace-export-menu");
  exportTrigger.addEventListener("click", () => toggleWorkspaceExportMenu());
  exportTrigger.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    toggleWorkspaceExportMenu(true);
    if (event.key === "ArrowUp") [...exportMenu.querySelectorAll("button:enabled")].at(-1)?.focus();
  });
  exportMenu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-export-format]");
    if (!item || item.disabled) return;
    toggleWorkspaceExportMenu(false);
    exportTrigger.focus({ preventScroll: true });
    void openWorkspaceExport(item.dataset.exportFormat);
  });
  exportMenu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      toggleWorkspaceExportMenu(false);
      exportTrigger.focus({ preventScroll: true });
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...exportMenu.querySelectorAll("button:enabled")];
    const from = items.indexOf(document.activeElement);
    const to =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (from + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[to]?.focus();
  });
  $("#workspace-import-asset").addEventListener("click", importAsset);
  $("#workspace-toggle-sidebar").addEventListener("click", () =>
    toggleWorkspacePane("sidebar", { keepFocus: true }),
  );
  $("#sidebar-resizer").addEventListener("pointerdown", (event) =>
    beginPaneResize(event, "sidebar"),
  );
  $("#preview-resizer").addEventListener("pointerdown", (event) =>
    beginPaneResize(event, "preview"),
  );
  $("#sidebar-resizer").addEventListener("keydown", (event) =>
    resizePaneWithKeyboard(event, "sidebar"),
  );
  $("#preview-resizer").addEventListener("keydown", (event) =>
    resizePaneWithKeyboard(event, "preview"),
  );
  $("#import-asset").addEventListener("click", importAsset);
  $("#refresh-assets").addEventListener("click", refreshAssets);
  $("#sidebar-open-project").addEventListener("click", chooseProjectDirectory);
  $("#refresh-project").addEventListener("click", refreshActiveProject);
  $("#close-project").addEventListener("click", closeActiveProject);
  $("#close-book-project").addEventListener("click", closeActiveProject);
  $("#run-project-search").addEventListener("click", runProjectSearch);
  $("#sidebar-new-book").addEventListener("click", openNewBookModal);
  $("#book-add-chapter").addEventListener("click", () => openChapterModal("add"));
  $("#book-validate").addEventListener("click", validateActiveBook);
  $("#book-typography-settings").addEventListener("click", () =>
    $("#project-open-settings").click(),
  );
  $("#book-preview").addEventListener("click", previewActiveBook);
  $("#book-export").addEventListener("click", () => {
    const context = currentProjectContext();
    openExportFormat(
      (format) => {
        if (!projectContextIsCurrent(context)) {
          toast(t("bookProjectChanged"), "warning");
          return;
        }
        return exportActiveBook(format);
      },
      { book: true },
    );
  });
  $("#book-cancel-operation").addEventListener("click", cancelActiveBookOperation);
  $("#book-open-output").addEventListener("click", () => openBookOutput(false));
  $("#book-reveal-output").addEventListener("click", () => openBookOutput(true));
  $("#book-project-form").addEventListener("submit", submitNewBookProject);
  $("#cancel-book-project").addEventListener("click", closeNewBookModal);
  $("#choose-book-parent").addEventListener("click", chooseBookParent);
  $("#book-project-title-input").addEventListener("input", (event) => {
    const folder = $("#book-project-folder-input");
    if (!folder.dataset.userEdited) folder.value = folderNameFromTitle(event.target.value);
  });
  $("#book-project-folder-input").addEventListener("input", (event) => {
    event.target.dataset.userEdited = event.target.value ? "true" : "";
  });
  $("#chapter-form").addEventListener("submit", submitChapterModal);
  $("#cancel-chapter").addEventListener("click", closeChapterModal);
  $("#project-search-query").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      runProjectSearch();
    }
  });
  let citationSearchTimer = null;
  $("#citation-search").addEventListener("input", () => {
    clearTimeout(citationSearchTimer);
    citationSearchTimer = setTimeout(refreshBibliography, 220);
  });
  $("#refresh-citations").addEventListener("click", refreshBibliography);
  // Passing the handler directly gave the click event to the function's first
  // parameter, which it compared against a sequence number and always found
  // unequal — the button returned without ever rendering anything.
  $("#refresh-preview").addEventListener("click", () => void refreshPreview());
  $("#refresh-reading").addEventListener("click", () => void refreshPreview());
  for (const container of [
    $("#reading-document"),
    $("#preview-document"),
    $("#book-review-document"),
  ]) {
    container?.addEventListener("click", (event) => void activateMarkdownDocumentLink(event));
    container?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !event.target?.closest?.("a[data-mardas-markdown-href]")) return;
      void activateMarkdownDocumentLink(event);
    });
  }
  for (const checkbox of $$("[data-content-auto]"))
    checkbox.addEventListener("change", () => {
      updatePreference({ autoPreview: checkbox.checked });
      if (checkbox.checked && contentViewVisible()) void refreshPreview();
      else schedulePreview();
    });
  $("#frontmatter-form").addEventListener("submit", applyFrontMatter);
  $("#frontmatter-form").addEventListener("input", captureMetadataDraft);
  $("#metadata-cancel").addEventListener("click", () => {
    const model = activeDocument();
    if (!model) return;
    metadataDrafts.delete(model);
    loadFrontMatterForm(model);
    $("#frontmatter-form input[name=title]").focus();
  });
  $("#metadata-advanced").addEventListener("click", openAdvancedMetadata);
  $("#find-query").addEventListener("input", (event) => {
    if (!event.isComposing && updateFindMatches({ reset: true }).length) selectFindMatch(0);
  });
  $("#find-query").addEventListener("compositionend", () => updateFindMatches({ reset: true }));
  $("#find-query").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      moveFind(event.shiftKey ? -1 : 1);
    }
  });
  $("#toggle-replace").addEventListener("click", () => {
    showFindReplacement($("#toggle-replace").getAttribute("aria-expanded") !== "true");
    $("#find-query").focus();
  });
  $("#find-bar").addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    }
    const shortcut = authoringShortcutKey(event);
    if (["f", "h"].includes(shortcut)) {
      event.preventDefault();
      event.stopPropagation();
      if (shortcut === "h") showFindReplacement(true);
      $("#find-query").focus();
      $("#find-query").select();
    }
  });
  $("#replace-query").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      replaceCurrentMatch();
      $("#replace-query").focus();
    }
  });
  $("#find-previous").addEventListener("click", () => moveFind(-1));
  $("#find-next").addEventListener("click", () => moveFind(1));
  $("#replace-one").addEventListener("click", replaceCurrentMatch);
  $("#replace-all").addEventListener("click", replaceAllMatches);
  $("#close-find").addEventListener("click", closeFind);
  $("#find-open-source").addEventListener("click", () => {
    setViewMode("source");
    showFindReplacement(true);
    updateFindMatches();
    $("#find-query").focus();
  });
  $$("[data-editor-command]").forEach((button) =>
    button.addEventListener("click", () => {
      if (button.closest("#heading-menu")) toggleHeadingMenu(false);
      if (button.closest("#insert-menu")) toggleInsertMenu(false);
      if (button.closest("#format-overflow-menu")) toggleFormatOverflowMenu(false);
      editorCommand(button.dataset.editorCommand);
    }),
  );
  $("#heading-menu-button").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleHeadingMenu();
  });
  $("#insert-menu-button").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleInsertMenu();
  });
  $("#insert-image").addEventListener("click", () => {
    toggleInsertMenu(false);
    void importAsset();
  });
  $("#format-overflow-button").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleFormatOverflowMenu();
  });
  $("#editor-context-menu").addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeEditorContextMenu();
      focusDocument();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll("button:not([disabled])")];
    const index = items.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  });
  const toggleFind = () => {
    if ($("#find-bar").classList.contains("hidden")) openFind({ replace: false });
    else closeFind();
  };
  $("#format-find").addEventListener("click", toggleFind);
  $("#note-find").addEventListener("click", toggleFind);
  $("#note-edit-copy").addEventListener("click", () => saveActiveDocument({ saveAs: true }));
  $("#note-wrap").addEventListener("click", () => {
    const note = activeDocument();
    if (!isNoteModel(note)) return;
    note.noteWrap = note.noteWrap === false;
    updateNotePresentation(note);
  });
  for (const command of ["undo", "redo"]) {
    $(`#note-${command}`).addEventListener("click", () => {
      if (
        isNoteModel(activeDocument()) &&
        documentEditable() &&
        currentEditor().runCommand?.(command)
      )
        currentEditor().focus();
    });
  }
  for (const [selector, trigger, close] of [
    ["#heading-menu", "#heading-menu-button", toggleHeadingMenu],
    ["#insert-menu", "#insert-menu-button", toggleInsertMenu],
    ["#format-overflow-menu", "#format-overflow-button", toggleFormatOverflowMenu],
  ]) {
    bindEditorMenuKeys($(selector), trigger, close);
  }
  document.addEventListener("pointerdown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest("#workspace-layout-menu, #workspace-layout-button"))
      toggleWorkspaceLayoutMenu(false);
    if (!target?.closest("#heading-menu, #heading-menu-button")) toggleHeadingMenu(false);
    if (!target?.closest("#insert-menu, #insert-menu-button")) toggleInsertMenu(false);
    if (!target?.closest("#writing-appearance, #writing-appearance-button"))
      toggleWritingAppearance(false);
    if (!target?.closest("#format-overflow-menu, #format-overflow-button")) {
      toggleFormatOverflowMenu(false);
    }
    if (!target?.closest("#editor-context-menu")) closeEditorContextMenu();
    if (!target?.closest("#workspace-export-menu, #workspace-export-formats"))
      toggleWorkspaceExportMenu(false);
  });
  const sidebarButtons = $$("[data-sidebar]");
  sidebarButtons.forEach((button) => {
    button.addEventListener("click", () => activateSidebar(button.dataset.sidebar));
    button.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;
      event.preventDefault();
      const index = sidebarButtons.indexOf(button);
      let targetIndex = index;
      const rtl = document.documentElement.dir === "rtl";
      if (event.key === "ArrowUp" || event.key === (rtl ? "ArrowRight" : "ArrowLeft"))
        targetIndex = (index - 1 + sidebarButtons.length) % sidebarButtons.length;
      if (event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight"))
        targetIndex = (index + 1) % sidebarButtons.length;
      if (event.key === "Home") targetIndex = 0;
      if (event.key === "End") targetIndex = sidebarButtons.length - 1;
      const target = sidebarButtons[targetIndex];
      activateSidebar(target.dataset.sidebar);
      target.focus();
    });
  });
  $("#restore-recovery").addEventListener("click", () => resolveRecovery(true));
  $("#discard-recovery").addEventListener("click", () => resolveRecovery(false));
  $("#settings-form").addEventListener("submit", submitSettings);
  $("#close-settings").addEventListener("click", closeSettings);
  $("#cancel-settings").addEventListener("click", closeSettings);
  $("#reset-settings").addEventListener("click", resetSettings);
  $("#restart-onboarding").addEventListener("click", () => {
    closeSettings();
    state.preferences = writePreferences({ ...state.preferences, onboardingComplete: false });
    openOnboarding({ force: true });
  });
  $("#close-help").addEventListener("click", closeHelp);
  $("#help-done").addEventListener("click", closeHelp);
  $("#save-support-bundle").addEventListener("click", saveSupportBundle);
  $("#check-updates").addEventListener("click", checkUpdates);
  $("#install-update").addEventListener("click", installAvailableUpdate);
  $("#skip-onboarding").addEventListener("click", () => completeOnboarding({ runIntent: false }));
  $("#onboarding-next").addEventListener("click", onboardingNext);
  $("#onboarding-back").addEventListener("click", onboardingBack);
  $$("[data-onboarding-action]").forEach((button) =>
    button.addEventListener("click", () => {
      state.onboardingIntent = normalizeOnboardingIntent(button.dataset.onboardingAction);
      setOnboardingStep(1);
    }),
  );
  for (const button of $$("[data-command-scope]")) {
    if (button.dataset.commandScope === "commands") continue;
    button.addEventListener("click", () => {
      const query = $("#command-query").value;
      closeCommandPalette();
      navigationPicker.open(button.dataset.commandScope, query);
    });
  }
  $("#command-query").addEventListener("input", () => {
    resetCommandSelection();
    renderCommandPalette();
  });
  $("#command-query").addEventListener("keydown", commandKeydown);

  document.addEventListener("keydown", (event) => {
    if (event.target.closest?.(".cm-editor-dialog")) return;
    if (event.key === "Escape") {
      // The dialog manager and editor menus get the first Escape. Closing a
      // picker must not also leave the writer's focus mode underneath it.
      if (event.defaultPrevented) return;
      const documentMenuOpen = Boolean($("#document-actions-menu")?.open);
      closeEditorContextMenu();
      $("#document-actions-menu")?.removeAttribute("open");
      toggleHeadingMenu(false);
      toggleInsertMenu(false);
      if (documentMenuOpen) {
        $("#document-actions-menu summary")?.focus();
        return;
      }
      // A mode that hides the way out has to have one.
      if (state.preferences.focusMode && !modalManager.hasOpenModal()) {
        updatePreference({ focusMode: false });
        focusDocument();
      } else if (!modalManager.hasOpenModal() && isCompactDrawer("files") && state.compactDrawer) {
        closeCompactDrawer();
        focusDocument();
      }
    }
    if (event.key === "F1") {
      event.preventDefault();
      if (!modalManager.hasOpenModal()) openHelp();
      return;
    }
    if (
      !event.defaultPrevented &&
      !event.isComposing &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !modalManager.hasOpenModal() &&
      !document.querySelector("dialog[open]") &&
      document.body.dataset.view === "workspace"
    ) {
      if (event.key === "Tab") {
        event.preventDefault();
        cycleDocuments(event.shiftKey ? -1 : 1);
        return;
      }
      if (authoringShortcutKey(event) === "w" && !event.shiftKey) {
        event.preventDefault();
        if (activeDocument()) void requestCloseDocument(activeDocument().id);
        else void closeNewTab();
        return;
      }
    }
    const key = authoringShortcutKey(event);
    if (!key) return;
    if (modalManager.hasOpenModal()) return;
    const formControl =
      event.target instanceof Element &&
      event.target.matches("input,textarea,select,[contenteditable='true']") &&
      !event.target.closest(".editor-surface");
    const tableEditorShortcut =
      event.target.closest?.(".cm-table-cell-editor, .cm-table-cell-input") &&
      ["s", "f", "h", "p", "o", "n", "\\", "+", "=", "-", "0"].includes(key);
    const structuredSave = key === "s" && visibleStructuredView;
    if (formControl && !tableEditorShortcut && !structuredSave) return;
    if (
      $("#workspace-view").classList.contains("active") &&
      !event.altKey &&
      ["+", "=", "-", "0"].includes(key)
    ) {
      event.preventDefault();
      changeDocumentZoom(key === "0" ? 0 : key === "-" ? -1 : 1);
    } else if (key === "p" && event.shiftKey) {
      event.preventDefault();
      openCommandPalette();
    } else if (key === "p") {
      event.preventDefault();
      navigationPicker.open("files");
    } else if (key === "o" && event.shiftKey) {
      event.preventDefault();
      navigationPicker.open("headings");
    } else if (key === "\\") {
      event.preventDefault();
      toggleWorkspacePane("files");
    } else if (key === "f") {
      event.preventDefault();
      openFind({ replace: false });
    } else if (key === "h") {
      event.preventDefault();
      openFind({ replace: true });
    } else if (key === "s") {
      event.preventDefault();
      saveActiveDocument({ saveAs: event.shiftKey });
    } else if (key === "v" && event.shiftKey) {
      // Markdown is plain text; a paste that carries formatting from a browser
      // or a word processor arrives as markup nobody asked for.
      event.preventDefault();
      pasteAsPlainText();
    } else if (key === "o") {
      event.preventDefault();
      chooseAuthoringFiles();
    } else if (key === "n") {
      event.preventDefault();
      createUntitledDocument();
    } else if (key === "t" && !event.shiftKey) {
      event.preventDefault();
      openNewTab();
    } else if (
      ["b", "i", "k"].includes(key) &&
      $("#workspace-view").classList.contains("active") &&
      // Inside the editor these are the editor's own bindings. Handling them
      // here as well ran the command twice against a selection CodeMirror had
      // already changed.
      !(event.target instanceof Element && event.target.closest(".editor-surface"))
    ) {
      event.preventDefault();
      editorCommand(key === "b" ? "bold" : key === "i" ? "italic" : "link");
    }
  });

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || modalManager.hasOpenModal()) return;
      if (event.target.closest?.(".cm-editor-dialog")) return;
      const compactDrawer =
        event.target.closest?.(".editor-surface") &&
        isCompactDrawer("files") &&
        state.compactDrawer;
      if (!state.preferences.focusMode && !compactDrawer) return;
      const completion = $(".cm-tooltip-autocomplete");
      const editorPopupFocused = event.target.closest?.(".cm-selection-toolbar");
      if (completion?.getClientRects().length || editorPopupFocused) return;
      if (
        [
          "#editor-context-menu",
          "#insert-menu",
          "#heading-menu",
          "#format-overflow-menu",
          "#workspace-layout-menu",
        ].some((selector) => !$(selector)?.classList.contains("hidden"))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (state.preferences.focusMode) updatePreference({ focusMode: false });
      else closeCompactDrawer();
      focusDocument();
    },
    true,
  );

  window.addEventListener("beforeunload", (event) => {
    // Flush contextual edits before serializing recovery, even without blur.
    if (!commitAuthoringDrafts() || !state.documents.every(commitMetadataDraft)) {
      event.preventDefault();
      event.returnValue = "";
    }
    for (const model of state.documents) if (documentDirty(model)) saveRecovery(model);
  });

  // Every way the format bar can change width — the window, a pane toggle, a
  // resize drag, the view mode, focus mode — arrives here as one signal.
  for (const button of $$("#format-bar [data-format-movable] button")) {
    const label = document.createElement("span");
    label.className = "format-menu-label";
    label.setAttribute("aria-hidden", "true");
    label.dataset.i18n = button.dataset.i18nAriaLabel;
    label.textContent = t(label.dataset.i18n);
    button.append(label);
  }
  const formatBar = document.querySelector(".format-bar");
  formatBar?.addEventListener("focusin", ({ target }) => syncToolbarTabStop(formatBar, target));
  formatBar?.addEventListener("keydown", (event) => {
    if (
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.isComposing
    )
      return;
    const buttons = [...formatBar.querySelectorAll("button:enabled")].filter(
      (button) => button.getClientRects().length,
    );
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement);
    const step =
      (event.key === "ArrowRight" ? 1 : -1) * (document.documentElement.dir === "rtl" ? -1 : 1);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (index + step + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
  });
  bindExportResizer($("#export-content"), $("#export-resizer"));
  if (formatBar && typeof ResizeObserver === "function") {
    let pending = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(syncFormatBarOverflow);
    }).observe(formatBar);
  } else {
    window.addEventListener("resize", syncFormatBarOverflow);
  }
  let toastPlacementFrame = 0;
  const scheduleToastPlacement = () => {
    cancelAnimationFrame(toastPlacementFrame);
    toastPlacementFrame = requestAnimationFrame(syncExportToastPlacement);
  };
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(scheduleToastPlacement);
    for (const selector of ["#export-view", "#export-view .export-dock"]) {
      const region = $(selector);
      if (region) observer.observe(region);
    }
  }
  window.addEventListener("resize", scheduleToastPlacement);
  window.visualViewport?.addEventListener("resize", scheduleToastPlacement);
}

async function readShelfSource(item, path) {
  if (item.type === "book") {
    const project = await openProject(path);
    if (!project.book) throw new Error();
    return {
      path: project.path,
      title: String(project.book.title || project.name).slice(0, 240),
      detail: "",
      author: "",
    };
  }
  const result = await (isMarkdownPath(path) ? readDocument : readTextDocument)(path);
  if (item.type === "resume" && !resumeData(result.content)) throw new Error();
  if (item.type === "sheet" && !sheetData(result.content)) throw new Error();
  const data = describe({ ...result, libraryType: item.type });
  return { ...data, path: result.path };
}

const library = createShelf({
  readShelfSource,
  state,
  t,
  create(type) {
    if (type === "book") {
      openNewBookModal({ stayInLibrary: true });
      return;
    }
    const model = createTypedDraft(type);
    state.documents.push(model);
    renderWorkspace();
    return model.id;
  },
  async open(item) {
    if (!item.path) {
      if (!state.documents.some((m) => m.id === item.id)) return false;
      await activateDocument(item.id);
      return true;
    }
    if (item.type === "book") {
      const payload = await loadProject(item.path, {
        announce: false,
        requireBook: true,
        revealSidebar: false,
      });
      return Boolean(payload?.book || payload?.project?.book);
    }
    const model = await openAuthoringPaths([item.path], { catalogue: false });
    if (!model) return false;
    model.libraryType = describe(model, item)?.type;
    model.libraryMember = true;
    await library.remember(model);
    return true;
  },
  async locate(item, rows) {
    const paths =
      item.type === "book"
        ? [await invoke("pick_project_directory")]
        : await invoke("pick_library_files");
    if (!paths?.length || !paths[0]) return null;
    const path = paths[0];
    if (
      paths.length !== 1 ||
      rows.some((r) => r.id !== item.id && pathKey(r.path) === pathKey(path))
    ) {
      toast(t("shelfInvalidLink"), "error");
      return null;
    }
    try {
      if (item.type === "note" && !/\.txt$/i.test(path)) throw new Error();
      if (["resume", "sheet"].includes(item.type) && !/\.json$/i.test(path)) throw new Error();
      if (
        ["article", "document"].includes(item.type) &&
        !isMarkdownPath(path) &&
        !(item.type === "document" && /\.json$/i.test(item.path) && /\.json$/i.test(path))
      )
        throw new Error();
      return await readShelfSource(item, path);
    } catch {
      toast(t("shelfInvalidLink"), "error");
      return null;
    }
  },
  editDraft: (model) => {
    if (!saveRecovery(model).ok) throw new Error("recovery");
  },
  discardDraft: requestCloseDocument,
  sourceIsOpen(item) {
    const key = pathKey(item.path);
    const matches = (value) => {
      const path = pathKey(value);
      return path && (path === key || (item.type === "book" && path.startsWith(key + "/")));
    };
    return matches(state.project?.path) || state.documents.some((model) => matches(model.path));
  },
  sourceDeleted(item) {
    const key = pathKey(item.path);
    for (const { path } of state.recents) {
      const current = pathKey(path);
      if (current === key || (item.type === "book" && current.startsWith(key + "/")))
        state.recents = removeRecent(state.recents, path);
    }
    state.recents = writeRecents(state.recents);
    newTabPage.render();
    toast(t("shelfSourceDeleted"), "success");
  },
  errorCode: (error) => {
    const data = errorPayload(error);
    return data.application_code || data.data?.application_code || data.code;
  },
  onChange: () => renderLibraryMembership(),
});

const newTabPage = createNewTabPage($("#new-tab-page"), {
  t,
  locale: () => state.locale,
  recents: () => state.recents,
  typeOf: (path) => library.typeFor(path),
  libraryCount: () => library.count(),
  openFile: () => chooseAuthoringFiles(),
  openRecent: (path) => openAuthoringPaths([path]),
  forgetRecent(path) {
    state.recents = writeRecents(removeRecent(state.recents, path));
    newTabPage.render();
  },
  create(type) {
    if (type === "book") openNewBookModal();
    else activateNewDraft(createTypedDraft(type));
  },
  showLibrary: () => {
    showView("library");
    library.focusNew();
  },
});

async function boot() {
  modalManager = createModalManager(document);
  navigationPicker = createNavigationPicker({
    manager: modalManager,
    t,
    openCommands: openCommandPalette,
    getEntries: (scope) =>
      scope === "headings"
        ? extractOutline(activeDocument()?.content || "").map((item) => ({
            id: `heading:${item.line}`,
            label: item.title,
            detail: `${t("lineShort")} ${item.line}`,
            line: item.line,
            level: item.level,
            documentId: activeDocument()?.id,
            contentVersion: activeDocument()?.contentVersion,
          }))
        : documentNavigationEntries(state.documents, state.project, state.recents),
    onChoose: async (entry, scope) => {
      if (scope === "headings") {
        if (
          entry.documentId === activeDocument()?.id &&
          entry.contentVersion === activeDocument()?.contentVersion
        )
          goToLine(entry.line);
        else focusDocument();
      } else {
        showView("workspace");
        if (entry.documentId) await activateDocument(entry.documentId);
        else if (entry.recentPath) await openAuthoringPaths([entry.recentPath]);
        else await openProjectRelativeFile(entry.relativePath);
      }
    },
  });
  applyInterfacePreferences();
  applyWorkspaceLayout();
  for (const query of ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)"]) {
    try {
      matchMedia(query).addEventListener("change", () => {
        if (state.preferences.theme === "system" || state.preferences.reducedMotion === "system") {
          applyInterfacePreferences();
        }
      });
    } catch {
      // Older WebViews still use the saved explicit preference values.
    }
  }
  const textarea = $("#markdown-editor");
  const diagramCache = new Map();
  let diagramSequence = 0;
  async function renderEditorDiagram(source) {
    if (source.length > 64_000) return null;
    if (!diagramCache.has(source)) {
      if (diagramCache.size >= 32) diagramCache.delete(diagramCache.keys().next().value);
      // Use an isolated fence longer than every run inside the diagram.
      const fence = "~".repeat(
        Math.max(2, ...Array.from(source.matchAll(/~+/g), ([run]) => run.length)) + 1,
      );
      const pending = previewDocumentText({ content: fence + "mermaid\n" + source + "\n" + fence })
        .then((result) => result.body_html)
        .catch((error) => {
          diagramCache.delete(source);
          throw error;
        });
      diagramCache.set(source, pending);
    }
    const fragment = safePreviewHtml(
      await diagramCache.get(source),
      "editor-diagram-" + ++diagramSequence + "-",
    );
    return prepareEditorDiagram(fragment.querySelector(".md2pdf-mermaid-svg"));
  }
  const editorOptions = {
    locale: state.locale,
    strings: editorStrings(),
    theme: document.documentElement.dataset.theme,
    mode: editorModeForView(state.preferences.viewMode),
    typewriter: state.preferences.typewriter,
    onContextMenu: openEditorContextMenu,
    onLeaveEditor: moveFocusOutOfEditor,
    resolveAsset: resolveEditorAsset,
    requestOnlineImage: (origin, source) => onlineImageOptions().onRequest(origin, source),
    renderDiagram: renderEditorDiagram,
    renderMath: (container, { isCurrent } = {}) =>
      typesetPreviewMath(container, { isCurrent, errorLabel: t("previewMathFailed") }),
    getCompletions: () =>
      activeDocument()?.projectPath === state.project?.path ? state.bibliographyEntries : [],
    onChange: onEditorInput,
    onSelectionChange: () => {
      if (visibleStructuredView) return;
      updateEditorMetrics();
      const position = editorAdapter.lineAtOffset();
      syncPreviewToEditorLine(position.line);
    },
    onScroll: (scrollTop) => {
      if (!editorAdapter?.usesNativeLineNumbers) $("#line-gutter").scrollTop = scrollTop;
      syncPreviewFromEditorScroll(scrollTop);
    },
  };
  try {
    const { createCodeMirrorEditorAdapter } = await import("./vendor/codemirror-editor.bundle.mjs");
    editorAdapter = createCodeMirrorEditorAdapter(textarea, editorOptions);
    markdownEditorFactory = createCodeMirrorEditorAdapter;
    sharedEditorOptions = {
      resolveAsset: resolveEditorAsset,
      requestOnlineImage: editorOptions.requestOnlineImage,
      renderDiagram: renderEditorDiagram,
      renderMath: editorOptions.renderMath,
    };
    bindEditorHistoryShortcuts(editorAdapter);
    textarea.closest(".editor-surface")?.classList.add("professional-editor");
    textarea.closest(".editor-surface")?.setAttribute("data-editor", "codemirror");
  } catch (error) {
    console.error("CodeMirror initialization failed; using the safe textarea fallback.", error);
    editorAdapter = createEditorAdapter(textarea, editorOptions);
    textarea.closest(".editor-surface")?.setAttribute("data-editor", "textarea");
  }
  setLocale(state.locale);
  renderAdvancedOptions();
  selectPreset("automatic");
  bindEvents();
  void library.initialize();
  renderAssets([]);
  renderProblems(null);
  renderCitations(null);
  renderBookWorkspace();
  try {
    await listen("sidecar-progress", (event) => {
      const params = event.payload?.params || {};
      const percent = Math.round(Math.max(0, Math.min(1, Number(params.fraction) || 0)) * 100);
      if (params.request_id === state.activeBookRequestId) {
        setBookOperationStatus(`${params.message || t("bookOperationRunning")} · ${percent}%`, {
          running: true,
        });
        return;
      }
      if (params.request_id !== state.activeRequestId) return;
      setExportProgress(percent);
      if (params.message && !state.cancelledExportRequestId) {
        updateExportMessage(params.message);
      }
    });
    await listen("desktop-update-progress", (event) => {
      const payload = event.payload || {};
      if (!state.updateInstalling) return;
      if (payload.event === "progress") {
        state.updateDownloaded += Number(payload.chunk_length) || 0;
        if (Number(payload.content_length) > 0) state.updateTotal = Number(payload.content_length);
        updateUi();
      } else if (payload.event === "finished") {
        state.updateDownloaded = state.updateTotal || state.updateDownloaded;
        updateUi();
      }
    });
    await listen("desktop-open-files", (event) => openAuthoringPaths(event.payload || []));
    const launchFiles = await invoke("take_launch_files");
    if (launchFiles?.length) {
      await openAuthoringPaths(launchFiles);
      if (activeDocument() && !modalManager.hasOpenModal()) focusDocument();
    } else {
      const session = readSession();
      if (session.projectPath) {
        try {
          await loadProject(session.projectPath, {
            announce: false,
            openFirstChapter: false,
            background: true,
          });
        } catch {
          await clearProjectState();
        }
      }
      if (session.paths.length) {
        const restoration = openAuthoringPaths(session.paths, {
          catalogue: false,
          background: true,
        });
        const activationSequence = state.documentActivationSequence;
        await restoration;
        const active = findDocumentByPath(state.documents, session.activePath);
        if (active && activationSequence === state.documentActivationSequence)
          await activateDocument(active.id, { focus: "background" });
      }
    }
  } catch (error) {
    toast(errorText(error), "error");
  }
  await engineHealth();
  await initializeUpdater();
  const drafts = readRecoveries().filter((item) => !item.path);
  let restoredDrafts = 0;
  for (const recovery of drafts) {
    const recoveredId = recovery.key.startsWith("draft:")
      ? recovery.key.slice("draft:".length)
      : null;
    if (recoveredId && state.documents.some((model) => model.id === recoveredId)) continue;
    const model = createDocument({ content: recovery.content, kind: recovery.kind || "markdown" });
    if (recovery.libraryType) model.libraryType = recovery.libraryType;
    if (recovery.libraryAppearance) model.libraryAppearance = recovery.libraryAppearance;
    if (recovery.libraryHidden) model.libraryMember = false;
    if (recoveredId) model.id = recoveredId;
    model.title = recovery.title || model.title;
    state.documents.push(model);
    restoredDrafts += 1;
  }
  if (restoredDrafts) renderWorkspace();
}

boot();
