export function normalizedTabOrder(order, ids) {
  const remaining = new Set(ids);
  return [...order.filter((id) => remaining.delete(id)), ...remaining];
}

export function moveTab(ids, id, index) {
  const from = ids.indexOf(id);
  if (from < 0 || index < 0 || index >= ids.length || from === index) return null;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(index, 0, id);
  return next;
}

export function nextTabAfterClose(order, active, closing) {
  if (!closing.has(active)) return active;
  const index = order.indexOf(active);
  return (
    order.slice(index + 1).find((id) => !closing.has(id)) ??
    order.slice(0, index).findLast((id) => !closing.has(id)) ??
    null
  );
}
