import { readFileSync } from "node:fs";

const entry = new URL("../frontend/styles/workspace.css", import.meta.url);
const imports = readFileSync(entry, "utf8").matchAll(/@import "(\.\/workspace-[\w-]+\.css)";/g);
export const workspaceStyles = [...imports]
  .map(([, name]) => readFileSync(new URL(name, entry), "utf8"))
  .join("\n");
