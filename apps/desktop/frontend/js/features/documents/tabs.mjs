import { documentDirty } from "../../core/documents.mjs";
import { compactDocumentLocation } from "../../core/path-display.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { normalizedTabOrder, moveTab } from "./tab-order.mjs";
import { positionHeaderPopup } from "../workspace/header-popup.mjs";

export function createDocumentTabs({
  state,
  query: $,
  activeDocument,
  activateDocument,
  requestCloseDocuments,
  closeCompactDrawer,
  persistSession,
  t,
}) {
  const elements = new Map();
  let navigatorKey;
  let pickerKey;
  const draftNumbers = new Map();
  let dragged;
  let anchor;
  let lastRevealed;
  let pendingTab;

  function orderedTabs() {
    const models = new Map(state.documents.map((model) => [model.id, model]));
    state.tabOrder = normalizedTabOrder(state.tabOrder, [...models.keys()]);
    return state.tabOrder.map((id) => models.get(id));
  }

  function title(model) {
    if (model.path) return model.title;
    const blank = /^Untitled \d+$/.test(model.title);
    const family = model.libraryType || (blank ? "document" : model.title);
    if (!model.tabDraftNumber) {
      const next = (draftNumbers.get(family) ?? 0) + 1;
      draftNumbers.set(family, next);
      model.tabDraftNumber = next;
    }
    const name = blank ? t("tabUntitled") : model.title;
    return model.tabDraftNumber === 1 ? name : name + " " + model.tabDraftNumber;
  }

  function described(model) {
    return [title(model), model.path || t("unsavedDocument")].join("\n");
  }

  async function select(id, focus = "editor") {
    closePopup();
    const request = { id };
    pendingTab = request;
    try {
      await activateDocument(id, { focus });
      if (pendingTab === request && state.activeDocumentId === id) revealActiveTab(true);
    } finally {
      if (pendingTab === request) pendingTab = null;
    }
  }

  function reorder(id, to) {
    const next = moveTab(
      orderedTabs().map((tab) => tab.id),
      id,
      to,
    );
    if (!next) return;
    state.tabOrder = next;
    persistSession();
    renderDocumentTabs();
    const control = elements.get(id)?.firstElementChild;
    control?.focus({ preventScroll: true });
    control && reveal(control.parentElement);
  }

  function node(tag, className, label) {
    const element = document.createElement(tag);
    element.className = className;
    if (label) element.textContent = label;
    if (tag === "button") element.type = "button";
    return element;
  }

  function makeTab(id) {
    const tab = node("div", "document-tab");
    tab.dataset.documentId = id;
    tab.draggable = true;
    tab.setAttribute("role", "presentation");
    const button = node("button", "tab-activate");
    button.id = "document-tab-" + id;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", "document-tab-panel");
    button.setAttribute("aria-keyshortcuts", "Delete Shift+F10");
    const name = node("bdi", "tab-name");
    const stem = node("span", "tab-stem");
    const extension = node("span", "tab-extension");
    name.append(stem, extension);
    button.append(name);
    const close = node("button", "tab-close");
    close.append(spriteIcon("close"), node("i", "dirty-dot"));
    close.tabIndex = -1;
    close.lastElementChild.setAttribute("aria-hidden", "true");
    tab.append(button, close);
    button.addEventListener("click", () => select(id));
    close.addEventListener("click", () => void closeTabs([id]));
    tab.addEventListener("auxclick", (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      void closeTabs([id]);
    });
    tab.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      openActions(id, button);
    });
    button.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      if ((event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
        event.preventDefault();
        openActions(id, button);
        return;
      }
      if (event.key === "Delete") {
        event.preventDefault();
        void closeTabs([id]);
        return;
      }
      const ids = orderedTabs().map((model) => model.id);
      const step = document.documentElement.dir === "rtl" ? -1 : 1;
      const index = ids.indexOf(id);
      const next = {
        ArrowRight: index + step,
        ArrowLeft: index - step,
        Home: 0,
        End: ids.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const neighbor = elements.get(ids[(next + ids.length) % ids.length]);
      neighbor?.firstElementChild.focus({ preventScroll: true });
      if (neighbor) reveal(neighbor);
    });
    tab.addEventListener("dragstart", (event) => {
      dragged = id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-folio-document-tab", id);
    });
    tab.addEventListener("dragover", (event) => {
      if (!dragged || dragged === id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      tab.dataset.drop = "";
    });
    tab.addEventListener("dragleave", () => delete tab.dataset.drop);
    tab.addEventListener("dragend", () => {
      dragged = null;
    });
    tab.addEventListener("drop", (event) => {
      delete tab.dataset.drop;
      if (!dragged || dragged === id) return;
      event.preventDefault();
      reorder(
        dragged,
        orderedTabs().findIndex((model) => model.id === id),
      );
      dragged = null;
    });
    return tab;
  }

  function renderDocumentTabs() {
    const strip = $("#document-tabs");
    if (!strip) return;
    const tabs = orderedTabs();
    const ids = new Set(tabs.map((model) => model.id));
    for (const [id, tab] of elements) {
      if (ids.has(id)) continue;
      tab.remove();
      elements.delete(id);
    }
    const focused = document.activeElement;
    let previous = null;
    for (const model of tabs) {
      let tab = elements.get(model.id);
      if (!tab) {
        tab = makeTab(model.id);
        elements.set(model.id, tab);
      }
      const active = model.id === state.activeDocumentId;
      const dirty = documentDirty(model);
      tab.classList.toggle("active", active);
      tab.classList.toggle("dirty", dirty);
      const [button, close] = tab.children;
      const label = title(model);
      const suffix = model.path
        ? (label.match(/\.[\p{L}\p{N}]{1,9}$/u)?.[0] ?? "")
        : model.tabDraftNumber > 1
          ? " " + model.tabDraftNumber
          : "";
      tab.querySelector(".tab-stem").textContent = suffix ? label.slice(0, -suffix.length) : label;
      tab.querySelector(".tab-extension").textContent = suffix;
      button.title = described(model);
      button.tabIndex = active ? 0 : -1;
      button.setAttribute("aria-selected", String(active));
      button.setAttribute("aria-label", label + (dirty ? " · " + t("unsaved") : ""));
      if (model.path) button.setAttribute("aria-description", model.path);
      else button.removeAttribute("aria-description");
      close.title = t("close") + " · " + label;
      close.setAttribute("aria-label", close.title);
      if (tab.previousElementSibling !== previous || tab.parentElement !== strip)
        strip.insertBefore(tab, previous ? previous.nextElementSibling : strip.firstElementChild);
      previous = tab;
    }
    if (strip.contains(focused) && focused !== document.activeElement)
      focused.focus({ preventScroll: true });
    const panel = $("#document-tab-panel");
    if (state.activeDocumentId)
      panel?.setAttribute("aria-labelledby", "document-tab-" + state.activeDocumentId);
    else panel?.removeAttribute("aria-labelledby");
    $("#open-tabs-button").disabled = !tabs.length;
    $("#tab-actions-button").disabled = !tabs.length;
    if (anchor && !$("#open-tabs-popup").hidden && keyForPicker(tabs) !== pickerKey) renderPicker();
    const key = JSON.stringify([
      state.locale,
      state.activeDocumentId,
      tabs.map((model) => [
        model.id,
        model.title,
        model.path,
        model.projectPath,
        documentDirty(model),
      ]),
    ]);
    if (key !== navigatorKey) {
      navigatorKey = key;
      renderFileNavigator(tabs);
    }
    syncScroll();
  }

  function reveal(tab) {
    const strip = $("#document-tabs");
    if (!tab || !strip?.clientWidth) return;
    const bounds = strip.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    if (rect.left < bounds.left) strip.scrollBy({ left: rect.left - bounds.left - 2 });
    else if (rect.right > bounds.right) strip.scrollBy({ left: rect.right - bounds.right + 2 });
  }

  function revealActiveTab(force = false) {
    if (force !== true && lastRevealed === state.activeDocumentId) return;
    lastRevealed = state.activeDocumentId;
    reveal(elements.get(lastRevealed));
  }

  function renderFileNavigator(tabs = orderedTabs()) {
    const list = $("#open-document-list");
    if (!list) return;
    const focusedId =
      list.contains(document.activeElement) && document.activeElement.dataset.documentId;
    list.replaceChildren();
    for (const model of tabs) {
      const button = node("button", "navigator-document");
      button.classList.toggle("active", model.id === state.activeDocumentId);
      button.classList.toggle("dirty", documentDirty(model));
      button.dataset.documentId = model.id;
      button.setAttribute("aria-current", model.id === state.activeDocumentId ? "page" : "false");
      const text = node("span", "");
      const location = node(
        "small",
        "",
        model.path
          ? compactDocumentLocation(model.path, { projectPath: model.projectPath })
          : t("unsavedDocument"),
      );
      location.dir = "auto";
      text.append(node("strong", "", title(model)), location);
      const icon = node("i", "");
      icon.setAttribute("aria-hidden", "true");
      icon.append(spriteIcon("file"));
      button.append(icon, text);
      button.title = described(model);
      button.addEventListener("click", async () => {
        await select(model.id);
        closeCompactDrawer("files");
      });
      list.append(button);
      if (focusedId === model.id) button.focus({ preventScroll: true });
    }
  }

  async function closeTabs(ids) {
    closePopup();
    const hadTabFocus = $("#document-tabs").contains(document.activeElement);
    const closed = await requestCloseDocuments(ids);
    if (hadTabFocus && closed)
      (elements.get(state.activeDocumentId)?.firstElementChild || $("#tab-new-document"))?.focus({
        preventScroll: true,
      });
  }

  function closePopup(restore = false) {
    for (const id of ["#open-tabs-popup", "#tab-actions-popup"]) {
      const popup = $(id);
      if (popup) popup.hidden = true;
    }
    anchor?.setAttribute("aria-expanded", "false");
    if (restore)
      (anchor?.isConnected ? anchor : $("#open-tabs-button"))?.focus({ preventScroll: true });
    anchor = null;
  }

  function openPopup(popup, control) {
    closePopup();
    anchor = control;
    popup.hidden = false;
    control.setAttribute("aria-expanded", "true");
    positionHeaderPopup(popup, control);
  }

  function keyForPicker(tabs = orderedTabs()) {
    return JSON.stringify([
      state.activeDocumentId,
      ...tabs.map((model) => [model.id, model.path, model.title, documentDirty(model)]),
    ]);
  }

  function renderPicker() {
    pickerKey = keyForPicker();
    const list = $("#open-tabs-results");
    const focusedId =
      list.contains(document.activeElement) && document.activeElement.dataset.pickTab;
    const value = $("#open-tabs-search").value.trim().toLocaleLowerCase();
    const matches = orderedTabs().filter((model) =>
      described(model).toLocaleLowerCase().includes(value),
    );
    list.replaceChildren();
    for (const model of matches) {
      const active = model.id === state.activeDocumentId;
      const button = node("button", "open-tab-result");
      const name = node("bdi", "", title(model));
      const hint = node("small", "", model.path || t("unsavedDocument"));
      hint.dir = "auto";
      const status = [active && t("activeTab"), documentDirty(model) && t("unsaved")].filter(
        Boolean,
      );
      if (status.length) name.append(node("span", "open-tab-status", " · " + status.join(" · ")));
      button.dataset.pickTab = model.id;
      button.setAttribute("aria-current", String(active));
      button.title = described(model);
      button.append(name, hint);
      button.addEventListener("click", () => select(model.id, "tab"));
      list.append(button);
      if (model.id === focusedId) button.focus({ preventScroll: true });
    }
    if (!matches.length) list.append(node("p", "open-tabs-empty", t("noFindResults")));
  }

  function openActions(id, control) {
    const popup = $("#tab-actions-popup");
    openPopup(popup, control);
    const models = orderedTabs();
    const index = models.findIndex((model) => model.id === id);
    const ids = models.map((model) => model.id);
    const actions = [
      ["moveTabEarlier", index > 0 && (() => reorder(id, index - 1))],
      ["moveTabLater", index < ids.length - 1 && (() => reorder(id, index + 1))],
      ["closeTab", () => closeTabs([id])],
      ["closeOtherTabs", ids.length > 1 && (() => closeTabs(ids.filter((other) => other !== id)))],
      ["closeFollowingTabs", index < ids.length - 1 && (() => closeTabs(ids.slice(index + 1)))],
      ["closeAllTabs", () => closeTabs(ids)],
    ];
    popup.replaceChildren(
      ...actions.map(([label, run]) => {
        const button = node("button", "context-menu-item", t(label));
        button.setAttribute("role", "menuitem");
        button.tabIndex = -1;
        button.disabled = !run;
        button.addEventListener("click", () => {
          closePopup(true);
          void run();
        });
        return button;
      }),
    );
    positionHeaderPopup(popup, control);
    popup.querySelector("button:enabled")?.focus({ preventScroll: true });
  }

  function syncScroll() {
    const strip = $("#document-tabs");
    if (!strip?.clientWidth) return;
    strip.parentElement.toggleAttribute(
      "data-tabs-overflow",
      strip.scrollWidth > strip.clientWidth + 1,
    );
  }

  function bind() {
    const strip = $("#document-tabs");
    const picker = $("#open-tabs-popup");
    const search = $("#open-tabs-search");
    const actions = $("#tab-actions-popup");
    const listTrigger = $("#open-tabs-button");
    const actionTrigger = $("#tab-actions-button");
    listTrigger.addEventListener("click", () => {
      if (!picker.hidden) return closePopup(true);
      search.value = "";
      renderPicker();
      openPopup(picker, listTrigger);
      search.focus();
    });
    actionTrigger.addEventListener("click", () => {
      if (!actions.hidden) return closePopup(true);
      if (activeDocument()) openActions(activeDocument().id, actionTrigger);
    });
    picker.addEventListener("input", renderPicker);
    for (const popup of [picker, actions]) {
      popup.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closePopup(true);
          return;
        }
        const items = [...popup.querySelectorAll("button:enabled")];
        if (!items.length) return;
        const index = items.indexOf(document.activeElement);
        if (document.activeElement === search && event.key === "Enter") {
          event.preventDefault();
          items[0].click();
        } else if (
          ["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key) &&
          (document.activeElement !== search || event.key === "ArrowDown")
        ) {
          event.preventDefault();
          const next = {
            Home: 0,
            End: items.length - 1,
            ArrowUp: (index - 1 + items.length) % items.length,
            ArrowDown: (index + 1) % items.length,
          }[event.key];
          items[next].focus();
        }
      });
    }
    document.addEventListener("pointerdown", (event) => {
      if (
        anchor &&
        !anchor.contains(event.target) &&
        !picker.contains(event.target) &&
        !actions.contains(event.target)
      )
        closePopup();
    });
    document.addEventListener("focusin", (event) => {
      if (
        anchor &&
        !anchor.contains(event.target) &&
        !picker.contains(event.target) &&
        !actions.contains(event.target)
      )
        closePopup();
    });
    strip.addEventListener(
      "wheel",
      (event) => {
        if (
          event.ctrlKey ||
          event.metaKey ||
          event.deltaX ||
          !event.deltaY ||
          strip.scrollWidth <= strip.clientWidth
        )
          return;
        const rtl = document.documentElement.dir === "rtl";
        strip.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 24 : 1) * (rtl ? -1 : 1);
        event.preventDefault();
      },
      { passive: false },
    );
    new ResizeObserver(() => {
      syncScroll();
      if (anchor) {
        const popup = picker.hidden ? actions : picker;
        if (!popup.hidden) positionHeaderPopup(popup, anchor);
      }
    }).observe(strip);
  }

  function cycle(direction) {
    const tabs = orderedTabs();
    const index = tabs.findIndex(
      (model) => model.id === (pendingTab?.id ?? state.activeDocumentId),
    );
    if (index >= 0 && tabs.length > 1)
      select(tabs[(index + direction + tabs.length) % tabs.length].id);
  }

  return {
    orderedTabs,
    renderDocumentTabs,
    revealActiveTab,
    renderFileNavigator,
    bind,
    cycle,
    closePopup,
  };
}
