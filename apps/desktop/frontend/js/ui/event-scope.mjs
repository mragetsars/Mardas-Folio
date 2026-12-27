/** A single owner for shell listeners, animation frames and observers across rebinding. */
export function createEventScope() {
  let previous;
  function dispose() {
    previous?.abort();
    previous = null;
  }
  return {
    dispose,
    renew() {
      dispose();
      const controller = new AbortController();
      previous = controller;
      const { signal } = controller;
      return {
        listen(target, event, handler, options = {}) {
          const settings = typeof options === "boolean" ? { capture: options } : options;
          target?.addEventListener(event, handler, { ...settings, signal });
        },
        onDispose(release) {
          // Native subscriptions can resolve after the owning view is gone.
          if (signal.aborted) release();
          else signal.addEventListener("abort", release, { once: true });
        },
      };
    },
  };
}
