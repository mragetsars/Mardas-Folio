import {
  importDocumentAsset,
  listDocumentAssets,
  pickDocumentAsset,
} from "../../adapters/authoring-api.mjs";
import { upsertFrontMatter } from "../../core/markdown-analysis.mjs";

const imageExtension = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i;
const resumeImageExtension = /\.(?:png|jpe?g)$/i;

export function createDocumentAssetsPanel({
  query: $,
  readTarget,
  isVisible,
  canEdit,
  isMarkdown,
  allowImages,
  insertText,
  applyContent,
  focusDocument,
  t,
  toast,
  errorText,
}) {
  let displayedModel;
  let displayedPath;
  let revision = 0;
  let listeners;

  function invalidate() {
    revision += 1;
  }

  function insertReference(model, asset) {
    if (!isMarkdown(model) || !canEdit()) return;
    const extension = String(
      asset.extension || asset.name?.slice(asset.name.lastIndexOf(".")) || "",
    ).toLowerCase();
    const path = asset.relative_path || asset.name;
    if (imageExtension.test(extension)) {
      insertText(`![${asset.name || "Image"}](${path})`);
    } else if (extension === ".bib") {
      const content = upsertFrontMatter(model.content, "bibliography", [path]);
      applyContent(upsertFrontMatter(content, "citations", true));
    }
  }

  function render(items, model) {
    const path = model?.path;
    const list = $("#asset-list");
    const document = list.ownerDocument;
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "tool-empty";
      empty.textContent = t("noAssets");
      list.append(empty);
      return;
    }
    for (const asset of items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tool-item";
      button.innerHTML = '<span class="asset-kind"></span><span></span>';
      button.querySelector(".asset-kind").textContent = String(asset.extension || "file").replace(
        ".",
        "",
      );
      button.querySelector("span:last-child").textContent = asset.relative_path || asset.name;
      button.addEventListener("click", () => {
        if (list.contains(button) && model?.path === path && readTarget()?.model === model) {
          insertReference(model, asset);
        }
      });
      list.append(button);
    }
  }

  function show(model) {
    if (model === displayedModel && model?.path === displayedPath) return;
    displayedModel = model;
    displayedPath = model?.path;
    invalidate();
    render([]);
  }

  async function refresh() {
    if (!isVisible()) return;
    const target = readTarget({ requireView: true });
    show(target?.model ?? null);
    if (!target?.model.path) return;
    const generation = ++revision;
    const current = () => generation === revision && isVisible() && target.current();
    try {
      const result = await listDocumentAssets(target.model.path);
      if (!current()) return;
      await allowImages(target.model);
      if (current()) render(Array.isArray(result.assets) ? result.assets : [], target.model);
    } catch (error) {
      if (!current()) return;
      render([]);
      toast(errorText(error), "error");
    }
  }

  async function pickAndImport({ model, current }, validate = () => true) {
    const source = await pickDocumentAsset();
    if (!source || !current() || !canEdit() || !validate(source)) return null;
    const result = await importDocumentAsset(model.path, source);
    return current() && canEdit() ? result : null;
  }

  async function importArticle() {
    if (!canEdit()) return;
    const target = readTarget({ requireView: true });
    if (!target?.model.path || !isMarkdown(target.model)) {
      toast(t("saveBeforeAsset"), "error");
      return;
    }
    const { model, current } = target;
    try {
      const asset = await pickAndImport(target);
      if (!current() || !canEdit()) return;
      if (!asset) {
        focusDocument();
        return;
      }
      await allowImages(model);
      if (!current() || !canEdit()) return;
      toast(t("assetImported"), "success");
      insertReference(model, asset);
      await refresh();
    } catch (error) {
      if (current()) toast(errorText(error), "error");
    }
  }

  async function importSheet() {
    const target = readTarget({ requireView: true });
    if (!canEdit() || !target?.model.path) {
      toast(t("saveBeforeAsset"), "error");
      return null;
    }
    try {
      const asset = await pickAndImport(target, (source) => {
        if (imageExtension.test(source)) return true;
        toast(t("sheetImageType"), "error");
        return false;
      });
      if (asset) void refresh();
      return asset;
    } catch (error) {
      if (target.current()) toast(errorText(error), "error");
      return null;
    }
  }

  async function importResume() {
    const target = readTarget({ requireView: true });
    if (!target?.model.path || !canEdit()) return null;
    try {
      const asset = await pickAndImport(target, (source) => {
        if (!resumeImageExtension.test(source)) throw new Error("Unsupported résumé image type.");
        return true;
      });
      return asset?.relative_path ?? null;
    } catch (error) {
      if (target.current()) throw error;
      return null;
    }
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    $("#import-asset").addEventListener("click", importArticle, { signal });
    $("#refresh-assets").addEventListener("click", refresh, { signal });
  }

  return { bind, show, refresh, invalidate, importArticle, importSheet, importResume };
}
