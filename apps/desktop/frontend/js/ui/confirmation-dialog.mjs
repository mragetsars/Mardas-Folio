/** Present one decision. Dismissal leaves the caller with the safe answer. */
export function presentConfirmation(
  modal,
  manager,
  { title, message = "", confirmLabel, alternateLabel, danger = false },
) {
  if (!modal || !manager) return Promise.resolve(false);
  const heading = modal.querySelector("#confirm-title");
  const description = modal.querySelector("#confirm-message");
  const accept = modal.querySelector("#confirm-accept");
  const cancel = modal.querySelector("#confirm-cancel");
  const alternate = modal.querySelector("#confirm-alternate");
  if (!heading || !description || !accept || !cancel || !alternate) return Promise.resolve(false);

  heading.textContent = String(title || "");
  description.textContent = String(message || "");
  alternate.hidden = !alternateLabel;
  alternate.textContent = alternateLabel || "";
  accept.textContent = String(confirmLabel);
  accept.classList.toggle("danger", Boolean(danger));
  accept.classList.toggle("primary", !danger);

  return new Promise((resolve) => {
    let answer = false;
    const listeners = new AbortController();
    const { signal } = listeners;
    const finish = (value) => {
      answer = value;
      manager.close(modal);
    };
    accept.addEventListener("click", () => finish(true), { signal });
    cancel.addEventListener("click", () => finish(false), { signal });
    alternate.addEventListener("click", () => finish("alternate"), { signal });
    manager.open(modal, {
      initialFocus: cancel,
      onClose: () => {
        listeners.abort();
        alternate.hidden = true;
        resolve(answer);
      },
    });
  });
}
