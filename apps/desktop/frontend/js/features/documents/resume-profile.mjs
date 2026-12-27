import { isObject, text, list, node, focusKey } from "./resume-elements.mjs";
import {
  removeResumeField,
  setResumeField,
  isResumeLink,
  resumeData,
  editResumeItems,
} from "./resume-source.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { sectionLabels } from "./resume-definitions.mjs";

export function createResumeProfile({
  getMounted,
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
}) {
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
          () => complete(removeResumeField(getMounted().content, path), "pane-profile"),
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
            () => complete(setResumeField(getMounted().content, [...path, "url"], ""), urlKey),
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
                  setResumeField(getMounted().content, [...path, "hidden"], !item.hidden),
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
    const basics = resumeData(getMounted().content).basics;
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
        run: () => complete(setResumeField(getMounted().content, ["basics", field], ""), field),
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
            complete(
              setResumeField(getMounted().content, ["basics", "location", field], ""),
              field,
            ),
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
                  editResumeItems(getMounted().content, [kind], (items) => {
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
  return { profile, inlineUrl, legacySections };
}
