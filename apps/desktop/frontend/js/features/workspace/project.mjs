import { openProject, pickProjectDirectory, refreshProject } from "../../adapters/project-api.mjs";
import { pathKey } from "../../core/documents.mjs";

export function createProjectWorkspace({
  getProject,
  getProjectGeneration,
  search,
  query: $,
  activeDocument,
  beginDocumentActivation,
  openProjectRelativeFile,
  invalidateBookTaskForProjectChange,
  applyProjectPayload,
  onBookOpened = () => {},
  renderFileNavigator,
  showView,
  activateSidebar,
  closeCompactDrawer,
  setTruncatableText,
  t,
  toast,
  errorText,
}) {
  let pickerGeneration = 0;
  let openingGeneration = 0;
  let listeners;

  async function chooseProjectDirectory() {
    const generation = ++pickerGeneration;
    const projectSequence = openingGeneration;
    const projectIdentity = pathKey(getProject()?.path);
    const current = () =>
      generation === pickerGeneration &&
      projectSequence === openingGeneration &&
      projectIdentity === pathKey(getProject()?.path);
    const path = await pickProjectDirectory().catch((error) => {
      if (current()) toast(errorText(error), "error");
      return null;
    });
    if (!path || !current()) return;
    try {
      await loadProject(path);
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  async function loadProject(
    path,
    {
      announce = true,
      openFirstChapter = true,
      requireBook = false,
      background = false,
      revealSidebar = true,
    } = {},
  ) {
    const previousProjectPath = getProject()?.path || null;
    const activationIsCurrent = beginDocumentActivation();
    const sequence = ++openingGeneration;
    let projectGeneration = getProjectGeneration();
    const current = () =>
      sequence === openingGeneration && projectGeneration === getProjectGeneration();
    try {
      const handoff =
        pathKey(path) !== pathKey(previousProjectPath)
          ? invalidateBookTaskForProjectChange()
          : null;
      await Promise.all([search.cancel({ announce: false }), handoff]);
      if (!current()) return null;
      const payload = await openProject(path);
      if (!current()) return null;
      const project = payload.project || payload;
      const book = payload.book || project.book;
      if (requireBook && !book) return null;
      applyProjectPayload(payload);
      projectGeneration = getProjectGeneration();
      if (announce && book) await onBookOpened({ ...project, book });
      if (!current()) return null;
      if (background || !activationIsCurrent()) return payload;
      showView("workspace");
      activateSidebar("project", { reveal: revealSidebar });
      if (announce) toast(t("projectOpened"), "success");
      const firstChapter = book?.chapters?.[0]?.path;
      const switchedProject = pathKey(previousProjectPath) !== pathKey(project.path);
      if (openFirstChapter && firstChapter && (!activeDocument() || switchedProject)) {
        await openProjectRelativeFile(firstChapter);
      }
      return payload;
    } catch (error) {
      if (current()) throw error;
      return null;
    }
  }

  async function refreshActiveProject() {
    const projectPath = getProject()?.path;
    if (!projectPath) {
      await chooseProjectDirectory();
      return;
    }
    const sequence = ++openingGeneration;
    const projectGeneration = getProjectGeneration();
    const current = () =>
      sequence === openingGeneration && projectGeneration === getProjectGeneration();
    try {
      await search.cancel({ announce: false });
      if (!current()) return;
      const payload = await refreshProject(projectPath);
      if (!current()) return;
      applyProjectPayload(payload);
      toast(t("projectRefreshed"), "success");
    } catch (error) {
      if (current()) toast(errorText(error), "error");
    }
  }

  function invalidateOpening() {
    openingGeneration += 1;
  }

  function openProjectSettings() {
    const config = getProject()?.config;
    if (config) return openProjectRelativeFile(config);
  }

  function renderProjectWorkspace() {
    renderFileNavigator();
    const empty = $("#project-empty");
    const tools = $("#project-tools");
    const list = $("#project-file-tree");
    const section = $("#navigator-project-section");
    const defaults = $("#project-open-settings");
    if (!empty || !tools || !list || !section) return;
    const project = getProject();
    $("#refresh-project").hidden = !project;
    $("#close-project").hidden = !project;
    empty.classList.toggle("hidden", Boolean(project));
    tools.classList.toggle("hidden", !project);
    section.classList.toggle("hidden", !project);
    list.replaceChildren();
    if (defaults) {
      defaults.disabled = !project?.config;
      defaults.onclick = project?.config ? openProjectSettings : null;
    }
    if (!project) {
      setTruncatableText($("#navigator-project-name"), "");
      return;
    }
    setTruncatableText($("#navigator-project-name"), project.name || t("projectWorkspace"));
    setTruncatableText($("#project-name"), project.name || t("projectWorkspace"));
    setTruncatableText($("#project-path"), project.path || "");
    const files = Array.isArray(project.files) ? project.files : [];
    for (const file of files) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tool-item navigator-project-file";
      button.dataset.kind = file.kind || "text";
      button.dataset.projectPath = file.path;
      button.innerHTML = `<span></span>`;
      button.querySelector("span").textContent = file.chapter_title
        ? `${file.chapter_title} — ${file.path}`
        : file.path;
      button.title = file.path;
      button.dir = "auto";
      const current = activeDocument();
      const selected =
        current?.projectPath === project.path && current?.projectRelativePath === file.path;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-current", selected ? "page" : "false");
      if (["markdown", "text", "config", "toml", "bibliography", "json"].includes(file.kind)) {
        button.addEventListener("click", async () => {
          await openProjectRelativeFile(file.path);
          closeCompactDrawer("files");
        });
      } else {
        button.disabled = true;
        button.title = `${file.path}\n${t("unsupportedProjectFile")}`;
      }
      list.append(button);
    }
  }

  function bind(closeProject) {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    const on = (selector, type, listener) =>
      $(selector)?.addEventListener(type, listener, { signal });
    on("#navigator-open-project", "click", chooseProjectDirectory);
    on("#sidebar-open-project", "click", chooseProjectDirectory);
    on("#refresh-project", "click", refreshActiveProject);
    on("#close-project", "click", closeProject);
    on("#close-book-project", "click", closeProject);
    search.bind(signal);
  }

  return {
    bind,
    chooseProjectDirectory,
    loadProject,
    refreshActiveProject,
    renderProjectWorkspace,
    openProjectSettings,
    invalidateOpening,
  };
}
