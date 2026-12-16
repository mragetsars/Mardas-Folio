import { sidecarRequest } from "../../adapters/sidecar-api.mjs";
import { readEngineCapabilities } from "../../core/engine-capabilities.mjs";

export function createEngineRuntime({ query: $, t, onCapabilities, onError }) {
  const status = $("#engine-state");
  const label = status.querySelector("span");
  const detail = $("#runtime-detail");
  let capabilities = null;

  function show(state, key, description) {
    status.dataset.state = state;
    status.dataset.i18nTitle = key;
    status.title = t(key);
    label.dataset.i18n = key;
    label.textContent = t(key);
    detail.textContent = description;
  }

  async function check() {
    try {
      const health = await sidecarRequest("system.health", {});
      const platform = health.runtime?.platform || t("localRuntime");
      show("ready", "engineReady", `${health.engine_version || ""} · ${platform}`);
    } catch (error) {
      capabilities = null;
      show("error", "engineUnavailable", t("sidecarUnavailableDetail"));
      onError(error);
      return;
    }
    try {
      capabilities = readEngineCapabilities(await sidecarRequest("system.capabilities", {}));
      onCapabilities();
    } catch {
      capabilities = null;
    }
  }

  return {
    check,
    supports: (method) => capabilities?.supports(method) ?? false,
    offers: (format) => capabilities?.offers(format) ?? false,
    get pdfPreview() {
      return capabilities?.pdfPreview ?? false;
    },
  };
}
