/** Preserve explicit disclosure changes independently of a queued toggle event. */
export function createDisclosureState(overrides) {
  const mounted = new Map();

  function save(key, disclosure) {
    const open = disclosure.element.open;
    if (open !== disclosure.open) {
      overrides.set(key, open);
      disclosure.open = open;
    }
  }

  return {
    attach(key, element, defaultOpen = false) {
      const previous = mounted.get(key);
      if (previous) save(key, previous);
      element.open = overrides.get(key) ?? defaultOpen;
      mounted.set(key, { element, open: element.open });
    },
    save() {
      for (const [key, disclosure] of mounted) save(key, disclosure);
    },
  };
}
