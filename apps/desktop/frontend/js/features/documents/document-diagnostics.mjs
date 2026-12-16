import { validateDocumentText } from "../../adapters/authoring-api.mjs";
import { inlineDiagnosticsForDocument } from "../../core/diagnostics.mjs";

export function createDocumentDiagnostics({
  query: $,
  t,
  getLocale,
  readTarget,
  isMarkdownModel,
  projectDiagnostics,
  setInline,
  goToLine,
  openProjectFile,
  showProblems,
  toast,
  errorText,
}) {
  let generation = 0;
  let listeners;

  function render(model) {
    const entries = [
      ...(Array.isArray(model?.diagnostics)
        ? model.diagnostics.map((item) => ({ item, scope: "document" }))
        : []),
      ...(Array.isArray(model?.bibliographyDiagnostics)
        ? model.bibliographyDiagnostics.map((item) => ({ item, scope: "document" }))
        : []),
      ...projectDiagnostics().map((item) => ({ item, scope: "project" })),
    ];
    const seen = new Set();
    const distinct = entries.filter(({ item }) => {
      const key = JSON.stringify([item.code, item.path, item.line, item.column, item.message]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const diagnostics = distinct.map(({ item }) => item);
    setInline(inlineDiagnosticsForDocument(diagnostics, model));
    const count = new Intl.NumberFormat(getLocale()).format(diagnostics.length);
    $("#problem-count").textContent = count;
    $("#workspace-validate").disabled = !model || !isMarkdownModel(model);
    const status = $("#editor-problem-status");
    status.hidden = !model || !diagnostics.length;
    status.textContent = `${t("problems")} · ${count}`;
    const problemBadge = $("#sidebar-problem-badge");
    if (problemBadge) {
      problemBadge.textContent = diagnostics.length > 99 ? "99+" : String(diagnostics.length);
      problemBadge.classList.toggle("hidden", diagnostics.length === 0);
    }
    const list = $("#problem-list");
    const document = list.ownerDocument;
    list.replaceChildren();
    if (!diagnostics.length) {
      const pending =
        isMarkdownModel(model) && model?.validationContentVersion !== model?.contentVersion;
      const note = document.createElement("div");
      note.className = "tool-empty";
      note.textContent = t(pending ? "contentChecksPending" : "noProblems");
      list.append(note);
      return;
    }
    for (const { item: diagnostic, scope } of distinct) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tool-item problem-${diagnostic.severity || "info"}`;
      button.innerHTML = `<span class="level"></span><span></span>`;
      button.querySelector(".level").textContent = diagnostic.code || "!";
      const label =
        scope === "project" ? t("projectDiagnosticScope") : t("documentDiagnosticScope");
      button.querySelector("span:last-child").textContent = [
        label,
        diagnostic.path,
        diagnostic.message || String(diagnostic),
      ]
        .filter(Boolean)
        .join(" · ");
      if (scope === "project" && diagnostic.path) {
        button.addEventListener("click", () =>
          openProjectFile(diagnostic.path, {
            line: diagnostic.line || 1,
            column: diagnostic.column || 1,
          }),
        );
      } else if (diagnostic.line) {
        button.addEventListener("click", () => goToLine(diagnostic.line, diagnostic.column || 1));
      }
      list.append(button);
    }
  }

  async function validate() {
    const target = readTarget();
    if (!target || !isMarkdownModel(target.model)) return;
    const { model, current } = target;
    const revision = ++generation;
    const isCurrent = () => revision === generation && current();
    try {
      const result = await validateDocumentText({ path: model.path, content: model.content });
      if (!isCurrent()) return;
      model.diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
      model.validationContentVersion = model.contentVersion;
      render(model);
      showProblems();
      toast(t(result.ok ? "validMessage" : "invalidMessage"), result.ok ? "success" : "error");
    } catch (error) {
      if (isCurrent()) toast(errorText(error), "error");
    }
  }

  function documentChanged(model) {
    generation += 1;
    model.diagnostics = [];
    model.bibliographyDiagnostics = [];
    render(model);
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    $("#workspace-validate").addEventListener("click", validate, { signal });
    $("#editor-problem-status").addEventListener(
      "click",
      () => {
        showProblems();
        $("#sidebar-tab-problems").focus({ preventScroll: true });
      },
      { signal },
    );
  }

  return { render, validate, documentChanged, bind };
}
