export function navigationCommands({
  t,
  navigateArea,
  hasDocument,
  preferences,
  headerPopovers,
  workspaceLibraryMembership,
  editorCommands,
}) {
  return [
    ...[
      ["library", "shelfTitle", "library", "library shelf books کتابخانه قفسه"],
      ["workspace", "editorArea", "pencil", "editor workspace ویرایشگر"],
      ["export", "publishArea", "export", "publish studio pdf html latex انتشار خروجی"],
    ].map(([area, label, symbol, keywords]) => ({
      id: "area-" + area,
      label: t(label),
      symbol,
      keywords,
      priority: 62,
      enabled: document.body.dataset.view !== area,
      run: () => navigateArea(area),
    })),
    {
      id: "layout",
      symbol: "layout",
      label: t("workspaceLayout"),
      keywords: "layout workspace panels چیدمان پنل",
      enabled: hasDocument && !preferences.current.focusMode,
      run: () => headerPopovers.toggle("layout", true),
    },
    {
      id: "membership",
      symbol: "bookmark",
      label: workspaceLibraryMembership.label,
      keywords: "bookmark library نشانک کتابخانه",
      enabled: hasDocument && !preferences.current.focusMode,
      run: () => workspaceLibraryMembership.open(),
    },
    ...editorCommands.paletteEntries(),
  ];
}
