import { createBookProject } from "../../adapters/book-api.mjs";
import { pickProjectDirectory } from "../../adapters/project-api.mjs";

export function createBookCreation({
  getLocale,
  getProjectGeneration,
  query: $,
  getModalManager,
  invalidateBookTaskForProjectChange,
  applyProjectPayload,
  onBookOpened = () => {},
  showView,
  activateSidebar,
  openProjectRelativeFile,
  t,
  toast,
  errorText,
}) {
  let form = null;
  let listeners;

  function folderNameFromTitle(value) {
    const normalized = String(value || "")
      .trim()
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    return normalized || "mardas-book";
  }

  function openNewBookModal({ stayInLibrary = false, returnFocus = null } = {}) {
    if (form) return;
    form = { stayInLibrary, pickerGeneration: 0, submitting: false };
    const titleInput = $("#book-project-title-input");
    const folderInput = $("#book-project-folder-input");
    const persian = getLocale() === "fa";
    titleInput.value = "";
    folderInput.value = "";
    folderInput.dataset.userEdited = "";
    $("#book-project-parent-input").value = "";
    $("#book-project-language").value = persian ? "fa-IR" : "en-US";
    $("#book-project-direction").value = persian ? "rtl" : "ltr";
    getModalManager().open($("#book-project-modal"), {
      initialFocus: "#book-project-title-input",
      returnFocus,
      onClose: () => {
        form = null;
        $("#book-project-form").reset();
        folderInput.dataset.userEdited = "";
        $("#book-project-form button[type='submit']").disabled = false;
      },
    });
  }

  function closeNewBookModal() {
    getModalManager().close($("#book-project-modal"));
  }

  async function chooseBookParent() {
    const draft = form;
    if (!draft || draft.submitting) return;
    const generation = ++draft.pickerGeneration;
    const current = () => form === draft && draft.pickerGeneration === generation;
    try {
      const path = await pickProjectDirectory();
      if (path && current()) $("#book-project-parent-input").value = path;
    } catch (error) {
      if (current()) toast(errorText(error), "error");
    }
  }

  async function submitNewBookProject(event) {
    event.preventDefault();
    const draft = form;
    if (!draft || draft.submitting) return;
    const title = $("#book-project-title-input").value.trim();
    const parentPath = $("#book-project-parent-input").value.trim();
    if (!title || !parentPath) {
      toast(t("chooseProjectLocation"), "warning");
      return;
    }
    const input = {
      title,
      parentPath,
      folderName: $("#book-project-folder-input").value.trim() || folderNameFromTitle(title),
      language: $("#book-project-language").value,
      direction: $("#book-project-direction").value,
    };
    const submit = $("#book-project-form button[type='submit']");
    draft.submitting = true;
    draft.pickerGeneration += 1;
    submit.disabled = true;
    let projectGeneration = getProjectGeneration();
    const current = () => form === draft && projectGeneration === getProjectGeneration();
    try {
      if (!draft.stayInLibrary) await invalidateBookTaskForProjectChange();
      if (!current()) return;
      const project = await createBookProject(input);
      if (!current()) return;
      if (!draft.stayInLibrary) applyProjectPayload(project);
      projectGeneration = getProjectGeneration();
      await onBookOpened(project);
      if (!current()) return;
      closeNewBookModal();
      if (!draft.stayInLibrary) {
        showView("workspace");
        activateSidebar("book", { reveal: false });
        const first = project.book?.chapters?.[0]?.path;
        if (first) await openProjectRelativeFile(first);
      }
      if (projectGeneration === getProjectGeneration()) toast(t("bookCreated"), "success");
    } catch (error) {
      if (current()) toast(errorText(error), "error");
    } finally {
      if (form === draft) {
        draft.submitting = false;
        submit.disabled = false;
      }
    }
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    const on = (selector, type, listener) =>
      $(selector).addEventListener(type, listener, { signal });
    const folder = $("#book-project-folder-input");
    on("#sidebar-new-book", "click", () => openNewBookModal());
    on("#book-project-form", "submit", submitNewBookProject);
    on("#cancel-book-project", "click", closeNewBookModal);
    on("#choose-book-parent", "click", chooseBookParent);
    on("#book-project-title-input", "input", (event) => {
      if (!folder.dataset.userEdited) folder.value = folderNameFromTitle(event.target.value);
    });
    on("#book-project-folder-input", "input", () => {
      folder.dataset.userEdited = folder.value ? "true" : "";
    });
  }

  return { bind, openNewBookModal };
}
