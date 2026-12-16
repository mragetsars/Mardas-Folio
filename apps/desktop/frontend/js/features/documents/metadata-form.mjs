import { parseFrontMatter, upsertFrontMatter } from "../../core/markdown-analysis.mjs";

const metadataKeys = ["title", "subtitle", "author", "lang", "dir", "toc"];

function metadataFields(content) {
  const { fields, rawLines, present } = parseFrontMatter(content);
  const hasKey = (name) =>
    rawLines.some((line) => new RegExp(`^(?:${name}|"${name}"|'${name}'):`).test(line));
  const simple = Object.fromEntries(
    metadataKeys.map((key) => {
      const field = fields[key];
      const automatic = key === "lang" || key === "dir";
      const choices = key === "lang" ? ["fa", "en", "auto"] : ["rtl", "ltr", "auto"];
      const available =
        !(key === "author" && hasKey("authors")) &&
        (!hasKey(key) ||
          (key === "toc"
            ? typeof field === "boolean"
            : typeof field === "string" &&
              !/[\r\n]/.test(field) &&
              (!automatic || choices.includes(field))));
      const value =
        key === "toc" ? field === true : available ? (field ?? (automatic ? "auto" : "")) : "";
      return [key, { available, value }];
    }),
  );
  return { fields: simple, present };
}

export function createMetadataForm({
  query: $,
  getDocument,
  canEdit,
  applyContent,
  onConflict,
  openAdvanced,
}) {
  const form = $("#frontmatter-form");
  const drafts = new WeakMap();
  let listeners;

  function syncMetadataDraftStatus(model) {
    const hasDraft = Boolean(model && drafts.get(model)?.size);
    $("#metadata-draft-status").hidden = !hasDraft;
    $("#metadata-cancel").hidden = !hasDraft;
    $("#metadata-apply").disabled = !hasDraft || !canEdit();
  }

  function render(model) {
    const { fields, present } = metadataFields(model?.content || "");
    const draft = model && drafts.get(model);
    let structured = false;
    for (const key of metadataKeys) {
      const input = form.elements.namedItem(key);
      const { available, value } = fields[key];
      const pending = draft?.get(key)?.value ?? value;
      if (key === "toc") input.checked = pending === true;
      else input.value = pending;
      input.disabled = !canEdit() || !available;
      structured ||= !available;
    }
    $("#structured-metadata-note").hidden = !structured;
    $("#metadata-advanced").hidden = !present;
    syncMetadataDraftStatus(model);
  }

  function capture(event) {
    const model = getDocument();
    const input = event.target;
    const key = input.name;
    if (!model || input.disabled || !metadataKeys.includes(key)) return;
    const { value: current } = metadataFields(model.content).fields[key];
    const draft = drafts.get(model) ?? new Map();
    const baseline = draft.get(key)?.baseline ?? current;
    const value = key === "toc" ? input.checked : input.value;
    if (value === current) draft.delete(key);
    else draft.set(key, { baseline, value });
    drafts.set(model, draft);
    syncMetadataDraftStatus(model);
  }

  function commit(model) {
    const draft = model && drafts.get(model);
    if (!draft?.size) return true;
    const { fields } = metadataFields(model.content);
    let content = model.content;
    for (const [key, { baseline, value }] of draft) {
      if (
        !fields[key].available ||
        (fields[key].value !== baseline && fields[key].value !== value)
      ) {
        onConflict(model);
        return false;
      }
      if (fields[key].value !== value) content = upsertFrontMatter(content, key, value);
    }
    if (!applyContent(model, content)) return false;
    drafts.delete(model);
    if (model === getDocument()) render(model);
    return true;
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    form.addEventListener("input", capture, { signal });
    form.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        commit(getDocument());
      },
      { signal },
    );
    $("#metadata-cancel").addEventListener(
      "click",
      () => {
        const model = getDocument();
        if (!model) return;
        drafts.delete(model);
        render(model);
        form.elements.namedItem("title").focus();
      },
      { signal },
    );
    $("#metadata-advanced").addEventListener(
      "click",
      () => {
        const model = getDocument();
        if (model && commit(model)) openAdvanced(model);
      },
      { signal },
    );
  }

  return { render, commit, bind };
}
