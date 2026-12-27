import { createResumeSections } from "./resume-sections.mjs";
import { fitsSource, sourceBudget } from "./source-limits.mjs";
import { isObject, text, list, node, action, focusKey } from "./resume-elements.mjs";
import { createResumeLiveFields } from "./resume-live-fields.mjs";
import { createResumeSectionPicker } from "./resume-section-picker.mjs";
import { createResumeDateEditor } from "./resume-date-editor.mjs";
import { createResumeBlockActions } from "./resume-block-actions.mjs";
import { createResumeProfile } from "./resume-profile.mjs";
import { historyShortcut } from "../../core/keyboard-shortcuts.mjs";
import { anchorPopover } from "../../ui/anchored-popover.mjs";

import { labels, sectionLabels } from "./resume-definitions.mjs";
import { trackResumeBlocks } from "./resume-blocks.mjs";

import { createResumeInspector } from "./resume-view.mjs";
import {
  editResumeItems,
  isVersionedResume,
  resumeData,
  setResumeField,
} from "./resume-source.mjs";

const words = {
  outline: ["Outline", "نمای کلی"],
  addSection: ["Add section", "افزودن بخش"],
  chooseSection: ["Find a section to add", "یافتن بخش برای افزودن"],
  chooseHeading: ["Find a heading or entry", "یافتن عنوان یا سابقه"],
  documentMenu: ["Document actions", "کارهای سند"],
  profileDetails: ["Add contact or detail", "افزودن راه تماس یا مشخصات"],
  addContactLine: ["Add contact", "افزودن راه تماس"],
  contactOther: ["Custom contact", "راه تماس دلخواه"],
  entryField: ["Add detail", "افزودن جزئیات"],
  editKind: ["Edit section type", "ویرایش نوع بخش"],
  moveSection: ["Drag section or open actions", "جابه‌جایی بخش یا نمایش گزینه‌ها"],
  moveEntry: ["Drag entry or open actions", "جابه‌جایی مورد یا نمایش گزینه‌ها"],
  removeValue: ["Remove", "حذف"],
  addDates: ["Add dates", "افزودن تاریخ"],
  addKeywords: ["Add keyword", "افزودن کلیدواژه"],
  linkAddress: ["Link address", "نشانی پیوند"],
  originalName: ["Full name", "نام و نام خانوادگی"],
  customPeriod: ["Custom period", "متن دلخواه بازه"],
  shown: ["Show in publication", "نمایش در خروجی"],
  hideContact: ["Hide in publication", "پنهان کردن در خروجی"],
  moved: ["Moved to position", "منتقل شد به جایگاه"],
  present: ["Present", "اکنون"],
  sectionDetails: ["Section settings", "تنظیمات بخش"],
  sectionMenu: ["Section actions", "کارهای بخش"],
  entryMenu: ["Entry actions", "کارهای سابقه"],
  draftRole: ["Professional title", "عنوان حرفه‌ای"],
  draftText: ["Write here", "اینجا بنویسید"],
  draftEntry: ["New entry", "سابقهٔ تازه"],
  profileSummary: ["Professional summary", "خلاصه حرفه‌ای"],
  noMatches: ["No results", "نتیجه‌ای یافت نشد"],
  addSkill: ["Add skill", "افزودن مهارت"],
  addHighlight: ["Add highlight", "افزودن دستاورد"],
  removeLine: ["Remove line", "حذف سطر"],
  addDescription: ["Add description", "افزودن شرح"],
  writeDescription: ["Write a description", "نوشتن شرح"],
  hidden: ["Hidden in publication", "پنهان در انتشار"],
  invalid: ["Open Source to repair the résumé JSON.", "برای اصلاح JSON رزومه، منبع را باز کنید."],
};

function selectionOffset(element) {
  const selection = document.getSelection();
  if (!selection?.rangeCount || !element.contains(selection.anchorNode)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(selection.anchorNode, selection.anchorOffset);
  return prefix.toString().length;
}

function restoreCaret(element, offset) {
  if (offset === null || !element.isContentEditable) return;
  const child = element.firstChild;
  if (child?.nodeType === Node.TEXT_NODE)
    document.getSelection()?.collapse(child, Math.min(offset, child.textContent.length));
}

/**
 * The résumé editor: a structured, template-independent view of the current JSON in the
 * application's own theme and type. It shows content and its order, never the published
 * template: templates, print type, colours, page settings, photo presentation and the
 * watermark belong to the Publishing Studio. Direct field edits patch the original source
 * string, so source mode, save, publishing and undo observe the same document. Menus, the
 * outline and detail forms open as panels beside the control that asked for them.
 */
export function createResumeDocumentView(
  host,
  {
    t,
    current,
    editable,
    apply,
    undo,
    sourceMode,
    importReference,
    pickAsset,
    confirm,
    // The workspace's own toolbar row: the résumé's tools sit where Markdown's formatting does.
    toolbar: toolbarHost = null,
  },
) {
  const stateFor = new WeakMap();
  const surface = node("div", "resume-doc-surface");
  const toolbar = node("div", "resume-doc-toolbar");
  const desk = node("div", "resume-doc-desk");
  const paper = node("article", "resume-doc-paper");
  const status = node("p", "resume-doc-status");
  const dialog = node("dialog", "resume-doc-dialog");
  const dialogTitle = node("h2");
  const dialogHeader = node("header", "resume-doc-dialog-header");
  const dialogBody = node("div", "resume-doc-dialog-body");
  paper.setAttribute("aria-label", t("shelfresume"));
  paper.tabIndex = -1;
  status.setAttribute("role", "status");
  dialogTitle.id = "resume-context-title";
  dialog.setAttribute("aria-labelledby", dialogTitle.id);
  dialogHeader.append(dialogTitle);
  dialog.append(dialogHeader, dialogBody);
  desk.append(paper);
  const blockHover = trackResumeBlocks(desk, paper);
  surface.append(desk, status, dialog);
  toolbarHost?.replaceChildren(toolbar);
  host.replaceChildren(surface);
  let mounted;
  let pendingSource;
  let modalOrigin;
  let modalChanged = false;
  let restoreDialog = true;

  function target(key) {
    if (!key) return null;
    if (key === "resume-outline") return document.getElementById("workspace-layout-button");
    const selector = `[data-resume-focus="${CSS.escape(key)}"]`;
    return surface.querySelector(selector) || toolbar.querySelector(selector);
  }

  function select(key, { scroll = false, offset = null } = {}) {
    const element = target(key);
    if (!element) return false;
    element.focus({ preventScroll: true });
    restoreCaret(element, offset);
    if (scroll) element.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }

  function announce(message) {
    status.textContent = message;
  }

  function commit(next, isolate = false, fromDialog = false) {
    if (!mounted || current() !== mounted.model || !editable()) return false;
    if (typeof next !== "string" || !fitsSource(next, sourceBudget("resume"))) {
      announce(t("resumeEditFailed"));
      return false;
    }
    if (next === mounted.content) return true;
    pendingSource = next;
    try {
      if (apply(next, isolate) === false) return false;
      mounted.content = next;
      modalChanged ||= fromDialog;
      return true;
    } finally {
      pendingSource = undefined;
    }
  }

  function closeDialog({ restore = true } = {}) {
    if (!dialog.open) return;
    restoreDialog = restore;
    dialog.close();
  }

  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const previous = modalOrigin;
    const dirty = modalChanged;
    // A press elsewhere closed the panel: focus stays where the person put it.
    const restore = restoreDialog && dialog.dataset.dismissedBy !== "pointer";
    modalOrigin = null;
    modalChanged = false;
    dialogBody.replaceChildren();
    if (!mounted || current() !== mounted.model) return;
    if (dirty) render(mounted.model, mounted.locale, { force: true });
    if (restore) select(previous || mounted.state.field || "name");
  });

  /** A panel beside `trigger`: a menu, a finder or a small form, never a centred modal. */
  function openDialog(title, trigger, build, kind = "form") {
    if (!mounted) return;
    if (!dialog.open) {
      modalOrigin =
        trigger?.id === "workspace-layout-button"
          ? "resume-outline"
          : trigger?.dataset.resumeFocus || document.activeElement?.dataset.resumeFocus;
      modalChanged = false;
    }
    restoreDialog = true;
    // Read before the body is replaced: a menu item that opens a form keeps the menu's place.
    const anchor = trigger?.isConnected ? trigger : toolbar;
    dialog.dataset.kind = kind;
    if (kind === "dates") dialog.dataset.placement = "beside";
    else delete dialog.dataset.placement;
    dialog.scrollTop = 0;
    dialogTitle.textContent = title;
    dialogHeader.replaceChildren(
      dialogTitle,
      action(t("close"), "close", () => closeDialog(), "secondary icon-only"),
    );
    dialogBody.replaceChildren();
    const reposition = anchorPopover(dialog, anchor);
    build(dialogBody);
    dialog.scrollTop = 0;
    reposition();
  }

  function changeHistory(command) {
    if (!mounted) return;
    const { model, locale, state } = mounted;
    if (state.composing) return;
    const focused = document.activeElement;
    const key = focused?.dataset.resumeFocus || state.field;
    const offset = focused?.isContentEditable ? selectionOffset(focused) : null;
    if (undo(command)) render(model, locale, { force: true, key, offset });
  }

  // Cross a real block boundary only. Multiline text, selections and IMEs
  // keep their native editing behaviour.
  paper.addEventListener("keydown", (event) => {
    const field = event.target;
    if (
      !field.isContentEditable ||
      event.defaultPrevented ||
      event.isComposing ||
      mounted?.state.composing ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      !document.getSelection()?.isCollapsed
    )
      return;
    const enter = event.key === "Enter" && field.getAttribute("aria-multiline") === "false";
    const up = event.key === "ArrowUp";
    if (!enter && !up && event.key !== "ArrowDown") return;
    if (!enter && selectionOffset(field) !== (up ? 0 : field.textContent.length)) return;
    const fields = [...paper.querySelectorAll(".resume-doc-live[contenteditable]")];
    const next = fields[fields.indexOf(field) + (up ? -1 : 1)];
    if (!next) return;
    event.preventDefault();
    if (mounted?.state.flush?.() === false) return;
    next.focus({ preventScroll: true });
    restoreCaret(next, up ? next.textContent.length : 0);
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  paper.addEventListener("focusin", (event) => {
    const key = event.target.dataset.resumeFocus;
    if (mounted && key) mounted.state.field = key;
  });
  host.addEventListener("keydown", (event) => {
    if (!paper.contains(event.target) || !event.target.isContentEditable) return;
    const command = historyShortcut(event);
    if (!command) return;
    event.preventDefault();
    event.stopPropagation();
    changeHistory(command);
  });

  function render(model, locale, { force = false, key, offset = null, scroll = false } = {}) {
    if (pendingSource !== undefined && mounted?.model === model && model.content === pendingSource)
      return;
    const writable = editable();
    const same = mounted?.model === model;
    if (
      same &&
      !force &&
      mounted.content === model.content &&
      mounted.locale === locale &&
      mounted.writable === writable
    )
      return;
    if (!same || mounted.content !== model.content) closeDialog({ restore: false });
    const previousScroll = same ? desk.scrollTop : 0;
    const state = stateFor.get(model) || {
      field: "",
      scroll: 0,
      composing: false,
    };
    stateFor.set(model, state);
    if (!same && mounted) mounted.state.scroll = desk.scrollTop;
    const hadFocus =
      surface.contains(document.activeElement) || toolbar.contains(document.activeElement);
    mounted = { model, locale, content: model.content, state, writable };
    const data = resumeData(model.content);
    const versioned = isVersionedResume(data);
    const language = Number(locale === "fa");
    const local = (id) => (words[id] || labels[id])?.[language] || t(id);
    const sections = list(data?.sections);
    const recordCount = sections.reduce(
      (total, section) => total + list(section?.entries).length,
      0,
    );
    const publication = isObject(data?.publication) ? data.publication : {};
    const hiddenSections = new Set(list(publication.hiddenSections));
    const focus = (name, opts) => select(name, opts);
    const direction = text(data?.lang).toLowerCase();
    const displayName = text(data?.basics.displayName) || text(data?.basics.name);
    paper.dir = direction
      ? /^(?:fa|ar|he|ur|ps|ckb|yi|dv)(?:-|$)/u.test(direction)
        ? "rtl"
        : "ltr"
      : displayName
        ? /\p{Script=Arabic}|\p{Script=Hebrew}/u.test(displayName)
          ? "rtl"
          : "ltr"
        : language
          ? "rtl"
          : "ltr";
    if (direction) paper.lang = direction;
    else paper.removeAttribute("lang");
    // A section's default title is part of the document, so it follows the résumé's
    // language; the interface language decides only when the résumé names none.
    const contentLanguage = direction ? Number(/^fa(?:-|$)/u.test(direction)) : language;
    paper.setAttribute("aria-label", t("shelfresume"));

    function redraw(name, shouldScroll = false) {
      render(model, locale, { force: true, key: name, scroll: shouldScroll });
    }

    function edit(path, value, isolate = false) {
      return commit(setResumeField(mounted.content, path, value), isolate);
    }

    function changeItems(path, transform, nextFocus) {
      if (commit(editResumeItems(mounted.content, path, transform), true)) {
        closeDialog({ restore: false });
        redraw(nextFocus, true);
        return true;
      }
      return false;
    }

    const { live, direct } = createResumeLiveFields({ writable, announce, state, t, edit });

    function inspect(trigger, title, route, field) {
      openDialog(title, trigger, (body) => {
        const temporary = node("div", "resume-context-editor");
        body.append(temporary);
        const inspector = createResumeInspector(temporary, {
          t,
          current,
          editable,
          sourceMode: () => {
            closeDialog();
            sourceMode();
          },
          apply: (next, isolate) => commit(next, isolate, true),
          pickAsset,
          context: {
            ...route,
            navigate: (target) => {
              closeDialog({ restore: false });
              const section = sections[target.sectionIndex];
              let destination = target.focus || "name";
              if (target.pane === "add-section") destination = "paper-add-section";
              if (section) {
                const key = sectionKey(section, target.sectionIndex);
                if (target.focus === "add-entry") destination = key + "-add";
                else if (target.entryIndex === undefined) destination = key;
                else {
                  const base = entryKey(section, target.sectionIndex, target.entryIndex);
                  const suffix = ["startDate", "endDate", "current"].includes(target.focus)
                    ? "dates"
                    : target.focus === "entry-url"
                      ? "url"
                      : target.focus?.replace("record-field-url-", "field-");
                  destination = target.focus?.startsWith("record-field-url-")
                    ? base + "-" + suffix + "-url"
                    : ["dates", "url"].includes(suffix)
                      ? base + "-" + suffix
                      : base;
                }
              }
              if (!focus(destination, { scroll: true }))
                focus(target.pane === "profile" ? "pane-profile" : "name", { scroll: true });
            },
          },
        });
        inspector.render(model, locale, field || "panel");
      });
    }

    function button(parent, id, label, icon, run, variant = "secondary") {
      const control = focusKey(
        action(label, icon, run && ((event) => run(event.currentTarget)), variant),
        id,
      );
      parent.append(control);
      return control;
    }

    const sectionKey = (section, index) => `sec-${text(section?.id) || index}`;
    const entryKey = (section, sectionIndex, index) =>
      `${sectionKey(section, sectionIndex)}-entry-${index}`;
    const sectionTitle = (section) =>
      text(section.title) || sectionLabels[section.kind]?.[contentLanguage] || local("section");

    const { blankEntry, addSection, outline } = createResumeSectionPicker({
      getMounted: () => mounted,
      openDialog,
      local,
      button,
      language,
      contentLanguage,
      recordCount,
      changeItems,
      entryKey,
      sections,
      sectionKey,
      closeDialog,
      focus,
      sectionTitle,
    });

    const { actions, reorder, grip } = createResumeBlockActions({
      openDialog,
      button,
      changeItems,
      announce,
      local,
      locale,
      desk,
    });

    async function remove(path, index, title, nextFocus, hiddenId) {
      const previous = modalOrigin;
      closeDialog({ restore: false });
      if (!(await confirm(title, t("resumeRemoveConfirm"))) || current() !== model) {
        select(previous);
        return;
      }
      let next = editResumeItems(mounted.content, path, (items) =>
        items.filter((_, n) => n !== index),
      );
      if (next && hiddenId && hiddenSections.has(hiddenId))
        next = setResumeField(
          next,
          ["publication", "hiddenSections"],
          [...hiddenSections].filter((id) => id !== hiddenId),
        );
      if (commit(next, true)) {
        closeDialog({ restore: false });
        redraw(nextFocus, true);
      }
    }

    function complete(next, key) {
      if (!commit(next, true)) return;
      closeDialog({ restore: false });
      redraw(key, true);
    }

    const { showDates } = createResumeDateEditor({
      getMounted: () => mounted,
      openDialog,
      t,
      locale,
      local,
      contentLanguage,
      closeDialog,
      complete,
    });

    function sectionSettings(index, trigger) {
      inspect(
        trigger,
        local("sectionDetails"),
        { pane: "section", sectionIndex: index },
        "section-kind",
      );
    }

    const { profile, inlineUrl, legacySections } = createResumeProfile({
      getMounted: () => mounted,
      data,
      direct,
      local,
      t,
      versioned,
      writable,
      button,
      complete,
      remove,
      paper,
      changeItems,
      actions,
      contentLanguage,
      live,
      commit,
    });

    const { sectionContent } = createResumeSections({
      sectionKey,
      hiddenSections,
      direct,
      sectionTitle,
      local,
      t,
      writable,
      grip,
      sections,
      reorder,
      button,
      sectionSettings,
      language,
      blankEntry,
      changeItems,
      entryKey,
      recordCount,
      contentLanguage,
      words,
      showDates,
      inlineUrl,
      complete,
      remove,
      live,
      commit,
      actions,
      closeDialog,
      redraw,
      data,
      edit,
      target,
      focus,
      getMounted: () => mounted,
    });
    toolbar.replaceChildren();
    paper.replaceChildren();
    announce("");
    if (data) {
      mounted.outline = outline;
      if (versioned && writable) {
        const add = button(toolbar, "pane-add-section", local("addSection"), "insert", addSection);
        add.classList.add("resume-add-section");
        add.dataset.tool = "add-section";
        add.disabled = sections.length >= 100;
      }
      const menu = button(
        toolbar,
        "resume-document-actions",
        local("documentMenu"),
        "more",
        (origin) =>
          actions(local("documentMenu"), origin, [
            {
              id: "resume-source",
              label: t("viewSource"),
              icon: "source",
              run: () => {
                closeDialog();
                sourceMode();
              },
            },
            ...(versioned
              ? [
                  {
                    id: "pane-review",
                    label: t("resumeReview"),
                    icon: "check",
                    run: () => inspect(origin, t("resumeReview"), { pane: "review" }),
                  },
                ]
              : [
                  {
                    id: "pane-legacy",
                    label: t("resumeLegacyFields"),
                    icon: "outline",
                    run: () => inspect(origin, t("resumeLegacyFields"), { pane: "legacy" }),
                  },
                ]),
            ...(importReference
              ? [
                  {
                    id: "resume-import",
                    label: t("resumeImportReference"),
                    icon: "source",
                    run: () => {
                      closeDialog();
                      importReference();
                    },
                  },
                ]
              : []),
          ]),
        "secondary icon-only",
      );
      menu.dataset.tool = "resume-actions";
      if (Array.isArray(model.resumeImportIssues) && model.resumeImportIssues.length) {
        const notice = node("details", "resume-doc-import");
        notice.append(node("summary", "", t("resumeImportIssues")));
        for (const issue of model.resumeImportIssues) notice.append(node("p", "", issue));
        paper.append(notice);
      }
      profile();
      if (!versioned) legacySections();
      for (const [index, section] of sections.entries())
        if (isObject(section)) paper.append(sectionContent(section, index));
      if (versioned && writable) {
        const insert = node("footer", "resume-doc-insert");
        const add = button(insert, "paper-add-section", local("addSection"), "plus", addSection);
        add.disabled = sections.length >= 100;
        paper.append(insert);
      }
    } else {
      paper.append(node("p", "resume-doc-muted", local("invalid")));
      button(paper, "repair-resume-source", t("viewSource"), "source", sourceMode);
    }
    blockHover.hide();
    desk.scrollTop = same ? previousScroll : state.scroll;
    if (key || (hadFocus && !dialog.open)) focus(key || state.field, { scroll, offset });
  }

  return {
    render,
    changeHistory,
    openOutline(trigger) {
      mounted?.outline?.(trigger);
    },
    findFields() {
      const fields = paper.querySelectorAll(".resume-doc-live, .resume-doc-inline-control > span");
      return Array.from(fields, (element) => ({ element, text: element.textContent }));
    },
    revealMatch({ element }, from, to) {
      const control = element.closest("[data-resume-focus]");
      if (!control) return;
      control.scrollIntoView({ block: "center", inline: "nearest" });
      // Keep focus in Find until it closes. Painting a Range does not edit the
      // contenteditable DOM or disturb composition and history.
      const range = document.createRange();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let offset = 0;
      for (let part = walker.nextNode(); part; part = walker.nextNode()) {
        const end = offset + part.length;
        if (offset <= from && from < end) range.setStart(part, from - offset);
        if (offset < to && to <= end) {
          range.setEnd(part, to - offset);
          break;
        }
        offset = end;
      }
      if (globalThis.CSS?.highlights) CSS.highlights.set("resume-match", new Highlight(range));
      return {
        element: control,
        clear: () => globalThis.CSS?.highlights?.delete("resume-match"),
        focus() {
          control.focus({ preventScroll: true });
          if (control.isContentEditable && !range.collapsed) {
            const selection = document.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
          }
        },
      };
    },
    focus() {
      return select(mounted?.state.field || "name") || (paper.focus(), false);
    },
    commitPendingDrafts() {
      const state = mounted?.state;
      if (state?.composing) return false;
      return state?.flush?.() !== false;
    },
    deactivate() {
      blockHover.hide();
      closeDialog({ restore: false });
    },
  };
}
