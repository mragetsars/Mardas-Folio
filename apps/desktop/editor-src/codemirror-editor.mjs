import { autocompletion, completionKeymap, snippetCompletion } from "@codemirror/autocomplete";
import {
  indentLess,
  indentMore,
  isolateHistory,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { jsonLanguage } from "@codemirror/lang-json";
import { pythonLanguage } from "@codemirror/lang-python";
import { yamlLanguage } from "@codemirror/lang-yaml";
import { c, cpp, csharp, java } from "@codemirror/legacy-modes/mode/clike";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import {
  markdown,
  markdownKeymap,
  markdownLanguage,
  pasteURLAsLink,
} from "@codemirror/lang-markdown";
import { ensureSyntaxTree, StreamLanguage } from "@codemirror/language";
import { setDiagnostics } from "@codemirror/lint";
import { Compartment, EditorSelection, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { basicSetup } from "codemirror";

import {
  lineInsertExtension,
  readOnlyDocumentGuard,
  selectionToolbarExtension,
  slashCompletionSource,
} from "./authoring-tools.mjs";
import { codePickState, codeWrapState } from "./code-block-tools.mjs";
import { mardasEditorAppearance } from "./editor-theme.mjs";
import { blockDragExtension } from "./block-drag.mjs";
import { editorModeExtension, normalizeEditorMode } from "./live-preview.mjs";
import { exitEmptyBlock, markdownCommandKeymap, runMarkdownCommand } from "./markdown-commands.mjs";
import { mathAndFootnotes } from "./markdown-extras.mjs";
import { frontmatter } from "./markdown-frontmatter.mjs";
import { typewriterExtension } from "./typewriter.mjs";
import { markdownFormattingState } from "./formatting-state.mjs";
import { moveAcrossCompressedSpacer } from "./vertical-navigation.mjs";
import { searchHighlights, searchMatchesEffect } from "./search-highlights.mjs";
import { commitTableCellDraft } from "./table-editing.mjs";

const MAX_COMPLETIONS = 500;

const CODE_LANGUAGES = new Map([
  ...[
    ["javascript", ["js", "jsx", "node", "mjs"], javascript({ jsx: true }).language],
    ["typescript", ["ts", "tsx"], javascript({ jsx: true, typescript: true }).language],
    ["json", [], jsonLanguage],
    ["html", ["htm"], html().language],
    ["css", [], css().language],
    ["python", ["py", "python3"], pythonLanguage],
    ["yaml", ["yml"], yamlLanguage],
    ["bash", ["sh", "shell", "zsh"], StreamLanguage.define(shell)],
    ["sql", [], StreamLanguage.define(standardSQL)],
    ["rust", ["rs"], StreamLanguage.define(rust)],
    ["java", [], StreamLanguage.define(java)],
    ["c", [], StreamLanguage.define(c)],
    ["cpp", ["c++", "cc", "cxx"], StreamLanguage.define(cpp)],
    ["csharp", ["c#", "cs"], StreamLanguage.define(csharp)],
    ["diff", ["patch"], StreamLanguage.define(diff)],
    ["go", ["golang"], StreamLanguage.define(go)],
    ["ruby", ["rb"], StreamLanguage.define(ruby)],
    ["lua", [], StreamLanguage.define(lua)],
    ["powershell", ["ps1", "pwsh"], StreamLanguage.define(powerShell)],
    ["dockerfile", ["docker"], StreamLanguage.define(dockerFile)],
    ["markdown", ["md"], markdownLanguage],
  ].flatMap(([name, aliases, language]) => [name, ...aliases].map((alias) => [alias, language])),
]);

function codeLanguage(info) {
  const name = info.replace(/^\{?\./, "").replace(/\}$/, "");
  return CODE_LANGUAGES.get(name.toLowerCase()) || null;
}

const MARKDOWN_SNIPPETS = Object.freeze([
  snippetCompletion("# ${Heading}", {
    label: "heading",
    detail: "Markdown heading / عنوان",
    type: "keyword",
  }),
  snippetCompletion("[${label}](${https://example.com})", {
    label: "link",
    detail: "Markdown link / پیوند",
    type: "keyword",
  }),
  snippetCompletion("![${alt text}](${assets/image.png})", {
    label: "image",
    detail: "Markdown image / تصویر",
    type: "keyword",
  }),
  snippetCompletion("```mermaid\n${flowchart TD\n  A --> B}\n```", {
    label: "mermaid",
    detail: "Mermaid diagram / نمودار",
    type: "keyword",
  }),
  snippetCompletion('---\ntitle: "${Title}"\nlang: ${auto}\n---\n', {
    label: "frontmatter",
    detail: "Document metadata / مشخصات سند",
    type: "keyword",
  }),
]);

function clampOffset(value, length) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(Math.trunc(number), length));
}

function normalizedCompletions(provider) {
  const provided = typeof provider === "function" ? provider() : [];
  const unique = new Map();
  for (const item of Array.isArray(provided) ? provided : []) {
    const key = String(item?.key ?? item?.id ?? item ?? "").trim();
    if (!key || unique.has(key)) continue;
    const detail = [item?.author, item?.year, item?.title]
      .map((value) => String(value ?? "").trim())
      .filter(Boolean)
      .join(" · ");
    unique.set(key, {
      apply: key,
      detail: detail || "Citation / ارجاع",
      label: key,
      type: "reference",
    });
    if (unique.size >= MAX_COMPLETIONS) break;
  }
  return [...unique.values()];
}

function completionSource(provider, getLocale) {
  const slash = slashCompletionSource(getLocale);
  return (context) => {
    if (context.state.readOnly) return null;
    const block = slash(context);
    if (block) return block;
    const citation = context.matchBefore(/@[\p{L}\p{N}_.:-]*/u);
    if (citation) {
      const options = normalizedCompletions(provider);
      if (!options.length) return null;
      return { from: citation.from + 1, options, validFor: /^[\p{L}\p{N}_.:-]*$/u };
    }

    const token = context.matchBefore(/[\p{L}\p{N}_-]*/u);
    // Blocks have an explicit `/` affordance. Ordinary prose should not
    // raise a menu whenever it happens to begin with "heading" or "link".
    if (!context.explicit) return null;
    return {
      from: token?.from ?? context.pos,
      options: MARKDOWN_SNIPPETS,
      validFor: /^[\p{L}\p{N}_-]*$/u,
    };
  };
}

function diagnosticRange(document, diagnostic) {
  const requestedLine = Math.max(1, Math.trunc(Number(diagnostic?.line) || 1));
  const line = document.line(Math.min(requestedLine, document.lines));
  const column = Math.max(1, Math.trunc(Number(diagnostic?.column) || 1));
  const from = Math.min(line.to, line.from + column - 1);
  const requestedEndLine = Math.max(
    requestedLine,
    Math.trunc(Number(diagnostic?.end_line) || requestedLine),
  );
  const endLine = document.line(Math.min(requestedEndLine, document.lines));
  const endColumn = Math.max(
    requestedEndLine === requestedLine ? column + 1 : 1,
    Math.trunc(Number(diagnostic?.end_column) || 0),
  );
  const to = Math.max(from, Math.min(endLine.to, endLine.from + endColumn - 1));
  return { from, to };
}

function severity(value) {
  const normalized = String(value || "info").toLowerCase();
  return ["error", "warning", "info", "hint"].includes(normalized) ? normalized : "info";
}

/**
 * Keys the application answers, claimed here so CodeMirror does not answer too.
 *
 * `basicSetup` brings its own search panel bound to Ctrl/Cmd+F. The workspace
 * has a find bar of its own — styled, translated, and wired to the same
 * replace-all the command palette uses — so pressing the key opened both at
 * once, one of them entirely unstyled. Consuming the key here leaves the window
 * handler free to open the one the application owns.
 */
const APPLICATION_OWNED_KEYS = [
  { key: "Mod-f", run: () => true },
  { key: "Mod-h", run: () => true },
  { key: "Mod-p", run: () => true },
  { key: "Mod-Shift-p", run: () => true },
  { key: "Mod-Shift-o", run: () => true },
];

/**
 * A keyboard way out of the editor.
 *
 * Tab indents, which is what a document editor should do with it and is also
 * a keyboard trap. Chromium releases contenteditable on Escape-then-Tab, so
 * in the audits this looked handled, but the release is the browser's and not
 * this application's: it only ever goes forwards, it is not the same on the
 * three webviews the product ships against, and it never arms at all when
 * CodeMirror has already consumed the Escape. With a selection live —
 * `simplifySelection` claims Escape — the following Tab indented the document
 * instead of leaving it. The trap was still there and it edited the buffer on
 * the way past.
 *
 * Escape arms the next Tab to leave the editor. Where focus lands is the
 * application's business rather than the editor's, so the gesture is reported
 * to `onLeave` and answered in the workbench's own focus order. Any key that
 * is not Escape, Tab or Shift disarms it, so Escape followed by anything else
 * leaves Tab indenting as before.
 */
function tabEscapeHatch(onLeave) {
  let armed = false;
  const disarm = () => {
    armed = false;
    return false;
  };
  const leave = (backwards) => {
    armed = false;
    onLeave?.(backwards);
    return true;
  };
  // Arming and releasing both happen in one DOM handler at the highest
  // precedence, and neither goes through a keymap. Two reasons, both found by
  // measuring rather than by reading:
  //
  //   - A keymap binding for Escape is not reliably reached. Escape belongs to
  //     whichever of `closeCompletion` and `simplifySelection` has something
  //     to do with it, and the hatch armed only when neither did — which is
  //     why it appeared to work with a selection live and not without one.
  //   - A DOM handler below the keymap never sees the keys CodeMirror binds,
  //     because handlers stop at the first that returns true. An arrow key or
  //     a Home would have left the hatch armed, and the Tab after it would
  //     have left the editor when the user meant to indent.
  //
  // `preventDefault` on the armed Tab matters as much as the focus move: the
  // webview has a contenteditable release of its own that lands focus on the
  // document, and this is what stops that happening instead of the
  // workbench's focus order.
  return Prec.highest([
    EditorView.domEventHandlers({
      keydown: (event) => {
        if (event.key === "Tab" && armed) {
          event.preventDefault();
          return leave(event.shiftKey);
        }
        if (event.key === "Escape") {
          armed = true;
          // Unhandled on purpose: a completion popup still closes on this
          // press and a selection still collapses.
          return false;
        }
        return event.key === "Tab" || event.key === "Shift" ? false : disarm();
      },
      mousedown: disarm,
    }),
    keymap.of([{ key: "Tab", run: indentMore, shift: indentLess }]),
    // Last, so it only sees an Escape nothing else wanted: no completion to
    // close, no selection to collapse. The webview answers such an Escape by
    // blurring the document out from under the user, which takes the release
    // out of this application's hands and lands focus on the page rather than
    // on the control the workbench would have chosen. Claiming it here leaves
    // the arming above intact and the next Tab ours to answer.
    Prec.lowest(
      EditorView.domEventHandlers({
        keydown: (event) => {
          if (event.key !== "Escape") return false;
          event.preventDefault();
          return true;
        },
      }),
    ),
  ]);
}

/** Read the interface theme the workspace is currently showing. */
function documentTheme() {
  try {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function createCodeMirrorEditorAdapter(
  textarea,
  {
    getCompletions,
    onChange,
    onContextMenu,
    onFollowLink,
    onLineInsert,
    onLeaveEditor,
    onScroll,
    strings,
    onSelectionChange,
    resolveAsset,
    requestOnlineImage,
    renderMath,
    renderDiagram,
    theme,
    mode,
    locale = "en",
    typewriter = false,
  } = {},
) {
  if (!(textarea instanceof HTMLTextAreaElement)) {
    throw new TypeError("CodeMirror editor requires a textarea fallback element.");
  }

  // The host's translations for the little text the editor draws itself. Held
  // rather than captured, so a language change re-labels what is on screen.
  let editorText = { ...(strings || {}) };

  const mount = document.createElement("div");
  mount.className = "codemirror-mount";
  mount.dataset.editor = "codemirror";
  textarea.before(mount);
  textarea.hidden = true;
  textarea.setAttribute("aria-hidden", "true");
  textarea.tabIndex = -1;

  let suppressCallbacks = false;
  let disabled = Boolean(textarea.disabled);
  let readerMode = Boolean(textarea.readOnly);
  let editorLocale = locale === "fa" ? "fa" : "en";
  let appearanceMode = theme === "dark" || theme === "light" ? theme : documentTheme();
  let editorMode = normalizeEditorMode(mode);
  let markdownDocument = true;
  let typewriterEnabled = Boolean(typewriter);
  let activeDocumentId = null;
  let retainedDocuments = new Set();
  const documentStates = new Map();
  const readOnly = new Compartment();
  const appearance = new Compartment();
  const preview = new Compartment();
  const writingRhythm = new Compartment();
  const selectionTools = new Compartment();
  const documentLanguage = new Compartment();
  const textPresentation = new Compartment();
  let plainBlocks = false;
  let wrapText = true;
  let emptyPrompt = "";
  const textExtensions = () => [
    !markdownDocument && plainBlocks ? blockDragExtension : [],
    wrapText ? EditorView.lineWrapping : [],
    emptyPrompt ? placeholder(emptyPrompt) : [],
  ];

  const accessExtensions = () => [
    EditorState.readOnly.of(disabled || readerMode),
    EditorView.editable.of(!disabled && !readerMode),
  ];

  const markdownExtensions = [
    // `markdown()` defaults to CommonMark, so tables, task lists and
    // strikethrough were never in the syntax tree even though the
    // publishing engine renders all three. GFM is the dialect this app
    // actually publishes.
    markdown({
      base: markdownLanguage,
      codeLanguages: codeLanguage,
      extensions: [frontmatter, mathAndFootnotes],
    }),
    Prec.highest(
      keymap.of([
        ...markdownCommandKeymap(),
        {
          key: "ArrowDown",
          run: (view) => editorMode === "live" && moveAcrossCompressedSpacer(view, true),
          shift: (view) => editorMode === "live" && moveAcrossCompressedSpacer(view, true, true),
        },
        {
          key: "ArrowUp",
          run: (view) => editorMode === "live" && moveAcrossCompressedSpacer(view, false),
          shift: (view) => editorMode === "live" && moveAcrossCompressedSpacer(view, false, true),
        },
        { key: "Enter", run: exitEmptyBlock },
      ]),
    ),
    Prec.high(keymap.of(markdownKeymap)),
    pasteURLAsLink,
    autocompletion({
      activateOnTyping: true,
      maxRenderedOptions: 80,
      override: [completionSource(getCompletions, () => editorLocale)],
    }),
  ];
  const previewExtensions = (resolver = resolveAsset) =>
    editorModeExtension(markdownDocument ? editorMode : "source", {
      resolveAsset: resolver,
      requestOnlineImage,
      strings: editorText,
      locale: editorLocale,
      renderMath,
      renderDiagram,
    });
  const selectionExtensions = () => {
    const live = markdownDocument && editorMode === "live";
    return [
      selectionToolbarExtension(editorLocale, live),
      live && onLineInsert ? lineInsertExtension(editorLocale, onLineInsert) : [],
    ];
  };
  const extensions = [
    basicSetup,
    codeWrapState,
    codePickState,
    documentLanguage.of(markdownExtensions),
    textPresentation.of(textExtensions()),
    appearance.of(mardasEditorAppearance(appearanceMode === "dark")),
    preview.of(previewExtensions()),
    writingRhythm.of(typewriterExtension(typewriterEnabled)),
    selectionTools.of(selectionExtensions()),
    searchHighlights,
    // The read-only facet prevents ordinary typing. This also protects
    // transactions from custom commands, history and rendered widgets.
    readOnlyDocumentGuard,
    EditorState.allowMultipleSelections.of(true),
    // App navigation and history belong to all text documents. Markdown
    // commands, completions and paste rules live in documentLanguage.
    Prec.highest(keymap.of(completionKeymap)),
    Prec.highest(
      keymap.of([
        ...APPLICATION_OWNED_KEYS,
        // Accept the same redo gesture on every desktop platform and keep
        // undo/redo in CodeMirror even when the relevant history is empty.
        { key: "Mod-z", run: undo, shift: redo, preventDefault: true },
      ]),
    ),
    tabEscapeHatch(onLeaveEditor),
    readOnly.of(accessExtensions()),
    // No `dir` on the content element.
    //
    // It carried `dir="auto"`, which cannot work here: every line inside
    // it declares a direction of its own, so the automatic resolution sees
    // a run of isolated objects with no strong character among them and
    // falls back to left-to-right. The content element was therefore
    // always left-to-right, whatever the workbench around it was doing,
    // and any line with nothing strong in it inherited that. Without the
    // attribute it inherits the editor's direction, which is the answer
    // the fallback was reaching for.
    EditorView.contentAttributes.of(() => ({
      "aria-label": textarea.getAttribute("aria-label") || "Markdown editor",
      spellcheck: markdownDocument && textarea.spellcheck ? "true" : "false",
    })),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) textarea.value = update.state.doc.toString();
      if (suppressCallbacks) return;
      if (update.docChanged) onChange?.();
      if (update.selectionSet || update.docChanged) onSelectionChange?.();
    }),
  ];
  const createState = (doc, selection = 0) =>
    EditorState.create({
      doc,
      selection: EditorSelection.cursor(clampOffset(selection, doc.length)),
      extensions,
    });
  const view = new EditorView({ parent: mount, state: createState(textarea.value) });
  let destroyed = false,
    searchQueued = false,
    pendingSearch = null,
    paintedSearch = null;

  function restorePresentation(scrollSnapshot) {
    view.dispatch({
      effects: [
        readOnly.reconfigure(accessExtensions()),
        appearance.reconfigure(mardasEditorAppearance(appearanceMode === "dark")),
        documentLanguage.reconfigure(markdownDocument ? markdownExtensions : []),
        textPresentation.reconfigure(textExtensions()),
        preview.reconfigure(previewExtensions()),
        writingRhythm.reconfigure(typewriterExtension(typewriterEnabled)),
        selectionTools.reconfigure(selectionExtensions()),
        ...(scrollSnapshot ? [scrollSnapshot] : []),
      ],
    });
  }

  let scrollFrame = 0;
  const scroll = () => {
    if (!onScroll || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      onScroll(view.scrollDOM.scrollTop);
    });
  };
  view.scrollDOM.addEventListener("scroll", scroll, { passive: true });

  /**
   * Hand the right-click to the application.
   *
   * A document editor is expected to offer document actions here — copy as
   * HTML, insert an image, export — not the webview's own menu, which offers
   * "Reload" and "View source".
   */
  function linkAt(position) {
    if (!markdownDocument || position == null) return null;
    const tree = ensureSyntaxTree(view.state, position, 30);
    let node = tree?.resolveInner(position, -1);
    while (node && node.name !== "Link") node = node.parent;
    const url = node?.getChild("URL");
    return url ? view.state.doc.sliceString(url.from, url.to) : null;
  }

  function pointerLink(event) {
    if (!view.contentDOM.contains(event.target)) return null;
    return linkAt(
      event.type === "contextmenu" && event.pointerType === ""
        ? view.state.selection.main.head
        : view.posAtCoords({ x: event.clientX, y: event.clientY }),
    );
  }

  const contextMenu = (event) => {
    if (!onContextMenu) return;
    event.preventDefault();
    onContextMenu(event, pointerLink(event));
  };
  const followLink = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (onFollowLink?.(pointerLink(event))) event.preventDefault();
  };
  view.dom.addEventListener("contextmenu", contextMenu);
  view.dom.addEventListener("click", followLink);

  const adapter = {
    kind: "codemirror",
    usesNativeLineNumbers: true,
    get value() {
      return view.state.doc.toString();
    },
    set value(value) {
      const next = String(value ?? "");
      if (next === view.state.doc.toString()) return;
      suppressCallbacks = true;
      try {
        view.dispatch({
          // Replacing the model value is application synchronization, rather
          // than a writing command. It remains available while the workspace
          // is reading or clearing a disabled document.
          filter: false,
          annotations: Transaction.userEvent.of("input"),
          changes: { from: 0, to: view.state.doc.length, insert: next },
          selection: EditorSelection.cursor(Math.min(view.state.selection.main.head, next.length)),
        });
        textarea.value = next;
      } finally {
        suppressCallbacks = false;
      }
    },
    setDocument(id, content, { initialSelection = 0, kind = "markdown" } = {}) {
      const next = String(content ?? "");
      const nextMarkdown = kind === "markdown";
      const kindChanged = nextMarkdown !== markdownDocument;
      markdownDocument = nextMarkdown;
      mount.dataset.documentKind = markdownDocument ? "markdown" : "text";
      if (id === activeDocumentId) {
        if (next !== adapter.value) {
          suppressCallbacks = true;
          try {
            view.setState(createState(next, view.state.selection.main.head));
            textarea.value = next;
            restorePresentation();
          } finally {
            suppressCallbacks = false;
          }
        }
        if (kindChanged) restorePresentation(view.scrollSnapshot());
        return;
      }
      if (activeDocumentId !== null && retainedDocuments.has(activeDocumentId)) {
        documentStates.set(activeDocumentId, { state: view.state, scroll: view.scrollSnapshot() });
      }
      const saved = documentStates.get(id);
      const restores = saved && saved.state.doc.toString() === next;
      activeDocumentId = id;
      suppressCallbacks = true;
      try {
        view.setState(restores ? saved.state : createState(next, initialSelection));
        textarea.value = next;
        restorePresentation(restores ? saved.scroll : null);
        if (!restores) view.scrollDOM.scrollTop = 0;
      } finally {
        suppressCallbacks = false;
      }
    },
    retainDocuments(ids) {
      retainedDocuments = new Set(ids);
      for (const id of documentStates.keys()) {
        if (!retainedDocuments.has(id)) documentStates.delete(id);
      }
    },
    get selectionStart() {
      return view.state.selection.main.from;
    },
    get selectionEnd() {
      return view.state.selection.main.to;
    },
    get selectionDirection() {
      const { anchor, head } = view.state.selection.main;
      if (anchor === head) return "none";
      return anchor > head ? "backward" : "forward";
    },
    get scrollTop() {
      return view.scrollDOM.scrollTop;
    },
    set scrollTop(value) {
      view.scrollDOM.scrollTop = Number(value) || 0;
    },
    get scrollLeft() {
      return view.scrollDOM.scrollLeft;
    },
    set scrollLeft(value) {
      view.scrollDOM.scrollLeft = Number(value) || 0;
    },
    refreshLayout() {
      // A font/column adjustment changes wrapped line heights without editing
      // the document. Retain the current document position while remeasuring.
      view.dispatch({ effects: view.scrollSnapshot() });
      view.requestMeasure();
    },
    getFormattingState() {
      return markdownDocument ? markdownFormattingState(view.state) : {};
    },
    getHistoryAvailability() {
      return { undo: undoDepth(view.state) > 0, redo: redoDepth(view.state) > 0 };
    },
    canReplaceVisualRange(from, to) {
      if (!markdownDocument) return true;
      const tree = ensureSyntaxTree(view.state, to, 5);
      if (!tree) return false;
      let allowed = true;
      tree.iterate({
        from,
        to,
        enter(node) {
          if (!allowed || node.to <= from || node.from >= to) return false;
          if (/Math|Frontmatter|Code|Mark$|Autolink|URL|HTML|Delimiter|Footnote/i.test(node.name)) {
            allowed = false;
            return false;
          }
        },
      });
      return allowed;
    },
    selectSearchMatch(from, to) {
      view.dispatch({
        effects: EditorView.scrollIntoView(to, { y: "center" }),
        selection: EditorSelection.single(from, to),
      });
    },
    refreshAssets() {
      // Newly referenced files are granted asynchronously by the native host.
      // Rebuild image decorations after that grant without editing the buffer
      // or replacing its document state, selection, scroll or undo history.
      view.dispatch({
        effects: [
          preview.reconfigure(previewExtensions((source) => resolveAsset?.(source))),
          view.scrollSnapshot(),
        ],
      });
    },
    firstVisibleLine() {
      // Document lines may wrap across many visual rows, and block widgets
      // have independent heights. Use CodeMirror's measured document map,
      // whose coordinates start at documentTop rather than at scrollTop.
      const top = (view.scrollDOM.getBoundingClientRect().top - view.documentTop) / view.scaleY;
      const block = view.lineBlockAtHeight(Math.max(0, top));
      return view.state.doc.lineAt(block.from).number;
    },
    scrollToLine(line) {
      // Switching views moves the viewport, not the insertion point. Keeping
      // selection out of this transaction also preserves the document history.
      const document = view.state.doc;
      const safeLine = Math.max(1, clampOffset(line, document.lines));
      const offset = document.line(safeLine).from;
      view.dispatch({ effects: EditorView.scrollIntoView(offset, { y: "start", yMargin: 24 }) });
      return { line: safeLine, offset };
    },
    get element() {
      return view.contentDOM;
    },
    get disabled() {
      return disabled;
    },
    set disabled(value) {
      const next = Boolean(value);
      if (disabled === next) return;
      disabled = next;
      textarea.disabled = next;
      view.dispatch({
        effects: readOnly.reconfigure(accessExtensions()),
      });
      mount.dataset.readOnly = String(disabled || readerMode);
    },
    get readOnly() {
      return readerMode;
    },
    setReadOnly(value) {
      const next = Boolean(value);
      if (next === readerMode) return readerMode;
      readerMode = next;
      textarea.readOnly = next;
      view.dispatch({ effects: readOnly.reconfigure(accessExtensions()) });
      mount.dataset.readOnly = String(disabled || readerMode);
      return readerMode;
    },
    focus(options) {
      // CodeMirror restores the saved selection when a virtualized cell regains focus.
      if (options?.preventScroll) view.focus();
      else view.contentDOM.focus(options);
    },
    placeCaretAt(point) {
      const offset = view.posAtCoords(point);
      if (offset != null) view.dispatch({ selection: { anchor: offset } });
    },
    setSelectionRange(start, end = start, direction = "none", { scroll = true } = {}) {
      const length = view.state.doc.length;
      const from = clampOffset(start, length);
      const to = clampOffset(end, length);
      const anchor = direction === "backward" ? to : from;
      const head = direction === "backward" ? from : to;
      view.dispatch({
        effects: scroll ? EditorView.scrollIntoView(head, { y: "nearest" }) : undefined,
        selection: EditorSelection.single(anchor, head),
      });
    },
    setSearchMatches(matches = [], index = -1) {
      if (destroyed) return;
      pendingSearch = { matches, index, doc: view.state.doc };
      if (searchQueued) return;
      searchQueued = true;
      // onChange runs inside CodeMirror's update listener. Coalesce painting
      // outside that update, and never apply offsets from another buffer.
      queueMicrotask(() => {
        searchQueued = false;
        const next = pendingSearch;
        if (destroyed || next.doc !== view.state.doc) return;
        if (
          paintedSearch?.matches === next.matches &&
          paintedSearch.index === next.index &&
          paintedSearch.doc === next.doc
        )
          return;
        paintedSearch = next;
        view.dispatch({ effects: searchMatchesEffect.of(next) });
      });
    },
    commitPendingDrafts() {
      return commitTableCellDraft(view);
    },
    goToLine(line, column = 1, contextLines = 3) {
      const document = view.state.doc;
      const safeLine = Math.max(1, Math.min(Number(line) || 1, document.lines));
      const lineInfo = document.line(safeLine);
      const safeColumn = Math.max(1, Number(column) || 1);
      const offset = Math.min(lineInfo.to, lineInfo.from + safeColumn - 1);
      view.dispatch({
        effects: EditorView.scrollIntoView(offset, {
          y: "center",
          yMargin: Math.max(0, Number(contextLines) || 0) * 12,
        }),
        selection: EditorSelection.cursor(offset),
      });
      view.focus();
      return { line: safeLine, column: safeColumn, offset };
    },
    lineAtOffset(offset = view.state.selection.main.head) {
      const safeOffset = clampOffset(offset, view.state.doc.length);
      const line = view.state.doc.lineAt(safeOffset);
      return { line: line.number, column: safeOffset - line.from + 1 };
    },
    replaceRange(
      start,
      end,
      value,
      selectionStart,
      selectionEnd,
      { focus = true, isolate = false } = {},
    ) {
      if (disabled || readerMode) return false;
      const documentLength = view.state.doc.length;
      const from = clampOffset(start, documentLength);
      const to = Math.max(from, clampOffset(end, documentLength));
      const replacement = String(value ?? "");
      const nextLength = documentLength - (to - from) + replacement.length;
      const selectionFrom = clampOffset(selectionStart ?? from + replacement.length, nextLength);
      const selectionTo = clampOffset(selectionEnd ?? selectionFrom, nextLength);
      view.dispatch({
        changes: { from, to, insert: replacement },
        selection: EditorSelection.single(selectionFrom, selectionTo),
        annotations: isolate ? isolateHistory.of("full") : undefined,
      });
      if (focus) view.focus();
      return true;
    },
    setAriaLabel(value) {
      textarea.setAttribute("aria-label", String(value || "Markdown editor"));
      view.contentDOM.setAttribute("aria-label", String(value || "Markdown editor"));
    },
    setTextPresentation({ wrap, prompt, blocks = false }) {
      const wrapping = wrap !== false;
      if (emptyPrompt !== prompt || wrapText !== wrapping || blocks !== plainBlocks) {
        plainBlocks = blocks;
        emptyPrompt = prompt;
        wrapText = wrapping;
        view.dispatch({ effects: textPresentation.reconfigure(textExtensions()) });
      }
      if (prompt) view.contentDOM.setAttribute("aria-placeholder", prompt);
      else view.contentDOM.removeAttribute("aria-placeholder");
    },
    setLocale(locale, nextStrings) {
      editorLocale = locale === "fa" ? "fa" : "en";
      view.contentDOM.lang = editorLocale;
      view.contentDOM.removeAttribute("dir");
      if (nextStrings) editorText = { ...nextStrings };
      // Reconfiguring the mode is what puts the new text into the widgets;
      // they are built from a facet the extension carries.
      view.dispatch({
        effects: [
          preview.reconfigure(previewExtensions()),
          selectionTools.reconfigure(selectionExtensions()),
        ],
      });
    },
    get mode() {
      return editorMode;
    },
    /**
     * Switch between live preview and raw source.
     *
     * Only presentation changes; the document is the same Markdown either way,
     * so nothing downstream needs to know which mode is active.
     */
    setMode(value) {
      const next = normalizeEditorMode(value);
      if (next === editorMode) return editorMode;
      editorMode = next;
      view.dispatch({
        effects: [
          preview.reconfigure(previewExtensions()),
          selectionTools.reconfigure(selectionExtensions()),
        ],
      });
      mount.dataset.mode = next;
      view.dom.dataset.editorMode = next;
      return editorMode;
    },
    get theme() {
      return appearanceMode;
    },
    /**
     * Follow the workspace theme.
     *
     * The palette itself lives in CSS custom properties, but CodeMirror still
     * needs to know which side it is on so its own light/dark base rules and
     * floating panels match.
     */
    setTheme(mode) {
      const next = mode === "dark" || mode === "light" ? mode : documentTheme();
      if (next === appearanceMode) return appearanceMode;
      appearanceMode = next;
      view.dispatch({
        effects: appearance.reconfigure(mardasEditorAppearance(next === "dark")),
      });
      return appearanceMode;
    },
    /**
     * Run a named Markdown command.
     *
     * The toolbar, the keyboard, the command palette and the context menu all
     * come through here, so a formatting action means the same thing however
     * it was asked for.
     */
    runCommand(name) {
      if (disabled || readerMode) return false;
      if (name === "undo") return undo(view);
      if (name === "redo") return redo(view);
      if (!markdownDocument) return false;
      return runMarkdownCommand(view, name);
    },
    get typewriter() {
      return typewriterEnabled;
    },
    setTypewriter(value) {
      const next = Boolean(value);
      if (next === typewriterEnabled) return typewriterEnabled;
      typewriterEnabled = next;
      view.dispatch({ effects: writingRhythm.reconfigure(typewriterExtension(next)) });
      return typewriterEnabled;
    },
    /** The word under the caret, used to seed find and link editing. */
    selectionText() {
      const { from, to } = view.state.selection.main;
      return view.state.sliceDoc(from, to);
    },
    setDiagnostics(items = []) {
      const mapped = [];
      for (const item of Array.isArray(items) ? items : []) {
        if (item?.path || !Number(item?.line)) continue;
        const range = diagnosticRange(view.state.doc, item);
        mapped.push({
          ...range,
          message: String(item?.message || item?.code || "Document issue"),
          severity: severity(item?.severity),
          source: item?.code ? String(item.code) : "Mardas Folio",
        });
      }
      view.dispatch(setDiagnostics(view.state, mapped));
    },
    destroy() {
      destroyed = true;
      documentStates.clear();
      view.scrollDOM.removeEventListener("scroll", scroll);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      view.dom.removeEventListener("contextmenu", contextMenu);
      view.dom.removeEventListener("click", followLink);
      view.destroy();
      mount.remove();
      textarea.hidden = false;
      textarea.removeAttribute("aria-hidden");
      textarea.tabIndex = 0;
    },
  };

  mount.dataset.readOnly = String(disabled || readerMode);
  mount.dataset.mode = editorMode;
  view.dom.dataset.editorMode = editorMode;
  return adapter;
}
