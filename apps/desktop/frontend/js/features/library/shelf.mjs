import { announceMessage } from "../../ui/notifications.mjs";
import { captureDrafts, orderedShelf, promoteDraft } from "./draft-order.mjs";
import { basename } from "../../core/path-names.mjs";
import { pathIdentity } from "../../core/path-identity.mjs";
import { deleteLibrarySource, readLibrary, writeLibrary } from "../../adapters/library-api.mjs";
import {
  createCatalogue,
  describe,
  moveVisible,
  newId,
  packNotes,
  primaryType,
  privatePreview,
  searchKey,
  shelfTypeLabel,
  TYPES,
  upsert,
} from "./catalog.mjs";
import { editAppearance } from "./appearance.mjs";
import { createTypeMenu } from "./create-menu.mjs";
import { element, shelfObject, libraryIcon } from "./objects.mjs";
import { enableDialogBackdrop } from "../../ui/dialog-backdrop.mjs";
import { installShelfDrag, shelfGeometry } from "./shelf-layout.mjs";

export function createShelf({
  getLocale,
  getDocuments,
  t,
  create,
  open,
  locate,
  readShelfSource,
  editDraft,
  discardDraft,
  sourceIsOpen,
  isBookChapter,
  sourceDeleted,
  errorCode,
  onChange = () => {},
}) {
  const grid = document.getElementById("shelf-grid"),
    search = document.getElementById("shelf-search");
  const filter = document.getElementById("shelf-filter"),
    sort = document.getElementById("shelf-sort"),
    notice = document.getElementById("shelf-status");
  const announcement = document.getElementById("shelf-announcement");
  const feedbackText = element("span");
  const feedbackButton = element("button", "library-action");
  feedbackButton.type = "button";
  feedbackButton.addEventListener("click", () => feedback?.action?.run());
  const scroller = document.getElementById("library-view");
  const menu = createTypeMenu({
    t,
    boundary: scroller,
    create(type) {
      if (search.value || (filterType && filterType !== type)) {
        search.value = "";
        selectFilter("");
      }
      const id = create(type);
      if (id) focus(id, true);
    },
  });
  const undoWindow = 10_000;
  const undoButton = element("button", "library-action");
  const countdown = element("span", "library-undo-countdown");
  countdown.setAttribute("role", "timer");
  undoButton.type = "button";
  undoButton.addEventListener("click", () => void guard(undo()));
  const undoNotice = element("div", "library-undo-notice");
  const undoText = element("span");
  undoNotice.append(undoText, undoButton, countdown);
  const catalogue = createCatalogue({
    read: readLibrary,
    write: async (rev, items) => {
      try {
        return await writeLibrary(rev, items);
      } catch (e) {
        throw Object.assign(new Error("Shelf write"), { code: errorCode(e) });
      }
    },
    changed: () => {
      render();
      onChange();
    },
  });
  const pinKey = "mardas.desktop.shelf-draft-order.v1";
  let pins = [];
  try {
    const stored = JSON.parse(localStorage.getItem(pinKey) || "[]");
    if (Array.isArray(stored)) pins = stored.filter((p) => typeof p?.id === "string");
  } catch {
    /* Local settings can be unavailable in a restricted profile. */
  }
  function rememberPins(next) {
    pins = next;
    try {
      localStorage.setItem(pinKey, JSON.stringify(pins));
    } catch {
      /* Keep this session usable. */
    }
  }
  let visible = [],
    touchItem = null,
    filterType = "",
    feedback = null,
    recentlyRemoved = null,
    undoTimer = 0,
    currentKey = "";
  function say(key, action = null) {
    feedback = { key, action };
    drawNotice();
  }
  function drawNotice() {
    const message = feedback ? t(feedback.key) : "";
    const action = feedback?.action ? t(feedback.action.label) : "";
    if (message) {
      feedbackText.textContent = message;
      if (!feedbackText.isConnected) notice.prepend(feedbackText);
    } else feedbackText.remove();
    if (action) {
      feedbackButton.textContent = action;
      if (!feedbackButton.isConnected) feedbackText.after(feedbackButton);
    } else feedbackButton.remove();

    let removed = "";
    let undoLabel = "";
    if (recentlyRemoved) {
      removed =
        recentlyRemoved.entries.length === 1
          ? t("shelfRemoved")
          : t("shelfRemovedMany").replace(
              "{count}",
              new Intl.NumberFormat(getLocale()).format(recentlyRemoved.entries.length),
            );
      undoLabel = t("undo");
      undoText.textContent = removed;
      undoButton.textContent = undoLabel;
      if (!undoNotice.isConnected) notice.append(undoNotice);
      displayUndoTime();
    } else undoNotice.remove();
    announceMessage(announcement, [message, action, removed, undoLabel].filter(Boolean).join(" "));
  }
  function displayUndoTime() {
    if (!recentlyRemoved) return;
    const seconds = Math.max(0, Math.ceil((recentlyRemoved.deadline - performance.now()) / 1000));
    countdown.textContent = t("shelfUndoTime").replace(
      "{seconds}",
      new Intl.NumberFormat(getLocale()).format(seconds),
    );
  }
  function clearUndo() {
    clearInterval(undoTimer);
    recentlyRemoved = null;
    if (undoButton === document.activeElement) menu.focus();
    drawNotice();
  }
  const guard = (task) => Promise.resolve(task).catch(() => say("shelfWriteError"));
  function record(model, existing) {
    const d = describe(model, existing);
    if (!d) return null;
    const appearance = existing?.appearance || model.libraryAppearance || {};
    const hidden = appearance.privacy === "hidden";
    return {
      id: existing?.id || model.id,
      path: model.path,
      ...d,
      ...(hidden ? privatePreview() : {}),
      appearance,
    };
  }
  function catalogued(path) {
    const key = pathIdentity(path);
    return path ? catalogue.items.find((item) => pathIdentity(item.path) === key) : undefined;
  }
  /**
   * Keep a document's shelf entry current. A document joins the Library only if
   * it belongs there: one started in Folio (a draft, until it is taken off the
   * shelf) or one the author added. A file that was merely opened stays off it.
   */
  function remember(model) {
    if (!model?.path) return;
    if (model.libraryMember === false && !catalogued(model.path)) return;
    let promoted = null;
    return guard(
      catalogue
        .change((items) => {
          const existing = items.find((i) => pathIdentity(i.path) === pathIdentity(model.path));
          if (!existing && model.libraryMember === false) return items;
          // A chapter is represented by its project unless explicitly catalogued on its own.
          if (!existing && isBookChapter(model)) return items;
          const entry = record(model, existing);
          if (!entry) return items;
          if (!existing && pins.some((p) => p.id === entry.id)) {
            promoted = promoteDraft(items, entry, pins);
            return promoted.rows;
          }
          promoted = null;
          return upsert(items, entry);
        })
        .then(() => {
          if (catalogued(model.path)) model.libraryMember = true;
          if (promoted) {
            rememberPins(promoted.pins);
            render();
          }
        }),
    );
  }
  /** The shelf entry a workspace document has, or null when it is not on the shelf. */
  function entryFor(model) {
    if (!model) return null;
    if (!model.path) return model.libraryMember === false ? null : record(model);
    const item = catalogued(model.path);
    if (!item) return null;
    return item.type === "book" ? item : { ...item, ...record(model, item) };
  }
  async function addDocument(model, appearance, type) {
    model.libraryMember = true;
    if (!model.path) {
      await changeAppearance(record(model), appearance, type);
      return;
    }
    await catalogue.change((items) => {
      if (items.some((item) => pathIdentity(item.path) === pathIdentity(model.path))) return items;
      const entry = record({ ...model, libraryType: type, libraryAppearance: appearance });
      return entry ? upsert(items, { ...entry, type, appearance }) : items;
    });
    model.libraryType = type;
  }
  async function removeDocument(model) {
    model.libraryMember = false;
    if (!model.path) {
      editDraft(model);
      render();
      return;
    }
    const key = pathIdentity(model.path);
    await catalogue.change((items) => items.filter((item) => pathIdentity(item.path) !== key));
  }
  /**
   * Add a workspace document to the Library, or change or remove its entry,
   * through the same appearance editor the shelf uses, with its live proof.
   */
  function previewFor(item) {
    const model = getDocuments().find((m) =>
      item.path ? pathIdentity(m.path) === pathIdentity(item.path) : m.id === item.id,
    );
    if (model && item.type !== "book") return describe(model, item);
    return readShelfSource(item, item.path);
  }
  function manage(model, { restore, done }) {
    const entry = entryFor(model);
    if (entry) {
      editAppearance(
        entry,
        t,
        async (appearance, type, preview) => {
          await changeAppearance(entry, appearance, type, preview);
          done("changed");
        },
        restore,
        {
          readPreview: previewFor,
          remove: {
            label: t("shelfRemove"),
            run: async () => {
              await removeDocument(model);
              done("removed");
            },
          },
        },
      );
      return;
    }
    const draft = record(model) || {
      id: model.id,
      path: model.path,
      type: "article",
      title: model.title,
      appearance: {},
    };
    editAppearance(
      { ...draft, appearance: { ...(model.libraryAppearance || {}) } },
      t,
      async (appearance, type) => {
        await addDocument(model, appearance, type);
        done("added");
      },
      restore,
      { heading: t("libraryAddTitle"), submit: t("libraryAddSubmit") },
    );
  }
  function rememberBook(project) {
    if (!project?.book || !project.path) return;
    return guard(
      catalogue.change((items) => {
        const old = items.find((i) => pathIdentity(i.path) === pathIdentity(project.path));
        const a = old?.appearance || {};
        return upsert(items, {
          id: old?.id || newId(),
          path: project.path,
          type: "book",
          title:
            a.privacy === "hidden"
              ? ""
              : String(project.book.title || project.name || basename(project.path)).slice(0, 240),
          detail: "",
          author: "",
          appearance: a,
        });
      }),
    );
  }
  function shelfDrafts() {
    return getDocuments()
      .filter((model) => !model.path && model.libraryMember !== false)
      .map((model) => record(model))
      .filter(Boolean);
  }
  function listing() {
    const records = new Map(
      getDocuments()
        .filter((m) => m.path)
        .map((m) => [pathIdentity(m.path), m]),
    );
    const saved = catalogue.items.map((item) => {
      const model = records.get(pathIdentity(item.path));
      return model && item.type !== "book" ? { ...item, ...record(model, item) } : item;
    });
    return orderedShelf(saved, shelfDrafts(), pins);
  }
  function displayName(item) {
    return item.appearance.privacy === "hidden"
      ? t("shelfPrivate")
      : item.appearance.label || item.title || t(shelfTypeLabel(item));
  }
  function focus(id, scroll = false) {
    const item = [...grid.querySelectorAll(".library-item")].find((node) => node.dataset.id === id);
    if (scroll) item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    item?.querySelector(".library-open")?.focus({
      preventScroll: true,
    });
  }
  function resetTools(id) {
    const item = [...grid.querySelectorAll(".library-item")].find((node) => node.dataset.id === id);
    if (!item) return;
    if (touchItem === item) touchItem = null;
    item.classList.remove("tools-open");
    delete item.dataset.toolsHovered;
    item.dataset.toolsSuppressed = "";
    focus(id);
  }
  function askRemove(item) {
    if (!item.path) return guard(remove(item));
    const book = item.type === "book";
    const dialog = element("dialog", "modal-card library-remove-dialog");
    const title = element("h2", "", t("shelfRemoveQuestion"));
    title.id = "shelf-remove-heading";
    dialog.setAttribute("aria-labelledby", title.id);
    const name = element("p", "", displayName(item));
    name.dir = "auto";
    const message = element("p", "", t(book ? "shelfRemoveBookChoice" : "shelfRemoveChoice"));
    const path = element("bdi", "library-source-path", item.path);
    path.hidden = true;
    const alert = element("p", "library-form-error");
    alert.setAttribute("role", "alert");
    const actions = element("div", "modal-actions");
    const cancel = element("button", "button secondary", t("cancel"));
    const unlist = element("button", "button primary", t("shelfRemoveOnly"));
    const destroy = element(
      "button",
      "button danger",
      t(book ? "shelfDeleteBook" : "shelfDeleteFile"),
    );
    actions.append(cancel, destroy, unlist);
    dialog.append(title, name, message, path, alert, actions);
    let confirming = false;
    let pending = false;
    let completed = false;
    async function apply(erase) {
      if (pending) return;
      pending = true;
      for (const button of actions.children) button.disabled = true;
      alert.textContent = "";
      try {
        if (erase) {
          if (sourceIsOpen(item)) {
            alert.textContent = t("shelfDeleteOpen");
            return;
          }
          await catalogue.refresh(() => deleteLibrarySource(item.id, item.path));
          sourceDeleted(item);
        } else await remove(item);
        completed = true;
        dialog.close();
      } catch {
        alert.textContent = t(erase ? "shelfDeleteError" : "shelfWriteError");
      } finally {
        pending = false;
        for (const button of actions.children) button.disabled = false;
      }
    }
    cancel.onclick = () => dialog.close();
    unlist.onclick = () => void apply(false);
    destroy.onclick = () => {
      if (confirming) {
        void apply(true);
        return;
      }
      if (sourceIsOpen(item)) {
        alert.textContent = t("shelfDeleteOpen");
        return;
      }
      confirming = true;
      title.textContent = destroy.textContent;
      message.textContent = t(book ? "shelfDeleteBookWarning" : "shelfDeleteFileWarning");
      path.hidden = false;
      unlist.hidden = true;
      cancel.focus();
    };
    dialog.addEventListener("cancel", (event) => {
      if (pending) event.preventDefault();
    });
    dialog.addEventListener(
      "close",
      () => {
        dialog.remove();
        if (completed) menu.focus();
        else resetTools(item.id);
      },
      { once: true },
    );
    enableDialogBackdrop(dialog, () => !pending);
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  }
  function actionIcon(symbol, label, run) {
    const button = element("button");
    button.append(libraryIcon(symbol));
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", run);
    return button;
  }
  async function changeAppearance(item, appearance, type = item.type, preview) {
    const model = getDocuments().find((m) => m.id === item.id && !m.path);
    if (model) {
      editDraft({ ...model, libraryAppearance: appearance, libraryType: type });
      model.libraryType = type;
      model.libraryAppearance = appearance;
      render();
      return;
    }
    await catalogue.change((items) =>
      items.map((row) => {
        if (row.id !== item.id) return row;
        const updated = { ...row, ...preview, path: row.path, appearance, type };
        const model = getDocuments().find((m) => pathIdentity(m.path) === pathIdentity(row.path));
        if (row.type !== "book" && model) return record(model, updated);
        return appearance.privacy === "hidden" ? { ...updated, ...privatePreview() } : updated;
      }),
    );
    const opened = getDocuments().find((m) => pathIdentity(m.path) === pathIdentity(item.path));
    if (opened) opened.libraryType = type;
  }
  async function remove(item) {
    if (!item.path) {
      await discardDraft(item.id);
      render();
      return;
    }
    let index = -1,
      removed;
    await catalogue.change((items) => {
      index = items.findIndex((i) => i.id === item.id);
      if (index < 0) return items;
      removed = items[index];
      return items.filter((i) => i.id !== item.id);
    });
    if (!removed) return;
    const entries =
      recentlyRemoved && performance.now() < recentlyRemoved.deadline
        ? recentlyRemoved.entries
        : [];
    recentlyRemoved = {
      entries: [...entries, { removed, index }],
      deadline: performance.now() + undoWindow,
    };
    feedback = null;
    clearInterval(undoTimer);
    drawNotice();
    undoTimer = setInterval(() => {
      if (performance.now() >= recentlyRemoved.deadline) clearUndo();
      else displayUndoTime();
    }, 250);
    menu.focus();
  }
  async function undo() {
    const original = recentlyRemoved;
    if (!original) return;
    if (performance.now() >= original.deadline) return;
    await catalogue.change((items) => {
      const next = [...items];
      for (const { removed, index } of original.entries.slice().reverse()) {
        if (
          next.some(
            (i) => i.id === removed.id || pathIdentity(i.path) === pathIdentity(removed.path),
          )
        )
          continue;
        next.splice(Math.min(index, next.length), 0, removed);
      }
      return next;
    });
    if (original === recentlyRemoved) clearUndo();
    focus(original.entries[0].removed.id);
  }
  async function relink(item) {
    const replacement = await locate(item, catalogue.items);
    if (!replacement) return;
    await catalogue.change((items) => {
      if (
        items.some(
          (i) => i.id !== item.id && pathIdentity(i.path) === pathIdentity(replacement.path),
        )
      )
        throw new Error("duplicate");
      return items.map((i) =>
        i.id === item.id
          ? {
              ...i,
              ...replacement,
              ...(i.appearance.privacy === "hidden" ? privatePreview() : {}),
              id: i.id,
              appearance: i.appearance,
            }
          : i,
      );
    });
    feedback = null;
    drawNotice();
  }
  async function openItem(item) {
    try {
      if (await open(item)) {
        feedback = null;
        drawNotice();
        return;
      }
    } catch {
      /* The underlying open operation can fail after a disk move. */
    }
    say("shelfUnavailable", { label: "shelfLocate", run: () => void guard(relink(item)) });
  }
  function movableIds() {
    return visible.map((item) => item.id);
  }
  async function move(id, target, ids, side) {
    if (sort.value !== "manual" || id === target) return;
    let nextPins = null;
    await catalogue.change((items) => {
      const ordered = orderedShelf(items, shelfDrafts(), pins);
      const next = moveVisible(ordered, id, target, ids, side);
      nextPins = null;
      if (next === ordered) return items;
      const savedIds = new Set(items.map((row) => row.id));
      nextPins = captureDrafts(next, savedIds);
      const persisted = next.filter((row) => savedIds.has(row.id));
      return persisted.every((row, i) => items[i] === row) ? items : persisted;
    });
    if (nextPins) {
      rememberPins(nextPins);
      render();
    }
    focus(id, true);
  }
  function moveBy(id, direction) {
    const ids = movableIds();
    const position = ids.indexOf(id);
    const target =
      direction === "first" ? 0 : direction === "last" ? ids.length - 1 : position + direction;
    if (ids[target]) void guard(move(id, ids[target], ids));
  }
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        document.body.dataset.view === "library" &&
        (event.key === "Tab" || grid.contains(event.target))
      )
        grid.dataset.toolsKeyboard = "";
    },
    true,
  );
  document.addEventListener(
    "pointermove",
    (event) => {
      if ((event.movementX || event.movementY) && Object.hasOwn(grid.dataset, "toolsKeyboard"))
        delete grid.dataset.toolsKeyboard;
    },
    { passive: true },
  );
  window.addEventListener("blur", () => {
    delete grid.dataset.toolsKeyboard;
    for (const tile of grid.querySelectorAll("[data-tools-hovered]"))
      delete tile.dataset.toolsHovered;
    touchItem?.classList.remove("tools-open");
    touchItem = null;
  });
  document.addEventListener("pointerdown", (event) => {
    delete grid.dataset.toolsKeyboard;
    if (touchItem && !touchItem.contains(event.target)) {
      touchItem.classList.remove("tools-open");
      touchItem = null;
    }
  });
  function tile(item) {
    const node = element("div", "library-item");
    node.dataset.id = item.id;
    node.dataset.type = item.type;
    node.setAttribute("role", "listitem");
    const button = element("button", "library-open");
    button.type = "button";
    const name = displayName(item);
    button.title = name;
    button.setAttribute("aria-label", name + " · " + t(shelfTypeLabel(item)));
    const specimen = element("span", "library-specimen");
    specimen.append(shelfObject(item, t));
    button.append(specimen);
    let concealTimer;
    const reveal = (event) => {
      if (event.pointerType === "touch") return;
      if (Object.hasOwn(node.dataset, "toolsSuppressed")) {
        if (event.type !== "pointermove" || !(event.movementX || event.movementY)) return;
        delete node.dataset.toolsSuppressed;
      }
      clearTimeout(concealTimer);
      node.dataset.toolsHovered = "";
    };
    node.addEventListener("pointerenter", reveal);
    node.addEventListener("pointermove", reveal);
    node.addEventListener("pointerleave", () => {
      clearTimeout(concealTimer);
      concealTimer = setTimeout(() => {
        delete node.dataset.toolsHovered;
      }, 280);
    });
    let pointerType;
    button.addEventListener("pointerdown", (event) => {
      pointerType = event.pointerType;
    });
    button.addEventListener("click", (event) => {
      if (event.detail && pointerType === "touch" && touchItem !== node) {
        touchItem?.classList.remove("tools-open");
        touchItem = node;
        delete node.dataset.toolsSuppressed;
        node.classList.add("tools-open");
        return;
      }
      void openItem(item);
    });
    const tools = element("div", "library-tools");
    tools.addEventListener("focusin", (event) => {
      if (event.target.matches(":focus-visible")) delete node.dataset.toolsSuppressed;
    });
    tools.setAttribute("role", "group");
    tools.setAttribute("aria-label", t("shelfTools") + " " + name);
    tools.append(
      actionIcon("edit", t("shelfAppearance"), () =>
        editAppearance(
          item,
          t,
          (a, type, preview) => changeAppearance(item, a, type, preview),
          () => resetTools(item.id),
          { readPreview: previewFor },
        ),
      ),
    );
    if (sort.value === "manual") {
      node.dataset.movable = "";
      if (visible.length > 1) {
        button.setAttribute("aria-description", t("shelfKeyboardMove"));
        button.setAttribute(
          "aria-keyshortcuts",
          "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+Home Alt+End",
        );
        button.addEventListener("keydown", (event) => {
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const rtl = document.documentElement.dir === "rtl";
          const direction = {
            ArrowUp: -1,
            ArrowDown: 1,
            ArrowLeft: rtl ? 1 : -1,
            ArrowRight: rtl ? -1 : 1,
            Home: "first",
            End: "last",
          }[event.key];
          if (direction === undefined) return;
          event.preventDefault();
          moveBy(item.id, direction);
        });
      }
    }
    const removeButton = actionIcon(
      item.path ? "unshelve" : "close",
      t(item.path ? "shelfRemove" : "shelfDiscard"),
      () => void askRemove(item),
    );
    removeButton.className = "library-remove";
    tools.append(removeButton);
    node.append(button, tools);
    return node;
  }
  function sizeShelf() {
    if (!grid.clientWidth || !grid.childElementCount) {
      menu.layout();
      return;
    }
    const { columns, scale, gap } = shelfGeometry(grid.clientWidth, grid.childElementCount);
    grid.style.setProperty("--columns", columns);
    grid.style.setProperty("--desk-scale", scale.toFixed(5));
    grid.style.setProperty("--shelf-gap", gap + "px");
    menu.layout();
  }
  function render() {
    if (document.body.dataset.view !== "library" || drag.active()) return;
    const items = listing();
    const count = filter.querySelector(".library-filter-count");
    if (count) count.textContent = new Intl.NumberFormat(getLocale()).format(items.length);
    visible = items.filter(
      (i) =>
        (!filterType || primaryType(i) === filterType) &&
        searchKey(
          i.appearance.privacy === "hidden"
            ? t("shelfPrivate")
            : [
                displayName(i),
                i.path,
                i.author,
                i.detail,
                i.organization,
                i.summary,
                i.skills,
              ].join(" "),
        ).includes(searchKey(search.value)),
    );
    if (sort.value !== "manual")
      visible.sort((a, b) =>
        sort.value === "type"
          ? t(shelfTypeLabel(a)).localeCompare(t(shelfTypeLabel(b)), getLocale()) ||
            displayName(a).localeCompare(displayName(b), getLocale())
          : displayName(a).localeCompare(displayName(b), getLocale()),
      );
    // Do not discard keyboard focus or an expanded deck on an unchanged engine refresh.
    const key = JSON.stringify([getLocale(), sort.value, filterType, search.value, visible]);
    if (key === currentKey) return;
    currentKey = key;
    const active = document.activeElement;
    const focused = active?.closest(".library-item")?.dataset.id;
    menu.close();
    touchItem = null;
    grid.replaceChildren();
    for (const group of packNotes(visible)) {
      const slot = element("div", "library-slot");
      slot.setAttribute("role", "presentation");
      if (group[0].type === "note") slot.classList.add("library-note-slot");
      slot.append(...group.map(tile));
      grid.append(slot);
    }
    const slot = element("div", "library-slot library-add-slot");
    slot.setAttribute("role", "listitem");
    slot.append(menu.host);
    const noResults = !visible.length && Boolean(filterType || search.value);
    slot.hidden = noResults;
    grid.append(slot);
    if (count) count.hidden = Boolean(search.value);
    document.getElementById("shelf-reset").textContent = t(
      search.value ? "shelfClearSearch" : "clearFilters",
    );
    sizeShelf();
    document.getElementById("shelf-no-results").hidden = !noResults;
    if (focused) focus(focused);
  }
  function selectFilter(type) {
    filterType = type;
    for (const button of filter.children)
      button.setAttribute("aria-pressed", String(button.value === type));
    render();
  }
  function translate() {
    const order = sort.value || "manual";
    filter.replaceChildren(
      ...["", ...TYPES].map((type) => {
        const button = element("button", "library-filter", t(type ? "shelf" + type : "shelfAll"));
        button.type = "button";
        button.value = type;
        button.setAttribute("aria-pressed", String(type === filterType));
        if (!type) button.append(element("span", "library-filter-count"));
        button.addEventListener("click", () => selectFilter(type));
        return button;
      }),
    );
    sort.replaceChildren(
      ...["manual", "name", "type"].map((value) => {
        const key = "shelf" + value[0].toUpperCase() + value.slice(1);
        const option = element("option", "", t(key));
        option.value = value;
        return option;
      }),
    );
    sort.value = order;
    menu.translate();
    drawNotice();
    render();
  }
  const drag = installShelfDrag({
    grid,
    scroller,
    closeMenus: menu.close,
    move: (id, target, ids, side) => void guard(move(id, target, ids, side)),
    settled: render,
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(sizeShelf).observe(grid);
  else window.addEventListener("resize", sizeShelf);
  document.getElementById("shelf-reset").addEventListener("click", () => {
    if (search.value) {
      search.value = "";
      render();
    } else selectFilter("");
    search.focus();
  });
  search.addEventListener("input", render);
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.key !== "/" ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !grid.clientWidth ||
      document.querySelector("dialog[open]") ||
      event.target.closest?.("input, textarea, select, [contenteditable]")
    )
      return;
    event.preventDefault();
    search.focus();
  });
  sort.addEventListener("change", render);
  // Recently opened files are listed on the new tab page; they join the shelf only when added.
  async function initialize() {
    try {
      await catalogue.refresh();
    } catch {
      say("shelfReadError", {
        label: "shelfRetry",
        run: () => {
          feedback = null;
          drawNotice();
          void initialize();
        },
      });
    }
  }
  translate();
  return {
    render,
    translate,
    initialize,
    remember,
    rememberBook,
    typeFor: (path) =>
      catalogue.items.find((row) => pathIdentity(row.path) === pathIdentity(path))?.type,
    openNew: menu.open,
    focusSearch: () => search.focus(),
    openItem,
    focusNew: () => menu.focus(),
    items: () => catalogue.items,
    count: () => listing().length,
    contains: (path) => Boolean(catalogued(path)),
    entryFor,
    manage,
    /** Take a workspace document off the shelf; resolves false if the catalogue write failed. */
    remove: (model) =>
      removeDocument(model).then(
        () => true,
        () => {
          say("shelfWriteError");
          return false;
        },
      ),
  };
}
