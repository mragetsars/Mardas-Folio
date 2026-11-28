import { spriteIcon } from "../frontend/js/ui/icons.mjs";

export function editorDialog(view, title, { returnFocus, hasDraft } = {}) {
  const fa = document.documentElement.lang.startsWith("fa");
  const dialog = document.createElement("dialog");
  dialog.className = "cm-editor-dialog";
  dialog.setAttribute("aria-label", title);
  const form = document.createElement("form");
  const header = document.createElement("header");
  const heading = document.createElement("h2");
  heading.textContent = title;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "icon-button";
  close.ariaLabel = fa ? "بستن" : "Close";
  close.append(spriteIcon("close"));
  close.addEventListener("click", requestClose);
  header.append(heading, close);
  const body = document.createElement("div");
  body.className = "cm-editor-dialog-body";
  const footer = document.createElement("footer");
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button secondary";
  cancel.textContent = fa ? "لغو" : "Cancel";
  cancel.addEventListener("click", requestClose);
  const apply = document.createElement("button");
  apply.type = "submit";
  apply.className = "button primary";
  apply.textContent = fa ? "اعمال" : "Apply";
  const dirty = document.createElement("output");
  dirty.className = "cm-editor-dirty";
  dirty.textContent = fa ? "تغییرات پیش‌نویس" : "Draft changes";
  dirty.hidden = true;
  const progress = document.createElement("output");
  progress.className = "cm-editor-progress";
  footer.append(dirty, progress, message, cancel, apply);
  let lastFocus;
  const confirmation = document.createElement("div");
  confirmation.className = "cm-editor-confirmation";
  confirmation.hidden = true;
  const warning = document.createElement("span");
  warning.setAttribute("role", "alert");
  const keep = document.createElement("button");
  keep.type = "button";
  keep.className = "button secondary";
  keep.textContent = fa ? "ادامهٔ ویرایش" : "Keep editing";
  keep.addEventListener("click", resume);
  const discard = document.createElement("button");
  discard.type = "button";
  discard.className = "button secondary cm-editor-discard";
  discard.textContent = fa ? "کنارگذاشتن پیش‌نویس" : "Discard draft";
  discard.addEventListener("click", () => dialog.close());
  confirmation.append(warning, keep, discard);
  if (hasDraft) footer.append(confirmation);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    requestClose();
  });

  function resume() {
    confirmation.hidden = true;
    delete footer.dataset.confirming;
    body.inert = false;
    (lastFocus?.isConnected ? lastFocus : cancel).focus({ preventScroll: true });
  }

  function requestClose() {
    if (!confirmation.hidden) {
      resume();
      return;
    }
    if (!hasDraft?.()) {
      dialog.close();
      return;
    }
    lastFocus = document.activeElement;
    confirmation.hidden = false;
    footer.dataset.confirming = "";
    body.inert = true;
    warning.textContent = fa ? "تغییرات پیش‌نویس کنار گذاشته شوند؟" : "Discard your draft changes?";
    keep.focus({ preventScroll: true });
  }
  form.append(header, body, footer);
  dialog.append(form);
  dialog.addEventListener("close", () => {
    dialog.remove();
    const target = returnFocus?.isConnected ? returnFocus : view.contentDOM;
    if (target.isConnected) target.focus({ preventScroll: true });
  });
  return {
    dialog,
    body,
    header,
    footer,
    dirty,
    progress,
    apply,
    message,
    open(submit) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (confirmation.hidden && submit() !== false) dialog.close();
      });
      document.body.append(dialog);
      dialog.showModal();
    },
  };
}
