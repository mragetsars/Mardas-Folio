import { createStudioSourceHandoff } from "./features/export/source-handoff.mjs";
import { createStudioSourceSelection } from "./features/export/source-selection.mjs";
import { createFormatDialog } from "./features/export/format-dialog.mjs";
import { createDraftActions } from "./features/workspace/draft-actions.mjs";
import { createAuthoringFileActions } from "./features/workspace/file-opening.mjs";
import { createProjectNavigation } from "./features/workspace/project-navigation.mjs";
import { createProjectLifecycle } from "./features/workspace/project-lifecycle.mjs";
import { createEditorChangeHandler } from "./features/workspace/editor-changes.mjs";
import { createPreviewRenderer } from "./features/export/preview-renderer.mjs";
import { createStudioPane } from "./features/export/studio-pane.mjs";
import { createSetupSummary } from "./features/export/setup-summary.mjs";
import { createCitationPanel } from "./features/documents/citation-panel.mjs";
import { createEditorTransactions } from "./features/documents/editor-transactions.mjs";
import { createWorkspaceClipboard } from "./features/workspace/clipboard.mjs";
import { createEditorContextMenu } from "./features/workspace/context-menu.mjs";
import { createDocumentStatus } from "./features/workspace/document-status.mjs";
import { createAuthoringMode } from "./features/workspace/authoring-mode.mjs";
import { createDocumentView } from "./features/workspace/document-view.mjs";
import { createDocumentPresenter } from "./features/documents/document-presenter.mjs";
import { createEditorFocus } from "./features/workspace/editor-focus.mjs";

import { setTruncatableText } from "./ui/truncatable-text.mjs";
import { readShelfSource, createLibraryLocator } from "./features/library/source.mjs";
import { navigationCommands } from "./features/workspace/navigation-commands.mjs";
import { authoringCommands } from "./features/workspace/authoring-commands.mjs";
import { creationCommands } from "./features/documents/creation-commands.mjs";
import { projectCommands } from "./features/workspace/project-commands.mjs";
import { fileCommands } from "./features/workspace/file-commands.mjs";
import { settingsCommands } from "./features/settings/settings-commands.mjs";
import { viewCommands } from "./features/workspace/view-commands.mjs";
import { bindUtilities } from "./features/workspace/utility-menu.mjs";
import { bindWorkspaceChrome } from "./features/workspace/workspace-chrome.mjs";
import { bindShelfControls } from "./features/library/shelf-controls.mjs";
import { bindStudioControls } from "./features/export/studio-controls.mjs";
import { bindEscapeFocus } from "./features/workspace/escape-focus.mjs";
import { bindNavigatorControls } from "./features/workspace/navigator-controls.mjs";
import { bindEditingControls } from "./features/workspace/editing-controls.mjs";
import { bindInspectorToggle } from "./features/workspace/inspector-toggle.mjs";
import { bindRecoveryOnClose } from "./features/documents/recovery-on-close.mjs";
import { bindFormatNavigation } from "./features/workspace/format-navigation.mjs";
import { bindToastPlacement } from "./features/export/toast-placement.mjs";
import { createEventScope } from "./ui/event-scope.mjs";
import { createDocumentSurfaces } from "./features/documents/document-surfaces.mjs";
import { createEngineRuntime } from "./features/settings/engine-runtime.mjs";
import { createStructuredViewSession } from "./features/documents/structured-view-session.mjs";
import { createResumeReferenceImport } from "./features/documents/resume-import-controller.mjs";
import { createShelf } from "./features/library/shelf.mjs";
import { createWorkspaceLibraryMembership } from "./features/library/workspace-membership.mjs";

import { describe } from "./features/documents/document-summary.mjs";
import { librarySourceContains } from "./features/library/catalog.mjs";
import { createDocumentPersistence } from "./features/documents/persistence.mjs";
import { createOpenDocuments } from "./features/documents/open-documents.mjs";
import { createDocumentActivation } from "./features/documents/document-activation.mjs";

import { createDocumentTabs } from "./features/documents/tabs.mjs";
import { createBookChapters } from "./features/books/chapters.mjs";
import { createBookOperations } from "./features/books/operations.mjs";
import { createBookCreation } from "./features/books/creation.mjs";
import { createExportController } from "./features/export/controller.mjs";
import { createStudioPickerRequests } from "./features/export/picker-requests.mjs";
import { createStudioSelection } from "./features/export/selection.mjs";
import { createPreviewSanitizer } from "./preview/sanitize.mjs";
import { prepareEditorDiagram } from "./features/workspace/editor-diagram.mjs";
import { createNotifications } from "./ui/notifications.mjs";

import { createUpdater } from "./features/settings/updater.mjs";
import { createSettingsController } from "./features/settings/controller.mjs";
import { createOnboarding } from "./features/settings/onboarding.mjs";
import { createCommandPalette } from "./ui/command-palette.mjs";
import { createWorkspacePanes } from "./features/workspace/panes.mjs";
import { createAreaNavigation } from "./features/workspace/area-navigation.mjs";
import { createWritingAppearance } from "./features/workspace/writing-appearance.mjs";
import { createDocumentViewModes } from "./features/workspace/document-view-modes.mjs";
import { createWorkspaceInspector } from "./features/workspace/inspector.mjs";
import { createProjectWorkspace } from "./features/workspace/project.mjs";
import { createProjectSearch } from "./features/workspace/project-search.mjs";

import { isProjectMarkdownOnly } from "./core/publication-formats.mjs";
import { basename } from "./core/path-names.mjs";

import { createTranslator } from "./core/i18n.mjs";
import { bindExportResizer } from "./features/export/resizer.mjs";
import { optionAppliesTo } from "./features/export/render-options.mjs";
import { createExportOptionsPanel } from "./features/export/export-options-panel.mjs";
import { createDocumentDesign } from "./features/export/document-design.mjs";
import { createStudioSaves } from "./features/export/studio-saves.mjs";
import { createStudioDesignController } from "./features/export/studio-design-controller.mjs";
import { documentType, isNoteModel, isMarkdownModel } from "./features/documents/document-type.mjs";
import { createRecentDocuments } from "./features/documents/recents.mjs";
import { takeLaunchFiles } from "./adapters/authoring-api.mjs";
import { cancelSidecarRequest } from "./adapters/sidecar-api.mjs";
import { listen } from "./adapters/tauri.mjs";
import { pickSupportBundleOutput, writeSupportBundle } from "./adapters/support-api.mjs";
import { createWindowChrome, watchWindowClose } from "./adapters/window-chrome.mjs";
import {
  createDocument,
  documentDirty,
  pathKey,
  updateDocumentContent,
} from "./core/documents.mjs";
import { saveRecovery } from "./features/documents/recovery.mjs";
import {
  createDocumentRecovery,
  recoverUntitledDocuments,
} from "./features/documents/recovery-session.mjs";
import { restoreAuthoringSession } from "./features/documents/session.mjs";
import { extractOutline } from "./core/markdown-analysis.mjs";

import { createDocumentAssetsPanel } from "./features/documents/document-assets-panel.mjs";
import { createDocumentImageScope } from "./features/documents/document-image-scope.mjs";
import { createMetadataForm } from "./features/documents/metadata-form.mjs";
import { createDocumentDiagnostics } from "./features/documents/document-diagnostics.mjs";
import { createDocumentSearch } from "./features/documents/document-search.mjs";
import { createEditorAdapter } from "./features/documents/editor-adapter.mjs";
import { createAuthoringOpenRequests } from "./features/documents/open-requests.mjs";
import {
  createDocumentLinkNavigation,
  isDocumentLink,
} from "./features/documents/link-navigation.mjs";
import { createFileDocumentLoader } from "./features/documents/file-document-loader.mjs";
import { createProjectDocumentLoader } from "./features/documents/project-document-loader.mjs";
import { captureDocumentContext, documentContextCurrent } from "./core/request-context.mjs";
import { createSaveCoordinator } from "./core/save-coordinator.mjs";
import { createEditorStatus } from "./features/workspace/editor-status.mjs";

import { createHeaderPopovers } from "./features/workspace/header-popovers.mjs";
import {
  canPublishWorkspaceDocument,
  createWorkspacePublication,
} from "./features/workspace/publication.mjs";
import { createConfirmationQueue } from "./core/confirmation-queue.mjs";
import { createExportPreviewSession } from "./features/export/preview-session.mjs";
import { createStudioPreviewView } from "./features/export/preview-view.mjs";
import {
  createPreferences,
  editorModeForView,
  nextDocumentZoom,
  readLocalePreference,
  writeLocalePreference,
} from "./features/settings/preferences.mjs";
import { templateContent, templateList } from "./core/templates.mjs";
import { createNewTabPage } from "./features/workspace/new-tab.mjs";
import { documentNavigationEntries } from "./core/document-navigation.mjs";
import { createEditorToolbar } from "./features/workspace/editor-toolbar.mjs";
import { createEditorCommandActions } from "./features/workspace/editor-command-actions.mjs";
import { presentConfirmation } from "./ui/confirmation-dialog.mjs";
import { createModalManager } from "./ui/modal-manager.mjs";

import { bindAuthoringShortcuts } from "./features/workspace/authoring-shortcuts.mjs";
import { typesetPreviewMath } from "./preview/math.mjs";

import { releasePdfPreview } from "./adapters/publication-api.mjs";
import { createBibliographyRequests } from "./features/documents/bibliography-requests.mjs";
import { createProjectSession } from "./core/project-lifecycle.mjs";
import {
  previewPdfPage,
  previewDocumentText,
  measureSheet,
  continueSheetCell,
  readLocalDocumentFile,
  pickLibraryFiles,
} from "./adapters/authoring-api.mjs";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const studioSelection = createStudioSelection();
const headerPopovers = createHeaderPopovers({
  root: document,
  beforeOpen() {
    documentSearch.dismiss();
    closeTabPopup();
  },
  buildOverflow: () => editorToolbar?.buildMenu(),
  prepareExport: prepareWorkspaceExportMenu,
  focusDocument: (...args) => focusDocument(...args),
});
const preferences = createPreferences({ root: document.documentElement });
const openDocuments = createOpenDocuments();
const areaNavigation = createAreaNavigation({
  root: document,
  canNavigate: commitAuthoringDrafts,
  openStudio: requestStudioArea,
  beforeShow(name) {
    closeCommandPalette();
    documentSearch.dismiss();
    closeTabPopup();
    headerPopovers.close();
    if (name !== "workspace") openDocuments.invalidateActivation();
    $("#document-actions-menu").open = false;
  },
  onLeave: {
    workspace: () => structuredView.unmount(),
    export() {
      studioPickers.invalidate();
      exportPreview.leave();
    },
  },
  afterShow(name) {
    renderWindowTitle();
    if (name !== "workspace" && preferences.current.focusMode)
      updatePreference({ focusMode: false });
    if (name === "workspace") applyWorkspaceLayout();
    if (name === "library") library.render();
    $("#app-main")?.focus({ preventScroll: true });
    syncExportToastPlacement();
  },
  onNavigate: {
    workspace() {
      renderWorkspace();
      focusDocument();
      if (activeDocument()) void documentAssets.refresh();
    },
    export() {
      if (!studioSelection.current.sourcePath) return;
      void renderStudioDesign();
      schedulePdfPreview(0);
    },
  },
  focusLibraryStart: () => library.focusNew(),
});
const { show: showView, navigate: navigateArea } = areaNavigation;
const recentDocuments = createRecentDocuments();
const { activeDocument, list: getDocuments, findByPath: findOpenDocument } = openDocuments;
const projectSession = createProjectSession(getDocuments);
const inspector = createWorkspaceInspector({
  root: $("#author-sidebar"),
  onActivate: activateSidebar,
});
const { capture: currentProjectContext, isCurrent: projectContextIsCurrent } = projectSession;
let editorAdapter = null;
let modalManager = null;
const saveCoordinator = createSaveCoordinator({ isDirty: documentDirty });
const studioPickers = createStudioPickerRequests(
  () => document.body.dataset.view === "export" && !studioIsBusy(),
);
function captureAuthoringContext({ background = false } = {}) {
  const activationIsCurrent = openDocuments.captureActivation();
  if (background) return activationIsCurrent;
  const areaIsCurrent = areaNavigation.capture();
  return () => activationIsCurrent() && areaIsCurrent();
}

const authoringOpenRequests = createAuthoringOpenRequests({
  readSource: readLocalDocumentFile,
  captureContext: captureAuthoringContext,
});
const askConfirmation = createConfirmationQueue((details) =>
  presentConfirmation($("#confirm-modal"), modalManager, {
    ...details,
    confirmLabel: details.confirmLabel || t("confirm"),
  }),
);
const translator = createTranslator(readLocalePreference(undefined, "en"));
const t = (key) => translator.t(key);
const writingAppearance = createWritingAppearance({
  root: $("#writing-appearance"),
  update: updateDocumentView,
  zoom: changeDocumentZoom,
  t,
});
const documentViewModes = createDocumentViewModes($(".view-modes"), {
  onSelect: (...args) => setViewMode(...args),
});
const editorStatus = createEditorStatus({
  query: $,
  t,
  locale: () => translator.locale,
  readEditor: () => ({
    model: activeDocument(),
    editor: currentEditor(),
    mode: effectiveViewMode(),
    sheet: Boolean(structuredView.current?.activeWriter),
  }),
  cellPosition: () => activeCellWriter()?.editor?.lineAtOffset?.(),
  onCursor: updateFormattingState,
  goToLine,
});
const {
  update: updateEditorMetrics,
  schedule: scheduleStructuredMetrics,
  updateCellCursor,
} = editorStatus;
const windowChrome = createWindowChrome(t);

function renderWindowTitle() {
  const view = document.body.dataset.view;
  const context =
    view === "workspace"
      ? activeDocument()?.title || t("editorArea")
      : view === "export"
        ? basename(studioSelection.current.sourcePath) || t("publishArea")
        : t("shelfTitle");
  if (windowChrome) windowChrome.setContext(context);
  else $("#window-context").textContent = context;
}

const structuredOptions = {
  t,
  current: activeDocument,
  editable: documentEditable,
  apply: (...args) => applyStructuredContent(...args),
  undo: (command) => currentEditor().runCommand?.(command),
  sourceMode: () => setViewMode("source"),
};
const importReferenceResumeDraft = createResumeReferenceImport({
  captureContext: captureAuthoringContext,
  activateDraft: (...args) => activateNewDraft(...args),
  getLocale: () => translator.locale,
  t,
  toast: (message, kind) => toast(message, kind),
});
// Set once the editor bundle has loaded: the factory and the options every editor shares.
let markdownEditorFactory = null;
let sharedEditorOptions = null;
let editorToolbar;
const structuredView = createStructuredViewSession({ onLeave: () => documentSearch.clearHit() });
const surfaces = createDocumentSurfaces({
  query: $,
  session: structuredView,
  structuredOptions,
  importReferenceResumeDraft,
  askConfirmation,
  assets: () => documentAssets,
  sheetCellEditor,
  syncEditingTools,
  copyText: (text) => copyToClipboard(text),
});
const editorCommands = createEditorCommandActions({
  t,
  readContext: editorCommandContext,
  execute: runEditorCommand,
});

/** Sheet cells use the document Markdown editor for both reading and writing. */
function sheetCellEditor(textarea, { onChange, label, placeholder }) {
  if (!markdownEditorFactory || !sharedEditorOptions) return null;
  let adapter;
  adapter = markdownEditorFactory(textarea, {
    ...sharedEditorOptions,
    locale: translator.locale,
    strings: editorStrings(),
    theme: document.documentElement.dataset.theme,
    mode: "live",
    typewriter: false,
    onSelectionChange: () => {
      if (activeCellWriter()?.editor !== adapter) return;
      updateCellCursor();
      updateFormattingState();
    },
    // Escape, then Tab, leaves the cell editor in the Sheet's own focus order.
    onLeaveEditor: (backwards) => moveFocusOutOfEditor(backwards, textarea.parentElement),
    onChange,
  });
  adapter.setAriaLabel?.(label);
  adapter.setTextPresentation?.({ wrap: true, prompt: placeholder });
  return adapter;
}
const { toast, translate: translateNotifications } = createNotifications({ query: $, t });
const engine = createEngineRuntime({
  query: $,
  t,
  onCapabilities: (...args) => renderExportFiles(...args),
  onError: (error) => toast(errorText(error), "error"),
});
const documentMetadata = createMetadataForm({
  query: $,
  getDocument: activeDocument,
  canEdit: documentEditable,
  applyContent(model, content) {
    if (model === activeDocument()) return applyStructuredContent(content, true);
    updateDocumentContent(model, content);
    return true;
  },
  onConflict(model) {
    toast(t("metadataConflict"), "warning");
    if (model === activeDocument()) activateSidebar("frontmatter");
  },
  openAdvanced: openAdvancedMetadata,
});
const documentImages = createDocumentImageScope({
  activeDocument,
  hasDocument: openDocuments.contains,
  typeOf: documentType,
  isNote: isNoteModel,
  onChange() {
    editorAdapter?.refreshAssets?.();
    surfaces.refreshAssets();
  },
});
const fileDocuments = createFileDocumentLoader({
  read: authoringOpenRequests.read,
  findDocument: findOpenDocument,
  addDocument: openDocuments.add,
  prepareSource: (...args) => prepareStudioSourceForEditor(...args),
  attachProject: projectSession.attach,
  allowImages: documentImages.allow,
  library: {
    contains: (path) => library.contains(path),
    typeFor: (path) => library.typeFor(path),
    remember: (model) => library.remember(model),
  },
});
const projectDocuments = createProjectDocumentLoader({
  findDocument: findOpenDocument,
  addDocument: openDocuments.add,
  isLibraryMember: (path) => library.contains(path),
  prepareSource: (...args) => prepareStudioSourceForEditor(...args),
  images: documentImages,
});
const documentAssets = createDocumentAssetsPanel({
  query: $,
  readTarget: (options) => activeDocumentRequest({ ...options, requireContent: false }),
  isVisible: () =>
    document.body.dataset.view === "workspace" &&
    workspacePaneOpen("sidebar") &&
    inspector.selected === "assets",
  canEdit: documentEditable,
  isMarkdown: isMarkdownModel,
  allowImages: documentImages.allow,
  insertText: (...args) => insertAtCursor(...args),
  applyContent: (...args) => applyEditorContent(...args),
  focusDocument: (...args) => focusDocument(...args),
  t,
  toast,
  errorText,
});
const updater = createUpdater({
  getDocuments,
  flushStudioSaves: () => studioSaves.flushAll(),
  query: $,
  t,
  toast,
  errorText,
  isDirty: documentDirty,
  hasActiveTasks: () => Boolean(studioIsBusy() || projectSearch.isBusy() || bookIsBusy()),
  confirm: askConfirmation,
  save: (model) => saveCoordinator.save(model, () => persistDocumentModel(model)),
  refreshAuthoring: () => updateAuthoringMode(activeDocument()),
});
const {
  openSettings,
  settingEntries,
  bind: bindSettings,
} = createSettingsController({
  getPreferences: () => preferences.current,
  getLocale: () => translator.locale,
  updatePreferences: updatePreference,
  restartOnboarding: () => {
    preferences.update({ onboardingComplete: false });
    onboarding.open($("#settings-button"));
  },
  query: $,
  getModalManager: () => modalManager,
  setLocale,
  t,
  toast,
});
const { openCommandPalette, closeCommandPalette } = createCommandPalette({
  query: $,
  settingEntries: () => {
    const items = settingEntries();
    if (document.body.dataset.view === "export") {
      items.push(
        ...exportOptions.searchEntries(() => {
          setExportPane("setup");
          exportOptions.setOpen(true, { focus: false });
        }),
      );
    }
    return items;
  },
  canSearchHeadings: () =>
    document.body.dataset.view === "workspace" &&
    Boolean(activeDocument()) &&
    isMarkdownModel(activeDocument()),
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
      : documentNavigationEntries(
          getDocuments(),
          projectSession.project,
          recentDocuments.list(),
          library.items(),
        ),
  onChoose: async (entry, scope) => {
    if (scope === "headings") {
      if (
        entry.documentId === activeDocument()?.id &&
        entry.contentVersion === activeDocument()?.contentVersion
      )
        goToLine(entry.line);
      else focusDocument();
    } else {
      if (!commitAuthoringDrafts()) return;
      if (entry.libraryItem) {
        showView("library");
        await library.openItem(entry.libraryItem);
        return;
      }
      showView("workspace");
      if (entry.documentId) await activateDocument(entry.documentId);
      else if (entry.recentPath) await openAuthoringPaths([entry.recentPath]);
      else await openProjectRelativeFile(entry.relativePath);
    }
  },
  getModalManager: () => modalManager,
  commandDefinitions,
  t,
  toast,
  errorText,
});
const {
  applyWorkspaceLayout,
  applyNavigatorContext,
  isNavigatorShown,
  activateNavigator,
  isCompactDrawer,
  workspacePaneOpen,
  setWorkspacePaneOpen,
  toggleWorkspacePane,
  resetWorkspaceLayout,
  resizeWorkspace,
  hasCompactDrawer,
  closeCompactDrawer,
  bind: bindWorkspacePanes,
} = createWorkspacePanes({
  query: $,
  queryAll: $$,
  activeDocument,
  isMarkdownModel,
  focusDocument: (...args) => focusDocument(...args),
});

const projectSearch = createProjectSearch({
  query: $,
  getProjectPath: activeProjectPath,
  captureProjectContext: currentProjectContext,
  projectContextIsCurrent,
  openProjectRelativeFile: (...args) => openProjectRelativeFile(...args),
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
});

const {
  chooseProjectDirectory,
  loadProject,
  refreshActiveProject,
  openProjectSettings,
  renderProjectWorkspace,
  invalidateOpening: invalidateProjectOpening,
  bind: bindProjectControls,
} = createProjectWorkspace({
  getProject: () => projectSession.project,
  getProjectGeneration: () => projectSession.generation,
  search: projectSearch,
  query: $,
  activeDocument,
  beginDocumentActivation: openDocuments.beginActivation,
  openProjectRelativeFile: (...args) => openProjectRelativeFile(...args),
  invalidateBookTaskForProjectChange: () => invalidateBookTaskForProjectChange(),
  applyProjectPayload: (...args) => applyProjectPayload(...args),
  onBookOpened: (payload) => library.rememberBook(payload.project || payload),
  renderFileNavigator: () => renderFileNavigator(),
  showView,
  activateSidebar,
  closeCompactDrawer,
  setTruncatableText,
  t,
  toast,
  errorText,
});

const activateDocument = createDocumentActivation({
  documents: openDocuments,
  commitDrafts: commitAuthoringDrafts,
  prepare: documentImages.allow,
  beforeActivate() {
    closeTabPopup();
    headerPopovers.close("heading", "insert", "overflow");
  },
  onActivated(model, focus) {
    if (focus !== "background") showView("workspace");
    documentAssets.invalidate();
    bibliographyRequests.invalidate();
    persistSession();
    renderWorkspace();
    if (focus === "background" || documentRecovery.offer(model)) return;
    if (focus === "tab") focusDocumentTab(model.id);
    else focusDocument();
    if (model.path) documentAssets.refresh();
  },
});

const {
  saveActiveDocument,
  persistDocumentModel,
  requestCloseDocument,
  requestCloseDocuments,
  scheduleRecovery,
} = createDocumentPersistence({
  openDocuments,
  query: $,
  commitDrafts: (model = activeDocument()) =>
    (model !== activeDocument() || commitAuthoringDrafts()) && documentMetadata.commit(model),
  activeDocument,
  isMarkdownModel,
  saveCoordinator,
  activateDocument,
  focusDocument: (...args) => focusDocument(...args),
  saveRecent: recentDocuments.remember,
  onSaved: (model) => library.remember({ ...model, content: model.savedContent }),
  persistSession,
  renderWorkspace,
  renderDocumentTabs: () => renderDocumentTabs(),
  refreshActiveProject,
  setSaveState: (...args) => setSaveState(...args),
  askConfirmation,
  t,
  toast,
  errorText,
  errorPayload,
});
const {
  renderDocumentTabs,
  revealActiveTab,
  renderFileNavigator,
  focusTab: focusDocumentTab,
  bind: bindDocumentTabs,
  cycle: cycleDocuments,
  closePopup: closeTabPopup,
} = createDocumentTabs({
  selection: openDocuments,
  getLocale: () => translator.locale,
  query: $,
  activateDocument,
  requestCloseDocuments,
  closeCompactDrawer,
  closeNewTab: () => void closeNewTab(),
  persistSession,
  t,
});
const documentRecovery = createDocumentRecovery({
  query: $,
  getModalManager: () => modalManager,
  hasDocument: openDocuments.contains,
  activateDocument,
  formatMoment,
  t,
});
const documentLinks = createDocumentLinkNavigation({
  getTarget: () => activeDocumentRequest({ requireView: true }),
  getProjectPath: activeProjectPath,
  canFollow: canFollowLink,
  whenPreviewVacated: () => exportPreview.whenVacated(),
  navigate(resolved, projectPath) {
    if (projectPath && resolved.relative_path)
      return openProjectRelativeFile(resolved.relative_path);
    const existing = findOpenDocument(resolved.path);
    return existing ? activateDocument(existing.id) : openAuthoringPaths([resolved.path]);
  },
  goToLine,
  closeReview: () => modalManager.close($("#book-review-modal")),
  toast,
  errorPayload,
  t,
});
const documentDiagnostics = createDocumentDiagnostics({
  query: $,
  t,
  getLocale: () => translator.locale,
  readTarget: () => activeDocumentRequest({ requireView: true }),
  isMarkdownModel,
  projectDiagnostics: () => projectSession.diagnostics,
  setInline: (items) => editorAdapter?.setDiagnostics?.(items),
  goToLine,
  openProjectFile: (...args) => openProjectRelativeFile(...args),
  showProblems: () => activateSidebar("problems"),
  toast,
  errorText,
});
const documentSearch = createDocumentSearch({
  query: $,
  t,
  getLocale: () => translator.locale,
  readTarget: () => {
    const model = activeDocument();
    return {
      documentId: model?.id,
      markdown: isMarkdownModel(model),
      editable: documentEditable(),
      viewMode: effectiveViewMode(),
      editor: currentEditor(),
      adapter: editorAdapter,
      structured: structuredView.current,
    };
  },
  focusDocument: (...args) => focusDocument(...args),
  showSource: () => setViewMode("source"),
  applyResult: (...args) => applyEditorResult(...args),
  onInput: (...args) => onEditorInput(...args),
  updateMetrics: updateEditorMetrics,
  toast,
});
const bibliographyRequests = createBibliographyRequests({
  readTarget: () => {
    const model = activeDocument();
    if (!model || !isMarkdownModel(model)) return null;
    return {
      model,
      context: requestContext(model),
      projectPath: projectSession.contains(model) ? activeProjectPath() : null,
      query: $("#citation-search").value.trim(),
    };
  },
  contextIsCurrent,
  onStandalone: (...args) => renderCitations(...args),
  onProject(model, result, used) {
    renderBibliographyEntries(used);
    model.bibliographyDiagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
    documentDiagnostics.render(model);
  },
  onError: (error) => toast(errorText(error), "error"),
});
const {
  bind: bindBookChapters,
  closeChapterModal,
  bookProject,
  renderBookChapters,
} = createBookChapters({
  getProject: () => projectSession.project,
  getLocale: () => translator.locale,
  query: $,
  getModalManager: () => modalManager,
  activeDocument,
  currentProjectContext,
  projectContextIsCurrent,
  applyProjectPayload: (...args) => applyProjectPayload(...args),
  openProjectRelativeFile: (...args) => openProjectRelativeFile(...args),
  askConfirmation,
  setTruncatableText,
  t,
  toast,
  errorText,
});
const {
  bind: bindBookOperations,
  isPreparing: bookIsPreparing,
  isBusy: bookIsBusy,
  reportProgress: reportBookProgress,
  syncBookOperationControls,
  invalidateBookTaskForProjectChange,
  renderBookOutputResult,
  clearBookOutput,
} = createBookOperations({
  getProject: () => projectSession.project,
  getDocuments,
  query: $,
  queryAll: $$,
  getModalManager: () => modalManager,
  bookProject,
  currentProjectContext,
  projectContextIsCurrent,
  applyProjectPayload: (...args) => applyProjectPayload(...args),
  askConfirmation,
  saveDocument: (model) =>
    saveCoordinator.save(model, () => persistDocumentModel(model, { refreshProjectOnSave: false })),
  refreshAuthoring: () => updateAuthoringMode(activeDocument()),
  showProjectProblems(diagnostics) {
    projectSession.setDiagnostics(diagnostics);
    documentDiagnostics.render(activeDocument());
    activateSidebar("problems");
  },
  safePreviewHtml: (...args) => safePreviewHtml(...args),
  requestId,
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
});
const { bind: bindBookCreation, openNewBookModal } = createBookCreation({
  getLocale: () => translator.locale,
  getProjectGeneration: () => projectSession.generation,
  query: $,
  getModalManager: () => modalManager,
  invalidateBookTaskForProjectChange,
  applyProjectPayload: (...args) => applyProjectPayload(...args),
  onBookOpened: (payload) => library.rememberBook(payload.project || payload),
  showView,
  activateSidebar,
  openProjectRelativeFile: (...args) => openProjectRelativeFile(...args),
  t,
  toast,
  errorText,
});
const {
  setExportStatus,
  renderExportStatus,
  invalidateExportStatus,
  isBusy: studioIsBusy,
  reportProgress: reportStudioProgress,
  hideExportResult,
  syncExportControls,
  validateExportDocument,
  exportDocument,
  cancelExport,
  openResult,
} = createExportController({
  getSelection: () => ({
    sourcePath: studioSelection.current.sourcePath,
    outputPath: studioSelection.current.outputPath,
    format: studioSelection.current.format,
  }),
  query: $,
  t,
  toast,
  errorText,
  errorPayload,
  requestId,
  askConfirmation,
  exportSelectionValid: (...args) => exportSelectionValid(...args),
  onJobStart: studioPickers.invalidate,
  hasInvalidOptions: () => exportOptions.hasInvalidOptions(),
  exportOverrides,
  saveRecent: recentDocuments.remember,
  releaseEngineForJob,
  prepareSource: (...args) => prepareStudioSource(...args),
  sourceIsCurrent: (...args) => studioSourceIsCurrent(...args),
  refreshPreviewIfDirty: () => {
    if (exportPreview.dirty) schedulePdfPreview(0);
  },
});
const { safePreviewHtml } = createPreviewSanitizer({ t });

function currentEditor() {
  return editorAdapter || $("#markdown-editor");
}

function commitAuthoringDrafts() {
  return structuredView.commitPendingDrafts() && editorAdapter?.commitPendingDrafts?.() !== false;
}

function requestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function documentEditable() {
  const model = activeDocument();
  return Boolean(model && !model.readOnly && !updater.isInstalling() && !bookIsPreparing());
}

function activeProjectPath() {
  return projectSession.path;
}

function requestContext(model = activeDocument()) {
  return captureDocumentContext(model, activeProjectPath());
}

function contextIsCurrent(context, options = {}) {
  return documentContextCurrent(
    context,
    {
      documents: getDocuments(),
      activeDocumentId: openDocuments.activeId,
      projectPath: activeProjectPath(),
    },
    options,
  );
}

function activeDocumentRequest({ requireView = false, requireContent = true } = {}) {
  const model = activeDocument();
  if (!model) return null;
  const context = requestContext(model);
  const activationIsCurrent = openDocuments.captureActivation();
  const project = projectSession.generation;
  const areaIsCurrent = areaNavigation.capture();
  return {
    model,
    current: () =>
      project === projectSession.generation &&
      (!requireView || (activationIsCurrent() && areaIsCurrent())) &&
      contextIsCurrent(context, { requireContent }),
  };
}

function setLocale(value) {
  translator.locale = writeLocalePreference(value);
  document.documentElement.lang = translator.locale;
  document.documentElement.dir = translator.locale === "fa" ? "rtl" : "ltr";
  translateNotifications();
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
  projectSearch.renderButton();
  updater.updateUi();
  editorAdapter?.setAriaLabel?.(t("markdownEditor"));
  editorAdapter?.setLocale?.(translator.locale, editorStrings());
  const localeSetting = $("#setting-locale");
  if (localeSetting) localeSetting.value = translator.locale;
  renderExportFiles();
  renderExportStatus();
  library.translate();
  renderWorkspace();
  // The settings browser is built from translated strings, so it is rebuilt
  // rather than patched when the interface language changes.
  exportOptions.render();
  renderSummary();
  retranslateExportPreview();
  closeCommandPalette();
}

function applyInterfacePreferences() {
  preferences.apply();
  windowChrome?.setTheme(preferences.current.theme);
  // The editor keeps its own light/dark state so CodeMirror's floating panels
  // match the workspace.
  editorAdapter?.setTheme?.(document.documentElement.dataset.theme);
  surfaces.setTheme(document.documentElement.dataset.theme);
  editorAdapter?.setTypewriter?.(preferences.current.typewriter);
  $("#workspace-focus")?.setAttribute("aria-pressed", String(preferences.current.focusMode));
  applyViewMode();
}

function updatePreference(next) {
  preferences.update(next);
  applyInterfacePreferences();
}

function updateDocumentView(next) {
  // A display adjustment does not reload the article, rerun the engine, or
  // touch Markdown. In particular a reader can resize text while scanning a
  // long document without losing the loaded result.
  preferences.update(next);
  preferences.apply();
  writingAppearance.render(preferences.current, effectiveViewMode());
  editorAdapter?.refreshLayout?.();
}

function changeDocumentZoom(direction) {
  updateDocumentView({
    documentZoom:
      direction === 0 ? 100 : nextDocumentZoom(preferences.current.documentZoom, direction),
  });
}

function createDocumentFromTemplate(templateId = "blank") {
  const metadata = templateList().find((item) => item.id === templateId) || templateList()[0];
  const model = createDocument({ content: templateContent(templateId, translator.locale) });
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
    const path = await pickSupportBundleOutput();
    if (!path) {
      toast(t("supportBundleCancelled"));
      return;
    }
    const result = await writeSupportBundle(path);
    toast(`${t("supportBundleSaved")} ${result?.output_path || path}`, "success");
  } catch (error) {
    toast(errorText(error), "error");
  }
}

const onboarding = createOnboarding({
  root: $("#onboarding-modal"),
  getModalManager: () => modalManager,
  t,
  onComplete() {
    preferences.update({ onboardingComplete: true });
    applyInterfacePreferences();
    toast(t("tourCompleted"), "success");
  },
  start(intent) {
    if (intent === "document") createDocumentFromTemplate("blank");
    if (intent === "book") openNewBookModal({ returnFocus: $("#settings-button") });
  },
});

function commandDefinitions() {
  const hasDocument = document.body.dataset.view === "workspace" && Boolean(activeDocument());
  const canRender = hasDocument && isMarkdownModel(activeDocument());
  return [
    ...navigationCommands({
      t,
      navigateArea,
      hasDocument,
      preferences,
      headerPopovers,
      workspaceLibraryMembership,
      editorCommands,
    }),
    ...authoringCommands({
      t,
      openCommandPalette,
      canRender,
      structuredView,
      $,
      activateNavigator,
      activateSidebar,
      hasDocument,
      openFind,
      editorToolbar,
      canFormatText,
      toggleWorkspacePane,
    }),
    ...creationCommands({
      t,
      startDocument,
      importReferenceResumeDraft,
      createUntitledDocument,
      openNewTab,
      chooseAuthoringFiles,
    }),
    ...projectCommands({
      t,
      chooseProjectDirectory,
      projectSession,
      closeActiveProject,
      openNewBookModal,
    }),
    ...fileCommands({
      t,
      hasDocument,
      saveActiveDocument,
      canRender,
      documentDiagnostics,
      activeDocument,
      openWorkspaceExport,
      openFileExport,
      openFind,
    }),
    ...settingsCommands({ t, openSettings, saveSupportBundle, updater }),
    ...viewCommands({
      t,
      hasDocument,
      activeDocument,
      setViewMode,
      modalManager,
      $,
      updatePreference,
      preferences,
      changeDocumentZoom,
      openHelp,
    }),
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
function setStudioSourceType(type) {
  if (!studioSelection.setDetectedType(type)) return;
  exportOptions.render();
  renderSummary();
  renderExportFiles();
  schedulePdfPreview(0);
}

function exportOptionApplies(key, group) {
  return optionAppliesTo(studioSelection.sourceType(), studioSelection.current.format, key, group);
}

const exportOptions = createExportOptionsPanel({
  root: $("#export-view"),
  t,
  optionApplies: exportOptionApplies,
  onRevealSetup: () => setExportPane("setup"),
  onCloseSettings: studioPickers.invalidate,
  onChange() {
    invalidateExportStatus();
    renderSummary();
    syncExportControls();
    schedulePdfPreview();
  },
  pickPath: (...args) => pickStudioOptionPath(...args),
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
  pickAsset: (...args) => importStudioResumeAsset(...args),
  sheet: {
    measure: (content) =>
      measureSheet({
        path: studioSelection.current.sourcePath,
        content,
        options: exportOverrides(),
      }),
    continueCell: (content, pageId, cellId) =>
      continueSheetCell({
        path: studioSelection.current.sourcePath,
        content,
        pageId,
        cellId,
        options: exportOverrides(),
      }),
    supports: engine.supports,
  },
});
const studioSaves = createStudioSaves({
  persist(model) {
    const studioSource = !openDocuments.contains(model);
    if (studioSource) projectSession.attach(model);
    return saveCoordinator.save(model, () =>
      persistDocumentModel(model, { studioSource, confirmConflict: false }),
    );
  },
  onSaved(model) {
    if (pathKey(studioSelection.current.sourcePath) === pathKey(model.path)) schedulePdfPreview(0);
  },
  onError: (error) => toast(errorText(error), "error"),
});

const { render: renderStudioDesign } = createStudioDesignController({
  panel: documentDesign,
  currentPath: () =>
    document.body.dataset.view === "export" && !studioIsBusy()
      ? studioSelection.current.sourcePath
      : null,
  getLocale: () => translator.locale,
  getOptions: exportOverrides,
  async openDocument(path) {
    const model = findOpenDocument(path);
    if (!model) return null;
    if (model !== activeDocument()) await activateDocument(model.id, { focus: "background" });
    if (model !== activeDocument()) return false;
    return {
      model,
      editable: documentEditable(),
      apply: (next, isolate) => model === activeDocument() && applyStructuredContent(next, isolate),
    };
  },
  readSource: readLocalDocumentFile,
  pendingDocument: studioSaves.pendingModel,
  queueSave: (...args) => queueStudioDesignSave(...args),
  onType: setStudioSourceType,
});

/**
 * Preview of the document as the chosen options will publish it.
 *
 * The engine composes the same page the exporter will print, with the same
 * option payload, so changing the palette or turning the contents off shows
 * here before a PDF is written. It is debounced because every keystroke in a
 * text option would otherwise start a render.
 */
const exportPreview = createExportPreviewSession({
  draw: (...args) => drawExportPreview(...args),
  isOpen: () => document.body.dataset.view === "export",
  isPublishing: studioIsBusy,
  cancel: async (id) => {
    try {
      await cancelSidecarRequest(id);
    } catch {
      // The superseded preview may already have completed.
    }
  },
  release: async (id) => {
    if (!engine.supports("preview.pdf_release")) return;
    try {
      await releasePdfPreview(id, requestId("preview-release"));
    } catch {
      // The next render replaces the cached preview in a live engine.
    }
  },
  read: previewPdfPage,
});

function releaseEngineForJob() {
  return exportPreview.yieldEngine();
}

const previewView = createStudioPreviewView({
  root: $("#export-preview-panel"),
  t,
  getLocale: () => translator.locale,
  getSelection: () => {
    const { sourcePath, draftId, format } = studioSelection.current;
    return { sourcePath, draftId, format };
  },
  loadPage: exportPreview.loadPage,
  isDirty: () => exportPreview.dirty,
  isCurrent: exportPreview.isCurrent,
  markClean: exportPreview.markClean,
  errorPayload,
  onRetry: () => schedulePdfPreview(0),
  notify: toast,
});

function retranslateExportPreview() {
  if (documentDesign.model) void renderStudioDesign();
  if (previewView.translate()) schedulePdfPreview(0);
}

function schedulePdfPreview(delay = 100) {
  exportPreview.schedule(delay, () => {
    if (exportOptions.hasInvalidOptions()) {
      previewView.setState("previewInvalidOptions");
      return false;
    }
    if (studioSelection.current.sourcePath) previewView.setState("previewUpdating");
    return true;
  });
}

/** The saved text of the source being exported, as the engine will read it. */
async function readExportSource(path) {
  const file = await readLocalDocumentFile(path);
  return typeof file === "string" ? file : String(file?.content ?? "");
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

function outputAvailable(format) {
  return format === "pdf" || engine.offers(format);
}

function requestStudioArea() {
  if (studioIsBusy()) return false;
  const model = activeDocument();
  const eligible = canPublishWorkspaceDocument(model) ? model : null;
  const draftType = eligible && !eligible.path ? documentType(eligible).type : null;
  const entry = studioSelection.planAreaEntry(eligible, draftType);
  if (!entry) return false;
  if (entry.useSavedDocument) void openWorkspaceExport(entry.format);
  else openExportSource("", entry.format, entry.draft);
  return true;
}

const openWorkspaceExport = createWorkspacePublication({
  documents: openDocuments,
  captureArea: areaNavigation.capture,
  commitDrafts: () => commitAuthoringDrafts() && documentMetadata.commit(activeDocument()),
  canCopyMarkdown: isMarkdownModel,
  saveActiveDocument,
  outputAvailable,
  openStudio: (...args) => openExportSource(...args),
  t,
  toast,
  errorText,
});

function prepareWorkspaceExportMenu(menu) {
  const model = activeDocument();
  const projectOnly = isProjectMarkdownOnly(model?.path);
  for (const option of menu.querySelectorAll("[data-export-format]")) {
    const format = option.dataset.exportFormat;
    if (format === "markdown") {
      option.disabled = !model || !isMarkdownModel(model);
    } else {
      option.disabled =
        projectOnly ||
        (format !== "pdf" && (!canPublishWorkspaceDocument(model) || !outputAvailable(format)));
      option.title = projectOnly ? t("source_project_markdown") : "";
    }
  }
}

// ---------------------------------------------------------------------------
// Authoring workspace
// ---------------------------------------------------------------------------
function persistSession() {
  openDocuments.persist(projectSession.path);
}

function updateFormattingState() {
  const context = editorCommandContext();
  const { flags } = context;
  const headingButton = $("#heading-menu-button");
  const heading = flags.heading
    ? `${t("heading")} ${new Intl.NumberFormat(translator.locale).format(flags.heading)}`
    : t("paragraphText");
  headingButton.setAttribute("aria-label", heading);
  headingButton.title = heading;
  headingButton.querySelector(".paragraph-style-label").textContent = heading;
  editorCommands.updateControls($$("[data-editor-command]"), context);
}

function renderOutline(model) {
  editorStatus.setOutline(model);
  applyNavigatorContext();
}

function openAdvancedMetadata(model) {
  if (effectiveViewMode() === "source") setViewMode("write");
  const context = requestContext(model);
  const current = () => contextIsCurrent(context) && effectiveViewMode() === "write";
  const summary = $(".cm-md-frontmatter");
  if (current() && summary && !summary.disabled) {
    if (summary.getAttribute("aria-expanded") !== "true") summary.click();
    else summary.focus();
    return;
  }
  goToLine(1);
  requestAnimationFrame(() => {
    if (current()) $(".cm-scroller")?.scrollTo({ top: 0 });
  });
  requestAnimationFrame(() => {
    const control = $(".cm-md-frontmatter");
    if (current() && control && !control.disabled) control.click();
  });
}

function activeCellWriter() {
  return structuredView.current?.activeWriter?.() ?? null;
}

// Source transactions always use currentEditor(). Text commands belong to
// the visible surface and must never target a structured document's JSON.
function textCommandTarget() {
  return structuredView.current ? activeCellWriter()?.editor : currentEditor();
}

function canFormatText() {
  return documentEditable() && (isMarkdownModel(activeDocument()) || Boolean(activeCellWriter()));
}

function editorCommandContext() {
  const document = activeDocument();
  const writer = activeCellWriter();
  const inWorkspace = $("body").dataset.view === "workspace";
  const editable = inWorkspace && documentEditable();
  return {
    document,
    surface: writer || structuredView.current || currentEditor(),
    editable,
    canFormat: editable && (isMarkdownModel(document) || Boolean(writer)),
    history: editorAdapter?.getHistoryAvailability?.(),
    supportsCommand: writer ? undefined : editorAdapter?.supportsCommand,
    flags: writer?.formattingState?.() || editorAdapter?.getFormattingState?.() || {},
  };
}

function syncEditingTools() {
  const writer = activeCellWriter();
  const canFormat = canFormatText();
  if (Boolean(structuredView.current?.activeWriter)) updateCellCursor();
  $("#workspace-view").toggleAttribute("data-cell-editing", Boolean(writer));
  $("#heading-menu-button").disabled = !editorCommands.describe("heading-1").enabled;
  $("#insert-menu-button").disabled = !canFormat;
  $("#workspace-toggle-formatting").hidden = !canFormat;
  updateFormattingState();
  editorToolbar?.schedule();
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
  const locale = translator.locale === "fa" ? "fa-IR" : "en-GB";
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

function renderWorkspace() {
  renderWindowTitle();
  $("#document-actions-menu").open = false;
  const model = activeDocument();
  documentAssets.show(model);
  library.render();
  workspaceLibraryMembership.render();
  $("#workspace-empty-title").textContent = t("shelfTitle");
  $("#shelf-resume-fields").hidden = !surfaces.hasFields(model);
  $("#shelf-resume-fields").disabled = !documentEditable();
  renderDocumentTabs();
  requestAnimationFrame(revealActiveTab);
  const editor = currentEditor();
  editor.retainDocuments?.(getDocuments().map((document) => document.id));
  renderProjectWorkspace();
  renderBookWorkspace();
  presentDocument(model, editor);
}

function renderBookWorkspace() {
  renderBookChapters();
  renderBookOutputResult();
  syncBookOperationControls();
}

function previewOptions() {
  // Document content and project settings are still resolved by the engine
  // for copy as HTML, citations, and specialist widgets.
  return {};
}

function canFollowLink(href) {
  return (
    isDocumentLink(href) &&
    (isMarkdownModel(activeDocument()) || (Boolean(activeCellWriter()) && !href.startsWith("#")))
  );
}

function renderInspector(model) {
  inspector.render({
    hasDocument: Boolean(model),
    markdown: Boolean(model) && isMarkdownModel(model),
    projectOpen: Boolean(projectSession.path),
    projectMember: projectSession.contains(model),
  });
}

function activateSidebar(name, { reveal = true } = {}) {
  if (name === "outline") {
    activateNavigator("outline");
    return;
  }
  if (reveal && !inspector.isAvailable(name)) return;
  if (reveal && !workspacePaneOpen("sidebar")) {
    setWorkspacePaneOpen("sidebar", true);
    applyWorkspaceLayout({ persist: !isCompactDrawer("sidebar") });
  }
  inspector.setRequested(name);
  renderInspector(activeDocument());
  if (name === "assets") documentAssets.refresh();
  if (name === "frontmatter") documentMetadata.render(activeDocument());
  if (name === "project") renderProjectWorkspace();
  if (name === "citations") bibliographyRequests.refresh();
}

function goToLine(line, column = 1) {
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
}

function openFind({ replace = false } = {}) {
  if (!activeDocument() || !commitAuthoringDrafts()) return;
  headerPopovers.close();
  closeTabPopup();
  $("#document-actions-menu").open = false;
  documentSearch.open({ replace });
}

/** Route formatting and history to the active editor surface. */
function runEditorCommand(command, { trigger, preserveFocus = false } = {}) {
  if (command === "undo" || command === "redo") {
    if (structuredView.current) {
      structuredView.current.changeHistory(command);
      return true;
    }
    const changed = Boolean(currentEditor().runCommand?.(command));
    if (changed && !preserveFocus) focusDocument();
    return changed;
  }
  const writer = activeCellWriter();
  if (writer) {
    const origin = trigger?.closest("#format-bar") ? trigger : $("#format-bar [data-tool=table]");
    writer.run(command, origin);
    return true;
  }
  if (command === "image") return documentAssets.importArticle();
  return Boolean(currentEditor().runCommand?.(command));
}

// ---------------------------------------------------------------------------
// Editor menus
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Runtime lifecycle and event wiring
// ---------------------------------------------------------------------------
const shellEvents = createEventScope();
function bindEvents() {
  const { listen, onDispose } = shellEvents.renew();

  editorToolbar = createEditorToolbar({
    t,
    insertLabelKey: editorCommands.insertLabelKey,
    modalManager,
    syncToolbarTabStop,
    dismiss: () => {
      headerPopovers.close();
      documentSearch.dismiss();
      $("#document-actions-menu").open = false;
    },
  });
  onDispose(editorToolbar.dispose);
  bindUtilities({
    listen,
    $,
    openCommandPalette,
    openHelp,
    openSettings,
    closeHelp,
    saveSupportBundle,
  });

  // Fixed popovers belong to the viewport. Keeping them inside a size-query
  // container would change their containing block and clip them over a pane.
  for (const menu of $$(".popover-menu, #editor-context-menu")) document.body.append(menu);
  bindNavigatorControls({
    listen,
    $,
    activateNavigator,
    headerPopovers,
    structuredView,
    isNavigatorShown,
    toggleWorkspacePane,
    openCommandPalette,
    createUntitledDocument,
    openWorkspaceExport,
  });
  headerPopovers.bind();
  bindWorkspaceChrome({
    listen,
    $,
    updatePreference,
    resetWorkspaceLayout,
    headerPopovers,
    modalManager,
    openNewTab,
    chooseAuthoringFiles,
    preferences,
    focusDocument,
    documentSearch,
    resizeWorkspace,
    documentAssets,
    revealActiveTab,
  });
  bindWorkspacePanes();

  areaNavigation.bind();
  function chooseNewType() {
    navigateArea("library");
    if (document.body.dataset.view === "library") library.openNew();
  }
  bindShelfControls({
    listen,
    $,
    chooseAuthoringFiles,
    activeDocument,
    effectiveViewMode,
    focusDocument,
    setViewMode,
  });

  documentViewModes.bind();
  bindStudioControls({
    listen,
    $$,
    setExportPane,
    previewView,
    $,
    studioSelection,
    activeDocument,
    openWorkspaceExport,
    studioPickers,
    modalManager,
    chooseExportSource,
    outputAvailable,
    changeStudioFormat,
    chooseExportOutput,
    validateExportDocument,
    exportDocument,
    cancelExport,
    openResult,
  });

  writingAppearance.bind();
  editorStatus.bind();
  bindEscapeFocus({
    listen,
    changeDocumentZoom,
    modalManager,
    documentSearch,
    hasCompactDrawer,
    preferences,
    $,
    updatePreference,
    closeCompactDrawer,
    focusDocument,
  });

  bindDocumentTabs();

  workspaceLibraryMembership.bind();
  bindEditingControls({
    listen,
    $,
    saveActiveDocument,
    closeEditorContextMenu,
    focusDocument,
    documentSearch,
    openFind,
    activeDocument,
    updateNotePresentation,
    structuredView,
  });

  documentDiagnostics.bind();

  bindInspectorToggle({
    listen,
    $,
    headerPopovers,
    toggleWorkspacePane,
    workspacePaneOpen,
    inspector,
    documentAssets,
    bibliographyRequests,
  });
  documentAssets.bind();
  bindProjectControls(closeActiveProject);
  bindBookCreation();
  bindBookChapters();
  bindBookOperations({
    chooseFormat: (selectFormat) => openExportFormat(selectFormat, { book: true }),
    openProjectSettings,
  });

  documentLinks.bindReview($("#book-review-document"));
  documentMetadata.bind();
  documentSearch.bind();
  editorCommands.bindControls(document, headerPopovers.actionSelected);

  inspector.bind();
  documentRecovery.bind();
  bindSettings();

  updater.bind();
  onboarding.bind();
  bindAuthoringShortcuts({
    document,
    listen,
    hasModal: () => modalManager.hasOpenModal(),
    openHelp,
    openPalette: openCommandPalette,
    library: {
      create: chooseNewType,
      open: () => chooseAuthoringFiles(pickLibraryFiles),
      focusSearch: library.focusSearch,
    },
    editor: {
      hasDocument: () => Boolean(activeDocument()),
      isStructured: () => Boolean(structuredView.current),
      textTarget: textCommandTarget,
      cycleTabs: cycleDocuments,
      closeTab: () => {
        const model = activeDocument();
        return model ? requestCloseDocument(model.id) : closeNewTab();
      },
      openOutline: () => {
        if (Boolean(structuredView.current?.openOutline)) $("#workspace-show-outline").click();
        else if (isMarkdownModel(activeDocument())) openCommandPalette("headings");
      },
      open: chooseAuthoringFiles,
      create: createUntitledDocument,
      newTab: openNewTab,
      zoom: changeDocumentZoom,
      toggleFiles: () => toggleWorkspacePane("files"),
      find: openFind,
      save: saveActiveDocument,
      pastePlainText: pasteAsPlainText,
      runOutsideEditorShortcut: editorCommands.runOutsideEditorShortcut,
      escape: () => {
        if (documentSearch.isOpen()) {
          documentSearch.close();
          return;
        }
        const actions = $("#document-actions-menu");
        const actionsOpen = actions?.open;
        closeEditorContextMenu();
        actions?.removeAttribute("open");
        headerPopovers.close("heading", "insert");
        if (actionsOpen) {
          actions.querySelector("summary")?.focus();
          return;
        }
        if (preferences.current.focusMode) {
          updatePreference({ focusMode: false });
          focusDocument();
        } else if (hasCompactDrawer()) {
          closeCompactDrawer();
          focusDocument();
        }
      },
    },
  });

  bindRecoveryOnClose({
    listen,
    onDispose,
    watchClose: watchWindowClose,
    onBlocked: () => toast(t("recoveryBlocked"), "error"),
    commitAuthoringDrafts,
    getDocuments,
    documentMetadata,
    studioSaves,
  });

  bindFormatNavigation({ listen, syncToolbarTabStop });

  onDispose(bindExportResizer($("#export-content"), $("#export-resizer")));
  bindToastPlacement({ listen, onDispose, syncExportToastPlacement, $ });
  listen(window, "pagehide", (event) => {
    if (event.persisted) return;
    shellEvents.dispose();
    windowChrome?.dispose();
  });
  return onDispose;
}

const workspaceLibraryMembership = createWorkspaceLibraryMembership({
  button: $("#workspace-library"),
  menu: $("#document-actions-menu"),
  activeDocument,
  entryFor: (model) => library.entryFor(model),
  manage: (model, callbacks) => library.manage(model, callbacks),
  remove: (model) => library.remove(model),
  onChange(message) {
    renderWorkspace();
    persistSession();
    toast(t(message), "success");
  },
  t,
});

const library = createShelf({
  readShelfSource,
  getLocale: () => translator.locale,
  getDocuments,
  isBookChapter: projectSession.isBookChapter,
  t,
  create(type) {
    if (type === "book") {
      openNewBookModal({ stayInLibrary: true });
      return;
    }
    const model = createTypedDraft(type);
    openDocuments.add(model);
    renderWorkspace();
    return model.id;
  },
  async open(item) {
    if (!item.path) {
      if (!openDocuments.findById(item.id)) return false;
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
  locate: createLibraryLocator({ captureAuthoringContext, authoringOpenRequests, toast, t }),
  editDraft: (model) => {
    if (!saveRecovery(model).ok) throw new Error("recovery");
  },
  discardDraft: requestCloseDocument,
  sourceIsOpen(item) {
    return (
      librarySourceContains(item, projectSession.path) ||
      getDocuments().some(({ path }) => librarySourceContains(item, path))
    );
  },
  sourceDeleted(item) {
    recentDocuments.forgetMatching((path) => librarySourceContains(item, path));
    newTabPage.render();
    toast(t("shelfSourceDeleted"), "success");
  },
  errorCode: (error) => {
    const data = errorPayload(error);
    return data.application_code || data.data?.application_code || data.code;
  },
  onChange: workspaceLibraryMembership.render,
});

const newTabPage = createNewTabPage($("#new-tab-page"), {
  t,
  locale: () => translator.locale,
  recents: recentDocuments.list,
  typeOf: (path) => library.typeFor(path),
  libraryCount: () => library.count(),
  openFile: () => chooseAuthoringFiles(),
  openRecent: (path) => openAuthoringPaths([path]),
  forgetRecent(path) {
    recentDocuments.forget(path);
    newTabPage.render();
  },
  create: (...args) => startDocument(...args),
  showLibrary: () => {
    showView("library");
    library.focusNew();
  },
});

const { drawExportPreview } = createPreviewRenderer({
  studioIsBusy,
  exportPreview,
  previewView,
  studioSelection,
  studioSaves,
  exportOverrides,
  readExportSource,
  exportOptions,
  renderSummary: (...args) => renderSummary(...args),
  engine,
});

const { setExportPane, syncExportToastPlacement } = createStudioPane({ $, $$ });

const { renderSummary, renderExportFiles, exportSelectionValid } = createSetupSummary({
  $,
  exportOptions,
  t,
  translator,
  exportOptionApplies,
  studioSelection,
  renderWindowTitle,
  $$,
  outputAvailable,
  engine,
  syncExportControls,
  setExportStatus,
  setExportPane,
});

const { renderCitations, renderBibliographyEntries } = createCitationPanel({
  projectSession,
  $,
  t,
  insertAtCursor: (...args) => insertAtCursor(...args),
  bibliographyRequests,
});

const { applyEditorResult, applyEditorContent, applyStructuredContent, insertAtCursor } =
  createEditorTransactions({
    documentEditable,
    currentEditor,
    onEditorInput: (...args) => onEditorInput(...args),
  });

const { selectionOrDocument, copyToClipboard, copyAsHtml, pasteAsPlainText } =
  createWorkspaceClipboard({
    toast,
    t,
    activeDocument,
    activeCellWriter,
    requestContext,
    previewOptions,
    contextIsCurrent,
    safePreviewHtml,
    errorText,
    documentEditable,
    openDocuments,
    textCommandTarget,
  });

const { openEditorContextMenu, closeEditorContextMenu } = createEditorContextMenu({
  activeDocument,
  textCommandTarget,
  activeCellWriter,
  t,
  canFollowLink,
  documentLinks,
  copyToClipboard,
  selectionOrDocument,
  copyAsHtml,
  documentEditable,
  pasteAsPlainText,
  editorCommands,
  documentDiagnostics,
  openWorkspaceExport,
  $,
});

const { setSaveState, updateLineGutter } = createDocumentStatus({
  $,
  t,
  activeDocument,
  currentEditor,
  getAdapter: () => editorAdapter,
});

const { updateAuthoringMode, updateNotePresentation } = createAuthoringMode({
  $,
  preferences,
  getAdapter: () => editorAdapter,
  t,
  documentEditable,
  $$,
  renderInspector,
  documentMetadata,
  activeDocument,
  structuredView,
  syncEditingTools,
  projectSession,
});

const { applyViewMode, effectiveViewMode, setViewMode, focusDocument } = createDocumentView({
  headerPopovers,
  activeDocument,
  getAdapter: () => editorAdapter,
  documentEditable,
  documentViewModes,
  $,
  surfaces,
  translator,
  writingAppearance,
  preferences,
  updateAuthoringMode,
  documentMetadata,
  updateEditorMetrics,
  documentSearch,
  commitAuthoringDrafts,
  library,
  newTabPage,
  structuredView,
  currentEditor,
});

const { presentDocument } = createDocumentPresenter({
  newTabPage,
  documentSearch,
  $,
  t,
  renderOutline,
  renderCitations,
  documentDiagnostics,
  updateAuthoringMode,
  applyViewMode,
  setSaveState,
  updateLineGutter,
  documentMetadata,
});

const { bindEditorHistoryShortcuts, syncToolbarTabStop, moveFocusOutOfEditor } = createEditorFocus({
  getAdapter: () => editorAdapter,
  structuredView,
  editorCommands,
  $,
});

const { onEditorInput } = createEditorChangeHandler({
  currentEditor,
  activeDocument,
  documentImages,
  documentSearch,
  bibliographyRequests,
  documentDiagnostics,
  setSaveState,
  structuredView,
  renderDocumentTabs,
  scheduleStructuredMetrics,
  renderOutline,
  renderCitations,
  updateLineGutter,
  updateEditorMetrics,
  scheduleRecovery,
});
const { applyProjectPayload, clearProjectState, closeActiveProject } = createProjectLifecycle({
  projectSession,
  closeChapterModal,
  invalidateBookTaskForProjectChange,
  clearBookOutput,
  projectSearch,
  bibliographyRequests,
  documentAssets,
  activeDocument,
  renderInspector,
  renderCitations,
  inspector,
  persistSession,
  renderProjectWorkspace,
  renderBookWorkspace,
  documentDiagnostics,
  invalidateProjectOpening,
  openDocuments,
  updateAuthoringMode,
  renderWorkspace,
  t,
  showView,
  activateSidebar,
  workspacePaneOpen,
  $,
  focusDocument,
  toast,
});
const { openProjectRelativeFile } = createProjectNavigation({
  projectSession,
  commitAuthoringDrafts,
  currentProjectContext,
  openDocuments,
  projectContextIsCurrent,
  projectDocuments,
  saveCoordinator,
  activeDocument,
  showView,
  renderWorkspace,
  inspector,
  documentAssets,
  toast,
  t,
  persistSession,
  documentRecovery,
  goToLine,
  errorText,
});
const { openAuthoringPaths, chooseAuthoringFiles } = createAuthoringFileActions({
  commitAuthoringDrafts,
  openDocuments,
  captureAuthoringContext,
  fileDocuments,
  recentDocuments,
  documentRecovery,
  toast,
  errorText,
  findOpenDocument,
  activeDocument,
  showView,
  documentAssets,
  bibliographyRequests,
  persistSession,
  renderWorkspace,
  authoringOpenRequests,
});
const {
  startDocument,
  createUntitledDocument,
  createTypedDraft,
  openNewTab,
  closeNewTab,
  activateNewDraft,
} = createDraftActions({
  openNewBookModal,
  commitAuthoringDrafts,
  t,
  toast,
  activeDocument,
  openDocuments,
  showView,
  renderWorkspace,
  newTabPage,
  activateDocument,
  library,
  scheduleRecovery,
  focusDocument,
});
const {
  openExportSource,
  changeStudioFormat,
  pickStudioOptionPath,
  chooseExportSource,
  chooseExportOutput,
  importStudioResumeAsset,
} = createStudioSourceSelection({
  studioIsBusy,
  toast,
  t,
  setExportStatus,
  studioSelection,
  hideExportResult,
  studioPickers,
  exportPreview,
  previewView,
  exportOptions,
  documentDesign,
  renderSummary,
  renderExportFiles,
  setExportPane,
  $,
  showView,
  renderStudioDesign,
  schedulePdfPreview,
  errorText,
  invalidateExportStatus,
});
const { openExportFormat, openFileExport } = createFormatDialog({
  $,
  modalManager: () => modalManager,
  t,
  outputAvailable,
  toast,
  errorText,
  commitAuthoringDrafts,
  openExportSource,
});
const {
  prepareStudioSourceForEditor,
  studioSourceIsCurrent,
  prepareStudioSource,
  queueStudioDesignSave,
} = createStudioSourceHandoff({
  studioSaves,
  studioSelection,
  findOpenDocument,
  commitAuthoringDrafts,
  documentMetadata,
  saveCoordinator,
  persistDocumentModel,
  invalidateExportStatus,
  previewView,
  exportPreview,
});
async function boot() {
  modalManager = createModalManager(document);
  applyInterfacePreferences();
  applyWorkspaceLayout();
  for (const query of ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)"]) {
    try {
      matchMedia(query).addEventListener("change", () => {
        if (
          preferences.current.theme === "system" ||
          preferences.current.reducedMotion === "system"
        ) {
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
  sharedEditorOptions = {
    onContextMenu: openEditorContextMenu,
    onLineInsert: (button) => headerPopovers.toggle("insert", true, button),
    onFollowLink: (href) => {
      if (!canFollowLink(href)) return false;
      void documentLinks.follow(href);
      return true;
    },
    resolveAsset: documentImages.resolve,
    requestOnlineImage: (_origin, source) => documentImages.allowOnline(source),
    renderDiagram: renderEditorDiagram,
    renderMath: (container, { isCurrent } = {}) =>
      typesetPreviewMath(container, { isCurrent, errorLabel: t("previewMathFailed") }),
    getCompletions: () =>
      projectSession.contains(activeDocument()) ? bibliographyRequests.entries : [],
  };
  const editorOptions = {
    ...sharedEditorOptions,
    locale: translator.locale,
    strings: editorStrings(),
    theme: document.documentElement.dataset.theme,
    mode: editorModeForView(preferences.current.viewMode),
    typewriter: preferences.current.typewriter,
    onLeaveEditor: moveFocusOutOfEditor,
    onChange: onEditorInput,
    onSelectionChange: () => {
      if (structuredView.current) return;
      updateEditorMetrics();
    },
    onScroll: (scrollTop) => {
      if (!editorAdapter?.usesNativeLineNumbers) $("#line-gutter").scrollTop = scrollTop;
    },
  };
  try {
    const { createCodeMirrorEditorAdapter } = await import("./vendor/codemirror-editor.bundle.mjs");
    editorAdapter = createCodeMirrorEditorAdapter(textarea, editorOptions);
    markdownEditorFactory = createCodeMirrorEditorAdapter;
    bindEditorHistoryShortcuts(editorAdapter);
    textarea.closest(".editor-surface")?.classList.add("professional-editor");
    textarea.closest(".editor-surface")?.setAttribute("data-editor", "codemirror");
  } catch (error) {
    console.error("CodeMirror initialization failed; using the safe textarea fallback.", error);
    editorAdapter = createEditorAdapter(textarea, editorOptions);
    textarea.closest(".editor-surface")?.setAttribute("data-editor", "textarea");
  }
  setLocale(translator.locale);
  exportOptions.render();
  renderSummary();
  const onDispose = bindEvents();
  async function subscribe(name, callback) {
    const unlisten = await listen(name, callback);
    if (typeof unlisten === "function") onDispose(unlisten);
  }
  void library.initialize();
  documentAssets.show(null);
  documentDiagnostics.render(null);
  renderCitations(null);
  renderBookWorkspace();
  try {
    await subscribe("sidecar-progress", (event) => {
      const params = event.payload?.params || {};
      const percent = Math.round(Math.max(0, Math.min(1, Number(params.fraction) || 0)) * 100);
      if (reportBookProgress(params, percent)) return;
      reportStudioProgress(params, percent);
    });
    await subscribe("desktop-update-progress", (event) =>
      updater.reportProgress(event.payload || {}),
    );
    await subscribe("desktop-open-files", (event) => openAuthoringPaths(event.payload || []));
    const launchFiles = await takeLaunchFiles();
    if (launchFiles?.length) {
      await openAuthoringPaths(launchFiles);
      if (activeDocument() && !modalManager.hasOpenModal()) focusDocument();
    } else {
      await restoreAuthoringSession({
        openProject: loadProject,
        clearProject: clearProjectState,
        openPaths: openAuthoringPaths,
        getActivation: () => openDocuments.activation,
        activatePath(path) {
          const model = findOpenDocument(path);
          if (model) return activateDocument(model.id, { focus: "background" });
        },
      });
    }
  } catch (error) {
    toast(errorText(error), "error");
  }
  await engine.check();
  await updater.initializeUpdater();
  const drafts = recoverUntitledDocuments(getDocuments());
  if (drafts.length) {
    openDocuments.add(...drafts);
    renderWorkspace();
  }
}

boot();
