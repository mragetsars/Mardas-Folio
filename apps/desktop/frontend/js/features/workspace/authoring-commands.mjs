export function authoringCommands({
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
}) {
  return [
    {
      id: "quick-open",
      symbol: "folder",
      label: t("quickOpen"),
      keywords: "switch file document فایل سند",
      shortcut: "Ctrl P",
      priority: 94,
      run: () => openCommandPalette("files"),
    },
    {
      id: "go-heading",
      symbol: "outline",
      label: t("goToHeading"),
      keywords: "heading outline section عنوان بخش",
      shortcut: "Ctrl Shift O",
      priority: 59,
      enabled: canRender,
      run: () => openCommandPalette("headings"),
    },
    {
      id: "show-outline",
      symbol: "outline",
      label: t("showDocumentOutline"),
      keywords: "document outline contents ساختار سند فهرست عناوین",
      priority: 68,
      enabled: canRender || Boolean(structuredView.current?.openOutline),
      run: () => {
        if (Boolean(structuredView.current?.openOutline)) $("#workspace-show-outline").click();
        else {
          activateNavigator("outline");
          $("#navigator-tab-outline").focus({ preventScroll: true });
        }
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
    {
      id: "files-pane",
      enabled: hasDocument,
      symbol: "panel-left",
      label: t("toggleFiles"),
      keywords: "files explorer navigator فایل",
      priority: 38,
      run: () => $("#workspace-toggle-files").click(),
    },
    {
      id: "inspector-pane",
      enabled: hasDocument,
      symbol: "outline",
      label: t("toggleSidebar"),
      keywords: "inspector properties tools ابزارها",
      priority: 38,
      run: () => $("#workspace-toggle-sidebar").click(),
    },
    {
      id: "customize-toolbar",
      symbol: "settings",
      label: t("customizeToolbar"),
      keywords: "toolbar commands personalize customize ابزار شخصی سازی",
      enabled: hasDocument,
      run: () => editorToolbar.customize(),
    },
    {
      id: "formatting-pane",
      symbol: "pencil",
      label: t("toggleFormatting"),
      keywords: "format toolbar tools قالب بندی",
      priority: 38,
      enabled: hasDocument && canFormatText(),
      run: () => toggleWorkspacePane("formatting"),
    },
  ];
}
