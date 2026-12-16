import { createSingleFlight } from "../../core/single-flight.mjs";

const IDLE_RELEASE_MS = 5 * 60 * 1000;

/** Coordinate the engine work and raster cache of a Studio preview. */
export function createExportPreviewSession({ draw, isOpen, isPublishing, cancel, release, read }) {
  let revision = 0;
  let dirty = false;
  let scheduled = null;
  let idleRelease = null;
  let exit = Promise.resolve();
  let activeRequest = null;
  let printed = null;
  let pendingReads = 0;
  let pageReads = Promise.resolve();
  const flight = createSingleFlight(draw);

  function isCurrent(candidate) {
    return candidate === revision && isOpen();
  }

  function invalidate() {
    revision += 1;
    dirty = true;
  }

  async function cancelRequest() {
    const id = activeRequest;
    activeRequest = null;
    if (id) await cancel(id);
  }

  async function releaseCache() {
    const id = printed?.id;
    printed = null;
    if (id) await release(id);
  }

  async function yieldEngine() {
    if (scheduled !== null || flight.isRunning || pendingReads) invalidate();
    clearTimeout(scheduled);
    scheduled = null;
    await Promise.all([cancelRequest(), flight.drain(), pageReads]);
  }

  function loadPage(id, page, isWanted, widthPx) {
    const entry = printed;
    const valid = () => printed === entry && isCurrent(entry.revision) && !isPublishing();
    if (!entry || entry.id !== id || !valid()) return Promise.resolve({});
    pendingReads += 1;
    const request = pageReads
      .then(() => (valid() && isWanted() ? read(id, page, widthPx) : {}))
      .finally(() => {
        pendingReads -= 1;
      });
    pageReads = request.catch(() => {});
    return request;
  }

  return {
    isCurrent,
    invalidate,
    yieldEngine,
    releaseCache,
    loadPage,
    get revision() {
      return revision;
    },
    get dirty() {
      return dirty;
    },
    markClean(candidate) {
      if (isCurrent(candidate)) dirty = false;
    },
    beginRequest(id) {
      activeRequest = id;
    },
    finishRequest(id) {
      if (activeRequest === id) activeRequest = null;
    },
    rememberPrint(id, candidate) {
      // The latest response still owns the single engine cache if its view
      // was superseded. Only a current revision can ask to rasterize that cache.
      printed = id ? { id, revision: isCurrent(candidate) ? candidate : null } : null;
    },
    whenPagesSettle: () => pageReads,
    whenVacated: () => exit,
    leave() {
      invalidate();
      exit = Promise.all([exit, yieldEngine()]).then(() => {});
      clearTimeout(idleRelease);
      const leaving = revision;
      idleRelease = setTimeout(async () => {
        await exit;
        if (leaving === revision && !isOpen()) await releaseCache();
      }, IDLE_RELEASE_MS);
    },
    schedule(delay, prepare) {
      invalidate();
      void cancelRequest();
      clearTimeout(idleRelease);
      clearTimeout(scheduled);
      scheduled = null;
      if (!isOpen() || isPublishing() || !prepare()) return;
      const next = revision;
      // A publication can revoke the timer while its callback waits for exit.
      const timer = setTimeout(async () => {
        await exit;
        if (timer !== scheduled) return;
        scheduled = null;
        if (isCurrent(next) && !isPublishing()) void flight.run();
      }, delay);
      scheduled = timer;
    },
  };
}
