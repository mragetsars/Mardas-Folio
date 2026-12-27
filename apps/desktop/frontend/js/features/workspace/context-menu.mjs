import { isNoteModel, isMarkdownModel } from "../documents/document-type.mjs";
import { openPath } from "../../adapters/path-api.mjs";
import { spriteIcon } from "../../ui/icons.mjs";

export function createEditorContextMenu({
  activeDocument,
  textCommandTarget,
  activeCellWriter,
  t,
  canFollowLink,
  documentLinks,
  copyToClipboard,
  selectionOrDocument,
  copyAsHtml,
  documentEditable,
  pasteAsPlainText,
  editorCommands,
  documentDiagnostics,
  openWorkspaceExport,
  $,
}) {
  /**
   * The editor's own context menu.
   *
   * Right-clicking a document is expected to offer document actions — copy as
   * HTML, insert an image, export — rather than the webview's menu, which offers
   * "Reload" and "View source". Secondary and file-level actions live here so the
   * toolbar can stay short.
   */
  function editorContextActions(href) {
    const model = activeDocument();
    const note = isNoteModel(model);
    const editor = textCommandTarget();
    if (!editor) return [];
    const markdown = isMarkdownModel(model) || Boolean(activeCellWriter());
    const hasSelection = editor.selectionStart !== editor.selectionEnd;

    return [
      {
        key: "followLink",
        label: t("followDocumentLink"),
        enabled: true,
        hidden: !canFollowLink(href),
        run: () => documentLinks.follow(href),
      },
      {
        key: "copy",
        label: t("copy"),
        enabled: hasSelection,
        run: () => copyToClipboard(selectionOrDocument(editor)),
      },
      {
        key: "copyHtml",
        label: t("copyAsHtml"),
        enabled: markdown && Boolean(editor.value.trim()),
        run: copyAsHtml,
        hidden: !markdown,
      },
      {
        key: "copyPlain",
        label: t(note ? "noteCopyAll" : "copyAsPlainText"),
        enabled: true,
        run: () => copyToClipboard(note ? editor.value : selectionOrDocument(editor)),
      },
      {
        key: "paste",
        label: t("pasteAsPlainText"),
        enabled: documentEditable(),
        run: pasteAsPlainText,
      },
      { separator: true },
      ...["image", "citation", "table"].map((command) => ({
        ...editorCommands.describe(command),
        hidden: !markdown,
      })),
      { separator: true, hidden: !markdown },
      {
        key: "validate",
        label: t("checkDocument"),
        enabled: isMarkdownModel(model),
        run: documentDiagnostics.validate,
        hidden: !isMarkdownModel(model),
      },
      {
        key: "export",
        label: t("commandExport"),
        enabled: Boolean(model),
        run: openWorkspaceExport,
      },
      {
        key: "reveal",
        label: t("showInFolder"),
        enabled: Boolean(model?.path),
        run: () => openPath(model.path, true).catch(() => {}),
      },
    ];
  }

  function openEditorContextMenu(event, href) {
    closeEditorContextMenu();
    const items = editorContextActions(href);
    if (!items.length) return;
    const icons = {
      followLink: "link",
      copy: "duplicate",
      copyHtml: "source",
      copyPlain: "file",
      paste: "insert",
      validate: "quality",
      export: "export",
      reveal: "folder",
    };
    const menu = $("#editor-context-menu");
    if (!menu) return;
    menu.replaceChildren();

    for (const item of items) {
      if (item.hidden) continue;
      if (item.separator) {
        const rule = document.createElement("span");
        rule.className = "context-menu-separator";
        rule.setAttribute("role", "separator");
        menu.append(rule);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "context-menu-item";
      button.dataset.contextAction = item.key;
      button.setAttribute("role", "menuitem");
      const label = document.createElement("span");
      label.textContent = item.label;
      button.tabIndex = -1;
      button.append(spriteIcon(item.symbol || icons[item.key]), label);
      button.disabled = !item.enabled;
      button.addEventListener("click", () => {
        closeEditorContextMenu();
        item.run();
      });
      menu.append(button);
    }
    menu.classList.remove("hidden");
    menu.setAttribute("aria-hidden", "false");

    // A menu that runs off the window is a menu with items nobody can reach.
    const box = menu.getBoundingClientRect();
    const rtl = document.documentElement.dir === "rtl";
    const start = rtl ? event.clientX - box.width : event.clientX;
    const alternate = rtl ? event.clientX : event.clientX - box.width;
    const left = start < 8 || start + box.width > window.innerWidth - 8 ? alternate : start;
    const top =
      event.clientY + box.height > window.innerHeight - 8
        ? event.clientY - box.height
        : event.clientY;
    menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - box.width - 8))}px`;
    const topMargin = $("#window-titlebar").offsetHeight + 8;
    menu.style.top = `${Math.max(topMargin, top)}px`;
    menu.querySelector("button:not([disabled])")?.focus();
  }

  function closeEditorContextMenu() {
    const menu = $("#editor-context-menu");
    if (!menu || menu.classList.contains("hidden")) return;
    menu.classList.add("hidden");
    menu.setAttribute("aria-hidden", "true");
    menu.replaceChildren();
  }
  return { openEditorContextMenu, closeEditorContextMenu };
}
