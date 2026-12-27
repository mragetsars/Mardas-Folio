import { node, list, isObject, text } from "./resume-elements.mjs";
import { resumeEntryLabels } from "./resume-definitions.mjs";
import { dateLabel } from "./resume-calendar.mjs";
import { setResumeField, editResumeItems, resumeData } from "./resume-source.mjs";

export function createResumeSections({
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
  getMounted,
}) {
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
    const entriesHost = node(section.structure === "bullets" ? "ul" : "div", "resume-doc-entries");
    for (const [entryIndex, entry] of entries.entries()) {
      if (isObject(entry)) entriesHost.append(entryContent(section, index, entry, entryIndex));
    }
    body.append(entriesHost);
    return body;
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
            () => complete(setResumeField(getMounted().content, [...fieldPath, "url"], ""), urlKey),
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
            reorder(path, index, amount, entryKey(section, sectionIndex, index + amount) + "-grip");
        },
      );
    }
    block.append(main, tools);
    return block;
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
              editResumeItems(getMounted().content, path, (items) => {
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
          const copied = editResumeItems(getMounted().content, path, (items) => {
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

  function addEntryField(section, sectionIndex, index, trigger) {
    const path = ["sections", sectionIndex, "entries", index];
    const key = entryKey(section, sectionIndex, index);
    const entry = path.reduce((v, k) => v[k], resumeData(getMounted().content));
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
              setResumeField(getMounted().content, [...path, field], entry[field] ?? ""),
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
  return { sectionContent };
}
