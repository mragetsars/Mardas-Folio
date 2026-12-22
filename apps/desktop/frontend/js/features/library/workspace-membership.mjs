/** Connect workspace membership controls to the Library catalogue. */
export function createWorkspaceLibraryMembership({
  button,
  menu,
  activeDocument,
  entryFor,
  manage,
  remove,
  onChange,
  t,
}) {
  const summary = menu.querySelector("summary");
  const manageButton = menu.querySelector("#workspace-library-manage");
  const removeButton = menu.querySelector("#workspace-library-remove");
  let binding;

  function render() {
    const model = activeDocument();
    const member = Boolean(model && entryFor(model));
    const label = t(member ? "libraryMemberHelp" : "libraryAdd");
    button.dataset.member = String(member);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.disabled = !model;
    manageButton.querySelector("span").textContent = t(member ? "libraryEdit" : "libraryAdd");
    manageButton.disabled = !model;
    removeButton.hidden = !member;
  }

  function openFrom(trigger) {
    const model = activeDocument();
    menu.open = false;
    if (!model) return;
    manage(model, {
      restore: () => trigger.focus(),
      done: (outcome) => {
        const message = { added: "libraryAdded", removed: "shelfRemoved" }[outcome];
        onChange(message || "libraryUpdated");
      },
    });
  }

  async function removeEntry() {
    const model = activeDocument();
    menu.open = false;
    if (!model || !(await remove(model))) return;
    onChange("shelfRemoved");
    summary.focus();
  }

  function bind() {
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    button.addEventListener("click", () => openFrom(button), { signal });
    manageButton.addEventListener("click", () => openFrom(summary), { signal });
    removeButton.addEventListener("click", () => void removeEntry(), { signal });
  }

  return {
    bind,
    render,
    get label() {
      return button.getAttribute("aria-label");
    },
    open: () => openFrom(button),
  };
}
