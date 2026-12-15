import { pathIdentity } from "../../core/path-identity.mjs";

/** Retain one read per path and reject a picker result from a superseded intent. */
export function createAuthoringOpenRequests({ readSource, pickPaths, captureContext }) {
  const pendingReads = new Map();
  let pickerGeneration = 0;

  function read(path) {
    const key = pathIdentity(path) || path;
    const pending = pendingReads.get(key);
    if (pending) return pending;
    const request = readSource(path).finally(() => pendingReads.delete(key));
    pendingReads.set(key, request);
    return request;
  }

  async function choose() {
    const generation = ++pickerGeneration;
    const isCurrent = captureContext();
    try {
      const paths = await pickPaths();
      return generation === pickerGeneration && isCurrent() ? paths : null;
    } catch (error) {
      if (generation === pickerGeneration && isCurrent()) throw error;
      return null;
    }
  }

  return { read, choose };
}
