import { cancelSidecarRequest, startProjectSearch } from "../../adapters/project-api.mjs";

export function createProjectSearch({
  query: $,
  getProjectPath,
  captureProjectContext,
  projectContextIsCurrent,
  openProjectRelativeFile,
  setTruncatableText,
  t,
  toast,
  errorText,
  errorPayload,
}) {
  let activeRequestId = null;
  let generation = 0;

  function localizedText(key, element = document.createElement("span")) {
    element.dataset.i18n = key;
    element.textContent = t(key);
    return element;
  }

  function renderProjectSearchResults(result) {
    const list = $("#project-search-results");
    list.replaceChildren();
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    if (!matches.length) {
      const empty = document.createElement("div");
      empty.className = "tool-empty";
      list.append(localizedText("noSearchResults", empty));
    }
    for (const match of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tool-item";
      button.innerHTML = `<span class="match-location"></span><span class="match-preview"></span>`;
      button.querySelector(".match-location").textContent =
        `${match.path}:${match.line}:${match.column}`;
      setTruncatableText(button.querySelector(".match-preview"), match.preview || "");
      button.addEventListener("click", () =>
        openProjectRelativeFile(match.path, { line: match.line, column: match.column }),
      );
      list.append(button);
    }
    if (result?.truncated) {
      const notice = document.createElement("div");
      notice.className = "tool-empty search-limit-notice";
      list.append(localizedText("searchResultsLimited", notice));
    }
    if (Number(result?.truncated_lines) > 0) {
      const notice = document.createElement("div");
      notice.className = "tool-empty search-limit-notice";
      notice.append(
        localizedText("regexLongLineLimit"),
        ` ${result.regex_line_limit || 2000} · `,
        localizedText("regexLimitedLines"),
        `: ${result.truncated_lines}. `,
        localizedText("useLiteralSearch"),
      );
      list.append(notice);
    }
  }

  function renderButton() {
    const button = $("#run-project-search");
    if (!button) return;
    if (activeRequestId) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
    button.dataset.state = activeRequestId ? "running" : "idle";
    button.textContent = t(activeRequestId ? "cancelSearch" : "find");
  }

  async function cancel({ announce = true } = {}) {
    const requestId = activeRequestId;
    const cancelledGeneration = ++generation;
    activeRequestId = null;
    renderButton();
    if (!requestId) return false;
    try {
      await cancelSidecarRequest(requestId);
    } catch {
      // A request that already completed no longer needs cancellation.
    }
    if (announce && generation === cancelledGeneration) toast(t("searchCancelled"), "info");
    return true;
  }

  function clear() {
    $("#project-search-results")?.replaceChildren();
    return cancel({ announce: false });
  }

  async function searchProject() {
    if (activeRequestId) {
      await cancel();
      return;
    }
    const projectPath = getProjectPath();
    const query = $("#project-search-query").value.trim();
    if (!projectPath || !query) {
      renderProjectSearchResults({ matches: [] });
      return;
    }

    const context = captureProjectContext();
    const sequence = ++generation;
    const current = () => sequence === generation && projectContextIsCurrent(context);
    const task = startProjectSearch({
      projectPath,
      query,
      regex: $("#project-search-regex").checked,
      caseSensitive: $("#project-search-case").checked,
      maxResults: 200,
    });
    activeRequestId = task.requestId;
    renderButton();
    try {
      const result = await task.promise;
      if (current()) renderProjectSearchResults(result);
    } catch (error) {
      if (!current()) return;
      const payload = errorPayload(error);
      const applicationCode = payload?.application_code || payload?.data?.application_code;
      if (applicationCode !== "MARDAS-JOB-CANCELLED") toast(errorText(error), "error");
    } finally {
      if (sequence === generation) {
        activeRequestId = null;
        renderButton();
      }
    }
  }

  function bind(signal) {
    $("#run-project-search")?.addEventListener("click", searchProject, { signal });
    $("#project-search-query")?.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          searchProject();
        }
      },
      { signal },
    );
  }

  return { bind, cancel, clear, isBusy: () => Boolean(activeRequestId), renderButton };
}
