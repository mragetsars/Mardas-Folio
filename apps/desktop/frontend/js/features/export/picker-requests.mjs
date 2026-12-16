/** Let a new Studio action supersede a pending native picker. */
export function createStudioPickerRequests(active) {
  let generation = 0;
  return {
    invalidate() {
      generation += 1;
    },
    begin(canApply = () => true) {
      const current = ++generation;
      return () => current === generation && active() && canApply();
    },
  };
}
