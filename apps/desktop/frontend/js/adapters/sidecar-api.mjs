import { invoke } from "./tauri.mjs";

function requestId(method) {
  return method.replaceAll(".", "-") + "-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

export function startSidecarRequest(method, params, explicitRequestId) {
  const id = explicitRequestId || requestId(method);
  return {
    requestId: id,
    promise: invoke("sidecar_request", { request_id: id, method, params }),
  };
}

export function cancelSidecarRequest(id) {
  if (!id) return Promise.resolve({ cancel_requested: false });
  return invoke("sidecar_cancel", { request_id: id });
}

export async function sidecarRequest(method, params, explicitRequestId, signal) {
  signal?.throwIfAborted();
  if (!signal) return startSidecarRequest(method, params, explicitRequestId).promise;
  const id = explicitRequestId || requestId(method);
  const cancel = () => {
    void cancelSidecarRequest(id).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await startSidecarRequest(method, params, id).promise;
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
