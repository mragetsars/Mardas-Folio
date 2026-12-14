import { anchorPopover } from "../../ui/anchored-popover.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import {
  labels,
  resumeCustomPresets,
  resumeEntryLabels,
  resumeSectionPresets,
  sectionLabels,
} from "../library/resume.mjs";
import { bindBlockGrip, trackResumeBlocks } from "./resume-blocks.mjs";
import { dateLabel, openResumeCalendar } from "./resume-calendar.mjs";
import { createResumeInspector } from "./resume-view.mjs";
import {
  editResumeItems,
  isResumeLink,
  isVersionedResume,
  resumeData,
  patchResumeFields,
  removeResumeField,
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

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const text = (value) => (typeof value === "string" ? value : "");
const list = (value) => (Array.isArray(value) ? value : []);

function node(tag, name = "", value) {
  const element = document.createElement(tag);
  element.className = name;
  if (value !== undefined) element.textContent = value;
  return element;
}

function action(label, icon, run, variant = "") {
  const button = node("button", `button resume-doc-action ${variant}`);
  button.type = "button";
  button.title = label;
  if (icon) button.append(spriteIcon(icon));
  button.append(node("span", variant.includes("icon-only") ? "sr-only" : "", label));
  if (run) button.addEventListener("click", run);
  return button;
}

function focusKey(element, key) {
  element.dataset.resumeFocus = key;
  return element;
}

function searchKey(value) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ");
}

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
    if (key === "resume-outline") return document.getElementById("workspace-show-outline");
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
    if (
      typeof next !== "string" ||
      (next.length > (4 * 1024 * 1024) / 3 &&
        new TextEncoder().encode(next).length > 4 * 1024 * 1024)
    ) {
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
        trigger?.id === "workspace-show-outline"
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
    if (
      !paper.contains(event.target) ||
      !event.target.isContentEditable ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey)
    )
      return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    event.stopPropagation();
    changeHistory(key === "y" || event.shiftKey ? "redo" : "undo");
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

    function live(
      tag,
      name,
      key,
      value,
      label,
      patch,
      { multiline = false, placeholder = label } = {},
    ) {
      const element = focusKey(node(tag, `resume-doc-live ${name}`, text(value)), key);
      element.dir = "auto";
      element.dataset.placeholder = placeholder;
      if (!writable || (value !== undefined && typeof value !== "string")) {
        element.tabIndex = -1;
        return element;
      }
      element.contentEditable = "plaintext-only";
      element.setAttribute("role", "textbox");
      element.setAttribute("aria-label", label);
      element.setAttribute("aria-multiline", String(multiline));
      let accepted = text(value);
      const sync = () => {
        const draft = element.innerText.replace(/\r\n?/gu, "\n");
        const next = multiline ? draft : draft.replace(/\n+/gu, " ");
        if (next === accepted) {
          if (element.hasAttribute("aria-invalid")) {
            element.removeAttribute("aria-invalid");
            announce("");
          }
          return true;
        }
        if (patch(next) === false) return false;
        accepted = next;
        if (element.hasAttribute("aria-invalid")) announce("");
        element.removeAttribute("aria-invalid");
        return true;
      };
      element.addEventListener("beforeinput", (event) => {
        if (!multiline && ["insertParagraph", "insertLineBreak"].includes(event.inputType)) {
          event.preventDefault();
          element.blur();
        }
      });
      element.addEventListener("input", (event) => {
        if (!event.isComposing && !state.composing) sync();
      });
      element.addEventListener("compositionstart", () => {
        state.composing = true;
      });
      element.addEventListener("compositionend", () => {
        state.composing = false;
        sync();
      });
      element.addEventListener("focus", () => {
        state.flush = sync;
      });
      element.addEventListener("blur", () => {
        if (!state.composing && !sync()) element.textContent = accepted;
        if (!element.innerText) element.replaceChildren();
        element.removeAttribute("aria-invalid");
        if (state.flush === sync) state.flush = undefined;
      });
      return element;
    }

    function direct(parent, tag, name, key, path, value, label, options) {
      const element = live(
        "span",
        "resume-doc-text",
        key,
        value,
        label,
        (next) => {
          if (options?.valid && !options.valid(next)) {
            element.setAttribute("aria-invalid", "true");
            announce(options.error || t("resumeEditFailed"));
            return false;
          }
          return edit(path, next);
        },
        options,
      );
      const block = node(tag, name);
      block.append(element);
      parent.append(block);
      return element;
    }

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
    function entryTitle(entry) {
      const title =
        text(entry.title) || text(entry.organization) || text(entry.summary) || local("draftEntry");
      const line = title.trim().split("\n", 1)[0];
      const chars = Array.from(line);
      return chars.length > 52 ? chars.slice(0, 51).join("").trimEnd() + "…" : line;
    }

    function filteredDialog(title, trigger, placeholder, groups) {
      openDialog(
        title,
        trigger,
        (body) => {
          const search = node("input", "resume-doc-search");
          search.type = "search";
          search.placeholder = placeholder;
          search.setAttribute("aria-label", placeholder);
          const results = node("div", "resume-doc-results");
          const empty = node("p", "resume-doc-muted", local("noMatches"));
          empty.setAttribute("role", "status");
          body.append(search, results, empty);
          const choices = groups.map(({ label, items, tiles }) => {
            const section = node(
              "section",
              `resume-doc-result-group ${tiles ? "resume-doc-presets" : ""}`,
            );
            if (label) section.append(node("h3", "", label));
            const itemsHost = node("div", "resume-doc-result-items");
            section.append(itemsHost);
            results.append(section);
            const buttons = items.map(({ name, icon, key, search, choose, level }) => {
              const target = button(itemsHost, key, name, icon, choose, "secondary");
              if (level) target.dataset.outlineLevel = String(level);
              return { target, search: searchKey(search || name) };
            });
            return { section, buttons };
          });
          function filter() {
            const terms = searchKey(search.value.trim()).split(/\s+/u).filter(Boolean);
            for (const { section, buttons } of choices) {
              for (const item of buttons)
                item.target.hidden = !terms.every((term) => item.search.includes(term));
              section.hidden = buttons.every((item) => item.target.hidden);
            }
            empty.hidden = choices.some(({ section }) => !section.hidden);
          }
          search.addEventListener("input", filter);
          search.addEventListener("keydown", (event) => {
            if (event.isComposing || !["Enter", "ArrowDown"].includes(event.key)) return;
            const matches = results.querySelectorAll("button:not([hidden])");
            if (!matches.length) return;
            event.preventDefault();
            if (event.key === "Enter" && matches.length === 1) matches[0].click();
            else matches[0].focus();
          });
          results.addEventListener("keydown", (event) => {
            if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            const matches = [...results.querySelectorAll("button:not([hidden])")];
            const index = matches.indexOf(event.target);
            if (index < 0) return;
            const next = {
              ArrowUp: index === 0 ? search : matches[index - 1],
              ArrowDown: matches[index + 1] || matches[index],
              Home: matches[0],
              End: matches.at(-1),
            }[event.key];
            if (next) {
              event.preventDefault();
              next.focus();
            }
          });
          filter();
          search.focus();
        },
        "finder",
      );
    }

    function blankEntry(section) {
      return ["paragraph", "bullets"].includes(section.structure) ? { summary: "" } : { title: "" };
    }
    function addSection(trigger) {
      const group = (label, presets) => ({
        label,
        tiles: true,
        items: presets.map((preset) => ({
          name: preset.title[language],
          icon: preset.icon,
          key: `add-section-${preset.id}`,
          search: `${preset.title.join(" ")} ${preset.id}`,
          choose() {
            const { kind, structure, layout } = preset;
            const section = { id: crypto.randomUUID(), kind, entries: [] };
            if (structure) section.structure = structure;
            if (layout) section.layout = layout;
            if (kind === "custom" || preset.customTitle)
              section.title = preset.title[contentLanguage];
            if (recordCount < 1000) section.entries.push(blankEntry(section));
            changeItems(
              ["sections"],
              (items) => [...items, JSON.stringify(section)],
              section.entries.length ? entryKey(section, sections.length, 0) : sectionKey(section),
            );
          },
        })),
      });
      filteredDialog(local("addSection"), trigger, local("chooseSection"), [
        group(local("sectionPresets"), resumeSectionPresets),
        group(local("customPresets"), resumeCustomPresets),
      ]);
    }

    function outline(trigger) {
      const currentData = resumeData(mounted.content);
      const profile = currentData?.basics;
      const currentName = text(profile?.displayName) || text(profile?.name);
      const choose = (key) => () => {
        closeDialog({ restore: false });
        focus(key, { scroll: true });
      };
      const items = [
        {
          key: "outline-name",
          name: currentName || local("personal"),
          icon: "metadata",
          level: 1,
          choose: choose("name"),
        },
      ];
      if (text(profile?.summary))
        items.push({
          key: "outline-summary",
          name: local("profileSummary"),
          search: local("profileSummary") + " " + profile.summary,
          icon: "format-text",
          level: 2,
          choose: choose("summary"),
        });
      for (const [index, section] of list(currentData?.sections).entries()) {
        if (!isObject(section)) continue;
        const key = sectionKey(section, index);
        items.push({
          key: `outline-${key}`,
          name: sectionTitle(section),
          icon: "contents",
          level: 1,
          choose: choose(key),
        });
        for (const [entryIndex, entry] of list(section.entries).entries()) {
          if (!isObject(entry)) continue;
          const itemKey = entryKey(section, index, entryIndex);
          items.push({
            key: `outline-${itemKey}`,
            name: entryTitle(entry),
            icon: "file",
            level: 2,
            search: [
              entry.title,
              entry.organization,
              entry.subtitle,
              entry.summary,
              entry.keywords,
              entry.highlights,
            ].join(" "),
            choose: choose(itemKey),
          });
        }
      }
      filteredDialog(local("outline"), trigger, local("chooseHeading"), [{ items }]);
    }

    function actions(title, trigger, commands) {
      openDialog(
        title,
        trigger,
        (body) => {
          const options = node("div", "resume-doc-commands");
          for (const { id, label, icon, run, disabled, danger } of commands) {
            const option = button(options, id, label, icon, run, danger ? "danger" : "secondary");
            option.disabled = Boolean(disabled);
          }
          body.append(options);
          options.querySelector("button:enabled")?.focus({ preventScroll: true });
        },
        "menu",
      );
    }

    function reorder(path, index, amount, nextFocus) {
      if (
        changeItems(
          path,
          (items) => {
            if (index + amount < 0 || index + amount >= items.length) return null;
            const [item] = items.splice(index, 1);
            items.splice(index + amount, 0, item);
            return items;
          },
          nextFocus,
        )
      )
        announce(local("moved") + " " + new Intl.NumberFormat(locale).format(index + amount + 1));
    }

    function grip(parent, block, key, section, open, move) {
      const handle = button(
        parent,
        key + "-grip",
        local(section ? "moveSection" : "moveEntry"),
        "grip",
        null,
        "secondary icon-only",
      );
      bindBlockGrip({
        grip: handle,
        block,
        desk,
        selector: section ? ".resume-doc-section[data-resume-block]" : ".resume-doc-entry",
        move,
        open: () => open(handle),
      });
    }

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

    function sectionActions(section, index, trigger) {
      const path = ["sections"];
      const key = sectionKey(section, index);
      const excluded = hiddenSections.has(section.id);
      actions(local("sectionMenu"), trigger, [
        {
          id: "section-details",
          label: local("sectionDetails"),
          icon: "pencil",
          run: () => sectionSettings(index, trigger),
        },
        {
          id: "section-earlier",
          label: local("up"),
          icon: "chevron-up",
          disabled: index === 0,
          run: () => reorder(path, index, -1, key),
        },
        {
          id: "section-later",
          label: local("down"),
          icon: "chevron-down",
          disabled: index === sections.length - 1,
          run: () => reorder(path, index, 1, key),
        },
        {
          id: "section-copy",
          label: t("resumeDuplicateSection"),
          icon: "duplicate",
          disabled: sections.length >= 100 || recordCount + list(section.entries).length > 1000,
          run: () => {
            const id = crypto.randomUUID();
            const copied = editResumeItems(mounted.content, path, (items) => {
              items.splice(index + 1, 0, items[index]);
              return items;
            });
            if (copied && commit(setResumeField(copied, ["sections", index + 1, "id"], id), true)) {
              closeDialog({ restore: false });
              redraw(sectionKey({ id }), true);
            }
          },
        },
        {
          id: "section-visibility",
          label: local(excluded ? "showSection" : "hideSection"),
          icon: "preview",
          disabled: !section.id,
          run: () => {
            const next = new Set(hiddenSections);
            if (excluded) next.delete(section.id);
            else next.add(section.id);
            const raw = [...next];
            const updated =
              data.publication === undefined
                ? edit(["publication"], { hiddenSections: raw }, true)
                : edit(["publication", "hiddenSections"], raw, true);
            if (updated) {
              closeDialog({ restore: false });
              redraw(key, true);
            }
          },
        },
        {
          id: "section-remove",
          label: local("removeSection"),
          icon: "trash",
          danger: true,
          run: () =>
            remove(
              path,
              index,
              local("removeSection"),
              sections[index + 1]
                ? sectionKey(sections[index + 1], index)
                : index
                  ? sectionKey(sections[index - 1], index - 1)
                  : "pane-add-section",
              section.id,
            ),
        },
      ]);
    }

    function complete(next, key) {
      if (!commit(next, true)) return;
      closeDialog({ restore: false });
      redraw(key, true);
    }

    function showDates(origin, path, key) {
      // Read from the live source: editing a period or title does not rebuild the block.
      const entry = path.reduce((value, part) => value?.[part], resumeData(mounted.content));
      if (!entry) return;
      const active = mounted;
      openDialog(
        t("resumeDates"),
        origin,
        (root) =>
          openResumeCalendar(root, {
            entry,
            locale,
            local,
            t,
            defaultCalendar: contentLanguage ? "persian" : "gregorian",
            close: () => closeDialog(),
            apply: (values) => {
              if (mounted !== active || active.model.content !== active.content) return;
              if (!values.startDate && !values.endDate && !entry.calendar) delete values.calendar;
              const changed = Object.fromEntries(
                Object.entries(values).filter(
                  ([field, value]) =>
                    value !==
                    (entry[field] ??
                      (field === "calendar"
                        ? "gregorian"
                        : typeof value === "boolean"
                          ? false
                          : "")),
                ),
              );
              if (!Object.keys(changed).length) {
                closeDialog();
                return;
              }
              complete(patchResumeFields(active.content, path, changed), key + "-dates");
            },
          }),
        "dates",
      );
    }

    function addEntryField(section, sectionIndex, index, trigger) {
      const path = ["sections", sectionIndex, "entries", index];
      const key = entryKey(section, sectionIndex, index);
      const entry = path.reduce((v, k) => v[k], resumeData(mounted.content));
      const vocabulary = resumeEntryLabels[section.kind];
      const options = [
        {
          id: "entry-add-dates",
          icon: "calendar",
          label: t("resumeDates"),
          run: () => showDates(trigger, path, key),
        },
      ];
      for (const field of ["organization", "subtitle", "location", "url", "summary", "period"]) {
        const targetKey = key + "-" + field;
        const record = target(targetKey);
        if (record && text(entry[field])) continue;
        if (
          field === "summary" &&
          ["paragraph", "bullets"].includes(section.structure) &&
          !entry.title
        )
          continue;
        const label =
          vocabulary?.[field]?.[language] ||
          local({ summary: "addDescription", period: "customPeriod" }[field] || field);
        options.push({
          id: "entry-add-" + (field === "summary" ? "description" : field),
          label,
          icon: field === "url" ? "link" : "plus",
          run: () => {
            if (record) {
              closeDialog({ restore: false });
              focus(targetKey, { scroll: true });
            } else
              complete(
                setResumeField(mounted.content, [...path, field], entry[field] ?? ""),
                targetKey,
              );
          },
        });
      }
      for (const [field, line, label] of [
        ["highlights", "highlight", "addHighlight"],
        ["keywords", "skill", "addKeywords"],
      ]) {
        const n = list(entry[field]).length;
        options.push({
          id: "entry-add-" + line,
          label: local(label),
          icon: "plus",
          disabled: n >= 1000,
          run: () =>
            changeItems([...path, field], (items) => [...items, '""'], key + "-" + line + "-" + n),
        });
      }
      const n = list(entry.fields).length;
      options.push({
        id: "entry-add-field",
        label: local("addRecordField"),
        icon: "plus",
        disabled: n >= 64,
        run: () =>
          changeItems(
            [...path, "fields"],
            (items) => [...items, '{"label":"","value":""}'],
            key + "-field-" + n + "-label",
          ),
      });
      actions(local("entryField"), trigger, options);
    }

    function entryActions(section, sectionIndex, entry, index, trigger) {
      const path = ["sections", sectionIndex, "entries"];
      const key = entryKey(section, sectionIndex, index);
      const count = list(section.entries).length;
      const choose = (next) => entryKey(section, sectionIndex, next);
      actions(local("entryMenu"), trigger, [
        {
          id: "entry-details",
          label: local("entryField"),
          icon: "plus",
          run: () => addEntryField(section, sectionIndex, index, trigger),
        },
        {
          id: "entry-dates",
          label: t("resumeDates"),
          icon: "calendar",
          run: () => showDates(trigger, [...path, index], key),
        },
        {
          id: "entry-earlier",
          label: local("up"),
          icon: "chevron-up",
          disabled: index === 0,
          run: () => reorder(path, index, -1, choose(index - 1)),
        },
        {
          id: "entry-later",
          label: local("down"),
          icon: "chevron-down",
          disabled: index === count - 1,
          run: () => reorder(path, index, 1, choose(index + 1)),
        },
        {
          id: "entry-copy",
          label: t("resumeDuplicateEntry"),
          icon: "duplicate",
          disabled: recordCount >= 1000,
          run: () =>
            changeItems(
              path,
              (items) => {
                items.splice(index + 1, 0, items[index]);
                return items;
              },
              choose(index + 1),
            ),
        },
        {
          id: "entry-visibility",
          label: t(entry.hidden === true ? "resumeEntryShow" : "resumeEntryHide"),
          icon: "preview",
          run: () => {
            if (edit([...path, index, "hidden"], entry.hidden !== true, true)) {
              closeDialog({ restore: false });
              redraw(key, true);
            }
          },
        },
        {
          id: "entry-remove",
          label: local("removeEntry"),
          icon: "trash",
          danger: true,
          run: () =>
            remove(
              path,
              index,
              local("removeEntry"),
              count > 1
                ? choose(Math.min(index, count - 2))
                : `${sectionKey(section, sectionIndex)}-add`,
            ),
        },
      ]);
    }

    function sectionSettings(index, trigger) {
      inspect(
        trigger,
        local("sectionDetails"),
        { pane: "section", sectionIndex: index },
        "section-kind",
      );
    }
    function sectionContent(section, index) {
      const key = sectionKey(section, index);
      const path = ["sections", index];
      const body = node("section", "resume-doc-section");
      body.dataset.resumeBlock = "";
      body.dataset.excluded = String(hiddenSections.has(section.id));
      const header = node("header", "resume-doc-section-header");
      direct(
        header,
        "h2",
        "",
        key,
        [...path, "title"],
        sectionTitle(section),
        local("sectionTitle"),
        {
          valid: (value) => section.kind !== "custom" || Boolean(value.trim()),
          error: t("resumeCustomTitle"),
        },
      );
      if (hiddenSections.has(section.id))
        header.append(node("small", "resume-doc-excluded", local("hidden")));
      const tools = node("div", "resume-doc-block-tools");
      const entries = list(section.entries);
      if (writable) {
        const handles = node("div", "resume-doc-handles");
        grip(
          handles,
          body,
          key,
          true,
          (origin) => sectionActions(section, index, origin),
          (amount) => {
            if (index + amount >= 0 && index + amount < sections.length)
              reorder(["sections"], index, amount, key + "-grip");
          },
        );
        button(
          handles,
          key + "-edit",
          local("editKind"),
          "pencil",
          (origin) => sectionSettings(index, origin),
          "secondary icon-only",
        );
        header.prepend(handles);
        const vocabulary = resumeEntryLabels[section.kind];
        const addName =
          vocabulary?.add?.[language] ||
          local(
            {
              paragraph: "addParagraph",
              bullets: "addBullet",
              skills: "addSkillGroup",
              "key-value": "addKeyValue",
            }[section.structure] || "addEntry",
          );
        const add = button(
          tools,
          `${key}-add`,
          addName,
          "plus",
          () => {
            const blank = JSON.stringify(blankEntry(section));
            changeItems(
              [...path, "entries"],
              (items) => [...items, blank],
              entryKey(section, index, entries.length),
            );
          },
          "secondary icon-only",
        );
        add.disabled = recordCount >= 1000;
        if (!entries.length) tools.classList.add("is-empty");
      }
      header.append(tools);
      body.append(header);
      const entriesHost = node(
        section.structure === "bullets" ? "ul" : "div",
        "resume-doc-entries",
      );
      for (const [entryIndex, entry] of entries.entries()) {
        if (isObject(entry)) entriesHost.append(entryContent(section, index, entry, entryIndex));
      }
      body.append(entriesHost);
      return body;
    }

    function lineList(parent, path, values, key, kind, addLabel) {
      const lines = list(values);
      if (lines.length) {
        const group = node("ul", `resume-doc-${kind}`);
        for (const [index, value] of lines.entries()) {
          const item = node("li");
          const control = live(
            "span",
            "resume-doc-text",
            `${key}-${index}`,
            value,
            kind === "skills" ? local("skillGroup") : local("highlights"),
            (next) => {
              return commit(
                editResumeItems(mounted.content, path, (items) => {
                  items[index] = JSON.stringify(next);
                  return items;
                }),
              );
            },
          );
          item.append(control);
          if (writable)
            button(
              item,
              `${key}-remove-${index}`,
              local("removeLine"),
              "close",
              () =>
                changeItems(
                  path,
                  (items) => items.filter((_, n) => n !== index),
                  lines.length > 1 ? `${key}-${Math.min(index, lines.length - 2)}` : `${key}-add`,
                ),
              "secondary icon-only",
            );
          group.append(item);
        }
        parent.append(group);
      }
      if (writable)
        button(
          parent,
          `${key}-add`,
          addLabel,
          "plus",
          () => changeItems(path, (items) => [...items, '""'], `${key}-${lines.length}`),
          "secondary resume-doc-add-line",
        );
    }

    function entryContent(section, sectionIndex, entry, index) {
      const key = entryKey(section, sectionIndex, index);
      const path = ["sections", sectionIndex, "entries", index];
      const kind = section.kind;
      const vocabulary = resumeEntryLabels[kind];
      const prose = ["paragraph", "bullets"].includes(section.structure);
      const skills = kind === "skills" || section.structure === "skills";
      const pair = kind === "languages" || section.structure === "key-value";
      const block = node(section.structure === "bullets" ? "li" : "article", "resume-doc-entry");
      block.dataset.resumeBlock = "";
      block.dataset.excluded = String(entry.hidden === true);
      const main = node("div", "resume-doc-entry-main");
      const tools = node("div", "resume-doc-block-tools");
      if (!prose || text(entry.title))
        direct(
          main,
          "h3",
          "",
          key,
          [...path, "title"],
          entry.title,
          vocabulary?.title?.[language] ||
            local(skills ? "skillGroup" : pair ? "pairLabel" : "title"),
          {
            placeholder:
              vocabulary?.title?.[language] ||
              local(skills ? "skillGroup" : pair ? "pairLabel" : "draftEntry"),
          },
        );
      const details = node("div", "resume-doc-entry-meta");
      if (
        typeof entry.organization === "string" ||
        (!prose && !skills && !pair && vocabulary?.organization)
      )
        direct(
          details,
          "span",
          "",
          `${key}-organization`,
          [...path, "organization"],
          entry.organization,
          vocabulary?.organization?.[language] || local("organization"),
        );
      if (pair || typeof entry.subtitle === "string" || (!prose && vocabulary?.subtitle))
        direct(
          details,
          "span",
          "",
          `${key}-subtitle`,
          [...path, "subtitle"],
          entry.subtitle,
          vocabulary?.subtitle?.[language] || local(pair ? "pairValue" : "subtitle"),
        );
      if (typeof entry.location === "string")
        direct(
          details,
          "span",
          "",
          `${key}-location`,
          [...path, "location"],
          entry.location,
          local("location"),
        );
      if (typeof entry.period === "string") {
        const period = direct(
          details,
          "span",
          "",
          key + "-period",
          [...path, "period"],
          entry.period,
          local("customPeriod"),
        );
        period.title = local("periodHelp");
      }
      const calendar =
        entry.calendar ||
        (entry.startDate || entry.endDate || !contentLanguage ? "gregorian" : "persian");
      const dateLocale = contentLanguage ? "fa" : "en";
      const date = [
        dateLabel(entry.startDate, calendar, dateLocale),
        entry.current === true
          ? words.present[contentLanguage]
          : dateLabel(entry.endDate, calendar, dateLocale),
      ]
        .filter(Boolean)
        .join(" – ");
      if (date || entry.expected || (!prose && !skills && !pair && writable)) {
        const label = [date || local("addDates"), entry.expected ? local("expected") : ""]
          .filter(Boolean)
          .join(" · ");
        if (writable) {
          const trigger = button(
            details,
            key + "-dates",
            label,
            "calendar",
            (origin) => showDates(origin, path, key),
            "secondary resume-doc-inline-control resume-date-button",
          );
          trigger.setAttribute("aria-haspopup", "dialog");
          trigger.title = t("resumeDates");
          if (!date) trigger.dataset.empty = "";
        } else if (date) details.append(node("bdi", "", label));
      }
      if (typeof entry.url === "string")
        inlineUrl(details, key + "-url", [...path, "url"], entry.url);
      if (details.children.length) main.append(details);
      if (prose || typeof entry.summary === "string") {
        const id = prose && !text(entry.title) ? key : `${key}-summary`;
        direct(
          main,
          "p",
          "resume-doc-copy",
          id,
          [...path, "summary"],
          entry.summary,
          local("summary"),
          { multiline: true, placeholder: prose ? local("draftText") : local("writeDescription") },
        );
      }
      if (skills || list(entry.keywords).length)
        lineList(
          main,
          [...path, "keywords"],
          entry.keywords,
          `${key}-skill`,
          "skills",
          local("addSkill"),
        );
      if (list(entry.highlights).length)
        lineList(
          main,
          [...path, "highlights"],
          entry.highlights,
          `${key}-highlight`,
          "highlights",
          local("addHighlight"),
        );
      if (list(entry.fields).some(isObject)) {
        const facts = node("dl", "resume-doc-facts");
        for (const [fieldIndex, value] of list(entry.fields).entries()) {
          if (!isObject(value)) continue;
          const fieldPath = [...path, "fields", fieldIndex];
          direct(
            facts,
            "dt",
            "",
            `${key}-field-${fieldIndex}-label`,
            [...fieldPath, "label"],
            value.label,
            local("pairLabel"),
          );
          const cell = node("dd", "resume-inline-group");
          direct(
            cell,
            "span",
            "",
            key + "-field-" + fieldIndex + "-value",
            [...fieldPath, "value"],
            value.value,
            local("pairValue"),
          );
          const urlKey = key + "-field-" + fieldIndex + "-url";
          if (typeof value.url === "string")
            inlineUrl(cell, urlKey, [...fieldPath, "url"], value.url);
          else if (writable)
            button(
              cell,
              urlKey + "-add",
              t("resumeAddLink"),
              "link",
              () => complete(setResumeField(mounted.content, [...fieldPath, "url"], ""), urlKey),
              "secondary icon-only",
            );
          if (writable)
            button(
              cell,
              key + "-field-" + fieldIndex + "-remove",
              local("removeRecordField"),
              "close",
              () => remove([...path, "fields"], fieldIndex, local("removeRecordField"), key),
              "secondary icon-only",
            );
          facts.append(cell);
        }
        main.append(facts);
      }
      if (entry.hidden === true) main.append(node("small", "resume-doc-excluded", local("hidden")));
      if (writable) {
        const path = ["sections", sectionIndex, "entries"];
        button(
          tools,
          key + "-add",
          local("entryField"),
          "plus",
          (origin) => addEntryField(section, sectionIndex, index, origin),
          "secondary icon-only",
        );
        grip(
          tools,
          block,
          key,
          false,
          (origin) => entryActions(section, sectionIndex, entry, index, origin),
          (amount) => {
            if (index + amount >= 0 && index + amount < list(section.entries).length)
              reorder(
                path,
                index,
                amount,
                entryKey(section, sectionIndex, index + amount) + "-grip",
              );
          },
        );
      }
      block.append(main, tools);
      return block;
    }

    function inlineUrl(parent, key, path, value, contact = false) {
      const url = direct(
        parent,
        "span",
        "resume-inline-url",
        key,
        path,
        value,
        local("linkAddress"),
        {
          placeholder: contact ? local("linkAddress") : "https://…",
          valid: (next) => isResumeLink(next, { contact }),
          error: contact ? local("contactLinkInvalid") : t("resumeUrlInvalid"),
        },
      );
      url.dir = "ltr";
      url.addEventListener("focus", () => (url.parentElement.title = ""));
      url.addEventListener("blur", () => (url.parentElement.title = url.innerText));
      url.parentElement.title = url.innerText;
      url.setAttribute("inputmode", "url");
      url.spellcheck = false;
      return url;
    }

    function addContact(origin) {
      const basics = resumeData(mounted.content).basics;
      const options = [];
      for (const field of [
        "email",
        "phone",
        "location",
        "url",
        "headline",
        "displayName",
        "summary",
      ]) {
        if (!versioned && ["headline", "displayName"].includes(field)) continue;
        if (field === "location" && isObject(basics.location)) continue;
        if (text(basics[field])) continue;
        const caption =
          field === "email"
            ? t("resumeemail")
            : local(field === "summary" ? "profileSummary" : field);
        options.push({
          id: "profile-add-" + field,
          label: caption,
          icon: field === "url" ? "link" : "plus",
          run: () => complete(setResumeField(mounted.content, ["basics", field], ""), field),
        });
      }
      if (!versioned && isObject(basics.location)) {
        for (const field of ["city", "region", "countryCode"]) {
          if (text(basics.location[field])) continue;
          options.push({
            id: "profile-add-" + field,
            label: t("resumeLocation_" + field),
            icon: "plus",
            run: () =>
              complete(setResumeField(mounted.content, ["basics", "location", field], ""), field),
          });
        }
      }
      for (const type of versioned ? ["profiles", "contacts"] : ["profiles"]) {
        const link = type === "profiles";
        const n = list(basics[type]).length;
        options.push({
          id: "profile-add-" + type,
          label: link ? t("resumeAddLink") : local("contactOther"),
          icon: link ? "link" : "plus",
          disabled: n >= (link ? 1000 : 100),
          run: () =>
            changeItems(
              ["basics", type],
              (items) => [...items, link ? '{"label":"","url":""}' : '{"label":"","value":""}'],
              (link ? "link-" : "contact-label-") + n,
            ),
        });
      }
      actions(local("profileDetails"), origin, options);
    }

    function profile() {
      const basics = data.basics;
      const profile = node("header", "resume-doc-identity");
      profile.dataset.resumeBlock = "";
      const main = node("div", "resume-doc-identity-main");
      direct(main, "h1", "", "name", ["basics", "name"], basics.name, local("originalName"));
      direct(
        main,
        "p",
        "resume-doc-role",
        "label",
        ["basics", "label"],
        basics.label,
        t("resumelabel"),
        { placeholder: local("draftRole") },
      );
      for (const key of ["displayName", "headline"]) {
        if (!versioned || typeof basics[key] !== "string") continue;
        const row = node("div", "resume-inline-group");
        if (key === "displayName") row.append(node("small", "resume-doc-muted", local(key)));
        direct(row, "p", "resume-doc-headline", key, ["basics", key], basics[key], local(key));
        clearBasic(row, key, ["basics", key]);
        main.append(row);
      }
      function clearBasic(row, key, path) {
        if (writable)
          button(
            row,
            key + "-remove",
            local("removeValue") +
              " · " +
              (row.querySelector("[aria-label]")?.getAttribute("aria-label") ||
                local("contactMethod")),
            "close",
            () => complete(removeResumeField(mounted.content, path), "pane-profile"),
            "secondary icon-only",
          );
      }
      const contacts = node("div", "resume-doc-contacts");
      for (const field of ["email", "phone", "location", "url"]) {
        const legacyPlace = field === "location" && !versioned && isObject(basics.location);
        const object = legacyPlace ? basics.location : basics;
        for (const key of legacyPlace ? ["city", "region", "countryCode"] : [field]) {
          if (typeof object[key] !== "string" || (!object[key] && !writable)) continue;
          const path = legacyPlace ? ["basics", "location", key] : ["basics", key];
          const row = node("span", "resume-inline-group");
          if (key === "url") inlineUrl(row, key, path, object[key]);
          else {
            const label = legacyPlace
              ? t("resumeLocation_" + key)
              : key === "email"
                ? t("resumeemail")
                : local(key);
            const field = direct(row, "span", "", key, path, object[key], label);
            if (["phone", "email"].includes(key)) {
              field.dir = "ltr";
              field.spellcheck = false;
              field.setAttribute("inputmode", key === "phone" ? "tel" : "email");
            }
          }
          clearBasic(row, key, path);
          contacts.append(row);
        }
      }
      for (const type of ["profiles", "contacts"]) {
        const link = type === "profiles";
        for (const [index, item] of list(basics[type]).entries()) {
          if (!isObject(item)) continue;
          const path = ["basics", type, index];
          const row = node("span", "resume-inline-group resume-contact");
          const labelKey = link ? "link-" + index : "contact-label-" + index;
          const urlKey = link ? "url-" + index : "contact-url-" + index;
          const nameKey = !versioned && !item.label && item.network ? "network" : "label";
          if (link) row.append(spriteIcon("link"));
          direct(
            row,
            "span",
            "",
            labelKey,
            [...path, nameKey],
            item[nameKey],
            link ? t("resumeLinkName") : local("pairLabel"),
          );
          if (!link)
            direct(
              row,
              "span",
              "",
              "contact-value-" + index,
              [...path, "value"],
              item.value,
              local("pairValue"),
            );
          if (link || typeof item.url === "string")
            inlineUrl(row, urlKey, [...path, "url"], item.url, !link);
          else if (writable)
            button(
              row,
              urlKey + "-add",
              t("resumeAddLink"),
              "link",
              () => complete(setResumeField(mounted.content, [...path, "url"], ""), urlKey),
              "secondary icon-only",
            );
          if (!link) {
            row.dataset.excluded = String(item.hidden === true);
            if (item.hidden) row.append(node("small", "resume-doc-excluded", local("hidden")));
            if (writable)
              button(
                row,
                "contact-visibility-" + index,
                local(item.hidden ? "shown" : "hideContact"),
                "preview",
                () =>
                  complete(
                    setResumeField(mounted.content, [...path, "hidden"], !item.hidden),
                    labelKey,
                  ),
                "secondary icon-only",
              );
          }
          if (writable) {
            const label = link ? t("resumeRemoveLink") : local("removeContact");
            button(
              row,
              "profile-" + type + "-" + index + "-remove",
              label,
              "close",
              () => remove(["basics", type], index, label, "pane-profile"),
              "secondary icon-only",
            );
          }
          contacts.append(row);
        }
      }
      if (writable)
        button(
          contacts,
          "pane-profile",
          local("addContactLine"),
          "plus",
          addContact,
          "secondary resume-doc-add-contact",
        );
      if (contacts.children.length) main.append(contacts);
      if (typeof basics.summary === "string" && (basics.summary || writable)) {
        const intro = node("div", "resume-inline-group resume-doc-profile-summary");
        direct(
          intro,
          "p",
          "resume-doc-copy",
          "summary",
          ["basics", "summary"],
          basics.summary,
          local("profileSummary"),
          { multiline: true, placeholder: local("profileSummary") },
        );
        clearBasic(intro, "summary", ["basics", "summary"]);
        main.append(intro);
      }
      profile.append(main);
      paper.append(profile);
    }

    function legacySections() {
      for (const kind of Object.keys(sectionLabels)) {
        const entries = list(data[kind]);
        if (!entries.length) continue;
        const section = node("section", "resume-doc-section");
        const key = `legacy-${kind}`;
        const heading = focusKey(node("h2", "", sectionLabels[kind][contentLanguage]), key);
        heading.tabIndex = -1;
        section.append(heading);
        const body = node("div", "resume-doc-entries");
        for (const [index, entry] of entries.entries()) {
          if (typeof entry === "string") {
            const item = node("p");
            item.append(
              live(
                "span",
                "resume-doc-text",
                `${key}-${index}`,
                entry,
                sectionLabels[kind][contentLanguage],
                (value) =>
                  commit(
                    editResumeItems(mounted.content, [kind], (items) => {
                      items[index] = JSON.stringify(value);
                      return items;
                    }),
                  ),
              ),
            );
            body.append(item);
            continue;
          }
          if (!isObject(entry)) continue;
          const item = node("article", "resume-doc-entry-main");
          const path = [kind, index];
          const main = ["title", "position", "studyType", "name", "language", "reference"].find(
            (name) => text(entry[name]),
          );
          if (main)
            direct(item, "h3", "", `${key}-${index}`, [...path, main], entry[main], local("title"));
          const facts = node("div", "resume-doc-entry-meta");
          for (const fact of [
            "name",
            "institution",
            "publisher",
            "issuer",
            "area",
            "fluency",
            "startDate",
            "endDate",
          ]) {
            if (fact !== main && text(entry[fact]))
              direct(
                facts,
                "span",
                "",
                key + "-" + index + "-" + fact,
                [...path, fact],
                entry[fact],
                local(fact),
              );
          }
          if (facts.children.length) item.append(facts);
          if (text(entry.summary))
            direct(
              item,
              "p",
              "resume-doc-copy",
              `${key}-${index}-summary`,
              [...path, "summary"],
              entry.summary,
              local("summary"),
              { multiline: true },
            );
          body.append(item);
        }
        section.append(body);
        paper.append(section);
      }
    }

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
