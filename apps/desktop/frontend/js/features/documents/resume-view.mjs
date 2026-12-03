import { labels, RESUME_TEMPLATES, resumeEntryLabels, sectionLabels } from "../library/resume.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { createJsonView } from "./json-view.mjs";
import {
  editResumeItems,
  isVersionedResume,
  resumeData,
  setResumeField,
} from "./resume-source.mjs";

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const languagePattern = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const basicKeys = ["name", "label", "summary", "email"];
const dates = {
  startDate: ["Start date", "تاریخ شروع"],
  endDate: ["End date", "تاریخ پایان"],
};

function node(tag, className = "", text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function action(label, icon, run, { primary, danger, disabled, className = "" } = {}) {
  const button = node(
    "button",
    `button resume-action ${primary ? "primary" : danger ? "danger" : "secondary"} ${className}`,
  );
  button.type = "button";
  button.disabled = Boolean(disabled);
  if (icon) button.append(spriteIcon(icon));
  button.append(node("span", "", label));
  button.addEventListener("click", run);
  return button;
}

function calendarDate(value) {
  if (!value) return true;
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)) return false;
  const [year, month = 1, day = 1] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    year > 0 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function webLink(value) {
  if (!value) return true;
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function digits(value) {
  return value.replace(/[\u0660-\u0669\u06f0-\u06f9]/gu, (digit) =>
    String(digit.charCodeAt(0) % 16),
  );
}

export function createResumeView(host, { t, current, editable, apply, undo, sourceMode, confirm }) {
  const viewStates = new WeakMap();
  let mounted;

  function render(model, locale, focus) {
    const writable = editable();
    if (
      !focus &&
      mounted?.model === model &&
      mounted.source === model.content &&
      mounted.writable === writable &&
      mounted.locale === locale
    )
      return;
    const state = viewStates.get(model) || { pane: "profile", sectionIndex: 0, entryIndex: 0 };
    viewStates.set(model, state);
    const sameDocument = mounted?.model === model;
    const scroll = sameDocument ? host.scrollTop : 0;
    const priorFocus =
      sameDocument && host.contains(document.activeElement)
        ? document.activeElement.dataset.resumeFocus
        : "";
    mounted = { model, source: model.content, writable, locale };
    const view = mounted;
    const data = resumeData(view.source);
    const versioned = isVersionedResume(data);
    const language = Number(locale === "fa");
    const local = (key) => labels[key][language];
    const number = new Intl.NumberFormat(locale);
    const count = (amount) => number.format(amount);
    const sectionName = (section) =>
      section.title?.trim?.() || sectionLabels[section.kind]?.[language] || local("section");
    const newFocus = (element, id) => {
      element.dataset.resumeFocus = id;
      return element;
    };
    const panel = newFocus(node("section", "resume-panel"), "panel");
    panel.tabIndex = -1;
    const status = node("p", "resume-status");
    status.setAttribute("role", "status");
    const announce = (message) => {
      status.textContent = message;
    };
    const latest = () => resumeData(view.source);
    const isCurrent = () => current() === model && editable() && view.source === model.content;
    const redraw = (nextFocus) => render(model, locale, nextFocus || "panel");

    function commit(next, isolate = false) {
      if (!isCurrent()) return false;
      if (
        !next ||
        (next.length > (4 * 1024 * 1024) / 3 &&
          new TextEncoder().encode(next).length > 4 * 1024 * 1024)
      ) {
        announce(t("resumeEditFailed"));
        return false;
      }
      if (next === view.source) return true;
      if (apply(next, isolate) === false) return false;
      view.source = model.content;
      return true;
    }

    function edit(path, value) {
      return commit(setResumeField(view.source, path, value));
    }

    function publication(key, value) {
      const currentPublication = latest()?.publication;
      return currentPublication === undefined
        ? edit(["publication"], { [key]: value })
        : edit(["publication", key], value);
    }

    function field(parent, label, value, change, options = {}) {
      const {
        lines,
        long,
        type = "text",
        inputMode,
        validate,
        hint,
        placeholder,
        id,
        fixed,
      } = options;
      const field = node("div", long || lines ? "resume-field resume-field-wide" : "resume-field");
      const input = node(long || lines ? "textarea" : "input");
      if (input.tagName === "INPUT") input.type = type;
      if (inputMode) input.inputMode = inputMode;
      input.dir =
        ["email", "url", "tel"].includes(type) || inputMode === "numeric" ? "ltr" : "auto";
      if (placeholder) input.placeholder = placeholder;
      newFocus(input, id);
      input.id = `resume-input-${id}`;
      const caption = node("label", "resume-label", label);
      caption.htmlFor = input.id;
      const validType = lines
        ? Array.isArray(value) && value.every((line) => typeof line === "string")
        : typeof value === "string";
      if (value !== undefined && !validType) {
        input.readOnly = true;
        input.value = typeof value === "object" ? JSON.stringify(value) : String(value);
      } else {
        input.readOnly = !writable || Boolean(fixed);
        input.value = lines ? (value || []).join("\n") : value || "";
      }
      const help = node(
        "small",
        "resume-help",
        hint || (value !== undefined && !validType ? t("resumeSourceValue") : ""),
      );
      const error = node("small", "resume-field-error");
      error.setAttribute("role", "status");
      help.id = `resume-help-${id}`;
      error.id = `resume-error-${id}`;
      input.setAttribute("aria-describedby", `${help.id} ${error.id}`);
      let accepted = input.value;
      input.addEventListener("input", () => {
        const draft =
          inputMode === "numeric"
            ? digits(input.value.trim())
            : type === "url"
              ? input.value.trim()
              : input.value;
        const problem = validate?.(draft) || "";
        error.textContent = problem;
        input.setAttribute("aria-invalid", String(Boolean(problem)));
        if (problem || draft === accepted) return;
        const serialized = lines ? draft.split(/\r?\n/).filter((line) => line.trim()) : draft;
        if (change(serialized) !== false) accepted = draft;
      });
      input.addEventListener("blur", () => {
        if (inputMode === "numeric" && input.getAttribute("aria-invalid") !== "true")
          input.value = accepted;
      });
      field.append(caption, input, help, error);
      parent.append(field);
    }

    function choice(parent, label, entries, value, change, id) {
      const field = node("div", "resume-field");
      const select = node("select");
      newFocus(select, id);
      select.id = `resume-select-${id}`;
      const caption = node("label", "resume-label", label);
      caption.htmlFor = select.id;
      for (const [key, name] of entries) {
        const option = node("option", "", name);
        option.value = key;
        select.append(option);
      }
      select.disabled = !writable;
      select.value = value;
      select.addEventListener("change", () => change(select.value));
      field.append(caption, select);
      parent.append(field);
      return select;
    }

    function checkbox(label, checked, change) {
      const field = node("label", "resume-check");
      const box = node("input");
      box.type = "checkbox";
      box.checked = checked;
      box.disabled = !writable;
      box.addEventListener("change", () => change(box));
      field.append(box, node("span", "", label));
      return field;
    }

    function card(title, description) {
      const group = node("section", "resume-card");
      const heading = node("header", "resume-card-heading");
      heading.append(node("h2", "", title));
      if (description) heading.append(node("p", "resume-help", description));
      group.append(heading);
      return group;
    }

    function fields(parent) {
      const group = node("div", "resume-fields");
      parent.append(group);
      return group;
    }

    function buttons(parent) {
      const group = node("div", "resume-actions");
      parent.append(group);
      return group;
    }

    function error(parent) {
      parent.append(
        node("p", "resume-help", local("malformed")),
        action(t("viewSource"), "source", sourceMode),
      );
    }

    function personalDetails() {
      const profile = card(local("personal"), t("resumePersonalHelp"));
      panel.append(profile);
      const identity = fields(profile);
      identity.classList.add("resume-identity-fields");
      for (const key of ["name", "label", "summary"]) {
        field(
          identity,
          t("resume" + key),
          data.basics[key],
          (value) => edit(["basics", key], value),
          {
            long: key === "summary",
            placeholder: key === "summary" ? t("resumeSummaryExample") : undefined,
            id: key,
          },
        );
      }
      if (versioned && writable) {
        buttons(profile).append(
          action(t("resumeContinueSections"), "contents", () => {
            state.pane = "sections";
            host.scrollTop = 0;
            redraw(sections?.length ? `section-${state.sectionIndex}` : "add-kind");
          }),
        );
      }
      const contact = card(t("resumeContact"));
      panel.append(contact);
      const details = fields(contact);
      const location = data.basics.location;
      for (const key of ["email", "phone", "location", "url"]) {
        const path = ["basics", key];
        if (key === "location" && !versioned && isObject(location)) {
          for (const part of ["city", "region", "countryCode"]) {
            field(
              details,
              t(`resumeLocation_${part}`),
              location[part],
              (value) => edit([...path, part], value),
              { id: part },
            );
          }
          continue;
        }
        field(
          details,
          basicKeys.includes(key) ? t("resume" + key) : local(key),
          data.basics[key],
          (value) => edit(path, value),
          {
            id: key,
            type: { email: "email", phone: "tel", url: "url" }[key],
            validate:
              key === "url" && versioned
                ? (value) => (webLink(value) ? "" : t("resumeUrlInvalid"))
                : undefined,
            placeholder: key === "url" ? "https://example.com" : undefined,
          },
        );
      }
      if (versioned) profileLinks(contact);
    }

    function profileLinks(parent) {
      const links = data.basics.profiles ?? [];
      if (!Array.isArray(links) || links.some((item) => !isObject(item))) {
        error(parent);
        return;
      }
      const group = node("details", "resume-extra");
      group.open = Boolean(links.length || focus === "add-link");
      group.append(node("summary", "", t("resumeLinks")));
      parent.append(group);
      const path = ["basics", "profiles"];
      for (const [index, item] of links.entries()) {
        const row = fields(group);
        field(
          row,
          t("resumeLinkName"),
          item.label,
          (value) => edit([...path, index, "label"], value),
          { id: `link-${index}` },
        );
        field(row, local("url"), item.url, (value) => edit([...path, index, "url"], value), {
          id: `url-${index}`,
          type: "url",
          validate: (value) => (webLink(value) ? "" : t("resumeUrlInvalid")),
        });
        if (writable)
          buttons(group).append(
            action(
              t("resumeRemoveLink"),
              "trash",
              async () => {
                if (
                  !(await confirm(t("resumeRemoveLink"), t("resumeRemoveLinkConfirm"))) ||
                  !isCurrent()
                )
                  return;
                if (
                  commit(
                    editResumeItems(view.source, path, (items) =>
                      items.filter((_, n) => n !== index),
                    ),
                    true,
                  )
                )
                  redraw("add-link");
              },
              { danger: true },
            ),
          );
      }
      if (writable) {
        buttons(group).append(
          newFocus(
            action(
              t("resumeAddLink"),
              "plus",
              () => {
                if (
                  commit(
                    editResumeItems(view.source, path, (items) => [
                      ...items,
                      '{"label":"","url":""}',
                    ]),
                    true,
                  )
                )
                  redraw(`link-${links.length}`);
              },
              { disabled: links.length >= 1000 },
            ),
            "add-link",
          ),
        );
      }
    }

    function listActions(parent, path, index, length, removeLabel, update, removeSectionId) {
      if (!writable) return;
      const actions = buttons(parent);
      const move = (offset) => {
        const next = editResumeItems(view.source, path, (items) => {
          items.splice(index + offset, 0, items.splice(index, 1)[0]);
          return items;
        });
        if (commit(next, true)) update(index + offset);
      };
      actions.append(
        action(local("up"), "chevron-up", () => move(-1), { disabled: index === 0 }),
        action(local("down"), "chevron-down", () => move(1), { disabled: index >= length - 1 }),
        action(
          removeLabel,
          "trash",
          async () => {
            if (!(await confirm(removeLabel, t("resumeRemoveConfirm"))) || !isCurrent()) return;
            let next = editResumeItems(view.source, path, (items) =>
              items.filter((_, n) => n !== index),
            );
            const hidden = latest()?.publication?.hiddenSections;
            if (
              next &&
              removeSectionId &&
              Array.isArray(hidden) &&
              hidden.includes(removeSectionId)
            ) {
              next = setResumeField(
                next,
                ["publication", "hiddenSections"],
                hidden.filter((id) => id !== removeSectionId),
              );
            }
            if (commit(next, true)) update(Math.max(0, Math.min(index, length - 2)));
          },
          { danger: true },
        ),
      );
    }

    const sections =
      Array.isArray(data?.sections) && data.sections.every(isObject)
        ? data.sections
        : data?.sections === undefined
          ? []
          : null;
    const kinds = Object.entries(sectionLabels).map(([key, names]) => [key, names[language]]);
    const entryCount = sections?.reduce(
      (sum, section) => sum + (Array.isArray(section.entries) ? section.entries.length : 0),
      0,
    );

    function sectionBuilder() {
      const workspace = node("div", "resume-section-workspace");
      const group = card(t("resumeSectionList"), t("resumeSectionsHelp"));
      workspace.append(group);
      panel.append(workspace);
      if (!sections) {
        error(group);
        return;
      }
      if (state.sectionIndex >= sections.length)
        state.sectionIndex = Math.max(0, sections.length - 1);
      const list = node("div", "resume-list");
      group.append(list);
      const sectionIndex = state.sectionIndex;
      const section = sections[sectionIndex];
      const activeHeading = newFocus(
        node("h2", "", section ? sectionName(section) : ""),
        "section-heading",
      );
      for (const [index, item] of sections.entries()) {
        const countLabel = t("resumeEntryCount").replace("%s", count(item.entries?.length || 0));
        const hidden =
          Array.isArray(data.publication?.hiddenSections) &&
          data.publication.hiddenSections.includes(item.id);
        selector(
          list,
          sectionName(item),
          hidden ? `${countLabel} · ${t("resumeSectionHidden")}` : countLabel,
          "contents",
          index === sectionIndex,
          `section-${index}`,
          () => {
            state.sectionIndex = index;
            state.entryIndex = 0;
            redraw(`section-${index}`);
          },
        );
      }
      if (writable) {
        const add = node("details", "resume-extra");
        add.append(node("summary", "", local("addSection")));
        const addFields = fields(add);
        const kind = choice(addFields, t("resumeSectionType"), kinds, "work", () => {}, "add-kind");
        const addButtons = buttons(add);
        addButtons.append(
          newFocus(
            action(
              local("addSection"),
              "plus",
              () => {
                const section = { id: crypto.randomUUID(), kind: kind.value, entries: [] };
                if (kind.value === "custom") section.title = local("sectionTitle");
                if (
                  commit(
                    editResumeItems(view.source, ["sections"], (items) => [
                      ...items,
                      JSON.stringify(section),
                    ]),
                    true,
                  )
                ) {
                  state.sectionIndex = sections.length;
                  state.entryIndex = 0;
                  redraw("add-entry");
                }
              },
              { primary: true, disabled: sections.length >= 100 },
            ),
            "add-section",
          ),
        );
        add.open = !sections.length;
        group.append(add);
      } else if (!sections.length) group.append(node("p", "resume-help", t("resumeNoSections")));
      if (!section) return;

      const editor = node("section", "resume-card");
      const headline = node("header", "resume-card-heading");
      activeHeading.tabIndex = -1;
      headline.append(activeHeading);
      editor.append(headline);
      workspace.append(editor);
      const path = ["sections", sectionIndex];
      const sectionSettings = node("details", "resume-extra");
      sectionSettings.append(node("summary", "", t("resumeSectionSettings")));
      editor.append(sectionSettings);
      const sectionFields = fields(sectionSettings);
      choice(
        sectionFields,
        t("resumeSectionType"),
        kinds,
        section.kind,
        (kind) => {
          let next = setResumeField(view.source, [...path, "kind"], kind);
          if (next && kind === "custom" && !latest().sections[sectionIndex].title?.trim?.())
            next = setResumeField(next, [...path, "title"], local("sectionTitle"));
          if (commit(next, true)) redraw(`section-${sectionIndex}`);
        },
        "section-kind",
      );
      field(
        sectionFields,
        local("sectionTitle"),
        section.title,
        (value) => {
          if (!edit([...path, "title"], value)) return false;
          const changed = latest().sections[sectionIndex];
          activeHeading.textContent = sectionName(changed);
          list.querySelector(
            `[data-resume-focus="section-${sectionIndex}"] .resume-choice-name`,
          ).textContent = activeHeading.textContent;
          return true;
        },
        {
          id: "section-title",
          validate: (name) =>
            section.kind === "custom" && !name.trim() ? t("resumeCustomTitle") : "",
        },
      );
      listActions(
        sectionSettings,
        ["sections"],
        sectionIndex,
        sections.length,
        local("removeSection"),
        (next) => {
          state.sectionIndex = next;
          state.entryIndex = 0;
          redraw(
            sections.length === 1 && !latest()?.sections?.length ? "add-kind" : `section-${next}`,
          );
        },
        section.id,
      );
      entryBuilder(editor, section, path, sectionIndex);
    }

    function selector(parent, title, detail, icon, selected, id, choose) {
      const button = newFocus(action(title, icon, choose, { className: "resume-choice" }), id);
      const content = button.lastElementChild;
      content.classList.add("resume-choice-name");
      content.dir = "auto";
      button.setAttribute("aria-pressed", String(selected));
      if (detail) button.append(node("small", "resume-choice-detail", detail));
      parent.append(button);
      return content;
    }

    function entryBuilder(editor, section, path, sectionIndex) {
      const entries = section.entries ?? [];
      if (!Array.isArray(entries) || entries.some((entry) => !isObject(entry))) {
        error(editor);
        return;
      }
      if (state.entryIndex >= entries.length) state.entryIndex = Math.max(0, entries.length - 1);
      const entryIndex = state.entryIndex;
      const entriesPath = [...path, "entries"];
      const list = node("div", "resume-list");
      editor.append(list);
      if (!entries.length) editor.append(node("p", "resume-help", t("resumeEmptySection")));
      const entryName = (entry, index) =>
        entry.title?.trim?.() || `${local("entry")} ${count(index + 1)}`;
      let selected;
      for (const [index, item] of entries.entries()) {
        const label = selector(
          list,
          entryName(item, index),
          item.organization || "",
          "file",
          index === entryIndex,
          `entry-${index}`,
          () => {
            state.entryIndex = index;
            redraw(`entry-${index}`);
          },
        );
        if (index === entryIndex) selected = label;
      }
      const vocabulary = resumeEntryLabels[section.kind];
      if (writable)
        buttons(editor).append(
          newFocus(
            action(
              vocabulary?.add?.[language] || local("addEntry"),
              "plus",
              () => {
                if (
                  commit(
                    editResumeItems(view.source, entriesPath, (items) => [
                      ...items,
                      '{"title":""}',
                    ]),
                    true,
                  )
                ) {
                  state.entryIndex = entries.length;
                  redraw("entry-title");
                }
              },
              { primary: true, disabled: entryCount >= 1000 },
            ),
            "add-entry",
          ),
        );
      const entry = entries[entryIndex];
      if (!entry) return;

      const group = node("section", "resume-entry");
      const specific = vocabulary?.title?.[language] || local("title");
      group.append(node("h3", "", t("resumeEntryDetails")));
      editor.append(group);
      const entryPath = [...entriesPath, entryIndex];
      const entryFields = fields(group);
      const latestEntry = () => latest()?.sections?.[sectionIndex]?.entries?.[entryIndex];
      const set = (key) => (value) => edit([...entryPath, key], value);
      field(
        entryFields,
        specific,
        entry.title,
        (value) => {
          if (!set("title")(value)) return false;
          selected.textContent = entryName({ title: value }, entryIndex);
          return true;
        },
        { id: "entry-title" },
      );
      const specialized = ["skills", "languages"].includes(section.kind);
      const useDates = !specialized || Boolean(entry.startDate || entry.endDate || entry.current);
      if (!specialized || entry.organization)
        field(
          entryFields,
          vocabulary?.organization?.[language] || local("organization"),
          entry.organization,
          (value) => {
            if (!set("organization")(value)) return false;
            const button = selected.parentElement;
            let detail = button.querySelector(".resume-choice-detail");
            if (!detail) {
              detail = node("small", "resume-choice-detail");
              button.append(detail);
            }
            detail.textContent = value;
            return true;
          },
          { id: "entry-organization" },
        );
      if (specialized)
        field(entryFields, local("subtitle"), entry.subtitle, set("subtitle"), {
          id: "entry-subtitle",
        });
      if (useDates) {
        const details = node("details", "resume-extra");
        details.open =
          ["work", "education"].includes(section.kind) ||
          Boolean(entry.startDate || entry.endDate || entry.current || focus === "current");
        details.append(node("summary", "", t("resumeDates")));
        group.append(details);
        const calendar = fields(details);
        const hints = t("resumeDateHint");
        const validateDate = (key) => (value) => {
          if (!calendarDate(value)) return t("resumeDateInvalid");
          const now = latestEntry();
          const start = key === "startDate" ? value : now.startDate || "";
          const end = key === "endDate" ? value : now.endDate || "";
          return end && end < start.slice(0, end.length) ? t("resumeDateOrder") : "";
        };
        for (const key of ["startDate", "endDate"]) {
          field(calendar, dates[key][language], entry[key], set(key), {
            id: key,
            inputMode: "numeric",
            validate: validateDate(key),
            hint: hints,
            fixed: key === "endDate" && entry.current === true,
          });
        }
        const ongoing = checkbox(local("current"), entry.current === true, async (input) => {
          const requested = input.checked;
          const previous = latestEntry()?.current === true;
          if (requested && latestEntry()?.endDate) {
            input.checked = previous;
            if (!(await confirm(local("current"), t("resumeClearEndDate"))) || !isCurrent()) return;
          }
          let next = setResumeField(view.source, [...entryPath, "current"], requested);
          if (requested && next && latestEntry()?.endDate)
            next = setResumeField(next, [...entryPath, "endDate"], "");
          if (commit(next, true)) redraw("current");
          else input.checked = previous;
        });
        newFocus(ongoing.querySelector("input"), "current");
        details.append(ongoing);
      }
      field(fields(group), local("summary"), entry.summary, set("summary"), {
        long: true,
        id: "entry-summary",
      });
      const extra = node("details", "resume-extra");
      extra.append(node("summary", "", t("resumeMoreEntryFields")));
      group.append(extra);
      const optional = fields(extra);
      for (const key of ["subtitle", "location", "url", "highlights", "keywords"]) {
        if (key === "subtitle" && specialized) continue;
        field(optional, local(key), entry[key], set(key), {
          id: `entry-${key}`,
          lines: key === "highlights" || key === "keywords",
          type: key === "url" ? "url" : undefined,
          validate:
            key === "url" ? (value) => (webLink(value) ? "" : t("resumeUrlInvalid")) : undefined,
        });
      }
      listActions(group, entriesPath, entryIndex, entries.length, local("removeEntry"), (next) => {
        state.entryIndex = next;
        const remaining = latest()?.sections?.[sectionIndex]?.entries?.length;
        redraw(remaining ? `entry-${next}` : "add-entry");
      });
    }

    function publicationDetails() {
      const settings = data.publication ?? {};
      if (!isObject(settings)) {
        error(panel);
        return;
      }
      const layout = card(local("template"), t("resumeTemplateHelp"));
      panel.append(layout);
      const options = node("fieldset", "resume-templates");
      const legend = node("legend", "sr-only", local("template"));
      options.append(legend);
      const template = settings.template || "minimal";
      for (const name of RESUME_TEMPLATES) {
        const option = node("label", "resume-template");
        const input = newFocus(node("input"), `template-${name}`);
        input.type = "radio";
        input.name = "resume-template";
        input.value = name;
        input.checked = name === template;
        input.disabled = !writable;
        input.addEventListener("change", () => {
          if (publication("template", name)) redraw(`template-${name}`);
        });
        option.append(
          input,
          node("span", "resume-label", local(name)),
          node("small", "resume-help", t(`resumeTemplate_${name}`)),
        );
        options.append(option);
      }
      layout.append(options);
      const print = card(t("resumePrintSettings"));
      panel.append(print);
      const printFields = fields(print);
      field(printFields, local("lang"), data.lang, (value) => edit(["lang"], value), {
        id: "language",
        hint: t("resumeLanguageHint"),
        placeholder: "fa / en",
        validate: (value) =>
          !value || languagePattern.test(value) ? "" : t("resumeLanguageInvalid"),
      });
      const printFit = choice(
        printFields,
        local("fit"),
        [
          ["none", local("fitNone")],
          ["one-page", local("fitOnePage")],
        ],
        settings.fit || "none",
        (value) => publication("fit", value),
        "page-fit",
      );
      const fitHelp = node("small", "resume-help", local("fitHelp"));
      fitHelp.id = "resume-fit-help";
      printFit.setAttribute("aria-describedby", fitHelp.id);
      printFit.parentElement.append(fitHelp);
      const defaultNumbers =
        template === "ats" ? local("pageNumbersNever") : local("pageNumbersAuto");
      choice(
        printFields,
        local("pageNumbers"),
        [
          ["", t("resumeTemplateDefault").replace("%s", defaultNumbers)],
          ["auto", local("pageNumbersAuto")],
          ["always", local("pageNumbersAlways")],
          ["never", local("pageNumbersNever")],
        ],
        settings.pageNumbers || "",
        (value) => publication("pageNumbers", value),
        "page-numbers",
      );
      if (!sections?.length) return;
      const visibility = card(t("resumeVisibility"), t("resumeVisibilityHelp"));
      panel.append(visibility);
      const hidden = settings.hiddenSections ?? [];
      if (!Array.isArray(hidden)) {
        error(visibility);
        return;
      }
      for (const section of sections) {
        visibility.append(
          checkbox(sectionName(section), !hidden.includes(section.id), (input) => {
            if (typeof section.id !== "string") {
              input.checked = !input.checked;
              announce(local("malformed"));
              return;
            }
            const latestHidden = latest()?.publication?.hiddenSections ?? [];
            if (
              !publication(
                "hiddenSections",
                input.checked
                  ? latestHidden.filter((id) => id !== section.id)
                  : [...latestHidden, section.id],
              )
            )
              input.checked = !input.checked;
          }),
        );
      }
    }

    host.replaceChildren();
    const shell = node("div", "resume-workspace");
    const header = node("header", "resume-header");
    header.append(node("h1", "", t("shelfresume")));
    const history = node("div", "resume-actions");
    if (writable)
      for (const command of ["undo", "redo"]) {
        history.append(
          newFocus(
            action(t(command), command, () => {
              if (undo(command)) redraw(command);
            }),
            command,
          ),
        );
      }
    header.append(history);
    shell.append(header, status);
    host.append(shell);
    if (!data) {
      shell.append(
        node("p", "resume-help", t("shelfResumeInvalid")),
        action(t("viewSource"), "source", sourceMode),
      );
      return;
    }
    const panes = [["profile", local("personal"), "metadata", personalDetails]];
    if (versioned)
      panes.push(
        ["sections", t("resumeSectionList"), "contents", sectionBuilder],
        ["publication", t("resumePublication"), "export", publicationDetails],
      );
    else
      panes.push([
        "legacy",
        t("resumeLegacyFields"),
        "outline",
        () => {
          const legacy = card(t("resumeLegacyFields"), t("resumeLegacyHelp"));
          const legacyHost = node("div", "resume-legacy-fields");
          legacy.append(legacyHost);
          panel.append(legacy);
          createJsonView(legacyHost, {
            t,
            current,
            editable,
            apply: (next) => commit(next, true),
            sourceMode,
          }).render(model, locale);
        },
      ]);
    if (!panes.some(([id]) => id === state.pane)) state.pane = "profile";
    const navigation = node("nav", "resume-navigation");
    navigation.setAttribute("aria-label", t("resumeNavigate"));
    for (const [id, label, icon] of panes) {
      const item = newFocus(
        action(label, icon, () => {
          if (state.pane === id) return;
          state.pane = id;
          host.scrollTop = 0;
          redraw("panel");
        }),
        `pane-${id}`,
      );
      if (state.pane === id) item.setAttribute("aria-current", "true");
      navigation.append(item);
    }
    const body = node("div", "resume-body");
    body.append(navigation, panel);
    shell.append(body);
    panes.find(([id]) => id === state.pane)[3]();
    host.scrollTop = scroll;
    const nextFocus = focus || priorFocus;
    if (nextFocus)
      host.querySelector(`[data-resume-focus="${nextFocus}"]`)?.focus({
        preventScroll: nextFocus === "panel",
      });
  }
  return { render };
}
