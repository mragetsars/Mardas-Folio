import { readFileSync } from "node:fs";

const entry = new URL("../frontend/styles/workspace.css", import.meta.url);
const imports = readFileSync(entry, "utf8").matchAll(/@import "(\.\/workspace-[\w-]+\.css)";/g);
export const workspaceStyles = [...imports]
  .map(([, name]) => readFileSync(new URL(name, entry), "utf8"))
  .join("\n");

// Live headings and focus mode also have rules in the shell and authoring sheets.
const index = new URL("../frontend/index.html", import.meta.url);
const links = readFileSync(index, "utf8").matchAll(/<link rel="stylesheet" href="([^"]+)">/g);
export const desktopStyles = [...links]
  .map(([, name]) => {
    const href = new URL(name, index);
    return href.href === entry.href ? workspaceStyles : readFileSync(href, "utf8");
  })
  .join("\n");
