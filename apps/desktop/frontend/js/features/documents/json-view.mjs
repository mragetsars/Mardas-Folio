import { jsonTree, replaceScalar } from "./json-source.mjs";
import { historyShortcut } from "../../core/keyboard-shortcuts.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { renderFieldError } from "../../ui/field-error.mjs";

function node(tag, text) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  return result;
}
function button(label, run, className = "button secondary") {
  const result = node("button", label);
  result.type = "button";
  result.className = className;
  result.addEventListener("click", run);
  return result;
}
export function createJsonView(host, { t, current, editable, apply, undo, sourceMode }) {
  let previous = null;
  const batchSize = 40;
  let live;
  const invalidDrafts = new Map();

  function commitPendingDrafts() {
    if (!invalidDrafts.size) return true;
    const firstInvalid = invalidDrafts.keys().next().value;
    live?.reveal(firstInvalid)?.querySelector('[aria-invalid="true"]')?.focus();
    return false;
  }
  function changeHistory(command) {
    if (!live || !commitPendingDrafts()) return;
    const path = document.activeElement?.closest(".json-field")?.dataset.path;
    if (undo(command)) {
      render(current(), previous.locale);
      if (path) live?.reveal(path)?.querySelector("input,textarea,button")?.focus();
    }
  }
  host.addEventListener("keydown", (event) => {
    const command = historyShortcut(event);
    if (command && !event.target.matches('[aria-invalid="true"]')) {
      event.preventDefault();
      event.stopPropagation();
      changeHistory(command);
    }
  });
  function render(model, locale) {
    let source = model.content;
    const writable = editable();
    if (
      previous?.model === model &&
      previous.source === source &&
      previous.writable === writable &&
      previous.locale === locale
    )
      return;
    const same = previous?.model === model;
    const sameSource = same && previous.source === source && writable;
    if (!sameSource) invalidDrafts.clear();
    const focused = document.activeElement;
    const focusPath =
      sameSource && host.contains(focused) ? focused.closest(".json-field")?.dataset.path : null;
    const selection =
      focusPath && typeof focused.selectionStart === "number"
        ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection]
        : null;
    const expanded = new Set(
      same ? [...host.querySelectorAll("details[open]")].map((d) => d.dataset.path) : [],
    );
    const scroll = same ? host.scrollTop : 0;
    previous = { model, source, writable, locale };
    live = null;
    host.replaceChildren();
    let root;
    try {
      root = jsonTree(source);
    } catch (err) {
      host.append(node("p", t(err instanceof RangeError ? "jsonLarge" : "jsonInvalid")));
      if (err instanceof SyntaxError) host.append(node("small", err.message));
      host.append(button(t("viewSource"), sourceMode));
      return;
    }
    const tree = node("div");
    tree.className = "field-tree";
    host.append(tree);
    const fields = [];
    const branches = new Map();
    function collect(value, path, label) {
      if (value.children) {
        value.children.forEach(({ node, key }, i) => collect(node, path + "/" + i, key));
      } else {
        fields.push({ value, path, label });
      }
    }
    collect(root, "root", t("jsonFields"));
    const valueOf = (value) =>
      value.type === "string"
        ? JSON.parse(source.slice(value.from, value.to))
        : source.slice(value.from, value.to);
    function pageList(parent, entries, draw, needed = 0) {
      let offset = 0;
      function append() {
        parent.querySelector(":scope > .json-more")?.remove();
        const end = Math.min(entries.length, Math.max(offset + batchSize, needed + 1));
        for (; offset < end; offset++) parent.append(draw(entries[offset], offset));
        if (offset < entries.length)
          parent.append(button(t("showMore"), append, "button secondary json-more"));
      }
      append();
      return (index) => {
        if (index >= offset) {
          needed = index;
          append();
        }
      };
    }
    function field(value, key, path, depth, label) {
      if (!value.children) {
        const row = node("div");
        row.className = "json-field";
        row.dataset.path = path;
        const name = node("span", label);
        name.dir = "auto";
        row.append(name);
        const initial = valueOf(value);
        if (!writable || value.type === "null") {
          const text = node("span", initial || t("jsonEmpty"));
          text.dir = "auto";
          row.append(text);
          return row;
        }
        let isolate = true;
        const error = node("small");
        error.id = host.id + "-" + path.replaceAll("/", "-") + "-problem";
        error.setAttribute("role", "alert");
        error.hidden = true;

        function showProblem(reason) {
          renderFieldError(input, error, reason ? t(reason) : "");
          error.hidden = !reason;
        }

        function invalid(reason) {
          if (reason) invalidDrafts.set(path, { value: input.value, reason });
          else invalidDrafts.delete(path);
          showProblem(reason);
        }
        function publish(raw) {
          if (current() !== model || model.content !== source || !editable()) {
            invalid("shelfResumeChanged");
            return false;
          }
          let next;
          try {
            next = replaceScalar(source, value, raw);
          } catch {
            invalid("jsonValueError");
            return false;
          }
          invalid("");
          if (next === source) return true;
          if (!apply(next, isolate)) {
            invalid("shelfResumeChanged");
            return false;
          }
          // No structural edit here. Retain the mounted controls and their
          // caret, updating only subsequent scalar offsets in document order.
          const delta = next.length - source.length;
          if (delta) {
            for (const other of fields) {
              if (other.value.from < value.to) continue;
              other.value.from += delta;
              other.value.to += delta;
            }
            value.to += delta;
          }
          source = previous.source = next;
          isolate = false;
          return true;
        }
        const boolean = value.type === "boolean";
        const input = node(boolean ? "button" : value.type === "string" ? "textarea" : "input");
        input.setAttribute("aria-label", label);
        input.setAttribute("aria-describedby", error.id);
        const draft = invalidDrafts.get(path);
        if (boolean) {
          input.type = "button";
          input.setAttribute("role", "switch");
          input.setAttribute("aria-checked", initial);
          input.textContent = initial;
          input.onclick = () => {
            const raw = String(valueOf(value) !== "true");
            isolate = true;
            if (publish(raw)) {
              input.setAttribute("aria-checked", raw);
              input.textContent = raw;
            }
          };
        } else {
          input.dir = value.type === "number" ? "ltr" : "auto";
          input.value = draft?.value ?? initial;
          if (value.type === "string") {
            input.rows = 1;
            input.placeholder = t("jsonEmpty");
          }
          input.oninput = () =>
            publish(value.type === "string" ? JSON.stringify(input.value) : input.value.trim());
          input.onblur = () => {
            isolate = true;
          };
          input.onkeydown = (event) => {
            if (event.key === "Escape" && !error.hidden) {
              event.stopPropagation();
              input.value = valueOf(value);
              invalid("");
            }
          };
        }
        if (draft) showProblem(draft.reason);
        row.append(input, error);
        return row;
      }
      const branch = node("details"),
        summary = node("summary", label),
        body = node("div");
      branch.dataset.path = path;
      body.className = "json-branch";
      summary.append(
        node("small", new Intl.NumberFormat(locale).format(value.children.length)),
        spriteIcon("chevron-down"),
      );
      branch.append(summary, body);
      let ensure;
      function load(index = 0) {
        if (!branch.open) return;
        if (!ensure)
          ensure = pageList(
            body,
            value.children,
            ({ key: childKey, node: child }, i) =>
              field(child, childKey, path + "/" + i, depth + 1, childKey),
            index,
          );
        else ensure(index);
      }
      branches.set(path, { branch, load });
      branch.open = depth === 0 || expanded.has(path) || (!same && key === "basics" && depth === 1);
      load();
      branch.ontoggle = () => load();
      return branch;
    }
    tree.append(field(root, "", "root", 0, t("jsonFields")));
    host.scrollTop = scroll;
    function reveal(path) {
      let parent = "root";
      for (const index of path.split("/").slice(1)) {
        const entry = branches.get(parent);
        if (!entry) return;
        entry.branch.open = true;
        entry.load(Number(index));
        parent += "/" + index;
      }
      return tree.querySelector('[data-path="' + path + '"]');
    }
    live = { reveal, fields, valueOf };
    if (focusPath) {
      const input = reveal(focusPath)?.querySelector("input,textarea,button");
      input?.focus({ preventScroll: true });
      if (selection) input?.setSelectionRange?.(...selection);
    }
  }
  return {
    render,
    changeHistory,
    commitPendingDrafts,
    findFields() {
      return (
        live?.fields.flatMap(({ path, label, value }) => [
          { path, text: label, key: true },
          { path, text: live.valueOf(value) },
        ]) || []
      );
    },
    revealMatch({ path, key }, from, to) {
      if (!commitPendingDrafts()) return;
      const element = live?.reveal(path);
      if (!element) return;
      element.scrollIntoView({ block: "center" });
      element.dataset.match = "";
      return {
        element,
        clear: () => element.removeAttribute("data-match"),
        focus() {
          const input = element.querySelector("textarea,input,button");
          input?.focus();
          if (!key) input?.setSelectionRange?.(from, to);
        },
      };
    },
    deactivate() {
      invalidDrafts.clear();
      live = previous = null;
      host.replaceChildren();
    },
  };
}
