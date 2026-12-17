const DOCUMENT_TABS = new Set(["frontmatter", "assets", "citations"]);
const PROJECT_TABS = new Set(["project", "book"]);
const NAVIGATION_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

export function createWorkspaceInspector({ root, onActivate }) {
  const tabs = [...root.querySelectorAll("[data-sidebar]")];
  const panels = [...root.querySelectorAll("[data-panel]")];
  let requested = "frontmatter";
  let selected = requested;
  let binding;

  function findTab(name) {
    return tabs.find((tab) => tab.dataset.sidebar === name);
  }

  function render({ hasDocument, markdown, projectOpen, projectMember }) {
    const independent = hasDocument && projectOpen && !projectMember;

    selected = requested;
    if (independent && PROJECT_TABS.has(requested)) {
      selected = markdown ? "frontmatter" : "problems";
    } else if (!hasDocument && (DOCUMENT_TABS.has(requested) || requested === "problems")) {
      selected = "project";
    } else if (!markdown && DOCUMENT_TABS.has(requested)) {
      selected = projectOpen && !independent ? "project" : "problems";
    }

    for (const tab of tabs) {
      const name = tab.dataset.sidebar;
      const active = name === selected;
      tab.disabled = PROJECT_TABS.has(name) ? independent : DOCUMENT_TABS.has(name) && !markdown;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    for (const panel of panels) {
      const active = panel.dataset.panel === selected;
      panel.classList.toggle("active", active);
      panel.setAttribute("aria-hidden", String(!active));
      panel.inert = !active;
    }
  }

  function navigate(event, tab) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !NAVIGATION_KEYS.has(event.key)
    )
      return;
    const enabled = tabs.filter((button) => !button.disabled);
    const index = enabled.indexOf(tab);
    if (index < 0) return;
    const rtl = root.ownerDocument.documentElement.dir === "rtl";
    const backward = event.key === "ArrowUp" || event.key === (rtl ? "ArrowRight" : "ArrowLeft");
    const next =
      {
        Home: enabled[0],
        End: enabled.at(-1),
      }[event.key] ?? enabled[(index + (backward ? -1 : 1) + enabled.length) % enabled.length];

    event.preventDefault();
    onActivate(next.dataset.sidebar);
    next.focus();
  }

  return {
    render,
    setRequested(name) {
      requested = name;
    },
    get selected() {
      return selected;
    },
    isAvailable: (name) => findTab(name)?.disabled === false,
    focusSelected: () => findTab(selected)?.focus({ preventScroll: true }),
    bind() {
      binding?.abort();
      binding = new AbortController();
      const { signal } = binding;
      for (const tab of tabs) {
        tab.addEventListener("click", () => onActivate(tab.dataset.sidebar), { signal });
        tab.addEventListener("keydown", (event) => navigate(event, tab), { signal });
      }
    },
  };
}
