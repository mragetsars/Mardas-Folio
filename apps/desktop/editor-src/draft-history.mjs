// Keep drafts independent of the document history. The editor commits one
// CodeMirror transaction when the user applies the entire draft.
export function draftHistory(initial) {
  const past = [];
  const future = [];
  let current = JSON.stringify(initial);
  let lastGroup;
  const limit = 64;
  return {
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    record(value, group) {
      const next = JSON.stringify(value);
      if (next === current) return;
      if (!group || group !== lastGroup) {
        past.push(current);
        if (past.length > limit) past.shift();
      }
      current = next;
      lastGroup = group;
      future.length = 0;
    },
    endGroup() {
      lastGroup = undefined;
    },
    step(redo = false) {
      const from = redo ? future : past;
      if (!from.length) return null;
      (redo ? past : future).push(current);
      current = from.pop();
      lastGroup = undefined;
      return JSON.parse(current);
    },
  };
}

export function draftHistoryShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}
