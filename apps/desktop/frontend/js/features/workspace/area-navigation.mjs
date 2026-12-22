/** Own area visibility, the Studio return location and the lifetime of each visit. */
export function createAreaNavigation({
  root,
  canNavigate,
  openStudio,
  beforeShow,
  onLeave,
  afterShow,
  onNavigate,
  focusLibraryStart,
}) {
  const { body } = root;
  let generation = 0;
  let returnArea = "library";
  let binding;

  function capture() {
    const visit = generation;
    return () => visit === generation;
  }

  function show(name) {
    const previous = body.dataset.view;
    if (previous !== name) generation += 1;
    beforeShow(name);
    if (previous !== name) {
      onLeave[previous]?.();
      if (name === "export") returnArea = previous || "library";
    }
    for (const button of root.querySelectorAll(".area-nav [data-area]")) {
      if (button.dataset.area === name) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    for (const element of root.querySelectorAll(".view")) element.classList.remove("active");
    root.getElementById(name + "-view")?.classList.add("active");
    body.dataset.view = name;
    afterShow(name);
  }

  function navigate(name) {
    if (body.dataset.view === name || !canNavigate()) return;
    if (name === "export" && openStudio()) return;
    show(name);
    onNavigate[name]?.();
  }

  function bind() {
    binding?.abort();
    binding = new AbortController();
    const { signal } = binding;
    for (const button of root.querySelectorAll(".area-nav [data-area]"))
      button.addEventListener("click", () => navigate(button.dataset.area), { signal });
    root.getElementById("export-back").addEventListener(
      "click",
      () => {
        navigate(returnArea);
        if (body.dataset.view === "library") focusLibraryStart();
      },
      { signal },
    );
  }

  return { bind, capture, navigate, show };
}
