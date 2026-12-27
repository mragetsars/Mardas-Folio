import { text, node, focusKey } from "./resume-elements.mjs";

export function createResumeLiveFields({ writable, announce, state, t, edit }) {
  function live(
    tag,
    name,
    key,
    value,
    label,
    patch,
    { multiline = false, placeholder = label } = {},
  ) {
    const element = focusKey(node(tag, `resume-doc-live ${name}`, text(value)), key);
    element.dir = "auto";
    element.dataset.placeholder = placeholder;
    if (!writable || (value !== undefined && typeof value !== "string")) {
      element.tabIndex = -1;
      return element;
    }
    element.contentEditable = "plaintext-only";
    element.setAttribute("role", "textbox");
    element.setAttribute("aria-label", label);
    element.setAttribute("aria-multiline", String(multiline));
    let accepted = text(value);
    const sync = () => {
      const draft = element.innerText.replace(/\r\n?/gu, "\n");
      const next = multiline ? draft : draft.replace(/\n+/gu, " ");
      if (next === accepted) {
        if (element.hasAttribute("aria-invalid")) {
          element.removeAttribute("aria-invalid");
          announce("");
        }
        return true;
      }
      if (patch(next) === false) return false;
      accepted = next;
      if (element.hasAttribute("aria-invalid")) announce("");
      element.removeAttribute("aria-invalid");
      return true;
    };
    element.addEventListener("beforeinput", (event) => {
      if (!multiline && ["insertParagraph", "insertLineBreak"].includes(event.inputType)) {
        event.preventDefault();
        element.blur();
      }
    });
    element.addEventListener("input", (event) => {
      if (!event.isComposing && !state.composing) sync();
    });
    element.addEventListener("compositionstart", () => {
      state.composing = true;
    });
    element.addEventListener("compositionend", () => {
      state.composing = false;
      sync();
    });
    element.addEventListener("focus", () => {
      state.flush = sync;
    });
    element.addEventListener("blur", () => {
      if (!state.composing && !sync()) element.textContent = accepted;
      if (!element.innerText) element.replaceChildren();
      element.removeAttribute("aria-invalid");
      if (state.flush === sync) state.flush = undefined;
    });
    return element;
  }

  function direct(parent, tag, name, key, path, value, label, options) {
    const element = live(
      "span",
      "resume-doc-text",
      key,
      value,
      label,
      (next) => {
        if (options?.valid && !options.valid(next)) {
          element.setAttribute("aria-invalid", "true");
          announce(options.error || t("resumeEditFailed"));
          return false;
        }
        return edit(path, next);
      },
      options,
    );
    const block = node(tag, name);
    block.append(element);
    parent.append(block);
    return element;
  }
  return { live, direct };
}
