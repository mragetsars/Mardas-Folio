import {
  DEFAULT_WORKSPACE_LAYOUT,
  INLINE_PANE_WIDTH,
  clampWorkspaceWidth,
  fitWorkspaceWidths,
  readWorkspaceLayout,
  writeWorkspaceLayout,
} from "./workspace-layout.mjs";
/** Owns this feature's DOM interactions; cross-feature actions are injected. */
export function createWorkspacePanes({
  query: $,
  queryAll: $$,
  activeDocument,
  isMarkdownModel,
  focusDocument,
}) {
  let layout = readWorkspaceLayout();
  let compactDrawer = null;
  let binding;

  function usesDrawers() {
    return ($(".authoring-grid")?.clientWidth || innerWidth) < INLINE_PANE_WIDTH;
  }

  function applyWorkspaceLayout({ persist = false } = {}) {
    const grid = $(".authoring-grid");
    const workspace = $("#workspace-view");
    if (!grid || !workspace) return;
    if (persist) layout = writeWorkspaceLayout(layout);
    const visible = {
      ...layout,
      filesOpen: workspacePaneOpen("files"),
      sidebarOpen: workspacePaneOpen("sidebar"),
    };
    const drawers = usesDrawers();
    const fitted = fitWorkspaceWidths(
      {
        ...visible,
        filesOpen: !drawers && visible.filesOpen,
        sidebarOpen: !drawers && visible.sidebarOpen,
      },
      grid.clientWidth || innerWidth,
    );
    grid.dataset.sideDrawers = String(drawers);
    for (const element of [workspace, grid]) {
      element.dataset.filesOpen = String(visible.filesOpen);
      element.dataset.formattingOpen = String(visible.formattingOpen);
      element.dataset.sidebarOpen = String(visible.sidebarOpen);
      element.style.setProperty("--sidebar-width", `${fitted.sidebarWidth}px`);
      element.style.setProperty("--files-width", `${fitted.filesWidth}px`);
    }
    const sidebarButton = $("#workspace-toggle-sidebar");
    const sidebarResizer = $("#sidebar-resizer");
    $("#workspace-toggle-formatting")?.setAttribute("aria-pressed", String(visible.formattingOpen));
    $("#workspace-toggle-formatting")?.setAttribute(
      "aria-expanded",
      String(visible.formattingOpen),
    );
    $("#file-resizer")?.setAttribute("aria-valuenow", String(fitted.filesWidth));
    $("#file-navigator").inert = !visible.filesOpen;
    $("#author-sidebar").inert = !visible.sidebarOpen;
    sidebarButton?.setAttribute("aria-pressed", String(visible.sidebarOpen));
    if (sidebarResizer) sidebarResizer.setAttribute("aria-valuenow", String(fitted.sidebarWidth));
    sidebarButton?.setAttribute("aria-expanded", String(visible.sidebarOpen));
    applyNavigatorContext();
  }

  function supportsOutline() {
    const model = activeDocument();
    return Boolean(model && isMarkdownModel(model));
  }

  function isNavigatorShown(name) {
    const tab = supportsOutline() ? layout.navigatorTab : "files";
    return workspacePaneOpen("files") && tab === name;
  }

  function applyNavigatorContext() {
    const markdown = supportsOutline();
    const tab = markdown ? layout.navigatorTab : "files";
    for (const [name, id] of [
      ["files", "#workspace-toggle-files"],
      ["outline", "#workspace-show-outline"],
    ]) {
      const shown = workspacePaneOpen("files") && tab === name;
      $(id)?.setAttribute("aria-pressed", String(shown));
      $(id)?.setAttribute("aria-expanded", String(shown));
    }
    for (const button of $$("[data-navigator-tab]")) {
      const active = button.dataset.navigatorTab === tab;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      button.disabled = button.dataset.navigatorTab === "outline" && !markdown;
    }
    for (const [name, selector] of [
      ["files", "#navigator-panel-files"],
      ["outline", "#sidebar-panel-outline"],
    ]) {
      const panel = $(selector);
      if (panel) {
        panel.hidden = tab !== name;
        panel.inert = tab !== name;
      }
    }
    $(".navigator-footer")?.classList.toggle("hidden", tab === "outline");
  }

  function activateNavigator(name) {
    if (name === "outline" && !supportsOutline()) return;
    layout.navigatorTab = name;
    setWorkspacePaneOpen("files", true);
    applyWorkspaceLayout({ persist: true });
  }

  function isCompactDrawer(name) {
    return usesDrawers() && (name === "files" || name === "sidebar");
  }

  function workspacePaneOpen(name) {
    return isCompactDrawer(name) ? compactDrawer === name : layout[`${name}Open`];
  }

  function setWorkspacePaneOpen(name, open) {
    if (isCompactDrawer(name)) {
      if (open || compactDrawer === name) compactDrawer = open ? name : null;
      return;
    }
    layout[`${name}Open`] = open;
  }

  function toggleWorkspacePane(name, { keepFocus = false } = {}) {
    const open = !workspacePaneOpen(name);
    setWorkspacePaneOpen(name, open);
    applyWorkspaceLayout({ persist: !isCompactDrawer(name) });
    if (!open && !keepFocus) focusDocument();
  }

  function resetWorkspacePaneSizes() {
    for (const pane of ["files", "sidebar"]) {
      layout[`${pane}Width`] = DEFAULT_WORKSPACE_LAYOUT[`${pane}Width`];
    }
    applyWorkspaceLayout({ persist: true });
  }

  function hasCompactDrawer() {
    return usesDrawers() && Boolean(compactDrawer);
  }

  function resetWorkspaceLayout() {
    compactDrawer = null;
    layout = { ...DEFAULT_WORKSPACE_LAYOUT };
    applyWorkspaceLayout({ persist: true });
  }

  function resizeWorkspace() {
    const drawers = usesDrawers();
    const previous = $(".authoring-grid")?.dataset.sideDrawers;
    let focusedPane = null;
    if (previous !== String(drawers)) {
      const current = document.activeElement;
      if ($("#author-sidebar").contains(current)) focusedPane = "sidebar";
      else if ($("#file-navigator").contains(current)) focusedPane = "files";
      compactDrawer = drawers ? focusedPane : null;
    }
    const willCloseFocusedPane = focusedPane && !workspacePaneOpen(focusedPane);
    applyWorkspaceLayout();
    if (willCloseFocusedPane) focusDocument();
  }

  function closeCompactDrawer(name = compactDrawer) {
    if (!name || compactDrawer !== name) return;
    compactDrawer = null;
    applyWorkspaceLayout();
  }

  function setWorkspacePaneWidth(name, value, { persist = false } = {}) {
    const key = `${name}Width`;
    layout = {
      ...layout,
      [key]: clampWorkspaceWidth(name, value),
    };
    applyWorkspaceLayout({ persist });
  }

  /**
   * Which way a pane grows when the pointer moves right.
   *
   * The file navigator sits on the inline start and document details on
   * the inline end, so in a right-to-left interface both are on the opposite
   * physical edge and a drag that widened a pane now has to narrow it. Reading
   * the sign from the document's direction keeps the handle following the
   * pointer in either language instead of running away from it.
   */
  function paneResizeSign(name) {
    const mirrored = document.documentElement.dir === "rtl" ? -1 : 1;
    return (name === "files" ? 1 : -1) * mirrored;
  }

  let finishPaneResize = null;
  function beginPaneResize(event, name) {
    if (event.button !== 0 || isCompactDrawer(name)) return;
    finishPaneResize?.();
    event.preventDefault();
    const handle = event.currentTarget;
    const startX = event.clientX;
    const sign = paneResizeSign(name);
    const preferredWidth = layout[`${name}Width`];
    const startWidth = Number(handle.getAttribute("aria-valuenow")) || preferredWidth;
    handle.classList.add("is-dragging");
    document.documentElement.dataset.paneResizing = name;
    handle.setPointerCapture?.(event.pointerId);
    const move = (moveEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      const delta = moveEvent.clientX - startX;
      setWorkspacePaneWidth(name, startWidth + sign * delta);
    };
    let finished = false;
    const finish = (revert = false) => {
      if (finished) return;
      finished = true;
      if (revert) setWorkspacePaneWidth(name, preferredWidth);
      handle.classList.remove("is-dragging");
      delete document.documentElement.dataset.paneResizing;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      handle.removeEventListener("lostpointercapture", end);
      document.removeEventListener("keydown", keydown, true);
      window.removeEventListener("blur", end);
      if (handle.hasPointerCapture?.(event.pointerId))
        handle.releasePointerCapture(event.pointerId);
      layout = writeWorkspaceLayout(layout);
      finishPaneResize = null;
    };
    const end = () => finish();
    const keydown = (keyEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      keyEvent.stopImmediatePropagation();
      finish(true);
    };
    finishPaneResize = end;
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("lostpointercapture", end);
    document.addEventListener("keydown", keydown, true);
    window.addEventListener("blur", end);
  }

  function resizePaneWithKeyboard(event, name) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current =
      Number(event.currentTarget.getAttribute("aria-valuenow")) || layout[`${name}Width`];
    const sign = paneResizeSign(name);
    let next = current;
    if (event.key === "ArrowLeft") next -= sign * 16;
    if (event.key === "ArrowRight") next += sign * 16;
    if (event.key === "Home") next = clampWorkspaceWidth(name, 0);
    if (event.key === "End") next = clampWorkspaceWidth(name, 9999);
    setWorkspacePaneWidth(name, next, { persist: true });
  }
  function bind() {
    finishPaneResize?.();
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    $("#workspace-toggle-files").addEventListener(
      "click",
      () => {
        if (isNavigatorShown("outline")) activateNavigator("files");
        else {
          layout.navigatorTab = "files";
          toggleWorkspacePane("files", { keepFocus: true });
        }
      },
      { signal },
    );
    $("#workspace-toggle-formatting")?.addEventListener(
      "click",
      () => toggleWorkspacePane("formatting"),
      { signal },
    );
    $("#navigator-close")?.addEventListener("click", () => toggleWorkspacePane("files"), {
      signal,
    });
    $("#inspector-close")?.addEventListener("click", () => toggleWorkspacePane("sidebar"), {
      signal,
    });
    $("#workspace-reset-panel-sizes").addEventListener("click", resetWorkspacePaneSizes, {
      signal,
    });
    for (const [pane, selector] of [
      ["files", "#file-resizer"],
      ["sidebar", "#sidebar-resizer"],
    ]) {
      const handle = $(selector);
      handle?.addEventListener("pointerdown", (event) => beginPaneResize(event, pane), { signal });
      handle?.addEventListener("keydown", (event) => resizePaneWithKeyboard(event, pane), {
        signal,
      });
    }

    const navigatorTabs = $$("[data-navigator-tab]");
    for (const button of navigatorTabs) {
      button.addEventListener("click", () => activateNavigator(button.dataset.navigatorTab), {
        signal,
      });
      button.addEventListener(
        "keydown",
        (event) => {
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
        },
        { signal },
      );
    }
  }

  return {
    bind,
    isNavigatorShown,
    applyWorkspaceLayout,
    applyNavigatorContext,
    activateNavigator,
    isCompactDrawer,
    workspacePaneOpen,
    setWorkspacePaneOpen,
    toggleWorkspacePane,
    resetWorkspaceLayout,
    resizeWorkspace,
    hasCompactDrawer,
    closeCompactDrawer,
  };
}
