import { MARKDOWN_KEY_BINDINGS } from "../../core/keyboard-shortcuts.mjs";

const FORMAT_COMMANDS = [
  ["bold", "bold", "format-bold"],
  ["italic", "italic", "format-italic"],
  ["strike", "strikethrough", "format-strike"],
  ["link", "insertLinkAction", "link", "لینک پیوند"],
  ["code", "code", "format-code"],
  ["highlight", "insertHighlight", "highlight", "برجسته مشخص کردن رنگی"],
  ["bullet-list", "bulletList", "contents"],
  ["ordered-list", "orderedList", "list-ordered"],
  ["task-list", "taskList", "list-task"],
  ["quote", "blockQuote", "quote"],
  ["table", "insertTable", "table", "جدول"],
  ["citation", "insertCitation", "citation", "ارجاع استناد منبع reference"],
  ["code-block", "codeBlock", "source"],
  ["callout", "insertCallout", "callout"],
  ["rule", "horizontalRule", "rule"],
].map(([command, labelKey, symbol, keywords = ""]) => ({
  command,
  id: `format-${command}`,
  labelKey,
  symbol,
  keywords: `${command} markdown insert درج قالب بندی ${keywords}`,
  priority: 45,
}));

const COMMANDS = [
  ...FORMAT_COMMANDS,
  ...Array.from({ length: 6 }, (_, i) => i + 1).map((level) => ({
    command: `heading-${level}`,
    id: `format-heading-${level}`,
    labelKey: "heading",
    symbol: "format-heading",
    level,
    keywords: `heading h${level} عنوان`,
    priority: 43,
  })),
  {
    command: "paragraph",
    id: "format-paragraph",
    labelKey: "paragraphText",
    symbol: "format-heading",
    keywords: "paragraph plain text متن معمولی",
    priority: 43,
  },
  ...[
    ["image", "insertImage", "image", "image photo تصویر عکس", 45],
    ["footnote", "insertFootnote", "footnote", "footnote note reference پانویس", 46],
    ["math-inline", "insertMathInline", "maths", "math formula equation latex فرمول ریاضی", 45],
    ["math-block", "insertMathBlock", "maths-block", "math display block equation فرمول", 44],
    ["mermaid", "insertDiagram", "diagram", "mermaid diagram graph chart نمودار", 43],
  ].map(([command, labelKey, symbol, keywords, priority]) => ({
    command,
    id: command === "mermaid" ? "insert-diagram" : `insert-${command}`,
    labelKey,
    symbol,
    keywords,
    priority,
  })),
  ...[
    ["undo", "undo واگرد بازگشت", "Ctrl Z"],
    ["redo", "redo ازنو انجام دوباره", "Ctrl Shift Z"],
  ].map(([command, keywords, shortcut]) => ({
    command,
    id: command,
    labelKey: command,
    symbol: command,
    history: true,
    keywords,
    shortcut,
    priority: 62,
  })),
];

const byCommand = new Map(COMMANDS.map((action) => [action.command, action]));
const keys = new Map(MARKDOWN_KEY_BINDINGS.map(({ command, key }) => [command, key]));
const OUTSIDE_EDITOR = ["bold", "italic", "link"];

function enabled(action, context) {
  if (action.history) return context.editable && Boolean(context.history?.[action.command]);
  return (
    context.canFormat &&
    (action.command === "image" || context.supportsCommand?.(action.command) !== false)
  );
}

export function createEditorCommandActions({ t, readContext, execute }) {
  let controlBinding;

  function run(command, options = {}, previous = null) {
    const action = byCommand.get(command);
    const context = readContext();
    if (!action || !enabled(action, context)) return false;
    if (
      previous &&
      (previous.document !== context.document || previous.surface !== context.surface)
    )
      return false;
    return execute(command, options);
  }

  function describe(action, context) {
    const { command, id, labelKey, level, symbol, keywords, priority } = action;
    const key = keys.get(command);
    return {
      id,
      key: command,
      label: level ? `${t(labelKey)} ${level}` : t(labelKey),
      symbol,
      keywords,
      priority,
      shortcut:
        action.shortcut ??
        key
          ?.split("-")
          .map((part) => (part === "Mod" ? "Ctrl" : part.length === 1 ? part.toUpperCase() : part))
          .join(" "),
      enabled: enabled(action, context),
      run: () => run(command, {}, context),
    };
  }

  return {
    run,
    bindControls(root, beforeRun) {
      controlBinding?.abort();
      const binding = new AbortController();
      controlBinding = binding;
      root.addEventListener(
        "click",
        (event) => {
          const button = event.target.closest?.("button[data-editor-command]");
          if (!button || button.disabled || !root.contains(button)) return;
          beforeRun(button);
          run(button.dataset.editorCommand, { trigger: button });
        },
        { signal: binding.signal },
      );
      return () => binding.abort();
    },
    describe: (command) => describe(byCommand.get(command), readContext()),
    paletteEntries() {
      const context = readContext();
      return COMMANDS.map((command) => describe(command, context));
    },
    updateControls(controls, context = readContext()) {
      for (const control of controls) {
        const command = control.dataset.editorCommand;
        control.disabled = !enabled(byCommand.get(command), context);
        const flag = context.flags?.[command];
        if (typeof flag === "boolean" || typeof flag === "string")
          control.setAttribute("aria-pressed", String(flag));
        else control.removeAttribute("aria-pressed");
      }
    },
    insertLabelKey: (command) => byCommand.get(command)?.labelKey,
    runOutsideEditorShortcut(key, event) {
      if (event.defaultPrevented || event.shiftKey) return false;
      const command = OUTSIDE_EDITOR.find((name) => keys.get(name) === `Mod-${key}`);
      return command ? run(command) : false;
    },
  };
}
