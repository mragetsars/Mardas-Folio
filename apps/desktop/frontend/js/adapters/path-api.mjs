import { invoke } from "./tauri.mjs";

export function openPath(path, reveal = false) {
  return invoke(reveal ? "reveal_path" : "open_path", { path });
}
