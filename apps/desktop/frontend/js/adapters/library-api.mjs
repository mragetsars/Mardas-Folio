import { sidecarRequest } from "./sidecar-api.mjs";

function request(method, params) {
  return sidecarRequest(method, params, "shelf-" + globalThis.crypto.randomUUID());
}

export const readLibrary = () => request("library.read", {});
export const writeLibrary = (expectedRevision, items) =>
  request("library.write", { expected_revision: expectedRevision, items });
export const deleteLibrarySource = (id, path) => request("library.delete_source", { id, path });
