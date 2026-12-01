/** Fenced code stays in CodeMirror; only its Markdown scaffolding is a widget. */
import { EditorSelection, MapMode, StateEffect, StateField, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { createCopyButton } from "../frontend/js/ui/copy-button.mjs";
import { createCodeWrapButton } from "../frontend/js/ui/code-wrap.mjs";
import { spriteIcon } from "../frontend/js/ui/icons.mjs";
import { positionHeaderPopup } from "../frontend/js/features/workspace/header-popup.mjs";

export const setCodeWrap = StateEffect.define();
export const codeWrapState = StateField.define({
  create: () => new Set(),
  update(value, transaction) {
    const effect = transaction.effects.find((item) => item.is(setCodeWrap));
    if (!effect && !transaction.docChanged) return value;
    const next = new Set();
    for (const position of value) {
      const mapped = transaction.changes.mapPos(position, 1, MapMode.TrackDel);
      if (mapped != null) next.add(mapped);
    }
    if (effect) {
      if (effect.value.wrapped) next.delete(effect.value.position);
      else next.add(effect.value.position);
    }
    return next;
  },
});

const setCodePick = StateEffect.define();
const pickableCodeLine = Decoration.line({ attributes: { "data-code-pick": "" } });
const pickedCodeLine = Decoration.line({
  attributes: { "data-code-pick": "", "data-code-picked": "" },
});

export const codePickState = StateField.define({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged) return Decoration.none;
    return transaction.effects.find((effect) => effect.is(setCodePick))?.value ?? value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function wrapsCode(state, position) {
  return !state.field(codeWrapState, false)?.has(position);
}

const TEXT = {
  en: {
    block: "Code block",
    language: "Code language",
    plain: "Plain text",
    edit: "Add code",
    copy: "Copy code",
    copied: "Copied",
    failed: "Copy failed",
    settings: "Code block settings",
    highlight: "Highlighted lines",
    added: "Added lines",
    removed: "Removed lines",
    numbers: "Show line numbers",
    pick: "Click or drag across lines. Apply to save, or Esc to cancel.",
    input: "Line numbers or ranges",
    invalid: "Enter lines within this code block.",
    apply: "Apply",
    cancel: "Cancel",
  },
  fa: {
    block: "بلوک کد",
    language: "زبان کد",
    plain: "متن ساده",
    edit: "افزودن کد",
    copy: "کپی کد",
    copied: "کپی شد",
    failed: "کپی نشد",
    settings: "تنظیمات بلوک کد",
    highlight: "خط‌های برجسته",
    added: "خط‌های افزوده‌شده",
    removed: "خط‌های حذف‌شده",
    numbers: "نمایش شمارهٔ خط‌ها",
    pick: "خط‌ها را با کلیک یا کشیدن انتخاب کنید. اعمال برای ثبت و Esc برای لغو.",
    input: "شماره یا بازهٔ خط‌ها",
    invalid: "شماره یا بازه‌ای در همین بلوک کد وارد کنید.",
    apply: "اعمال",
    cancel: "لغو",
  },
};
const LANGUAGES = [
  "javascript",
  "typescript",
  "python",
  "bash",
  "json",
  "html",
  "css",
  "sql",
  "rust",
  "java",
  "c",
  "cpp",
  "markdown",
  "yaml",
  "diff",
  "go",
  "csharp",
  "ruby",
  "lua",
  "powershell",
  "dockerfile",
];

function codeBodyPrefix(opener, opening) {
  // A fence may start on the list-marker row. Continuation code belongs under
  // the marker's content column, while blockquote marks remain structural.
  return opener.text
    .slice(0, opening.from - opener.from)
    .replace(/(?:[-+*]|\d+[.)])[ \t]+$/, (marker) => " ".repeat(marker.length));
}

function stripCodePrefix(line, prefix) {
  if (!prefix) return line;
  let content = line,
    rest = prefix;
  // Quote marks may independently include their optional following space on
  // each physical row (`>````, `> code`, `>> code`). They are still the same
  // structural prefix, rather than code indentation to copy or edit.
  for (;;) {
    const expected = /^[ \t]*> ?/.exec(rest);
    if (!expected) break;
    const actual = /^[ \t]*> ?/.exec(content);
    if (!actual) return line;
    rest = rest.slice(expected[0].length);
    content = content.slice(actual[0].length);
  }
  if (content.startsWith(rest)) return content.slice(rest.length);
  if (/^ *$/.test(rest)) return content.replace(new RegExp(`^ {0,${rest.length}}`), "");
  return content;
}

/** Copy semantic code, omitting list/quote/fence indentation scaffolding. */
export function codeBodyText(state, spec) {
  return state.doc
    .sliceString(spec.bodyFrom, spec.bodyTo)
    .split("\n")
    .map((line) => stripCodePrefix(line, spec.bodyPrefix))
    .join("\n");
}

/** Hide container/fence indentation, keeping every semantic code space. */
export function codeBodyPrefixRanges(state, spec) {
  const ranges = [];
  const first = state.doc.lineAt(spec.openerFrom).number + 1;
  const last = state.doc.lineAt(spec.to).number;
  for (let number = first; number <= last; number += 1) {
    const line = state.doc.line(number);
    const length = line.text.length - stripCodePrefix(line.text, spec.bodyPrefix).length;
    if (length) ranges.push([line.from, line.from + length]);
  }
  return ranges;
}

const range = /^(\d{1,15})(?:-(\d{1,15}))?$/;
const lineNumber = /^(?:linenos|line-?numbers|numberlines|numbered)$/i;
const rangeKeys = {
  ranges: /^(?:hl[_-]lines|highlight|line-highlight|lines|emphasize-lines)$/,
  added: /^(?:added|added[-_]lines)$/,
  removed: /^(?:removed|removed[-_]lines)$/,
};
const fenceOption = /([a-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/gi;

function lineRanges(value) {
  return value.split(/[,;\s]+/).flatMap((part) => {
    const match = range.exec(part);
    if (!match) return [];
    const first = Number(match[1]);
    const last = Number(match[2] || match[1]);
    return Number.isSafeInteger(last) && first > 0 && last >= first ? [[first, last]] : [];
  });
}

export function codePresentation(attributes) {
  const values = new Map();
  const bare = attributes.replace(fenceOption, (_, key, double, single, plain) => {
    values.set(key.toLowerCase(), double ?? single ?? plain);
    return " ";
  });
  const options = Array.from(values);
  const option = (keys) => options.find(([key]) => keys.test(key))?.[1] ?? "";
  const start = Number(option(/^(?:start|start-?line|line-start|lineno-?start|first-line)$/));
  const numbered =
    bare.split(/[{}\s]+/).some((word) => lineNumber.test(word.replace(/^\./, ""))) ||
    options.some(
      ([key, value]) => lineNumber.test(key) && /^(?:1|true|yes|on|table|inline)$/i.test(value),
    );
  const ranges = options
    .filter(([key]) => rangeKeys.ranges.test(key))
    .flatMap(([, value]) => lineRanges(value));
  for (const brace of bare.matchAll(/\{([0-9,;\s-]+)\}/g)) ranges.push(...lineRanges(brace[1]));
  return {
    title: option(/^(?:title|filename|file|caption|name)$/),
    numbered,
    start: Number.isSafeInteger(start) && start > 0 ? start : 1,
    ranges,
    added: lineRanges(option(rangeKeys.added)),
    removed: lineRanges(option(rangeKeys.removed)),
  };
}

export function codeRowAttributes(state, spec, at) {
  const { numbered, start, ranges, added, removed } = spec.presentation;
  const diff = /^(diff|patch)$/i.test(spec.language);
  if (!numbered && !ranges.length && !added.length && !removed.length && !diff) return null;
  if (at < spec.bodyFrom || at >= spec.bodyTo) return null;
  const line = state.doc.lineAt(at);
  const index = line.number - state.doc.lineAt(spec.openerFrom).number;
  const number = index + start - 1;
  // Follow the publisher: a range reaching below the first displayed
  // number uses snippet-relative numbering for that option.
  const inRanges = (list) => {
    const shouldUseSourceNumbers = start > 1 && list.every(([first]) => first >= start);
    const lineNumber = shouldUseSourceNumbers ? number : index;
    return list.some(([first, last]) => lineNumber >= first && lineNumber <= last);
  };
  const text = diff ? stripCodePrefix(line.text, spec.bodyPrefix) : "";
  const change = inRanges(added)
    ? "added"
    : inRanges(removed)
      ? "removed"
      : diff && /^\+(?!\+\+)/.test(text)
        ? "added"
        : diff && /^-(?!--)/.test(text)
          ? "removed"
          : "";
  return {
    number: numbered ? String(number) : "",
    highlighted: inRanges(ranges),
    added: change === "added",
    removed: change === "removed",
  };
}

/** Positions come from the actual parsed node, including longer/tilde fences. */
export function fencedCodeSpec(state, value) {
  const node = value.node || value;
  if (node.name !== "FencedCode") return null;
  const opener = state.doc.lineAt(node.from);
  const marks = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === "CodeMark") marks.push(child);
  }
  if (!marks.length) return null;
  const opening = marks[0];
  const closing =
    marks.length > 1 && state.doc.lineAt(marks.at(-1).from).number > opener.number
      ? marks.at(-1)
      : null;
  const rawInfo = state.doc.sliceString(opening.to, opener.to);
  const firstToken = /^\s*(\S+)/.exec(rawInfo);
  const brace = /^\s*\{([^}]*)\}/.exec(rawInfo);
  const languageClass = brace && /(?:^|\s)\.([a-z_][\w.+#-]*)/i.exec(brace[1]);
  const language = brace ? languageClass?.[1] || "" : firstToken?.[1] || "";
  const infoStart = opening.to + rawInfo.length - rawInfo.trimStart().length;
  const languageFrom = languageClass
    ? opening.to +
      rawInfo.indexOf("{") +
      1 +
      languageClass.index +
      languageClass[0].length -
      language.length
    : infoStart;
  const languageTo = languageFrom + language.length;
  const attributes = (
    brace ? rawInfo.trimStart() : state.doc.sliceString(languageTo, opener.to)
  ).trim();
  const bodyFrom = Math.min(opener.to + 1, state.doc.length);
  const bodyTo = closing ? state.doc.lineAt(closing.from).from : node.to;
  const bodyPrefix = codeBodyPrefix(opener, opening);
  return {
    from: node.from,
    to: node.to,
    openerFrom: opener.from,
    openerTo: opener.to,
    openerText: opener.text,
    infoFrom: opening.to,
    languageFrom,
    languageTo,
    language,
    hasBrace: Boolean(brace),
    attributes,
    presentation: codePresentation(attributes),
    bodyFrom,
    bodyTo,
    bodyPrefix,
    editFrom:
      bodyFrom < bodyTo
        ? bodyFrom +
          state.doc.lineAt(bodyFrom).text.length -
          stripCodePrefix(state.doc.lineAt(bodyFrom).text, bodyPrefix).length
        : bodyFrom,
    closeFrom: closing?.from ?? null,
    closeTo: closing?.to ?? null,
    closeText: closing ? state.doc.sliceString(closing.from, closing.to) : "",
  };
}

function currentSpec(view, spec) {
  return (
    spec.to <= view.state.doc.length &&
    view.state.doc.lineAt(spec.openerFrom).text === spec.openerText &&
    (spec.closeFrom == null ||
      view.state.doc.sliceString(spec.closeFrom, spec.closeTo) === spec.closeText)
  );
}

export function codeLanguageChange(state, spec, language) {
  if (!/^[A-Za-z0-9_+.#-]*$/.test(language)) return null;
  // Keeping attributes after a missing language would turn the first one into
  // the language. An explicit text language retains their exact spelling.
  const name = language || (spec.attributes ? "text" : "");
  const insert = spec.hasBrace && !spec.language ? name + " " : name;
  if (state.doc.sliceString(spec.languageFrom, spec.languageTo) === insert) return null;
  return { from: spec.languageFrom, to: spec.languageTo, insert };
}

const formatRanges = (ranges) =>
  ranges.map(([from, to]) => (from === to ? String(from) : from + "-" + to)).join(", ");

export function codeLineOptionsChange(state, spec, values) {
  const info = state.sliceDoc(spec.infoFrom, spec.openerTo);
  // Consume each quoted value as a unit so a title that mentions a setting
  // is preserved. Numeric braces are an alternate spelling of highlights.
  const tokens = new RegExp(fenceOption.source + "|\\{[0-9,;\\s-]+\\}", "gi");
  const remaining = info.replace(tokens, (text, key) =>
    (!key && "ranges" in values) ||
    (key && Object.keys(values).some((kind) => rangeKeys[kind].test(key.toLowerCase())))
      ? ""
      : text,
  );
  const clean = remaining.trimEnd();
  const attributes = [
    ["hl_lines", values.ranges],
    ["added", values.added],
    ["removed", values.removed],
  ]
    .filter(([, ranges]) => ranges?.length)
    .map(([key, ranges]) => key + '="' + formatRanges(ranges) + '"');
  const insert = attributes.length
    ? (clean.trim() ? clean : "text") + " " + attributes.join(" ")
    : clean;
  return insert === info ? null : { from: spec.infoFrom, to: spec.openerTo, insert };
}

function codeNumberingChange(state, spec) {
  const info = state.sliceDoc(spec.infoFrom, spec.openerTo);
  const tokens = new RegExp(
    fenceOption.source +
      "|(^|[\\s{])\\.?(?:linenos|line-?numbers|numberlines|numbered)(?=$|[\\s}])",
    "gi",
  );
  const clean = info
    .replace(tokens, (token, key, _double, _single, _plain, prefix) =>
      key ? (lineNumber.test(key) ? "" : token) : prefix,
    )
    .trimEnd();
  const insert = spec.presentation.numbered ? clean : (clean.trim() ? clean : "text") + " linenos";
  return insert === info ? null : { from: spec.infoFrom, to: spec.openerTo, insert };
}

function applyLineChange(view, change) {
  if (!change) return;
  view.dispatch({
    changes: change,
    annotations: [isolateHistory.of("full"), Transaction.userEvent.of("input.code-settings")],
  });
}

function groupedRanges(numbers) {
  const ranges = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && last[1] === number - 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges;
}

const codeMenus = new WeakMap();
export const codePickLifecycle = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
    }
    update(update) {
      if (update.docChanged || update.state.readOnly) codeMenus.get(this.view)?.(false);
    }
    destroy() {
      codeMenus.get(this.view)?.(false);
    }
  },
);

function codeSettings(view, spec, labels, trigger, root) {
  const popup = document.createElement("div");
  popup.className = "cm-table-actions-menu cm-code-options";
  popup.popover = "auto";
  popup.setAttribute("role", "group");
  popup.setAttribute("aria-label", labels.settings);
  const bar = document.createElement("span");
  bar.className = "cm-code-pick-bar";
  bar.hidden = true;
  const status = document.createElement("span");
  status.className = "cm-code-pick-status";
  status.setAttribute("role", "status");
  function action(text, run) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", run);
    return button;
  }
  let stop = () => {};
  const cancel = action(labels.cancel, () => stop(true));
  let commit = () => {};
  const apply = action(labels.apply, () => commit());
  cancel.className = "button secondary";
  apply.className = "button primary";
  const input = document.createElement("input");
  input.dir = "ltr";
  input.ariaLabel = input.placeholder = labels.input;
  bar.append(status, input, cancel, apply);
  root.append(popup);

  const numbering = action(labels.numbers, () => {
    popup.hidePopover();
    if (!view.state.readOnly && currentSpec(view, spec)) {
      applyLineChange(view, codeNumberingChange(view.state, spec));
      view.focus();
    }
  });
  numbering.setAttribute("aria-pressed", String(spec.presentation.numbered));
  popup.append(numbering);

  function pick(kind) {
    popup.hidePopover();
    codeMenus.get(view)?.(false);
    if (view.state.readOnly || !currentSpec(view, spec)) return;
    const base = view.state.doc;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const opener = base.lineAt(spec.openerFrom).number;
    const from = opener + 1;
    const last = base.lineAt(Math.max(spec.bodyFrom, spec.bodyTo - 1)).number;
    const start = spec.presentation.start;
    const current = spec.presentation[kind];
    const relative = start > 1 && current.some(([number]) => number < start);
    const selected = new Set();
    const numberFor = (line) => line - opener + start - 1;
    for (let line = from; line <= last && spec.bodyFrom < spec.bodyTo; line++) {
      const number = numberFor(line);
      const originalNumber = relative ? line - opener : number;
      if (current.some(([a, b]) => originalNumber >= a && originalNumber <= b))
        selected.add(number);
    }
    const original = new Set(selected);
    function lineFor(row) {
      const position = view.posAtDOM(row);
      return position >= spec.bodyFrom && position < spec.bodyTo
        ? base.lineAt(position).number
        : null;
    }
    function refresh() {
      if (view.state.doc !== base) return stop(false);
      const lines = [];
      for (let line = from; line <= last && spec.bodyFrom < spec.bodyTo; line++) {
        const decoration = selected.has(numberFor(line)) ? pickedCodeLine : pickableCodeLine;
        lines.push(decoration.range(base.line(line).from));
      }
      view.dispatch({ effects: setCodePick.of(Decoration.set(lines)) });
    }
    let drag = null;
    function pointer(event) {
      const row = event.target.closest?.(".cm-code-line");
      if (!row || event.button > 0 || view.state.doc !== base) return;
      const line = lineFor(row);
      if (line == null) return;
      const number = numberFor(line);
      if (event.type === "pointerdown")
        drag = { from: line, adds: !selected.has(number), previous: new Set(selected) };
      if (!drag || (event.type === "pointermove" && (!(event.buttons & 1) || drag.last === line)))
        return;
      drag.last = line;
      event.stopImmediatePropagation();
      event.preventDefault();
      selected.clear();
      for (const initial of drag.previous) selected.add(initial);
      for (let row = Math.min(line, drag.from); row <= Math.max(line, drag.from); row++) {
        if (drag.adds) selected.add(numberFor(row));
        else selected.delete(numberFor(row));
      }
      input.setCustomValidity("");
      input.value = formatRanges(groupedRanges(selected));
      refresh();
    }
    input.value = formatRanges(groupedRanges(selected));
    input.setCustomValidity("");
    input.addEventListener(
      "input",
      () => {
        const raw = input.value
          .replace(/[۰-۹٠-٩]/g, (digit) => digit.charCodeAt(0) % 16)
          .replaceAll("–", "-");
        const ranges = lineRanges(raw);
        const invalid =
          raw.split(/[,;\s]+/).some((part) => part && !lineRanges(part).length) ||
          ranges.some(([first, end]) => first < start || end > numberFor(last));
        input.setCustomValidity(invalid ? labels.invalid : "");
        if (invalid) return;
        selected.clear();
        for (let line = from; line <= last && spec.bodyFrom < spec.bodyTo; line++) {
          const number = numberFor(line);
          if (ranges.some(([a, b]) => a <= number && number <= b)) selected.add(number);
        }
        refresh();
      },
      options,
    );
    input.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          commit();
        }
      },
      options,
    );
    stop = (restore) => {
      if (controller.signal.aborted) return;
      controller.abort();
      if (codeMenus.get(view) === stop) codeMenus.delete(view);
      bar.remove();
      const decorations = view.state.field(codePickState, false);
      if (decorations && decorations !== Decoration.none) {
        // Widget destruction can run during a CodeMirror update.
        queueMicrotask(() => {
          if (
            view.dom.isConnected &&
            !codeMenus.has(view) &&
            view.state.field(codePickState, false) === decorations
          )
            view.dispatch({ effects: setCodePick.of(Decoration.none) });
        });
      }
      if (restore) (trigger.isConnected ? trigger : view.contentDOM).focus({ preventScroll: true });
    };
    codeMenus.set(view, stop);
    commit = () => {
      if (!input.reportValidity()) return;
      stop(false);
      if (view.state.doc !== base || view.state.readOnly) return;
      if (
        original.size === selected.size &&
        [...original].every((number) => selected.has(number))
      ) {
        view.focus();
        return;
      }
      applyLineChange(
        view,
        codeLineOptionsChange(view.state, spec, { [kind]: groupedRanges(selected) }),
      );
      view.focus();
    };
    view.dom.addEventListener("pointerdown", pointer, options);
    view.dom.addEventListener("pointermove", pointer, options);
    view.dom.ownerDocument.addEventListener(
      "pointerup",
      () => {
        drag = null;
      },
      options,
    );
    view.dom.ownerDocument.addEventListener(
      "pointercancel",
      () => {
        drag = null;
      },
      options,
    );
    view.dom.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || event.isComposing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        stop(true);
      },
      options,
    );
    status.textContent = labels[kind === "ranges" ? "highlight" : kind] + " · " + labels.pick;
    bar.hidden = false;
    view.scrollDOM.before(bar);
    cancel.focus({ preventScroll: true });
    refresh();
    view.requestMeasure();
  }
  for (const [kind, text] of [
    ["ranges", labels.highlight],
    ["added", labels.added],
    ["removed", labels.removed],
  ]) {
    const button = action(text, () => pick(kind));
    button.disabled = spec.bodyFrom === spec.bodyTo;
    popup.append(button);
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", () => {
    if (!currentSpec(view, spec)) return;
    if (popup.matches(":popover-open")) popup.hidePopover();
    else {
      popup.showPopover();
      positionHeaderPopup(popup, trigger);
      numbering.focus({ preventScroll: true });
    }
  });
  popup.addEventListener("toggle", () =>
    trigger.setAttribute("aria-expanded", String(popup.matches(":popover-open"))),
  );
}

export class CodeBlockHeaderWidget extends WidgetType {
  constructor(spec, locale = "en", readOnly = false, wrapped = true) {
    super();
    this.spec = spec;
    this.locale = locale;
    this.readOnly = readOnly;
    this.wrapped = wrapped;
  }
  eq(other) {
    return (
      this.locale === other.locale &&
      this.readOnly === other.readOnly &&
      this.wrapped === other.wrapped &&
      Object.keys(this.spec).every(
        (key) => key === "presentation" || this.spec[key] === other.spec[key],
      )
    );
  }
  ignoreEvent() {
    return true;
  }
  toDOM(view) {
    const spec = this.spec;
    const labels = TEXT[this.locale] || TEXT.en;
    const root = document.createElement("span");
    root.className = "cm-code-header";
    root.contentEditable = "false";
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", labels.block);
    const language = document.createElement("select");
    language.className = "cm-code-language";
    language.setAttribute("aria-label", labels.language);
    const options = ["", ...LANGUAGES];
    if (spec.language && spec.language !== "text" && !options.includes(spec.language))
      options.push(spec.language);
    for (const value of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value || labels.plain;
      language.append(option);
    }
    language.value = spec.language === "text" ? "" : spec.language;
    language.disabled = view.state.readOnly;
    language.addEventListener("change", () => {
      if (view.state.readOnly || !currentSpec(view, spec)) return;
      const change = codeLanguageChange(view.state, spec, language.value);
      if (change)
        view.dispatch({
          changes: change,
          annotations: [isolateHistory.of("full"), Transaction.userEvent.of("input.code-language")],
        });
      view.focus();
    });
    language.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        view.focus();
      }
    });
    const actions = document.createElement("span");
    actions.className = "cm-code-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = labels.edit;
    edit.disabled = view.state.readOnly;
    edit.addEventListener("click", () => {
      if (view.state.readOnly || !currentSpec(view, spec)) return;
      let position = spec.editFrom;
      const transaction = { selection: EditorSelection.cursor(position), scrollIntoView: true };
      if (spec.bodyFrom === spec.bodyTo) {
        // Empty/unclosed fences still need a real editable body row. This is
        // one normal source transaction, so one Undo restores the original.
        const needsOpeningBreak = spec.bodyFrom === spec.openerTo;
        transaction.changes = {
          from: position,
          insert: needsOpeningBreak ? `\n${spec.bodyPrefix}\n` : `${spec.bodyPrefix}\n`,
        };
        position += spec.bodyPrefix.length + (needsOpeningBreak ? 1 : 0);
        transaction.selection = EditorSelection.cursor(position);
        transaction.annotations = [
          isolateHistory.of("full"),
          Transaction.userEvent.of("input.code-body"),
        ];
      }
      view.dispatch(transaction);
      view.focus();
    });
    const copy = createCopyButton(document, {
      read: () => (currentSpec(view, spec) ? codeBodyText(view.state, spec) : null),
      labels,
      className: "cm-code-copy",
    });
    const wrap = createCodeWrapButton(document, this.wrapped, (wrapped) => {
      if (!currentSpec(view, spec)) return;
      view.dispatch({ effects: setCodeWrap.of({ position: spec.openerFrom, wrapped }) });
      requestAnimationFrame(() => {
        const line = view.domAtPos(spec.openerFrom).node;
        (line.nodeType === 1 ? line : line.parentElement)
          ?.closest(".cm-line")
          ?.querySelector(".code-wrap-button")
          ?.focus({ preventScroll: true });
      });
    });
    if (spec.bodyFrom === spec.bodyTo && !view.state.readOnly) actions.append(edit);
    if (!view.state.readOnly) {
      const options = document.createElement("button");
      options.type = "button";
      options.className = "cm-code-settings";
      options.ariaLabel = options.title = labels.settings;
      options.append(spriteIcon("settings"));
      codeSettings(view, spec, labels, options, root);
      actions.append(options);
    }
    actions.append(wrap, copy);
    const identity = document.createElement("span");
    identity.className = "cm-code-identity";
    if (spec.presentation.title) {
      const title = document.createElement("span");
      title.className = "cm-code-filename";
      title.textContent = title.title = spec.presentation.title;
      title.dir = "auto";
      identity.append(title);
    }
    identity.append(language);
    root.prepend(identity, actions);
    return root;
  }
}
