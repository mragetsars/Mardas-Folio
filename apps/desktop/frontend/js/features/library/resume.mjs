import { updateResumeFields } from "../documents/json-source.mjs";
import {
  editResumeItems,
  isVersionedResume,
  resumeData,
  setResumeField,
} from "../documents/resume-source.mjs";
import { enableDialogBackdrop } from "../../ui/dialog-backdrop.mjs";
import { element } from "./objects.mjs";

const sectionLabels = {
  work: ["Experience", "سوابق کاری"],
  education: ["Education", "تحصیلات"],
  skills: ["Skills", "مهارت‌ها"],
  languages: ["Languages", "زبان‌ها"],
  projects: ["Projects", "پروژه‌ها"],
  certificates: ["Certifications", "گواهی‌ها"],
  licenses: ["Licenses", "مجوزها"],
  awards: ["Awards", "افتخارات"],
  publications: ["Publications", "انتشارات"],
  research: ["Research", "پژوهش"],
  volunteer: ["Volunteer experience", "فعالیت داوطلبانه"],
  teaching: ["Teaching experience", "سوابق تدریس"],
  memberships: ["Memberships", "عضویت‌ها"],
  courses: ["Courses and training", "دوره‌ها و آموزش‌ها"],
  references: ["References", "معرف‌ها"],
  custom: ["Custom section", "بخش دلخواه"],
};
const labels = {
  personal: ["Personal details", "اطلاعات شخصی"],
  lang: ["Document language", "زبان سند"],
  phone: ["Phone", "تلفن"],
  url: ["Website or link", "وب‌سایت یا پیوند"],
  location: ["Location", "موقعیت مکانی"],
  section: ["Section", "بخش"],
  sectionTitle: ["Section heading", "عنوان بخش"],
  addSection: ["Add section", "افزودن بخش"],
  removeSection: ["Remove section", "حذف بخش"],
  entry: ["Entry", "مورد"],
  addEntry: ["Add entry", "افزودن مورد"],
  removeEntry: ["Remove entry", "حذف مورد"],
  up: ["Move earlier", "انتقال به قبل"],
  down: ["Move later", "انتقال به بعد"],
  title: ["Title", "عنوان"],
  organization: ["Organization", "سازمان"],
  subtitle: ["Specialization or level", "زمینه یا سطح"],
  startDate: [
    "Start date (YYYY, YYYY-MM or YYYY-MM-DD)",
    "تاریخ شروع (YYYY، YYYY-MM یا YYYY-MM-DD)",
  ],
  endDate: ["End date (YYYY, YYYY-MM or YYYY-MM-DD)", "تاریخ پایان (YYYY، YYYY-MM یا YYYY-MM-DD)"],
  summary: ["Description", "شرح"],
  highlights: ["Highlights, one per line", "دستاوردها، هرکدام در یک سطر"],
  keywords: ["Keywords, one per line", "کلیدواژه‌ها، هرکدام در یک سطر"],
  current: ["Ongoing", "در جریان"],
  publish: ["Show section in output", "نمایش بخش در خروجی"],
  template: ["Publication template", "قالب انتشار"],
  minimal: ["Minimal", "ساده"],
  professional: ["Professional", "حرفه‌ای"],
  classic: ["Classic (centered, serif)", "کلاسیک (وسط‌چین، با سریف)"],
  modern: ["Modern (accent color)", "مدرن (رنگ تأکیدی)"],
  compact: ["Compact (dense)", "فشرده (متراکم)"],
  ats: ["Plain for applicant-tracking systems (ATS)", "ساده برای سامانه‌های ردیابی متقاضی (ATS)"],
  fit: ["Page fit", "برازش صفحه"],
  fitNone: ["Flow across as many pages as needed", "ادامه در هر تعداد صفحهٔ لازم"],
  fitOnePage: [
    "Try one page in PDF (8 pt minimum)",
    "تلاش برای یک صفحه در PDF (حداقل ۸ پوینت)",
  ],
  fitHelp: [
    "If the résumé still needs more room at 8 pt, PDF continues on additional pages. HTML and LaTeX use the template’s normal size.",
    "اگر رزومه با اندازهٔ ۸ پوینت هم به فضای بیشتری نیاز داشته باشد، PDF در صفحه‌های بعد ادامه می‌یابد. HTML و LaTeX از اندازهٔ عادی قالب استفاده می‌کنند.",
  ],
  pageNumbers: ["Page numbers", "شمارهٔ صفحه"],
  pageNumbersAuto: ["Only when there are several pages", "فقط وقتی چند صفحه است"],
  pageNumbersAlways: ["Always", "همیشه"],
  pageNumbersNever: ["Never", "هرگز"],
  malformed: [
    "Correct the résumé structure in JSON source to edit these fields.",
    "برای ویرایش این فیلدها ساختار رزومه را در منبع JSON اصلاح کنید.",
  ],
};

export function updateBasics(source, values) {
  return resumeData(source) ? updateResumeFields(source, values) : null;
}

function labelControl(label, control) {
  const field = element("label", "wide");
  field.append(element("span", "", label), control);
  return field;
}

function textControl(label, value, change, { multiline = false, lines = false, pattern } = {}) {
  const input = element(multiline || lines ? "textarea" : "input");
  input.dir = "auto";
  if (lines && Array.isArray(value) && value.every((item) => typeof item === "string"))
    input.value = value.join("\n");
  else if (typeof value === "string") input.value = value;
  else if (value !== undefined) input.disabled = true;
  if (pattern) input.pattern = pattern;
  input.addEventListener("change", () => {
    change(lines ? input.value.split(/\r?\n/).filter((line) => line.trim()) : input.value);
  });
  return labelControl(label, input);
}

function selectControl(label, choices, value, change) {
  const select = element("select");
  for (const [option, text] of choices) {
    const node = element("option", "", text);
    node.value = option;
    select.append(node);
  }
  select.value = String(value);
  select.addEventListener("change", () => change(select.value));
  return labelControl(label, select);
}

function checkbox(label, checked, change) {
  const input = element("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => change(input.checked));
  const field = element("label", "library-checkbox");
  field.append(input, element("span", "", label));
  return field;
}

function button(text, click, disabled = false) {
  const result = element("button", "library-action", text);
  result.type = "button";
  result.disabled = disabled;
  result.addEventListener("click", click);
  return result;
}

export const RESUME_TEMPLATES = ["minimal", "professional", "classic", "modern", "compact", "ats"];
const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const datePattern = "[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?";

export function editResume(model, t, apply, restore) {
  const source = model.content;
  let draft = source;
  let sectionIndex = 0;
  let entryIndex = 0;
  const data = resumeData(source);
  const versioned = isVersionedResume(data);
  const language = Number(document.documentElement.lang.startsWith("fa"));
  const local = (key) => labels[key][language];
  const sectionName = (section) =>
    section.title || sectionLabels[section.kind]?.[language] || local("section");
  const dialog = element("dialog", "library-form"),
    form = element("form");
  const title = element("h2", "", t("shelfResumeFields"));
  title.id = "resume-fields-heading";
  dialog.setAttribute("aria-labelledby", title.id);
  const body = element("div", "library-form-fields");
  const sectionsHost = element("div", "wide library-form-fields");
  const error = element("p", "library-form-error");
  error.setAttribute("role", "alert");
  const submit = element("button", "button primary", t("shelfApply"));
  submit.type = "submit";
  submit.disabled = !data;

  function applyDraft(value) {
    if (value === null || !resumeData(value)) {
      error.textContent = local("malformed");
      submit.disabled = true;
      return false;
    }
    draft = value;
    error.textContent = "";
    submit.disabled = false;
    return true;
  }
  function change(path, value) {
    return applyDraft(setResumeField(draft, path, value));
  }
  function publication(key, value) {
    const current = resumeData(draft).publication;
    if (current === undefined) return change(["publication"], { [key]: value });
    return change(["publication", key], value);
  }
  function listEdit(path, edit) {
    return applyDraft(editResumeItems(draft, path, edit));
  }
  function listActions(path, index, length, setIndex, removeLabel, afterRemove) {
    const box = element("div", "wide library-form-actions");
    const move = (offset) => {
      if (
        listEdit(path, (items) => {
          items.splice(index + offset, 0, items.splice(index, 1)[0]);
          return items;
        })
      )
        setIndex(index + offset);
    };
    box.append(
      button(local("up"), () => move(-1), index === 0),
      button(local("down"), () => move(1), index + 1 >= length),
      button(removeLabel, () => {
        if (
          listEdit(path, (items) => {
            items.splice(index, 1);
            return items;
          })
        ) {
          afterRemove?.();
          setIndex(Math.max(0, Math.min(index, length - 2)));
        }
      }),
    );
    return box;
  }
  function drawSections(focus) {
    const profile = resumeData(draft);
    const sections = profile.sections ?? [];
    sectionsHost.replaceChildren();
    if (!Array.isArray(sections) || sections.some((section) => !isObject(section))) {
      sectionsHost.append(element("p", "wide", local("malformed")));
      return;
    }
    const addSection = button(
      local("addSection"),
      () => {
        const section = { id: crypto.randomUUID(), kind: "work", entries: [] };
        if (listEdit(["sections"], (items) => [...items, JSON.stringify(section)])) {
          sectionIndex = sections.length;
          entryIndex = 0;
          drawSections("section");
        }
      },
      sections.length >= 100,
    );
    const selectSection = (index) => {
      sectionIndex = Number(index);
      entryIndex = 0;
      drawSections("section");
    };
    const section = sections[sectionIndex];
    if (!section) {
      sectionsHost.append(addSection);
      if (focus) addSection.focus();
      return;
    }
    const selector = selectControl(
      local("section"),
      sections.map((item, index) => [index, sectionName(item)]),
      sectionIndex,
      selectSection,
    );
    sectionsHost.append(selector, addSection);
    const path = ["sections", sectionIndex];
    const choices = Object.entries(sectionLabels).map(([key, names]) => [key, names[language]]);
    sectionsHost.append(
      selectControl(local("section"), choices, section.kind, (kind) => {
        if (!change([...path, "kind"], kind)) return;
        if (kind === "custom" && !resumeData(draft).sections[sectionIndex].title)
          change([...path, "title"], sectionLabels.custom[language]);
        drawSections("section");
      }),
    );
    sectionsHost.append(
      textControl(local("sectionTitle"), section.title, (value) => {
        if (change([...path, "title"], value))
          selector.querySelector("select").options[sectionIndex].textContent = sectionName({
            ...section,
            title: value,
          });
      }),
    );
    const hidden = Array.isArray(profile.publication?.hiddenSections)
      ? profile.publication.hiddenSections
      : [];
    if (typeof section.id === "string") {
      sectionsHost.append(
        checkbox(local("publish"), !hidden.includes(section.id), (visible) => {
          const latest = resumeData(draft).publication?.hiddenSections ?? [];
          if (!Array.isArray(latest)) {
            applyDraft(null);
            return;
          }
          publication(
            "hiddenSections",
            visible ? latest.filter((id) => id !== section.id) : [...latest, section.id],
          );
        }),
      );
    }
    sectionsHost.append(
      listActions(
        ["sections"],
        sectionIndex,
        sections.length,
        selectSection,
        local("removeSection"),
        () => {
          const latest = resumeData(draft).publication?.hiddenSections;
          if (Array.isArray(latest) && latest.includes(section.id))
            publication(
              "hiddenSections",
              latest.filter((id) => id !== section.id),
            );
        },
      ),
    );
    if (focus === "section") selector.querySelector("select").focus();

    const entries = section.entries ?? [];
    if (!Array.isArray(entries) || entries.some((entry) => !isObject(entry))) {
      sectionsHost.append(element("p", "wide", local("malformed")));
      return;
    }
    const entriesPath = [...path, "entries"];
    const selectEntry = (index) => {
      entryIndex = Number(index);
      drawSections("entry");
    };
    const addEntry = button(
      local("addEntry"),
      () => {
        if (listEdit(entriesPath, (items) => [...items, '{"title": ""}']))
          selectEntry(entries.length);
      },
      sections.reduce(
        (count, item) => count + (Array.isArray(item.entries) ? item.entries.length : 0),
        0,
      ) >= 1000,
    );
    sectionsHost.append(addEntry);
    const entry = entries[entryIndex];
    if (!entry) {
      if (focus === "entry") addEntry.focus();
      return;
    }
    const entrySelector = selectControl(
      local("entry"),
      entries.map((item, index) => [index, item.title || `${local("entry")} ${index + 1}`]),
      entryIndex,
      selectEntry,
    );
    sectionsHost.append(entrySelector);
    for (const key of [
      "title",
      "organization",
      "subtitle",
      "location",
      "startDate",
      "endDate",
      "summary",
      "highlights",
      "keywords",
      "url",
    ]) {
      const options = {
        multiline: key === "summary",
        lines: key === "highlights" || key === "keywords",
        pattern: key.endsWith("Date") ? datePattern : undefined,
      };
      sectionsHost.append(
        textControl(
          local(key),
          entry[key],
          (value) => {
            if (change([...entriesPath, entryIndex, key], value) && key === "title")
              entrySelector.querySelector("select").options[entryIndex].textContent =
                value || `${local("entry")} ${entryIndex + 1}`;
          },
          options,
        ),
      );
    }
    sectionsHost.append(
      checkbox(local("current"), entry.current === true, (value) =>
        change([...entriesPath, entryIndex, "current"], value),
      ),
    );
    sectionsHost.append(
      listActions(entriesPath, entryIndex, entries.length, selectEntry, local("removeEntry")),
    );
    if (focus === "entry") entrySelector.querySelector("select").focus();
  }

  if (data) {
    const fields = ["name", "label", "email", "phone", "url", "location", "summary"];
    const personal = element("details", "wide");
    const group = element("div", "library-form-fields");
    personal.open = true;
    personal.append(element("summary", "", local("personal")), group);
    for (const key of fields) {
      const label = ["name", "label", "email", "summary"].includes(key)
        ? t("resume" + key)
        : local(key);
      group.append(
        textControl(label, data.basics[key], (value) => change(["basics", key], value), {
          multiline: key === "summary",
        }),
      );
    }
    group.append(
      textControl(local("lang"), data.lang, (value) => change(["lang"], value), {
        pattern: "[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*",
      }),
    );
    body.append(personal);
    if (versioned) {
      const template = data.publication?.template || "minimal";
      const fit = selectControl(
        local("fit"),
        [
          ["none", local("fitNone")],
          ["one-page", local("fitOnePage")],
        ],
        data.publication?.fit || "none",
        (value) => publication("fit", value),
      );
      const fitHelp = element("small", "", local("fitHelp"));
      fitHelp.id = "resume-fit-help";
      fit.querySelector("select").setAttribute("aria-describedby", fitHelp.id);
      fit.append(fitHelp);
      body.append(
        selectControl(
          local("template"),
          RESUME_TEMPLATES.map((name) => [name, local(name)]),
          template,
          (value) => publication("template", value),
        ),
        fit,
        selectControl(
          local("pageNumbers"),
          [
            ["auto", local("pageNumbersAuto")],
            ["always", local("pageNumbersAlways")],
            ["never", local("pageNumbersNever")],
          ],
          data.publication?.pageNumbers || (template === "ats" ? "never" : "auto"),
          (value) => publication("pageNumbers", value),
        ),
      );
      body.append(sectionsHost);
      drawSections();
    }
  } else error.textContent = t("shelfResumeInvalid");
  const cancel = button(t("cancel"), () => dialog.close());
  const actions = element("div", "library-form-actions");
  actions.append(cancel, submit);
  form.append(title, body, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      restore();
    },
    { once: true },
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (model.content !== source || (draft !== source && !apply(draft))) {
      error.textContent = t("shelfResumeChanged");
      return;
    }
    dialog.close();
  });
  enableDialogBackdrop(dialog);
  dialog.showModal();
}
