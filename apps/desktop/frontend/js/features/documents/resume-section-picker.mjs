import { isObject, text, list, node, searchKey } from "./resume-elements.mjs";
import { resumeSectionPresets, resumeCustomPresets } from "./resume-definitions.mjs";
import { resumeData } from "./resume-source.mjs";

export function createResumeSectionPicker({
  getMounted,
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
}) {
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

  function entryTitle(entry) {
    const title =
      text(entry.title) || text(entry.organization) || text(entry.summary) || local("draftEntry");
    const line = title.trim().split("\n", 1)[0];
    const chars = Array.from(line);
    return chars.length > 52 ? chars.slice(0, 51).join("").trimEnd() + "…" : line;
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
    const currentData = resumeData(getMounted().content);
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
  return { blankEntry, addSection, outline };
}
