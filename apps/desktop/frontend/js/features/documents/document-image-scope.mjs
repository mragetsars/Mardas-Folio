import { documentAssetURL, grantDocumentImages } from "../../adapters/authoring-api.mjs";
import { documentImageSources, localImageDestination } from "../../core/document-assets.mjs";
import { safeOnlineImageURL } from "../../preview/online-images.mjs";

function imageSources(model, sheet) {
  if (!sheet) return documentImageSources(model.content);
  const sources = new Set();
  for (const page of sheet.pages) {
    if (!Array.isArray(page?.cells)) continue;
    for (const cell of page.cells) {
      for (const source of documentImageSources(cell?.markdown)) {
        sources.add(source);
        if (sources.size === 4096) return [...sources];
      }
    }
  }
  return [...sources];
}

export function createDocumentImageScope({
  activeDocument,
  hasDocument,
  typeOf,
  isNote,
  onChange,
}) {
  const localGrants = new WeakMap();
  const onlineOrigins = new WeakMap();
  const pending = new WeakMap();

  async function request(model) {
    if (!model?.path || isNote(model)) return null;
    const { path, content } = model;
    const sources = imageSources(model, typeOf(model).sheet);
    try {
      await grantDocumentImages(path, sources);
      return { path, content, sources: new Set(sources) };
    } catch {
      return null;
    }
  }

  function install(model, scope) {
    if (!scope || scope.path !== model.path || scope.content !== model.content) return;
    localGrants.set(model, { path: scope.path, sources: scope.sources });
    if (activeDocument() === model) onChange();
  }

  async function allow(model) {
    install(model, await request(model));
  }

  function schedule(model) {
    clearTimeout(pending.get(model));
    pending.delete(model);
    if (!model.path || isNote(model)) return;
    const timer = setTimeout(() => {
      pending.delete(model);
      if (!hasDocument(model)) return;
      const granted = localGrants.get(model);
      const sources = imageSources(model, typeOf(model).sheet);
      if (
        granted?.path === model.path &&
        sources.length === granted.sources.size &&
        sources.every((source) => granted.sources.has(source))
      )
        return;
      void allow(model);
    }, 220);
    pending.set(model, timer);
  }

  function resolve(source) {
    const model = activeDocument();
    if (!model) return null;
    const online = safeOnlineImageURL(source);
    if (online) return onlineOrigins.get(model)?.has(new URL(online).origin) ? online : null;
    const raw = localImageDestination(source);
    if (!raw || !model.path) return null;
    const granted = localGrants.get(model);
    if (granted?.path !== model.path || !granted.sources.has(raw)) return null;
    const separator = model.path.includes("\\") ? "\\" : "/";
    const directory = model.path.slice(0, model.path.lastIndexOf(separator));
    if (!directory) return null;
    return documentAssetURL(`${directory}${separator}${raw}`);
  }

  function allowOnline(source) {
    const model = activeDocument();
    const url = safeOnlineImageURL(source);
    if (!model || !hasDocument(model) || !url) return false;
    const origins = onlineOrigins.get(model) || new Set();
    origins.add(new URL(url).origin);
    onlineOrigins.set(model, origins);
    requestAnimationFrame(() => {
      if (activeDocument() === model) onChange();
    });
    return true;
  }

  return { request, install, allow, schedule, resolve, allowOnline };
}
