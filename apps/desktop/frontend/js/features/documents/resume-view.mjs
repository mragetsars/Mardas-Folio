import { labels, RESUME_TEMPLATES, resumeEntryLabels, sectionLabels } from "../library/resume.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { createJsonView } from "./json-view.mjs";
import { createResumeOutput } from "./resume-output.mjs";
import { entrySelector, resumeReview, sectionSelector } from "./resume-review.mjs";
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
/** Where each personal field prints, so focusing it marks that line on the page. */
const profileTargets = {
  name: "#resume-name",
  label: ".folio-resume-role",
  summary: 'section[aria-labelledby="resume-summary"]',
  email: ".folio-resume-contacts",
  phone: ".folio-resume-contacts",
  location: ".folio-resume-contacts",
  url: ".folio-resume-contacts",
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

/**
 * A sketch of the top of a page in one template: name, role, then two sections. It is drawn
 * from the template's traits (alignment, rules, accent, density), not rendered, so it costs
 * nothing to show and reads the same in either direction.
 */
function templateSketch(name) {
  const sketch = node("span", "resume-template-sketch");
  sketch.dataset.template = name;
  sketch.setAttribute("aria-hidden", "true");
  for (const part of ["name", "role", "contacts", "head", "line", "line short", "head", "line"])
    sketch.append(node("i", `resume-sketch-${part.replace(" ", " resume-sketch-")}`));
  return sketch;
}

function digits(value) {
  return value.replace(/[٠-٩۰-۹]/gu, (digit) => String(digit.charCodeAt(0) % 16));
}

/**
 * The structured Résumé editor and, beside it, the page it prints.
 *
 * The editor column is redrawn on every structural change; the page column is built once and
 * kept, so the printed page keeps its scroll and zoom while the form beside it changes.
 * `output` supplies the engine calls the page needs; without it only the form is shown.
 */
export function createResumeView(
  host,
  { t, current, editable, apply, undo, sourceMode, confirm, output },
) {
  const viewStates = new WeakMap();
  let mounted;
  const split = node("div", "resume-split");
  const column = node("div", "resume-editor-column");
  const aside = node("aside", "resume-output");
  aside.id = "resume-output";
  split.append(column, aside);
  host.replaceChildren(split);
  let outputOpen = Boolean(output);
  let outputView = null;
  let outputLocale = "";

  function syncOutput() {
    split.dataset.output = outputOpen ? "open" : "closed";
    aside.hidden = !outputOpen;
    outputView?.setActive(outputOpen && !host.hidden);
  }
  syncOutput();
  new MutationObserver(syncOutput).observe(host, { attributes: true, attributeFilter: ["hidden"] });

  function measured() {
    if (!mounted || current() !== mounted.model) return;
    if (viewStates.get(mounted.model)?.pane === "review")
      render(mounted.model, mounted.locale, undefined, true);
    else mounted.refreshReview?.();
  }

  function outputFor(locale) {
    if (!output) return null;
    if (outputView && outputLocale === locale) return outputView;
    outputView?.destroy();
    outputLocale = locale;
    outputView = createResumeOutput(aside, { t, locale, ...output, onMeasure: measured });
    outputView.setActive(outputOpen && !host.hidden);
    return outputView;
  }

  // Focus anywhere in the form marks the part of the page it edits.
  column.addEventListener("focusin", (event) => {
    const target = event.target.closest?.("[data-resume-reveal]");
    if (target && outputView) outputView.reveal(target.dataset.resumeReveal);
  });

  function render(model, locale, focus, force = false) {
    const writable = editable();
    if (
      !focus &&
      !force &&
      mounted?.model === model &&
      mounted.source === model.content &&
      mounted.writable === writable &&
      mounted.locale === locale
    )
      return;
    const state = viewStates.get(model) || {
      pane: "profile",
      sectionIndex: 0,
      entryIndex: 0,
      level: "section",
    };
    viewStates.set(model, state);
    const sameDocument = mounted?.model === model;
    const scroll = sameDocument ? column.scrollTop : 0;
    const priorFocus =
      sameDocument && column.contains(document.activeElement)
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
    const entryName = (entry, index) =>
      entry.title?.trim?.() || `${local("entry")} ${count(index + 1)}`;
    const newFocus = (element, id) => {
      element.dataset.resumeFocus = id;
      return element;
    };
    const page = outputFor(locale);
    // Before the form is built: its review reads the page's print check.
    page?.show(model);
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
      page?.update(view.source);
      view.refreshReview?.();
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
      return field;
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
        ).dataset.resumeReveal = profileTargets[key];
      }
      if (versioned && writable) {
        buttons(profile).append(
          action(t("resumeContinueSections"), "contents", () => {
            column.scrollTop = 0;
            if (sections?.length) {
              state.pane = "sections";
              state.level = "section";
              redraw(`section-${state.sectionIndex}`);
            } else {
              state.pane = "add-section";
              redraw("add-kind");
            }
          }),
        );
      }
      const contact = card(t("resumeContact"));
      contact.dataset.resumeReveal = profileTargets.email;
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

    function listActions(
      parent,
      path,
      index,
      length,
      removeLabel,
      update,
      removeSectionId,
      extras = [],
    ) {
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
        ...extras,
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
    const hiddenIds = Array.isArray(data?.publication?.hiddenSections)
      ? data.publication.hiddenSections
      : [];
    if (sections && state.sectionIndex >= sections.length)
      state.sectionIndex = Math.max(0, sections.length - 1);

    function addSection() {
      const group = card(local("addSection"), t("resumeSectionsHelp"));
      panel.append(group);
      if (!sections) {
        error(group);
        return;
      }
      if (!writable) {
        group.append(node("p", "resume-help", t("resumeNoSections")));
        return;
      }
      const addFields = fields(group);
      const kind = choice(addFields, t("resumeSectionType"), kinds, "work", () => {}, "add-kind");
      buttons(group).append(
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
                state.pane = "sections";
                state.sectionIndex = sections.length;
                state.entryIndex = 0;
                state.level = "section";
                redraw("add-entry");
              }
            },
            { primary: true, disabled: sections.length >= 100 },
          ),
          "add-section",
        ),
      );
    }

    function sectionEditor() {
      const sectionIndex = state.sectionIndex;
      const section = sections?.[sectionIndex];
      if (!sections) {
        const group = card(t("resumeSectionList"));
        panel.append(group);
        error(group);
        return;
      }
      if (!section) {
        addSection();
        return;
      }
      const editor = node("section", "resume-card");
      const headline = node("header", "resume-card-heading");
      const activeHeading = newFocus(node("h2", "", sectionName(section)), "section-heading");
      activeHeading.tabIndex = -1;
      headline.append(activeHeading);
      if (hiddenIds.includes(section.id))
        headline.append(node("p", "resume-help", t("resumeSectionHiddenHelp")));
      editor.append(headline);
      panel.append(editor);
      const path = ["sections", sectionIndex];
      const sectionSettings = node("details", "resume-extra");
      sectionSettings.dataset.resumeReveal = sectionSelector(data, section);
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
          const label = navigation.querySelector(
            `[data-resume-focus="section-${sectionIndex}"] .resume-choice-name`,
          );
          if (label) label.textContent = activeHeading.textContent;
          return true;
        },
        {
          id: "section-title",
          validate: (name) =>
            section.kind === "custom" && !name.trim() ? t("resumeCustomTitle") : "",
        },
      );
      const duplicate = newFocus(
        action(
          t("resumeDuplicateSection"),
          "duplicate",
          () => {
            let next = editResumeItems(view.source, ["sections"], (items) => {
              items.splice(sectionIndex + 1, 0, items[sectionIndex]);
              return items;
            });
            // The copy is a section of its own: it must not share the original's identity.
            if (next)
              next = setResumeField(
                next,
                ["sections", sectionIndex + 1, "id"],
                crypto.randomUUID(),
              );
            if (commit(next, true)) {
              state.sectionIndex = sectionIndex + 1;
              state.entryIndex = 0;
              state.level = "section";
              announce(t("resumeDuplicated"));
              redraw(`section-${sectionIndex + 1}`);
            }
          },
          {
            disabled:
              sections.length >= 100 ||
              entryCount + (section.entries?.length || 0) > 1000 ||
              typeof section.id !== "string",
          },
        ),
        "duplicate-section",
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
          state.level = "section";
          if (!latest()?.sections?.length) state.pane = "add-section";
          redraw(latest()?.sections?.length ? `section-${next}` : "add-kind");
        },
        section.id,
        [duplicate],
      );
      entryBuilder(editor, section, path, sectionIndex);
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
      if (!entries.length) editor.append(node("p", "resume-help", t("resumeEmptySection")));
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
                  state.level = "entry";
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
      group.dataset.resumeReveal = entrySelector(data, section, entryIndex) || "";
      const specific = vocabulary?.title?.[language] || local("title");
      const entryHeading = node("header", "resume-entry-heading");
      entryHeading.append(node("h3", "", t("resumeEntryDetails")));
      if (entry.hidden === true)
        entryHeading.append(node("p", "resume-help", t("resumeEntryHiddenHelp")));
      group.append(entryHeading);
      group.dataset.hidden = String(entry.hidden === true);
      editor.append(group);
      const entryPath = [...entriesPath, entryIndex];
      const entryFields = fields(group);
      const latestEntry = () => latest()?.sections?.[sectionIndex]?.entries?.[entryIndex];
      const set = (key) => (value) => edit([...entryPath, key], value);
      const railLabel = () => navigation.querySelector(`[data-resume-focus="entry-${entryIndex}"]`);
      field(
        entryFields,
        specific,
        entry.title,
        (value) => {
          if (!set("title")(value)) return false;
          const label = railLabel()?.querySelector(".resume-choice-name");
          if (label) label.textContent = entryName({ title: value }, entryIndex);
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
            const button = railLabel();
            if (!button || entry.hidden === true) return true;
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
      const hiddenNow = entry.hidden === true;
      const visibility = newFocus(
        action(hiddenNow ? t("resumeEntryShow") : t("resumeEntryHide"), "preview", () => {
          if (commit(setResumeField(view.source, [...entryPath, "hidden"], !hiddenNow), true)) {
            announce(hiddenNow ? t("resumeEntryShown") : t("resumeEntryHidden"));
            redraw("entry-visibility");
          }
        }),
        "entry-visibility",
      );
      visibility.setAttribute("aria-pressed", String(hiddenNow));
      const duplicate = newFocus(
        action(
          t("resumeDuplicateEntry"),
          "duplicate",
          () => {
            const next = editResumeItems(view.source, entriesPath, (items) => {
              items.splice(entryIndex + 1, 0, items[entryIndex]);
              return items;
            });
            if (commit(next, true)) {
              state.entryIndex = entryIndex + 1;
              state.level = "entry";
              announce(t("resumeDuplicated"));
              redraw("entry-title");
            }
          },
          { disabled: entryCount >= 1000 },
        ),
        "duplicate-entry",
      );
      listActions(
        group,
        entriesPath,
        entryIndex,
        entries.length,
        local("removeEntry"),
        (next) => {
          state.entryIndex = next;
          const remaining = latest()?.sections?.[sectionIndex]?.entries?.length;
          redraw(remaining ? `entry-${next}` : "add-entry");
        },
        undefined,
        [visibility, duplicate],
      );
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
          templateSketch(name),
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
      visibility.querySelector("h2").tabIndex = -1;
      newFocus(visibility.querySelector("h2"), "visibility");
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

    const review = () =>
      resumeReview(resumeData(view.source), { language, t, measured: page?.measured ?? null });

    function goTo(target) {
      state.pane = target.pane;
      if (target.sectionIndex !== undefined) state.sectionIndex = target.sectionIndex;
      if (target.entryIndex !== undefined) {
        state.entryIndex = target.entryIndex;
        state.level = "entry";
      }
      column.scrollTop = 0;
      redraw(target.focus || "panel");
    }

    function reviewPane() {
      const items = review();
      const group = card(t("resumeReview"), t("resumeReviewHelp"));
      panel.append(group);
      if (!items.length) {
        group.append(node("p", "resume-review-clear", t("resumeReviewClear")));
        return;
      }
      const list = node("ul", "resume-review-list");
      for (const [index, item] of items.entries()) {
        const row = node("li", "resume-review-item");
        row.dataset.severity = item.severity;
        row.append(spriteIcon(item.severity === "missing" ? "alert" : "info"));
        const text = node("p", "");
        text.append(
          node(
            "strong",
            "",
            item.severity === "missing" ? t("resumeReviewMissing") : t("resumeReviewNote"),
          ),
          " ",
          node("span", "", item.text),
        );
        text.lastElementChild.dir = "auto";
        row.append(text);
        const go = newFocus(
          action(t("resumeReviewGo"), "chevron-right", () => goTo(item.target), {
            className: "resume-review-go",
          }),
          `review-${index}`,
        );
        go.setAttribute("aria-label", `${t("resumeReviewGo")}: ${item.text}`);
        row.append(go);
        list.append(row);
      }
      group.append(list);
    }

    // The rail: personal details, each section with its entries, then the whole document.
    const navigation = node("nav", "resume-navigation");
    navigation.setAttribute("aria-label", t("resumeNavigate"));
    const railItem = (id, label, icon, open, options = {}) => {
      const item = newFocus(action(label, icon, open, { className: "resume-choice" }), id);
      const name = item.lastElementChild;
      name.classList.add("resume-choice-name");
      name.dir = "auto";
      if (options.detail) item.append(node("small", "resume-choice-detail", options.detail));
      if (options.current) item.setAttribute("aria-current", "true");
      if (options.pressed !== undefined) item.setAttribute("aria-pressed", String(options.pressed));
      if (options.reveal) item.dataset.resumeReveal = options.reveal;
      return item;
    };
    const showPane = (id, nextFocus) => () => {
      if (state.pane === id) return;
      state.pane = id;
      column.scrollTop = 0;
      redraw(nextFocus || "panel");
    };

    column.replaceChildren();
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
    if (output) {
      const toggle = newFocus(
        action(outputOpen ? t("resumeOutputHide") : t("resumeOutputShow"), "panel-right", () => {
          outputOpen = !outputOpen;
          syncOutput();
          toggle.lastElementChild.textContent = outputOpen
            ? t("resumeOutputHide")
            : t("resumeOutputShow");
          toggle.setAttribute("aria-expanded", String(outputOpen));
        }),
        "output-toggle",
      );
      toggle.setAttribute("aria-controls", aside.id);
      toggle.setAttribute("aria-expanded", String(outputOpen));
      history.append(toggle);
    }
    header.append(history);
    shell.append(header, status);
    column.append(shell);
    if (!data) {
      shell.append(
        node("p", "resume-help", t("shelfResumeInvalid")),
        action(t("viewSource"), "source", sourceMode),
      );
      page?.update(view.source);
      return;
    }
    const panes = { profile: personalDetails };
    if (versioned)
      Object.assign(panes, {
        sections: sectionEditor,
        "add-section": addSection,
        publication: publicationDetails,
        review: reviewPane,
      });
    else
      panes.legacy = () => {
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
      };
    if (!panes[state.pane] || (state.pane === "sections" && !sections?.length))
      state.pane = state.pane === "sections" && versioned ? "add-section" : "profile";

    navigation.append(
      railItem("pane-profile", local("personal"), "metadata", showPane("profile"), {
        current: state.pane === "profile",
        reveal: profileTargets.name,
      }),
    );
    if (versioned && sections) {
      for (const [index, section] of sections.entries()) {
        const selected = state.pane === "sections" && state.sectionIndex === index;
        const entries = Array.isArray(section.entries) ? section.entries : [];
        const countLabel = t("resumeEntryCount").replace("%s", count(entries.length));
        navigation.append(
          railItem(
            `section-${index}`,
            sectionName(section),
            "contents",
            () => {
              if (state.sectionIndex !== index) state.entryIndex = 0;
              state.pane = "sections";
              state.sectionIndex = index;
              state.level = "section";
              column.scrollTop = 0;
              redraw(`section-${index}`);
            },
            {
              current: selected,
              detail: hiddenIds.includes(section.id)
                ? `${countLabel} · ${t("resumeSectionHidden")}`
                : countLabel,
              reveal: sectionSelector(data, section),
            },
          ),
        );
        if (!selected || !entries.length || !entries.every(isObject)) continue;
        const group = node("div", "resume-rail-entries");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", sectionName(section));
        for (const [entryIndex, entry] of entries.entries()) {
          group.append(
            railItem(
              `entry-${entryIndex}`,
              entryName(entry, entryIndex),
              null,
              () => {
                state.entryIndex = entryIndex;
                state.level = "entry";
                redraw(`entry-${entryIndex}`);
              },
              {
                pressed: entryIndex === state.entryIndex,
                detail: entry.hidden === true ? t("resumeSectionHidden") : entry.organization || "",
                reveal: entrySelector(data, section, entryIndex),
              },
            ),
          );
        }
        navigation.append(group);
      }
    }
    if (versioned && writable && sections)
      navigation.append(
        railItem(
          "pane-add-section",
          local("addSection"),
          "plus",
          showPane("add-section", "add-kind"),
          {
            current: state.pane === "add-section",
          },
        ),
      );
    if (versioned) {
      navigation.append(
        railItem(
          "pane-publication",
          t("resumePublication"),
          "appearance",
          showPane("publication"),
          {
            current: state.pane === "publication",
          },
        ),
      );
      const reviewItem = railItem("pane-review", t("resumeReview"), "check", showPane("review"), {
        current: state.pane === "review",
      });
      const badge = node("small", "resume-choice-detail resume-review-count");
      reviewItem.append(badge);
      view.refreshReview = () => {
        const missing = review().filter((item) => item.severity === "missing").length;
        badge.textContent = missing ? count(missing) : "";
        badge.setAttribute("aria-label", t("resumeReviewCount").replace("%s", count(missing)));
        badge.hidden = !missing;
      };
      view.refreshReview();
      navigation.append(reviewItem);
    } else {
      navigation.append(
        railItem("pane-legacy", t("resumeLegacyFields"), "outline", showPane("legacy"), {
          current: state.pane === "legacy",
        }),
      );
    }

    const body = node("div", "resume-body");
    body.append(navigation, panel);
    shell.append(body);
    panes[state.pane]();
    column.scrollTop = scroll;

    // Mark on the page what the form is showing.
    const shownSection = state.pane === "sections" ? sections?.[state.sectionIndex] : null;
    const target =
      state.pane === "profile"
        ? profileTargets.name
        : shownSection
          ? (state.level === "entry" && entrySelector(data, shownSection, state.entryIndex)) ||
            sectionSelector(data, shownSection)
          : "";
    if (page) {
      page.update(view.source);
      page.reveal(target);
    }
    const nextFocus = focus || priorFocus;
    if (nextFocus)
      column.querySelector(`[data-resume-focus="${nextFocus}"]`)?.focus({
        preventScroll: nextFocus === "panel",
      });
  }
  return { render };
}
