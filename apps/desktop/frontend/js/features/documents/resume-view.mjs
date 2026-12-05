import {
  labels,
  RESUME_TEMPLATES,
  resumeContentLabels,
  resumeCustomPresets,
  resumeEntryLabels,
  resumeLayoutLabels,
  resumeSectionPresets,
  sectionLabels,
} from "../library/resume.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { positionHeaderPopup } from "../workspace/header-popup.mjs";
import { createJsonView } from "./json-view.mjs";
import { createResumeOutput } from "./resume-output.mjs";
import { entrySelector, printsEntry, resumeReview, sectionSelector } from "./resume-review.mjs";
import {
  editResumeItems,
  isResumeDate,
  isResumeLink,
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
  displayName: "#resume-name",
  headline: ".folio-resume-headline",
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

function iconAction(button) {
  const text = button.lastElementChild;
  button.classList.add("resume-icon-action");
  button.title = text.textContent;
  button.setAttribute("aria-label", text.textContent);
  text.classList.add("sr-only");
  return button;
}

function assetPath(value) {
  const parts = value.split("/");
  return (
    !value ||
    (value.length <= 512 &&
      /\.(?:png|jpe?g)$/iu.test(value) &&
      parts.length <= 12 &&
      parts.every(
        (part) =>
          part &&
          !/[. ]$/u.test(part) &&
          !/[\\:*?"<>|\p{Cc}\p{Cs}]/u.test(part) &&
          !/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(part),
      ))
  );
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

function layoutSketch(layout) {
  const sketch = node("span", "resume-layout-sketch");
  sketch.dataset.layout = layout;
  sketch.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 3; index += 1) sketch.append(node("i"));
  return sketch;
}

function digits(value) {
  return value.replace(/[٠-٩۰-۹]/gu, (digit) => String(digit.charCodeAt(0) % 16));
}

function searchKey(value) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/\u200C/g, " ")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک");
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
  { t, current, editable, apply, undo, sourceMode, confirm, output, importReference, pickAsset },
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
  let outputExpanded = false;
  let outputView = null;
  let outputLocale = "";

  function syncOutput() {
    split.dataset.output = outputExpanded ? "expanded" : outputOpen ? "open" : "closed";
    aside.hidden = !outputOpen;
    column.hidden = outputExpanded;
    outputView?.setActive(outputOpen && !host.hidden);
  }

  function expandOutput(value, restoreFocus = true) {
    if (outputExpanded === value) return;
    outputExpanded = value;
    syncOutput();
    outputView?.setExpanded(value, { focus: value });
    if (!value && restoreFocus) {
      const field = viewStates.get(mounted?.model)?.lastField;
      const target = field && column.querySelector(`[data-resume-focus="${field}"]`);
      const fallback = column.querySelector('[data-resume-focus="output-toggle"]');
      (target?.getClientRects().length ? target : fallback)?.focus({ preventScroll: true });
    }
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
    outputView = createResumeOutput(aside, {
      t,
      locale,
      ...output,
      onMeasure: measured,
      onExpand: expandOutput,
      onNavigate: (target) => {
        if (mounted?.model === current()) {
          expandOutput(false, false);
          mounted.navigateOutput?.(target);
        }
      },
    });
    outputView.setActive(outputOpen && !host.hidden);
    outputView.setExpanded(outputExpanded);
    return outputView;
  }

  // Focus anywhere in the form marks the part of the page it edits.
  column.addEventListener("focusin", (event) => {
    const target = event.target.closest?.("[data-resume-reveal]");
    if (target && outputView) outputView.reveal(target.dataset.resumeReveal, { scroll: false });
    const field = event.target.closest?.(
      ".resume-panel :is(input, textarea, select)[data-resume-focus]",
    );
    const state = viewStates.get(mounted?.model);
    if (field && state) state.lastField = field.dataset.resumeFocus;
  });
  host.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && outputExpanded && !event.defaultPrevented && !event.isComposing) {
      event.preventDefault();
      expandOutput(false);
    }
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
      disclosures: new Map(),
      collapsed: new Set(),
      expanded: new Set(),
      query: "",
    };
    viewStates.set(model, state);
    const sameDocument = mounted?.model === model;
    const scroll = sameDocument ? mounted.panel?.scrollTop || 0 : 0;
    const previousReveal = sameDocument ? mounted.reveal : "";
    const railScroll = sameDocument ? mounted.navigation?.scrollTop || 0 : 0;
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
    const entryName = (entry, index, section) =>
      (["paragraph", "bullets"].includes(section.structure) &&
        entry.summary?.trim?.().split("\n")[0]) ||
      entry.title?.trim?.() ||
      `${local("entry")} ${count(index + 1)}`;
    const newFocus = (element, id) => {
      element.dataset.resumeFocus = id;
      return element;
    };
    const page = outputFor(locale);
    // Before the form is built: its review reads the page's print check.
    page?.show(model);
    const panel = newFocus(node("section", "resume-panel"), "panel");
    view.panel = panel;
    panel.tabIndex = -1;
    const status = node("p", "resume-status");
    status.setAttribute("role", "status");
    const announce = (message) => {
      status.textContent = message;
    };
    view.announce = announce;
    let parsedSource = view.source;
    let parsed = data;
    const latest = () => {
      if (parsedSource !== view.source) {
        parsedSource = view.source;
        parsed = resumeData(parsedSource);
      }
      return parsed;
    };
    const isCurrent = () => current() === model && editable() && view.source === model.content;
    const redraw = (nextFocus, message) => {
      render(model, locale, nextFocus || "panel");
      if (message) mounted.announce?.(message);
    };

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
      page?.update(view.source, { urgent: isolate });
      view.refreshReview?.();
      return true;
    }

    function edit(path, value, isolate = false) {
      return commit(setResumeField(view.source, path, value), isolate);
    }

    function publication(key, value, isolate = true) {
      const currentPublication = latest()?.publication;
      const next =
        currentPublication === undefined
          ? setResumeField(view.source, ["publication"], { [key]: value })
          : setResumeField(view.source, ["publication", key], value);
      return commit(next, isolate);
    }

    function assetSetting(kind, key, value, isolate = false) {
      return latest()?.publication?.[kind] === undefined
        ? publication(kind, { [key]: value }, isolate)
        : commit(setResumeField(view.source, ["publication", kind, key], value), isolate);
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
      const decimal = inputMode === "decimal";
      const numeric = inputMode === "numeric" || decimal;
      if (input.tagName === "INPUT") input.type = type;
      else input.wrap = "soft";
      if (inputMode) input.inputMode = inputMode;
      input.dir = ["email", "url", "tel"].includes(type) || numeric ? "ltr" : "auto";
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
        let draft = input.value;
        if (numeric) draft = digits(draft.trim());
        if (decimal) draft = draft.replace(/[٫,]/gu, ".");
        if (type === "url") draft = draft.trim();
        const problem = validate?.(draft) || "";
        error.textContent = problem;
        input.setAttribute("aria-invalid", String(Boolean(problem)));
        if (problem || draft === accepted) return;
        const serialized = lines ? draft.split(/\r?\n/).filter((line) => line.trim()) : draft;
        if (change(serialized) !== false) accepted = draft;
      });
      input.addEventListener("blur", () => {
        if (numeric && input.getAttribute("aria-invalid") !== "true") input.value = accepted;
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

    function disclosure(label, key, open = false) {
      const details = node("details", "resume-extra");
      details.open = state.disclosures.get(key) ?? open;
      details.append(node("summary", "", label));
      details.addEventListener("toggle", () => {
        if (details.isConnected) state.disclosures.set(key, details.open);
      });
      return details;
    }

    function error(parent) {
      parent.append(
        node("p", "resume-help", local("malformed")),
        action(t("viewSource"), "source", sourceMode),
      );
    }

    function personalDetails() {
      if (Array.isArray(model.resumeImportIssues) && model.resumeImportIssues.length) {
        const notice = card(t("resumeImportIssues"));
        const list = node("ul", "resume-import-notes");
        for (const issue of model.resumeImportIssues) list.append(node("li", "resume-help", issue));
        notice.append(list);
        panel.append(notice);
      }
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
      if (versioned) {
        const names = disclosure(
          local("displayName"),
          "publication-name",
          Boolean(data.basics.displayName || data.basics.headline),
        );
        profile.append(names);
        const additional = fields(names);
        for (const key of ["displayName", "headline"])
          field(additional, local(key), data.basics[key], (value) => edit(["basics", key], value), {
            id: key,
          }).dataset.resumeReveal = profileTargets[key];
      }
      if (versioned && writable) {
        buttons(profile).append(
          action(t("resumeContinueSections"), "contents", () => {
            panel.scrollTop = 0;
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
                ? (value) => (isResumeLink(value) ? "" : t("resumeUrlInvalid"))
                : undefined,
            placeholder: key === "url" ? "https://example.com" : undefined,
          },
        );
      }
      if (versioned) {
        profileLinks(contact);
        labeledValues(contact, ["basics", "contacts"], data.basics.contacts, { contact: true });
      }
    }

    function labeledValues(parent, path, value, { contact = false } = {}) {
      const items = value ?? [];
      const prefix = contact ? "contact" : "record-field";
      const group = disclosure(
        local(contact ? "contacts" : "entryFullDetails"),
        contact ? "contacts" : `fields-${sections[state.sectionIndex]?.id}`,
        Boolean(items.length),
      );
      parent.append(group);
      if (!Array.isArray(items) || items.some((item) => !isObject(item))) {
        error(group);
        return;
      }
      const itemName = local(contact ? "contactMethod" : "customField");
      const removeLabel = local(contact ? "removeContact" : "removeRecordField");
      for (const [index, item] of items.entries()) {
        const row = node("fieldset", "resume-value-record");
        row.append(node("legend", "sr-only", `${itemName} ${count(index + 1)}`));
        group.append(row);
        const inner = fields(row);
        for (const key of ["label", "value", "url"]) {
          field(
            inner,
            local({ label: "pairLabel", value: "pairValue", url: "url" }[key]),
            item[key],
            (next) => edit([...path, index, key], next),
            {
              id: `${prefix}-${key}-${index}`,
              type: key === "url" ? "url" : undefined,
              validate:
                key === "url"
                  ? (url) =>
                      isResumeLink(url, { contact })
                        ? ""
                        : contact
                          ? local("contactLinkInvalid")
                          : t("resumeUrlInvalid")
                  : undefined,
            },
          );
        }
        const options = buttons(row);
        if (contact)
          options.append(
            checkbox(local("publishContact"), item.hidden !== true, (input) => {
              if (!edit([...path, index, "hidden"], !input.checked, true))
                input.checked = !input.checked;
            }),
          );
        if (writable)
          options.append(
            action(
              removeLabel,
              "trash",
              async () => {
                if (!(await confirm(removeLabel, t("resumeRemoveConfirm"))) || !isCurrent()) return;
                const next = editResumeItems(view.source, path, (values) =>
                  values.filter((_, n) => n !== index),
                );
                if (commit(next, true)) redraw(`add-${prefix}`);
              },
              { danger: true },
            ),
          );
      }
      if (writable)
        buttons(group).append(
          newFocus(
            action(
              local(contact ? "addContact" : "addRecordField"),
              "plus",
              () => {
                const next = editResumeItems(view.source, path, (values) => [
                  ...values,
                  '{"label":"","value":""}',
                ]);
                if (commit(next, true)) redraw(`${prefix}-label-${items.length}`);
              },
              { disabled: items.length >= (contact ? 100 : 64) },
            ),
            `add-${prefix}`,
          ),
        );
    }

    function profileLinks(parent) {
      const links = data.basics.profiles ?? [];
      if (!Array.isArray(links) || links.some((item) => !isObject(item))) {
        error(parent);
        return;
      }
      const group = disclosure(t("resumeLinks"), "profiles", Boolean(links.length));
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
          validate: (value) => (isResumeLink(value) ? "" : t("resumeUrlInvalid")),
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
      const menuKind = path.length === 1 ? "section" : "entry";
      const title = local(menuKind === "section" ? "resumeSectionActions" : "resumeEntryActions");
      const move = (offset) => {
        const next = editResumeItems(view.source, path, (items) => {
          items.splice(index + offset, 0, items.splice(index, 1)[0]);
          return items;
        });
        if (commit(next, true)) update(index + offset);
      };
      menu(parent, `${menuKind}-actions`, title, [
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
      ]);
    }

    function menu(parent, id, label, items) {
      const popup = node("div", "resume-action-menu");
      popup.setAttribute("role", "menu");
      popup.id = `resume-menu-${id}`;
      const topLayer = typeof popup.showPopover === "function";
      if (topLayer) popup.setAttribute("popover", "auto");
      else popup.hidden = true;
      const trigger = newFocus(
        action(label, "more", toggle, { className: "resume-menu-trigger" }),
        id,
      );
      trigger.title = label;
      trigger.setAttribute("aria-label", label);
      trigger.lastElementChild.classList.add("sr-only");
      trigger.setAttribute("aria-haspopup", "menu");
      trigger.setAttribute("aria-controls", popup.id);
      trigger.setAttribute("aria-expanded", "false");
      for (const item of items) {
        item.classList.add("resume-menu-item");
        item.setAttribute("role", "menuitem");
        item.tabIndex = -1;
        popup.append(item);
      }
      parent.append(trigger, popup);

      function shown() {
        return topLayer ? popup.matches(":popover-open") : !popup.hidden;
      }

      function close(restore = false) {
        if (!shown()) return;
        if (topLayer) popup.hidePopover();
        else popup.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        if (restore) trigger.focus({ preventScroll: true });
      }

      function toggle() {
        if (shown()) return close(true);
        if (topLayer) popup.showPopover();
        else popup.hidden = false;
        positionHeaderPopup(popup, trigger, { end: true });
        trigger.setAttribute("aria-expanded", "true");
        items.find((item) => !item.disabled)?.focus({ preventScroll: true });
      }

      popup.addEventListener("toggle", () =>
        trigger.setAttribute("aria-expanded", String(shown())),
      );
      popup.addEventListener("click", () => close(true), { capture: true });
      popup.addEventListener("focusout", (event) => {
        if (
          event.relatedTarget &&
          !popup.contains(event.relatedTarget) &&
          event.relatedTarget !== trigger
        )
          close();
      });
      trigger.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" || shown()) return;
        event.preventDefault();
        toggle();
      });
      popup.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close(true);
          return;
        }
        const enabled = items.filter((item) => !item.disabled);
        const index = enabled.indexOf(document.activeElement);
        const next = {
          ArrowDown: enabled[(index + 1) % enabled.length],
          ArrowUp: enabled[(index + enabled.length - 1) % enabled.length],
          Home: enabled[0],
          End: enabled.at(-1),
        }[event.key];
        if (next) {
          event.preventDefault();
          next.focus({ preventScroll: true });
        }
      });
      return trigger;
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
      const group = card(local("addSection"));
      panel.append(group);
      if (!sections) {
        error(group);
        return;
      }
      if (!writable) {
        group.append(node("p", "resume-help", t("resumeNoSections")));
        return;
      }
      const filters = fields(group);
      const search = field(filters, local("findSection"), "", () => {}, {
        id: "add-kind",
        type: "search",
      }).querySelector("input");
      search.setAttribute("autocomplete", "off");
      const results = node("div", "resume-picker-results");
      search.setAttribute("aria-controls", "resume-picker-results");
      results.id = "resume-picker-results";
      const noMatches = node("p", "resume-help", local("noSectionMatch"));
      noMatches.setAttribute("role", "status");
      group.append(results, noMatches);

      function add(preset) {
        const { kind, structure, layout } = preset;
        const section = { id: crypto.randomUUID(), kind, entries: [] };
        if (kind === "custom" || preset.customTitle) section.title = preset.title[language];
        if (structure) section.structure = structure;
        if (layout) section.layout = layout;
        const next = editResumeItems(view.source, ["sections"], (items) => [
          ...items,
          JSON.stringify(section),
        ]);
        if (!commit(next, true)) return;
        state.pane = "sections";
        state.sectionIndex = sections.length;
        state.entryIndex = 0;
        state.level = "section";
        state.query = "";
        redraw("add-entry");
      }

      const groups = [
        ["sectionPresets", resumeSectionPresets],
        ["customPresets", resumeCustomPresets],
      ].map(([label, presets]) => {
        const part = node("section", "resume-picker-group");
        const cards = node("div", "resume-picker-grid");
        part.append(node("h3", "", local(label)), cards);
        results.append(part);
        const choices = presets.map((preset) => {
          const button = newFocus(
            action(preset.title[language], preset.icon, () => add(preset), {
              className: "resume-preset",
              disabled: sections.length >= 100,
            }),
            `add-section-${preset.id}`,
          );
          cards.append(button);
          return { button, title: searchKey([...preset.title, preset.id].join(" ")) };
        });
        return { part, choices };
      });

      function filter() {
        const words = searchKey(search.value).split(/\s+/).filter(Boolean);
        for (const { part, choices } of groups) {
          for (const { button, title } of choices)
            button.hidden = !words.every((word) => title.includes(word));
          part.hidden = choices.every(({ button }) => button.hidden);
        }
        noMatches.hidden = groups.some(({ part }) => !part.hidden);
      }
      search.addEventListener("input", filter);
      search.addEventListener("keydown", (event) => {
        if (!["ArrowDown", "Enter"].includes(event.key) || event.isComposing) return;
        const matches = results.querySelectorAll(".resume-preset:not([hidden]):not(:disabled)");
        if (!matches.length) return;
        event.preventDefault();
        if (event.key === "Enter" && matches.length === 1) matches[0].click();
        else matches[0].focus();
      });
      filter();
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
      const hidden = hiddenIds.includes(section.id);
      if (hidden) headline.append(node("p", "resume-help", t("resumeSectionHiddenHelp")));
      const tools = buttons(headline);
      tools.classList.add("resume-section-tools");
      if (writable && typeof section.id === "string") {
        const visibility = newFocus(
          action(local(hidden ? "showSection" : "hideSection"), "preview", () => {
            const ids = latest()?.publication?.hiddenSections ?? [];
            if (!Array.isArray(ids)) return;
            const next = hidden ? ids.filter((id) => id !== section.id) : [...ids, section.id];
            if (publication("hiddenSections", next, true)) redraw("section-visibility");
          }),
          "section-visibility",
        );
        visibility.setAttribute("aria-pressed", String(hidden));
        tools.append(iconAction(visibility));
      }
      editor.append(headline);
      panel.append(editor);
      const path = ["sections", sectionIndex];
      const sectionSettings = disclosure(local("sectionInformation"), `section-${section.id}`);
      sectionSettings.dataset.resumeReveal = sectionSelector(data, section);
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
      choice(
        sectionFields,
        local("sectionStructure"),
        Object.entries(resumeContentLabels).map(([key, names]) => [key, names[language]]),
        section.structure || "entries",
        (value) => {
          if (commit(setResumeField(view.source, [...path, "structure"], value), true))
            redraw("section-structure");
        },
        "section-structure",
      );
      const sectionLayout = disclosure(local("sectionLayout"), `layout-${section.id}`);
      sectionLayout.dataset.resumeReveal = sectionSelector(data, section);
      const layoutLabel = newFocus(sectionLayout.firstElementChild, "section-layout");
      const layoutName = resumeLayoutLabels[section.layout || "list"]?.[language];
      if (layoutName) layoutLabel.append(node("span", "resume-disclosure-detail", layoutName));
      editor.append(sectionLayout);
      const layoutFields = fields(sectionLayout);
      choice(
        layoutFields,
        local("sectionOrder"),
        [
          ["manual", local("orderManual")],
          ["chronological", local("orderChronological")],
          ["reverse", local("orderReverse")],
        ],
        section.order || "manual",
        (value) => commit(setResumeField(view.source, [...path, "order"], value), true),
        "section-order",
      );
      if (section.layout === "columns")
        choice(
          layoutFields,
          local("columns"),
          ["1", "2", "3"].map((amount) => [amount, count(Number(amount))]),
          String(section.columns ?? 2),
          (amount) =>
            commit(setResumeField(view.source, [...path, "columns"], Number(amount)), true),
          "section-columns",
        );
      const layouts = node("fieldset", "resume-templates resume-layouts");
      layouts.append(node("legend", "sr-only", local("sectionLayout")));
      sectionLayout.append(layouts);
      for (const [layout, names] of Object.entries(resumeLayoutLabels)) {
        const label = node("label", "resume-template resume-layout-option");
        const radio = newFocus(node("input"), `section-layout-${layout}`);
        radio.type = "radio";
        radio.name = "resume-section-layout";
        radio.value = layout;
        radio.checked = layout === (section.layout || "list");
        radio.disabled = !writable;
        radio.addEventListener("change", () => {
          if (commit(setResumeField(view.source, [...path, "layout"], layout), true))
            redraw(`section-layout-${layout}`);
        });
        label.append(layoutSketch(layout), radio, node("span", "resume-label", names[language]));
        layouts.append(label);
      }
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
              redraw(`section-${sectionIndex + 1}`, t("resumeDuplicated"));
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
        tools,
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
      entryBuilder(editor, section, path, sectionIndex, tools);
    }

    function entryBuilder(editor, section, path, sectionIndex, tools) {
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
      const { structure } = section;
      const plain = structure === "paragraph" || structure === "bullets";
      const pairs = structure === "key-value";
      const skillGroups = structure === "skills" || section.kind === "skills";
      const addLabel = {
        paragraph: "addParagraph",
        bullets: "addBullet",
        "key-value": "addKeyValue",
        skills: "addSkillGroup",
      }[structure];
      if (writable)
        tools.prepend(
          newFocus(
            action(
              addLabel ? local(addLabel) : vocabulary?.add?.[language] || local("addEntry"),
              "plus",
              () => {
                if (
                  commit(
                    editResumeItems(view.source, entriesPath, (items) => [
                      ...items,
                      plain ? '{"summary":""}' : '{"title":""}',
                    ]),
                    true,
                  )
                ) {
                  state.entryIndex = entries.length;
                  state.level = "entry";
                  state.collapsed.delete(section.id);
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
      const specific = plain
        ? local(structure === "paragraph" ? "paragraphText" : "bulletText")
        : pairs && section.kind !== "languages"
          ? local("pairLabel")
          : skillGroups
            ? local("skillGroup")
            : vocabulary?.title?.[language] || local("title");
      const entryHeading = node("header", "resume-entry-heading");
      const recordTitle = node("h3", "", entryName(entry, entryIndex, section));
      recordTitle.dir = "auto";
      entryHeading.append(recordTitle);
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
      const updateLabel = (key) => (value) => {
        if (!set(key)(value)) return false;
        const title = entryName(latestEntry(), entryIndex, section);
        const label = railLabel()?.querySelector(".resume-choice-name");
        if (label) label.textContent = title;
        recordTitle.textContent = title;
        return true;
      };
      const lead = plain ? "summary" : "title";
      field(entryFields, specific, entry[lead], updateLabel(lead), {
        id: "entry-title",
        long: plain,
      });
      const specialized =
        plain || skillGroups || pairs || ["skills", "languages"].includes(section.kind);
      const useDates =
        !specialized ||
        Boolean(
          entry.startDate ||
          entry.endDate ||
          entry.current ||
          entry.period ||
          entry.expected ||
          entry.calendar,
        );
      if (!specialized || entry.organization)
        field(
          entryFields,
          vocabulary?.organization?.[language] || local("organization"),
          entry.organization,
          set("organization"),
          { id: "entry-organization" },
        );
      const relatedFields = [
        "subtitle",
        "location",
        "url",
        "period",
        "summary",
        "highlights",
        "keywords",
      ];
      const primary = new Set(relatedFields.filter((key) => Boolean(entry[key]?.length)));
      if (pairs || skillGroups || section.kind === "languages" || vocabulary?.subtitle)
        primary.add("subtitle");
      if (skillGroups || section.kind === "projects") primary.add("keywords");
      if (["publications", "projects", "certificates"].includes(section.kind)) primary.add("url");
      if (!specialized) primary.add("summary");
      const captions = {
        subtitle:
          pairs && section.kind !== "languages"
            ? local("pairValue")
            : vocabulary?.subtitle?.[language],
        keywords: skillGroups
          ? local("skillGroupItems")
          : section.kind === "projects"
            ? local("projectKeywords")
            : "",
      };
      function recordField(parent, key) {
        field(parent, captions[key] || local(key), entry[key], set(key), {
          id: key === "title" ? "entry-original-title" : `entry-${key}`,
          long: key === "summary",
          lines: key === "highlights" || key === "keywords",
          hint: key === "period" ? local("periodHelp") : undefined,
          type: key === "url" ? "url" : undefined,
          validate:
            key === "url" ? (url) => (isResumeLink(url) ? "" : t("resumeUrlInvalid")) : undefined,
        });
      }
      for (const key of relatedFields)
        if (primary.has(key) && !(plain && key === "summary")) recordField(entryFields, key);
      if (useDates) {
        const details = disclosure(
          t("resumeDates"),
          `dates-${section.id}`,
          ["work", "education"].includes(section.kind) ||
            Boolean(entry.startDate || entry.endDate || entry.current),
        );
        group.append(details);
        const calendar = fields(details);
        const calendarType = entry.calendar || "gregorian";
        const hints = calendarType === "persian" ? local("persianDateHint") : t("resumeDateHint");
        choice(
          calendar,
          local("calendar"),
          [
            ["gregorian", local("gregorian")],
            ["persian", local("persian")],
          ],
          calendarType,
          (value) => {
            const record = latestEntry();
            if ([record.startDate, record.endDate].some((date) => !isResumeDate(date, value))) {
              const selector = calendar.querySelector("select");
              selector.value = calendarType;
              announce(value === "persian" ? local("persianDateInvalid") : t("resumeDateInvalid"));
              return;
            }
            if (commit(setResumeField(view.source, [...entryPath, "calendar"], value), true))
              redraw("date-calendar");
          },
          "date-calendar",
        );
        const validateDate = (key) => (value) => {
          if (!isResumeDate(value, calendarType))
            return calendarType === "persian"
              ? local("persianDateInvalid")
              : t("resumeDateInvalid");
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
          if (requested && next && latestEntry()?.expected)
            next = setResumeField(next, [...entryPath, "expected"], false);
          if (commit(next, true)) redraw("current");
          else input.checked = previous;
        });
        newFocus(ongoing.querySelector("input"), "current");
        const expected = checkbox(local("expected"), entry.expected === true, (input) => {
          if (!edit([...entryPath, "expected"], input.checked, true))
            input.checked = !input.checked;
        });
        expected.querySelector("input").disabled ||= entry.current === true;
        newFocus(expected.querySelector("input"), "expected");
        details.append(ongoing, expected);
      }
      const extra = disclosure(t("resumeMoreEntryFields"), `entry-fields-${section.id}`);
      group.append(extra);
      const optional = fields(extra);
      if (plain && entry.title !== undefined) recordField(optional, "title");
      for (const key of relatedFields)
        if (!primary.has(key) && !(plain && key === "summary")) recordField(optional, key);
      labeledValues(group, [...entryPath, "fields"], entry.fields);
      const hiddenNow = entry.hidden === true;
      const visibility = newFocus(
        action(hiddenNow ? t("resumeEntryShow") : t("resumeEntryHide"), "preview", () => {
          if (commit(setResumeField(view.source, [...entryPath, "hidden"], !hiddenNow), true)) {
            redraw("entry-visibility", hiddenNow ? t("resumeEntryShown") : t("resumeEntryHidden"));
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
              redraw("entry-title", t("resumeDuplicated"));
            }
          },
          { disabled: entryCount >= 1000 },
        ),
        "duplicate-entry",
      );
      const entryTools = buttons(entryHeading);
      entryTools.classList.add("resume-entry-tools");
      if (writable) entryTools.append(iconAction(visibility));
      listActions(
        entryTools,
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
        [duplicate],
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
          node(
            "small",
            "resume-help",
            name === "academic" ? local("academicHelp") : t(`resumeTemplate_${name}`),
          ),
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
      field(
        printFields,
        local("publicationLang"),
        settings.lang,
        (value) => publication("lang", value, false),
        {
          id: "publication-language",
          hint: local("publicationLangHelp"),
          placeholder: "fa / en",
          validate: (value) =>
            !value || languagePattern.test(value) ? "" : t("resumeLanguageInvalid"),
        },
      );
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
      publicationImages(settings);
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

    function publicationImages(settings) {
      const card_ = card(local("images"));
      panel.append(card_);
      for (const kind of ["photo", "watermark"]) {
        const photo = kind === "photo";
        const asset = settings[kind] ?? {};
        const group = disclosure(local(kind), `asset-${kind}`, Boolean(asset.enabled));
        card_.append(group);
        if (!isObject(asset)) {
          error(group);
          continue;
        }
        group.append(
          checkbox(local("publishContact"), asset.enabled === true, (input) => {
            if (!assetSetting(kind, "enabled", input.checked, true)) input.checked = !input.checked;
          }),
        );
        const settingsFields = fields(group);
        field(
          settingsFields,
          local(photo ? "photoPath" : "watermarkPath"),
          asset.path,
          (value) => assetSetting(kind, "path", value),
          {
            id: `${kind}-path`,
            hint: local("assetPathHelp"),
            validate: (value) => (assetPath(value) ? "" : local("assetPathInvalid")),
          },
        );
        if (writable && pickAsset) {
          const searchAsset = newFocus(
            action(
              local(photo ? "choosePhoto" : "chooseWatermark"),
              "image",
              async () => {
                searchAsset.disabled = true;
                try {
                  const path = await pickAsset();
                  if (!path || !isCurrent()) return;
                  const currentAsset = latest()?.publication?.[kind];
                  let next;
                  if (currentAsset === undefined) {
                    next =
                      latest()?.publication === undefined
                        ? setResumeField(view.source, ["publication"], {
                            [kind]: { path, enabled: true },
                          })
                        : setResumeField(view.source, ["publication", kind], {
                            path,
                            enabled: true,
                          });
                  } else {
                    next = setResumeField(view.source, ["publication", kind, "path"], path);
                    if (next) next = setResumeField(next, ["publication", kind, "enabled"], true);
                  }
                  if (commit(next, true)) redraw(`${kind}-path`);
                } catch {
                  if (isCurrent()) announce(local("imageImportFailed"));
                } finally {
                  searchAsset.disabled = false;
                }
              },
              { disabled: !model.path },
            ),
            `choose-${kind}`,
          );
          buttons(group).append(searchAsset);
          if (!model.path) group.append(node("p", "resume-help", local("saveForImage")));
        }
        const visual = fields(group);
        const settingChoices = (key, label, options, fallback) =>
          choice(
            visual,
            local(label),
            options.map((value) => [value, local(value)]),
            asset[key] ?? fallback,
            (value) => assetSetting(kind, key, value, true),
            `${kind}-${key}`,
          );
        settingChoices("size", "imageSize", ["small", "medium", "large"], "medium");
        if (photo) {
          settingChoices("shape", "imageShape", ["circle", "rounded", "square"], "circle");
          settingChoices("position", "photoPosition", ["start", "end"], "end");
        } else {
          field(
            visual,
            local("watermarkText"),
            asset.text,
            (value) => assetSetting(kind, "text", value),
            {
              id: "watermark-text",
              hint: local("watermarkTextHelp"),
              validate: (value) =>
                [...value].length > 160 || /[\p{Cc}\p{Cs}]/u.test(value)
                  ? local("watermarkTextInvalid")
                  : "",
            },
          );
          field(
            visual,
            local("watermarkOpacity"),
            String(
              Math.round((typeof asset.opacity === "number" ? asset.opacity : 0.065) * 100000) /
                1000,
            ),
            (value) => assetSetting(kind, "opacity", Number(value) / 100),
            {
              id: "watermark-opacity",
              inputMode: "decimal",
              validate: (value) =>
                /^\d{1,2}(?:\.\d{1,3})?$/.test(value) && Number(value) <= 25
                  ? ""
                  : local("watermarkOpacityInvalid"),
            },
          );
        }
      }
    }

    const review = () => resumeReview(latest(), { language, t, measured: page?.measured ?? null });

    function goTo(target) {
      state.pane = target.pane;
      if (target.sectionIndex !== undefined) {
        if (state.sectionIndex !== target.sectionIndex) state.entryIndex = 0;
        state.sectionIndex = target.sectionIndex;
        state.level = "section";
      }
      if (target.entryIndex !== undefined) {
        state.entryIndex = target.entryIndex;
        state.level = "entry";
      }
      panel.scrollTop = 0;
      if (target.sectionIndex !== undefined)
        state.collapsed.delete(sections?.[target.sectionIndex]?.id);
      redraw(target.focus || "panel");
    }

    view.navigateOutput = ({ field, id, index, position }) => {
      if (field) {
        if (field === "name" && latest()?.basics.displayName?.trim?.()) field = "displayName";
        goTo({ pane: "profile", focus: field });
        return;
      }
      const currentSections = latest()?.sections;
      if (!Array.isArray(currentSections)) return;
      const sectionIndex = currentSections.findIndex((section) => section?.id === id);
      if (sectionIndex < 0) return;
      const entries = currentSections[sectionIndex].entries;
      if (index === undefined && position !== null && position >= 0 && Array.isArray(entries)) {
        index = entries
          .map((entry, entryIndex) => (printsEntry(entry) ? entryIndex : -1))
          .filter((entryIndex) => entryIndex >= 0)[position];
      }
      goTo({
        pane: "sections",
        sectionIndex,
        entryIndex: index,
        focus: index === undefined ? "section-heading" : "entry-title",
      });
    };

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
        row.append(spriteIcon(item.severity === "note" ? "info" : "alert"));
        const text = node("p", "");
        text.append(
          node(
            "strong",
            "",
            item.severity === "error"
              ? local("reviewError")
              : item.severity === "missing"
                ? t("resumeReviewMissing")
                : t("resumeReviewNote"),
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
      item.title = label;
      if (options.hidden) {
        const hidden = node("span", "resume-hidden-marker");
        hidden.title = t("resumeSectionHidden");
        hidden.append(spriteIcon("preview"), node("span", "sr-only", t("resumeSectionHidden")));
        item.append(hidden);
      }
      if (options.count) {
        const amount = node("small", "resume-outline-count", count(options.count));
        amount.setAttribute(
          "aria-label",
          t("resumeEntryCount").replace("%s", count(options.count)),
        );
        item.append(amount);
      }
      if (options.current) item.setAttribute("aria-current", "true");
      if (options.pressed !== undefined) item.setAttribute("aria-pressed", String(options.pressed));
      if (options.reveal) item.dataset.resumeReveal = options.reveal;
      return item;
    };
    const showPane = (id, nextFocus) => () => {
      if (state.pane === id) return;
      state.pane = id;
      panel.scrollTop = 0;
      redraw(nextFocus || "panel");
    };

    column.replaceChildren();
    const shell = node("div", "resume-workspace");
    const header = node("header", "resume-header");
    header.append(node("h1", "", t("shelfresume")));
    const history = node("div", "resume-actions resume-history");
    if (writable)
      for (const command of ["undo", "redo"]) {
        history.append(
          iconAction(
            newFocus(
              action(
                t(command),
                command,
                () => {
                  const id = latest()?.sections?.[state.sectionIndex]?.id;
                  if (!undo(command)) return;
                  const restored = resumeData(model.content)?.sections;
                  const index = Array.isArray(restored)
                    ? restored.findIndex((section) => section?.id === id)
                    : -1;
                  if (id && index >= 0) state.sectionIndex = index;
                  redraw(command);
                },
                { className: "resume-history-action" },
              ),
              command,
            ),
          ),
        );
      }
    if (importReference)
      menu(history, "resume-document-actions", local("resumeDocumentActions"), [
        action(t("resumeImportReference"), "source", importReference),
      ]);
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
    const workspaceTools = node("nav", "resume-workspace-tools");
    workspaceTools.setAttribute("aria-label", t("resumeNavigate"));
    header.append(workspaceTools, history);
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

    const railHeading = node("h2", "", local("resumeOutline"));
    const railList = node("div", "resume-outline-list");
    view.navigation = railList;
    navigation.append(railHeading, railList);
    const profileItem = () =>
      railItem("pane-profile", local("personal"), "metadata", showPane("profile"), {
        current: state.pane === "profile",
        reveal: profileTargets.name,
      });
    if (versioned && sections) {
      const filter = newFocus(node("input", "resume-outline-filter"), "outline-filter");
      filter.type = "search";
      filter.placeholder = local("findInResume");
      filter.setAttribute("aria-label", local("findInResume"));
      filter.value = state.query;
      navigation.insertBefore(filter, railList);
      filter.addEventListener("input", () => {
        state.query = filter.value;
        paintOutline();
      });
      filter.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" && !event.isComposing) {
          event.preventDefault();
          railList.querySelector("button")?.focus();
        }
      });
      filter.hidden = sections.length < 3;
      if (filter.hidden) state.query = filter.value = "";
      paintOutline();

      function paintOutline() {
        const words = searchKey(state.query).split(/\s+/).filter(Boolean);
        const matches = (value) => words.every((word) => searchKey(value).includes(word));
        railList.replaceChildren();
        if (!words.length || matches(local("personal"))) railList.append(profileItem());
        for (const [index, section] of sections.entries()) {
          const selected = state.pane === "sections" && state.sectionIndex === index;
          const title = sectionName(section);
          const entries = Array.isArray(section.entries) ? section.entries : [];
          const titleMatches = matches(title);
          const indexed = entries.flatMap((entry, entryIndex) =>
            isObject(entry) &&
            (titleMatches ||
              matches(
                [
                  entryName(entry, entryIndex, section),
                  entry.organization,
                  entry.subtitle,
                  entry.keywords,
                ].join(" "),
              ))
              ? [[entry, entryIndex]]
              : [],
          );
          if (!titleMatches && !indexed.length) continue;
          const open = words.length || state.expanded.has(section.id) || selected;
          const show = Boolean(
            indexed.length && open && (words.length || !state.collapsed.has(section.id)),
          );
          const row = node("div", "resume-outline-row");
          const sectionItem = railItem(
            `section-${index}`,
            title,
            null,
            () => {
              if (state.sectionIndex !== index) state.entryIndex = 0;
              state.pane = "sections";
              state.sectionIndex = index;
              state.level = "section";
              state.collapsed.delete(section.id);
              panel.scrollTop = 0;
              redraw(`section-${index}`);
            },
            {
              current: selected,
              hidden: hiddenIds.includes(section.id),
              count: entries.length,
              reveal: sectionSelector(data, section),
            },
          );
          row.append(sectionItem);
          if (indexed.length && !words.length) {
            const name = local(show ? "collapseResumeSection" : "expandResumeSection");
            const fold = newFocus(
              action(
                name,
                show ? "chevron-down" : language ? "chevron-left" : "chevron-right",
                () => {
                  if (show) {
                    state.collapsed.add(section.id);
                    state.expanded.delete(section.id);
                  } else {
                    state.collapsed.delete(section.id);
                    state.expanded.add(section.id);
                  }
                  redraw(`fold-${index}`);
                },
                { className: "resume-outline-fold" },
              ),
              `fold-${index}`,
            );
            fold.setAttribute("aria-expanded", String(show));
            fold.setAttribute("aria-label", `${name} · ${title}`);
            fold.setAttribute("aria-controls", `resume-outline-entries-${index}`);
            fold.title = name;
            fold.lastElementChild.classList.add("sr-only");
            row.prepend(fold);
          }
          railList.append(row);
          const group = node("div", "resume-rail-entries");
          group.id = `resume-outline-entries-${index}`;
          group.setAttribute("role", "group");
          group.setAttribute("aria-label", title);
          group.hidden = !show;
          if (!show) {
            railList.append(group);
            continue;
          }
          for (const [entry, entryIndex] of indexed) {
            const id = selected ? `entry-${entryIndex}` : `section-${index}-entry-${entryIndex}`;
            group.append(
              railItem(
                id,
                entryName(entry, entryIndex, section),
                null,
                () => {
                  state.pane = "sections";
                  state.sectionIndex = index;
                  state.entryIndex = entryIndex;
                  state.level = "entry";
                  state.collapsed.delete(section.id);
                  panel.scrollTop = 0;
                  redraw(`entry-${entryIndex}`);
                },
                {
                  pressed: selected && entryIndex === state.entryIndex,
                  hidden: entry.hidden === true,
                  reveal: entrySelector(data, section, entryIndex),
                },
              ),
            );
          }
          railList.append(group);
        }
        if (!railList.childElementCount)
          railList.append(node("p", "resume-help", local("noSectionMatch")));
      }
    } else railList.append(profileItem());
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
      workspaceTools.append(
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
        const missing = review().filter((item) => item.severity !== "note").length;
        badge.textContent = missing ? count(missing) : "";
        badge.setAttribute("aria-label", t("resumeReviewCount").replace("%s", count(missing)));
        badge.hidden = !missing;
      };
      view.refreshReview();
      workspaceTools.append(reviewItem);
    } else {
      workspaceTools.append(
        railItem("pane-legacy", t("resumeLegacyFields"), "outline", showPane("legacy"), {
          current: state.pane === "legacy",
        }),
      );
    }

    const body = node("div", "resume-body");
    body.append(navigation, panel);
    shell.append(body);
    panes[state.pane]();
    panel.scrollTop = scroll;
    railList.scrollTop = railScroll;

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
      page.reveal(target, { scroll: target !== previousReveal });
    }
    view.reveal = target;
    const nextFocus = focus || priorFocus;
    if (nextFocus) {
      const target = column.querySelector(`[data-resume-focus="${nextFocus}"]`);
      for (
        let details = target?.closest("details");
        details;
        details = details.parentElement?.closest("details")
      )
        details.open = true;
      target?.focus({ preventScroll: nextFocus === "panel" });
    }
  }
  return { render };
}
