import { documentDirty, pathKey } from "../../core/documents.mjs";

export function createStudioSaves({ persist, onSaved, onError, delay = 350 }) {
  const sources = new Map();

  async function flush(path, { retry = false } = {}) {
    const key = pathKey(path);
    const source = sources.get(key);
    if (!source) return true;
    clearTimeout(source.timer);
    if (source.running) return source.running;
    if (source.failed && !retry) return false;

    source.running = (async () => {
      do {
        if (!(await persist(source.model))) return false;
      } while (documentDirty(source.model));
      clearTimeout(source.timer);
      sources.delete(key);
      return true;
    })()
      .catch((error) => {
        onError(error);
        return false;
      })
      .then((saved) => {
        source.failed = !saved;
        source.running = null;
        return saved;
      });
    return source.running;
  }

  return {
    queue(model) {
      const key = pathKey(model.path);
      const source = sources.get(key) || { model };
      sources.set(key, source);
      clearTimeout(source.timer);
      source.timer = setTimeout(async () => {
        if (await flush(key, { retry: true })) onSaved(model);
      }, delay);
    },
    flush,
    async flushAll() {
      for (const path of sources.keys()) {
        if (!(await flush(path, { retry: true }))) return false;
      }
      return true;
    },
    releaseForEditor(path) {
      const key = pathKey(path);
      const source = sources.get(key);
      if (source?.failed && !source.running) sources.delete(key);
    },
    pendingDocuments() {
      return [...sources.values()].map(({ model }) => model);
    },
    pendingModel(path) {
      return sources.get(pathKey(path))?.model ?? null;
    },
  };
}
