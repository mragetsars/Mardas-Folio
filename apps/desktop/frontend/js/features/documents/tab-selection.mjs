import { moveTab, nextTabAfterClose, normalizedTabOrder } from "./tab-order.mjs";

export function createDocumentTabSelection(getDocuments) {
  let activeId = null;
  let returnId = null;
  let activation = 0;
  let order = [];

  function activeDocument() {
    return getDocuments().find(({ id }) => id === activeId) ?? null;
  }

  function orderedTabs() {
    const models = new Map(getDocuments().map((model) => [model.id, model]));
    order = normalizedTabOrder(order, [...models.keys()]);
    return order.map((id) => models.get(id));
  }

  function invalidateActivation() {
    activation += 1;
  }

  function captureActivation() {
    const observed = activation;
    return () => activation === observed;
  }

  return {
    activeDocument,
    orderedTabs,
    get activeId() {
      return activeId;
    },
    get activation() {
      return activation;
    },
    captureActivation,
    invalidateActivation,
    beginActivation() {
      invalidateActivation();
      return captureActivation();
    },
    select(id) {
      activeId = id;
      returnId = null;
    },
    openNewTab() {
      invalidateActivation();
      if (activeId !== null) returnId = activeId;
      activeId = null;
    },
    get selectedForSession() {
      return activeDocument() ?? getDocuments().find(({ id }) => id === returnId) ?? null;
    },
    get returnFromNewTab() {
      const tabs = orderedTabs();
      return tabs.find(({ id }) => id === returnId) ?? tabs.at(-1);
    },
    move(id, index) {
      orderedTabs();
      const next = moveTab(order, id, index);
      if (!next) return false;
      order = next;
      return true;
    },
    close(closingIds) {
      orderedTabs();
      invalidateActivation();
      const previous = activeId;
      activeId = nextTabAfterClose(order, previous, closingIds);
      order = order.filter((id) => !closingIds.has(id));
      if (closingIds.has(returnId)) returnId = null;
      return { previous, activeId };
    },
  };
}
