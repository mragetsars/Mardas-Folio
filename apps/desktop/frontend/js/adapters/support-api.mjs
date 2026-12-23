import { sidecarRequest } from "./sidecar-api.mjs";
import { invoke } from "./tauri.mjs";

export function pickSupportBundleOutput() {
  return invoke("pick_support_bundle_output");
}

export function writeSupportBundle(outputPath) {
  return sidecarRequest("system.support_bundle", { output_path: outputPath });
}
