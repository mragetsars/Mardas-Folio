/** Own the mounted structured view and the document its controls may edit. */
export function createStructuredViewSession({ onLeave }) {
  let current = null;
  let document = null;

  function unmount() {
    onLeave();
    current?.deactivate?.();
    current = null;
    document = null;
  }

  return {
    mount(view, model, locale) {
      if (current !== view || document !== model) {
        unmount();
        if (view) {
          current = view;
          document = model;
        }
      }
      current?.render(document, locale);
    },
    unmount,
    commitPendingDrafts() {
      return current?.commitPendingDrafts?.() !== false;
    },
    get current() {
      return current;
    },
  };
}
