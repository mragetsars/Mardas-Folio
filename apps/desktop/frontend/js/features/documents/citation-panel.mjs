import { extractCitationKeys } from "../../core/markdown-analysis.mjs";
import { setTruncatableText } from "../../ui/truncatable-text.mjs";

export function createCitationPanel({
  projectSession,
  $,
  t,
  insertAtCursor,
  bibliographyRequests,
}) {
  function renderCitations(model) {
    const used = extractCitationKeys(model?.content || "");
    if (projectSession.contains(model)) {
      renderBibliographyEntries(used);
      return;
    }
    const entries =
      model?.citationContentVersion === model?.contentVersion ? model?.citationEntries || [] : [];
    const entryKeys = entries
      .map((entry) => entry.key || entry.id || entry.citation_key)
      .filter(Boolean);
    const keys = [...new Set([...used, ...entryKeys])].sort((a, b) =>
      String(a).localeCompare(String(b)),
    );
    $("#citation-count").textContent = String(keys.length);
    const list = $("#citation-list");
    list.replaceChildren();
    if (!keys.length) {
      list.innerHTML = `<div class="tool-empty">${t("noCitations")}</div>`;
      return;
    }
    for (const key of keys) {
      const button = document.createElement("button");
      button.className = "tool-item";
      button.type = "button";
      button.innerHTML = `<span class="citation-key"></span><small></small>`;
      button.querySelector(".citation-key").textContent = `@${key}`;
      button.querySelector("small").textContent = t(
        used.includes(key) ? "cited" : "bibliographyLibrary",
      );
      button.addEventListener("click", () => insertAtCursor(`[@${key}]`));
      list.append(button);
    }
  }

  function bibliographyEntryAuthors(entry) {
    const authors = Array.isArray(entry?.authors) ? entry.authors : [];
    return authors
      .map((author) => author.display || [author.family, author.given].filter(Boolean).join(", "))
      .filter(Boolean)
      .join("; ");
  }

  function renderBibliographyEntries(usedKeys = []) {
    const { entries } = bibliographyRequests;
    const list = $("#citation-list");
    list.replaceChildren();
    $("#citation-count").textContent = String(entries.length);
    if (!entries.length) {
      list.innerHTML = `<div class="tool-empty">${t("noBibliography")}</div>`;
      return;
    }
    for (const entry of entries) {
      const key = entry.key || entry.id;
      if (!key) continue;
      const cited = usedKeys.includes(key);
      const row = document.createElement("div");
      row.className = "tool-item citation-entry";
      row.dataset.cited = String(cited);
      row.innerHTML = `<span class="citation-key"></span><span class="citation-body"><strong></strong><small></small></span><span class="citation-state"></span><button class="citation-insert" type="button"></button>`;
      row.querySelector(".citation-key").textContent = `@${key}`;
      setTruncatableText(row.querySelector("strong"), entry.title || key);
      row.querySelector("small").textContent = [bibliographyEntryAuthors(entry), entry.year]
        .filter(Boolean)
        .join(" · ");
      row.querySelector(".citation-state").textContent = t(cited ? "cited" : "uncited");
      const insert = row.querySelector(".citation-insert");
      insert.textContent = t("insert");
      insert.title = t("insertCitation");
      insert.addEventListener("click", () => insertAtCursor(`[@${key}]`));
      list.append(row);
    }
  }
  return { renderCitations, renderBibliographyEntries };
}
