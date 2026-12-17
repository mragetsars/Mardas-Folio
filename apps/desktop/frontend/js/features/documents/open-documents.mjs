import { findDocumentByPath } from "../../core/documents.mjs";
import { writeSession } from "./session.mjs";
import { moveTab, nextTabAfterClose, normalizedTabOrder } from "./tab-order.mjs";

export function createOpenDocuments() {
  let documents = Object.freeze([]);
  let activeId = null;
  let returnId = null;
  let activation = 0;
  let order = [];

  function findById(id) {
    return documents.find((model) => model.id === id) ?? null;
  }

  function activeDocument() {
    return findById(activeId);
  }

  function orderedTabs() {
    const models = new Map(documents.map((model) => [model.id, model]));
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
    list: () => documents,
    findById,
    findByPath: (path) => findDocumentByPath(documents, path),
    contains: (model) => documents.includes(model),
    add(...models) {
      documents = Object.freeze([...documents, ...models]);
    },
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
    persist(projectPath, storage) {
      // The New Tab page leaves the previous document selected for restoration.
      return writeSession(
        orderedTabs(),
        activeDocument() ?? findById(returnId),
        projectPath,
        storage,
      );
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
      documents = Object.freeze(documents.filter(({ id }) => !closingIds.has(id)));
      if (closingIds.has(returnId)) returnId = null;
      return { previous, activeId };
    },
  };
}
