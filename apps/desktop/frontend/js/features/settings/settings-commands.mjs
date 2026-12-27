export function settingsCommands({ t, openSettings, saveSupportBundle, updater }) {
  return [
    {
      id: "settings",
      symbol: "settings",
      label: t("commandSettings"),
      keywords: "preferences appearance accessibility",
      priority: 40,
      run: () => openSettings(),
    },
    {
      id: "support-bundle",
      symbol: "archive",
      label: t("commandSupportBundle"),
      keywords: "support diagnostics troubleshooting zip privacy",
      priority: 38,
      run: () => saveSupportBundle(),
    },
    {
      id: "updates",
      symbol: "update",
      label: t("commandCheckUpdates"),
      keywords: "update upgrade release version",
      priority: 37,
      run: () => {
        openSettings("settings-updates");
        setTimeout(updater.checkUpdates, 0);
      },
    },
  ];
}
