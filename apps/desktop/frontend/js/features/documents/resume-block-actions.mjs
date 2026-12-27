import { node } from "./resume-elements.mjs";
import { bindBlockGrip } from "./resume-blocks.mjs";

export function createResumeBlockActions({
  openDialog,
  button,
  changeItems,
  announce,
  local,
  locale,
  desk,
}) {
  function actions(title, trigger, commands) {
    openDialog(
      title,
      trigger,
      (body) => {
        const options = node("div", "resume-doc-commands");
        for (const { id, label, icon, run, disabled, danger } of commands) {
          const option = button(options, id, label, icon, run, danger ? "danger" : "secondary");
          option.disabled = Boolean(disabled);
        }
        body.append(options);
        options.querySelector("button:enabled")?.focus({ preventScroll: true });
      },
      "menu",
    );
  }

  function reorder(path, index, amount, nextFocus) {
    if (
      changeItems(
        path,
        (items) => {
          if (index + amount < 0 || index + amount >= items.length) return null;
          const [item] = items.splice(index, 1);
          items.splice(index + amount, 0, item);
          return items;
        },
        nextFocus,
      )
    )
      announce(local("moved") + " " + new Intl.NumberFormat(locale).format(index + amount + 1));
  }

  function grip(parent, block, key, section, open, move) {
    const handle = button(
      parent,
      key + "-grip",
      local(section ? "moveSection" : "moveEntry"),
      "grip",
      null,
      "secondary icon-only",
    );
    bindBlockGrip({
      grip: handle,
      block,
      desk,
      selector: section ? ".resume-doc-section[data-resume-block]" : ".resume-doc-entry",
      move,
      open: () => open(handle),
    });
  }
  return { actions, reorder, grip };
}
