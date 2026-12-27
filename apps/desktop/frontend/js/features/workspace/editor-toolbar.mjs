import { optionalLocalStorage } from "../../adapters/storage.mjs";
import { fitToolbarGroups } from "../../core/toolbar-overflow.mjs";
import { spriteIcon } from "../../ui/icons.mjs";

const STORAGE = "mardas.desktop.editor-tools.v1";

// Project the shared order onto the commands supported here. Saving a subset
// must preserve both visibility and relative positions of absent commands.
export function toolbarOrder(available, preferred) {
  const rest = new Set(available);
  const ordered = [];
  for (const key of preferred) if (rest.delete(key)) ordered.push(key);
  return ordered.concat([...rest]);
}

export function updateOrder(previous, ordered) {
  const keys = new Set(ordered);
  let index = 0;
  const result = previous.map((key) => (keys.has(key) ? ordered[index++] : key));
  return result.concat(ordered.slice(index));
}

function readPreferences(storage) {
  try {
    const data = JSON.parse(storage?.getItem(STORAGE) || "null");
    if (
      Array.isArray(data?.order) &&
      data.order.every((key) => typeof key === "string") &&
      new Set(data.order).size === data.order.length &&
      data.visible &&
      typeof data.visible === "object"
    )
      return data;
  } catch {
    /* An unavailable profile should still leave a usable toolbar. */
  }
  return { order: [], visible: {} };
}

export function createEditorToolbar({
  t,
  insertLabelKey,
  modalManager,
  syncToolbarTabStop,
  dismiss,
}) {
  const $ = (selector) => document.querySelector(selector);
  const storage = optionalLocalStorage();
  let saved = readPreferences(storage);
  const bar = $(".document-toolbar");
  const format = $("#format-bar");
  const menu = $("#format-overflow-menu");
  const more = $("#format-overflow-button");
  const modal = $("#toolbar-modal");
  const list = $("#toolbar-list");
  const feedback = $("#toolbar-feedback");

  // Every Insert command can have a direct button. Both use the same command
  // dispatch and translation keys, including when the interface language changes.
  for (const item of document.querySelectorAll("#insert-menu [data-editor-command]")) {
    const command = item.dataset.editorCommand;
    if (format.querySelector('[data-tool="' + command + '"]')) continue;
    const button = document.createElement("button");
    const label = insertLabelKey(command);
    Object.assign(button.dataset, {
      editorCommand: command,
      tool: command,
      optional: "",
      i18nAriaLabel: label,
      i18nTitle: label,
    });
    button.type = "button";
    button.title = t(label);
    button.setAttribute("aria-label", t(label));
    button.append(item.querySelector("svg").cloneNode(true));
    if (command === "table") {
      button.removeAttribute("data-optional");
      format.querySelector('[data-tool="link"]').after(button);
    } else format.append(button);
  }

  const original = new WeakMap();
  const keyOf = (item) => item.dataset.tool;
  const labelOf = (item) =>
    item.dataset.i18nAriaLabel
      ? t(item.dataset.i18nAriaLabel)
      : item.querySelector("span")?.textContent || item.title;
  const pinned = (item) =>
    typeof saved.visible[keyOf(item)] === "boolean"
      ? saved.visible[keyOf(item)]
      : !item.hasAttribute("data-optional");

  function groups() {
    const parents = new Map();
    const writing = $("#sheet-tools [data-writing]");
    for (const item of bar.querySelectorAll("button[data-tool]")) {
      const parent = item.parentElement;
      const canFormat = parent === format && !$("#insert-menu-button").disabled;
      if (item.hidden || (!canFormat && !parent.getClientRects().length)) continue;
      if (writing && (item.closest(".sheet-cell-group") || item.dataset.tool === "add-page"))
        continue;
      if (!parents.has(parent)) parents.set(parent, []);
      parents.get(parent).push(item);
    }
    return Array.from(parents, ([parent, items]) => {
      const byKey = new Map(items.map((item) => [keyOf(item), item]));
      if (!original.has(parent)) original.set(parent, items.map(keyOf));
      const order = toolbarOrder(items.map(keyOf), saved.order);
      return {
        parent,
        items: order.map((k) => byKey.get(k)),
        defaults: toolbarOrder(items.map(keyOf), original.get(parent)).map((k) => byKey.get(k)),
      };
    });
  }

  let pending = 0;
  function schedule() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(layout);
  }
  function layout() {
    if (!bar.getClientRects().length) return;
    const active = document.activeElement;
    // The strip may change context while a sheet editor is opening.
    const all = groups();
    const flexible = [];
    for (const { parent, items } of all) {
      const slots = [...parent.querySelectorAll(":scope > button[data-tool]")].filter((item) =>
        items.includes(item),
      );
      if (slots.some((slot, i) => slot !== items[i])) {
        const markers = slots.map((slot) => {
          const marker = document.createComment("tool");
          slot.replaceWith(marker);
          return marker;
        });
        markers.forEach((marker, i) => marker.replaceWith(items[i]));
      }
      const collapsed = !parent.getClientRects().length;
      for (const item of items) {
        const visible = !collapsed && pinned(item);
        item.toggleAttribute("data-parked", !visible);
        if (visible && !parent.matches(".document-toolbar-actions")) flexible.push(item);
      }
    }
    // Exclude open page and cell popovers from toolbar measurements.
    // Their scrollable content can be wider than the host itself.
    const sections = [...bar.querySelectorAll(".document-type-tools:not([hidden])")];
    function overflows() {
      if (format.scrollWidth > format.clientWidth + 1) return true;
      return sections.some((section) => {
        const { left, right } = section.getBoundingClientRect();
        return [...section.querySelectorAll(":scope > * > *")].some((item) => {
          const rect = item.getBoundingClientRect();
          return rect.width && (rect.left < left - 1 || rect.right > right + 1);
        });
      });
    }
    // Keep the cell controls next to the active grid while adapting the
    // length of the shared text strip to the space that remains.
    if ($("#sheet-tools [data-writing]"))
      flexible.sort(
        (a, b) => Number(a.parentElement === format) - Number(b.parentElement === format),
      );
    fitToolbarGroups({
      count: flexible.length,
      restore: () => flexible.forEach((item) => item.removeAttribute("data-parked")),
      overflows,
      park: (i) => flexible[i].setAttribute("data-parked", ""),
    });
    more.toggleAttribute(
      "data-overflow",
      all.some((group) => group.items.some((item) => item.hasAttribute("data-parked"))),
    );
    if (active?.matches("[data-tool]") && active.isConnected) {
      (active.getClientRects().length ? active : more).focus({ preventScroll: true });
    }
    syncToolbarTabStop(format);
  }

  function buildMenu() {
    menu.replaceChildren();
    for (const { items } of groups()) {
      for (const control of items) {
        if (!control.hasAttribute("data-parked")) continue;
        const entry = document.createElement("button");
        entry.type = "button";
        entry.dataset.runTool = keyOf(control);
        entry.disabled = control.disabled;
        for (const attr of ["aria-pressed", "aria-haspopup"]) {
          if (control.hasAttribute(attr)) entry.setAttribute(attr, control.getAttribute(attr));
        }
        const label = document.createElement("span");
        label.textContent = labelOf(control);
        entry.append(control.querySelector("svg").cloneNode(true), label);
        entry.addEventListener("click", () => {
          dismiss();
          more.focus({ preventScroll: true });
          control.click();
        });
        menu.append(entry);
      }
    }
    const settings = document.createElement("button");
    settings.type = "button";
    settings.dataset.customize = "";
    settings.append(spriteIcon("settings"), t("customizeToolbar"));
    settings.addEventListener("click", customize);
    menu.append(settings);
  }

  let draft = [];
  function customize() {
    dismiss();
    draft = groups().map((group) => ({
      ...group,
      rows: group.items.map((item) => ({ item, checked: pinned(item) })),
    }));
    draw();
    feedback.textContent = "";
    feedback.classList.add("sr-only");
    modalManager.open(modal, { initialFocus: "input", returnFocus: more });
  }

  function move(group, index, destination, direction) {
    if (destination < 0 || destination >= group.rows.length || destination === index) return;
    const [row] = group.rows.splice(index, 1);
    group.rows.splice(destination, 0, row);
    const scroll = list.scrollTop;
    draw();
    list.scrollTop = scroll;
    const moved = list.querySelector('[data-tool-row="' + keyOf(row.item) + '"]');
    const button = moved.querySelector('[data-shift="' + direction + '"]:enabled');
    (button || moved.querySelector("input")).focus({ preventScroll: true });
    moved.scrollIntoView({ block: "nearest" });
    feedback.textContent =
      labelOf(row.item) + " · " + (destination + 1) + " / " + group.rows.length;
  }

  function draw() {
    list.replaceChildren();
    for (const group of draft) {
      const section = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = t(
        group.parent.matches(".document-toolbar-actions")
          ? "toolbarCommon"
          : group.parent.matches(".sheet-toolbar")
            ? "sheetPage"
            : group.parent.matches(".sheet-cell-group")
              ? "sheetCell"
              : "toolbarContext",
      );
      section.append(heading);
      group.rows.forEach((row, index) => {
        const { item } = row;
        const name = labelOf(item);
        const line = document.createElement("div");
        line.dataset.toolRow = keyOf(item);
        const grip = document.createElement("span");
        grip.className = "tool-grip";
        grip.append(spriteIcon("grip"));
        const label = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = row.checked;
        check.onchange = () => {
          row.checked = check.checked;
          if (row.checked) move(group, index, 0, 0);
        };
        label.append(check, item.querySelector("svg").cloneNode(true), name);
        line.append(grip, label);
        for (const step of [-1, 1]) {
          const shift = document.createElement("button");
          shift.type = "button";
          shift.dataset.shift = String(step);
          shift.title = t(step === -1 ? "toolbarEarlier" : "toolbarLater") + " · " + name;
          shift.setAttribute("aria-label", shift.title);
          shift.disabled = index + step < 0 || index + step >= group.rows.length;
          shift.append(spriteIcon(step === -1 ? "chevron-up" : "chevron-down"));
          shift.onclick = () => move(group, index, index + step, step);
          line.append(shift);
        }
        line.onkeydown = (event) => {
          if (event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            move(group, index, index + (event.key === "ArrowUp" ? -1 : 1), 0);
          }
        };
        let to = index;
        const clear = () => {
          line.removeAttribute("data-dragging");
          section.querySelector("[data-drop]")?.removeAttribute("data-drop");
        };
        grip.onpointerdown = (event) => {
          if (event.button || !event.isPrimary) return;
          event.preventDefault();
          to = index;
          grip.setPointerCapture(event.pointerId);
          line.dataset.dragging = "";
        };
        grip.onpointermove = (event) => {
          if (!grip.hasPointerCapture(event.pointerId)) return;
          const rect = list.getBoundingClientRect();
          if (event.clientY < rect.top + 24) list.scrollTop -= 16;
          else if (event.clientY > rect.bottom - 24) list.scrollTop += 16;
          const target = document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest("[data-tool-row]");
          section.querySelector("[data-drop]")?.removeAttribute("data-drop");
          to =
            target?.parentElement === section ? [...section.children].indexOf(target) - 1 : index;
          if (to !== index) target.dataset.drop = to < index ? "before" : "after";
        };
        grip.onpointerup = (event) => {
          if (!grip.hasPointerCapture(event.pointerId)) return;
          clear();
          move(group, index, to, 0);
        };
        grip.onlostpointercapture = clear;
        section.append(line);
      });
      list.append(section);
    }
  }

  $("#toolbar-defaults").onclick = () => {
    for (const group of draft)
      group.rows = group.defaults.map((item) => ({
        item,
        checked: !item.hasAttribute("data-optional"),
      }));
    draw();
    list.scrollTop = 0;
  };
  $("#toolbar-save").onclick = () => {
    const next = { order: saved.order, visible: { ...saved.visible } };
    for (const { rows } of draft) {
      next.order = updateOrder(
        next.order,
        rows.map((row) => keyOf(row.item)),
      );
      for (const { item, checked } of rows) {
        if (checked === !item.hasAttribute("data-optional")) delete next.visible[keyOf(item)];
        else next.visible[keyOf(item)] = checked;
      }
    }
    try {
      storage.setItem(STORAGE, JSON.stringify(next));
    } catch {
      feedback.classList.remove("sr-only");
      feedback.textContent = t("toolbarStorageError");
      return;
    }
    saved = next;
    layout();
    modalManager.close(modal);
  };
  for (const id of ["#toolbar-close", "#toolbar-cancel"])
    $(id).onclick = () => modalManager.close(modal);
  $("#toolbar-customize").onclick = customize;
  const listeners = new AbortController();
  bar.addEventListener(
    "contextmenu",
    (event) => {
      if (event.target.closest("input,select,.document-actions-popover")) return;
      event.preventDefault();
      customize();
    },
    { signal: listeners.signal },
  );
  const size = new ResizeObserver(schedule);
  size.observe(bar);
  size.observe(format);
  const observer = new MutationObserver(schedule);
  for (const host of [$("#sheet-tools"), $("#resume-tools")])
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-writing", "hidden"],
    });
  schedule();
  return {
    schedule,
    buildMenu,
    customize,
    dispose() {
      listeners.abort();
      size.disconnect();
      observer.disconnect();
      cancelAnimationFrame(pending);
      list.replaceChildren();
      menu.replaceChildren();
      for (const id of [
        "#toolbar-close",
        "#toolbar-cancel",
        "#toolbar-customize",
        "#toolbar-defaults",
        "#toolbar-save",
      ])
        $(id).onclick = null;
    },
  };
}
