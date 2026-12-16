/** Dismiss only for a complete primary pointer gesture on the same backdrop. */
export function bindBackdropDismissal(target, { backdropAt, onDismiss, capture = false }) {
  let origin = null;
  let released = false;
  let pointerId = null;

  function reset() {
    origin = null;
    released = false;
    pointerId = null;
  }

  const handlers = {
    pointerdown(event) {
      origin = event.button === 0 ? backdropAt(event) : null;
      pointerId = event.pointerId;
      released = false;
    },
    pointerup(event) {
      released = Boolean(origin && event.pointerId === pointerId && backdropAt(event) === origin);
    },
    pointercancel: reset,
    click(event) {
      const backdrop = released && backdropAt(event) === origin ? origin : null;
      reset();
      if (backdrop) onDismiss(backdrop, event);
    },
  };
  for (const [type, handle] of Object.entries(handlers)) {
    target?.addEventListener?.(type, handle, capture);
  }
  return () => {
    for (const [type, handle] of Object.entries(handlers)) {
      target?.removeEventListener?.(type, handle, capture);
    }
    reset();
  };
}

export function enableDialogBackdrop(dialog, canClose = () => true) {
  return bindBackdropDismissal(dialog, {
    backdropAt(event) {
      if (event.target !== dialog) return null;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left ||
        event.clientX >= right ||
        event.clientY < top ||
        event.clientY >= bottom
        ? dialog
        : null;
    },
    onDismiss(surface, event) {
      if (!canClose()) return;
      event.preventDefault();
      surface.close();
    },
  });
}
