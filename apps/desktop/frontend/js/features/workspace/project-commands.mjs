export function projectCommands({
  t,
  chooseProjectDirectory,
  projectSession,
  closeActiveProject,
  openNewBookModal,
}) {
  return [
    {
      id: "project",
      symbol: "folder",
      label: t("commandOpenProject"),
      keywords: "open folder workspace project",
      priority: 80,
      run: () => chooseProjectDirectory(),
    },
    {
      id: "close-project",
      symbol: "close",
      label: t("closeProject"),
      keywords: "close project workspace folder",
      priority: 55,
      enabled: Boolean(projectSession.project?.path),
      run: closeActiveProject,
    },
    {
      id: "book",
      symbol: "book",
      label: t("commandNewBook"),
      keywords: "book thesis chapters project",
      priority: 75,
      run: () => openNewBookModal(),
    },
  ];
}
