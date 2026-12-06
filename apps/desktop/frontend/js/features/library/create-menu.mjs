import { TYPES } from "./catalog.mjs";
import { element, libraryIcon, TYPE_ICONS as icons } from "./objects.mjs";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Where the fanned cards sit around their anchor: a ring at the deck, a quarter at the corner. */
const RING = { radius: 84, clearance: 48 };
const QUARTER = { radius: 184, clearance: 44, scale: 0.82, inset: 24, size: 44 };

/**
 * Offsets of the fanned cards from their anchor. Around the deck they form a
 * ring; at the corner button they form a quarter circle that opens up and
 * toward the shelf, from straight up to straight toward the inline start.
 */
export function fanOffsets(count, { corner = false, rtl = false, scale = 1 } = {}) {
  const radius = (corner ? QUARTER.radius : RING.radius) * scale;
  return Array.from({ length: count }, (_, index) => {
    const degrees = corner
      ? -90 - (count > 1 ? (index * 90) / (count - 1) : 45)
      : index * (360 / count) - 90;
    const angle = (degrees * Math.PI) / 180;
    return {
      x: Math.cos(angle) * radius * (rtl ? -1 : 1),
      y: Math.sin(angle) * radius,
    };
  });
}

export function createTypeMenu({ t, create, boundary }) {
  const host = element("div", "library-deck");
  const trigger = element("button", "library-add");
  const stack = element("span", "library-add-stack");
  const label = element("strong", "library-add-label");
  const hint = element("small", "library-add-hint");
  const plus = element("span", "library-deck-plus");
  plus.append(libraryIcon("plus"));
  trigger.id = "shelf-add";
  trigger.type = "button";
  stack.setAttribute("aria-hidden", "true");
  trigger.append(stack, label, hint);
  host.append(trigger);
  const menu = element("div", "library-type-deck");
  menu.id = "shelf-type-list";
  menu.setAttribute("role", "menu");
  // Once the deck has scrolled out of view, the same menu opens from a small
  // button in the shelf's corner, so a new document is always one move away.
  const corner = element("button", "library-fab");
  corner.id = "shelf-add-floating";
  corner.type = "button";
  corner.append(libraryIcon("plus"));
  corner.inert = true;
  for (const button of [trigger, corner]) {
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-controls", menu.id);
    button.setAttribute("aria-expanded", "false");
  }
  let open = false;
  let pinned = false;
  let anchor = "deck";
  let area;
  let closeTimer;
  const buttons = TYPES.map((type) => {
    const button = element("button", "library-choice");
    button.type = "button";
    button.tabIndex = -1;
    button.setAttribute("role", "menuitem");
    const face = element("span", "library-deck-face");
    const icon = element("span", "library-mini");
    icon.dataset.type = type;
    icon.append(libraryIcon(icons[type]));
    icon.setAttribute("aria-hidden", "true");
    const text = element("span", "library-choice-label");
    face.append(icon, text);
    button.append(face);
    button.addEventListener("click", () => {
      close(true);
      create(type);
    });
    return button;
  });
  buttons.at(-1).append(plus);
  menu.append(...buttons);
  document.body.append(menu, corner);

  const owner = () => (anchor === "corner" ? corner : trigger);

  /** The share of the deck's height inside the visible part of the shelf. */
  function deckInView(box, edge, height) {
    if (!box.height) return 0;
    const top = Math.max(box.top, edge.top, 0);
    const bottom = Math.min(box.bottom, edge.bottom, height);
    return Math.max(0, bottom - top) / box.height;
  }

  function setAnchor(next) {
    if (next === anchor) return;
    if (open) close(owner() === document.activeElement || menu.contains(document.activeElement));
    anchor = next;
    menu.dataset.anchor = next;
    menu.toggleAttribute("data-settling", true);
    requestAnimationFrame(() => requestAnimationFrame(() => menu.removeAttribute("data-settling")));
    const floating = next === "corner";
    corner.toggleAttribute("data-shown", floating);
    corner.inert = !floating;
    if (!floating && document.activeElement === corner) trigger.focus({ preventScroll: true });
  }

  function layout() {
    const edge = boundary.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const box = stack.getBoundingClientRect();
    const rtl = document.documentElement.dir === "rtl";
    if (!edge.width || !edge.height || !box.width) {
      if (open) close(false);
      menu.hidden = true;
      setAnchor("deck");
      return false;
    }
    setAnchor(deckInView(box, edge, height) > 0 ? "deck" : "corner");
    menu.hidden = false;
    let x;
    let y;
    let offsets;
    let margin;
    let scale;
    if (anchor === "corner") {
      // The shelf's own content box, inside its scroll bar on either side.
      const start = rtl ? edge.right - boundary.clientWidth : edge.left;
      const end = start + boundary.clientWidth;
      const half = QUARTER.size / 2;
      x = rtl ? start + QUARTER.inset + half : end - QUARTER.inset - half;
      y = Math.min(edge.bottom, height) - QUARTER.inset - half;
      corner.style.left = x - half + "px";
      corner.style.top = y - half + "px";
      scale = clamp(
        (Math.min(end - start, y - Math.max(0, edge.top)) - 16) /
          (QUARTER.radius + QUARTER.clearance),
        0.4,
        1,
      );
      offsets = fanOffsets(buttons.length, { corner: true, rtl, scale });
      scale *= QUARTER.scale;
      margin = QUARTER.clearance * scale + 8;
      buttons.forEach((button, index) => {
        button.style.setProperty("--orbit-x", offsets[index].x + "px");
        button.style.setProperty("--orbit-y", offsets[index].y + "px");
      });
      menu.style.setProperty("--orbit-scale", scale);
    } else {
      x = box.left + box.width / 2;
      y = box.top + box.height / 2;
      const padding = 8;
      scale = clamp(
        (Math.min(Math.min(width, edge.right) - Math.max(0, edge.left), height) - 2 * padding) /
          (2 * (RING.radius + RING.clearance)),
        0.01,
        1,
      );
      offsets = fanOffsets(buttons.length, { rtl, scale });
      margin = RING.clearance * scale + padding;
      const minX = Math.min(...offsets.map((p) => p.x)) - margin;
      const maxX = Math.max(...offsets.map((p) => p.x)) + margin;
      const minY = Math.min(...offsets.map((p) => p.y)) - margin;
      const maxY = Math.max(...offsets.map((p) => p.y)) + margin;
      const centerX = clamp(x, Math.max(0, edge.left) - minX, Math.min(width, edge.right) - maxX);
      const centerY = clamp(y, -minY, height - maxY);
      menu.style.setProperty("--orbit-scale", scale);
      buttons.forEach((button, index) => {
        button.style.setProperty("--orbit-x", centerX - x + offsets[index].x + "px");
        button.style.setProperty("--orbit-y", centerY - y + offsets[index].y + "px");
      });
      offsets = offsets.map((p) => ({ x: p.x + centerX - x, y: p.y + centerY - y }));
    }
    menu.style.left = x + "px";
    menu.style.top = y + "px";
    // The region the pointer may cross between the button and the cards without closing them.
    const reach = anchor === "corner" ? QUARTER.size / 2 + 6 : 45;
    area = {
      left: Math.min(x - reach, x + Math.min(...offsets.map((p) => p.x)) - margin),
      right: Math.max(x + reach, x + Math.max(...offsets.map((p) => p.x)) + margin),
      top: Math.min(
        y - (anchor === "corner" ? reach : 35),
        y + Math.min(...offsets.map((p) => p.y)) - margin,
      ),
      bottom: Math.max(
        y + (anchor === "corner" ? reach : 35),
        y + Math.max(...offsets.map((p) => p.y)) + margin,
      ),
    };
    return true;
  }
  function show(focus = false) {
    clearTimeout(closeTimer);
    closeTimer = undefined;
    if (!layout()) return;
    open = true;
    menu.dataset.pose = "fan";
    menu.inert = false;
    menu.removeAttribute("aria-hidden");
    owner().setAttribute("aria-expanded", "true");
    if (focus) buttons[0].focus({ preventScroll: true });
  }
  function close(focus = false) {
    clearTimeout(closeTimer);
    closeTimer = undefined;
    if (focus) owner().focus({ preventScroll: true });
    open = false;
    pinned = false;
    menu.dataset.pose = "stack";
    menu.inert = true;
    menu.setAttribute("aria-hidden", "true");
    for (const button of [trigger, corner]) button.setAttribute("aria-expanded", "false");
  }
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      close(true);
      return;
    }
    const index = buttons.indexOf(document.activeElement);
    const rtl = document.documentElement.dir === "rtl";
    const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[
      event.key
    ];
    const position = step
      ? (index + step + buttons.length) % buttons.length
      : { Home: 0, End: buttons.length - 1 }[event.key];
    if (position === undefined) return;
    event.preventDefault();
    buttons[position].focus({ preventScroll: true });
  });
  for (const button of [trigger, corner]) {
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch" && !pinned && !open) show();
    });
    button.addEventListener("click", (event) => {
      if (pinned) return close();
      pinned = event.detail === 0 || event.pointerType !== "mouse";
      show(event.detail === 0);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && open) {
        event.preventDefault();
        close(true);
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        pinned = true;
        show(true);
      }
    });
  }
  for (const node of [trigger, corner, menu]) {
    node.addEventListener("focusout", (event) => {
      if (
        event.relatedTarget &&
        !trigger.contains(event.relatedTarget) &&
        !corner.contains(event.relatedTarget) &&
        !menu.contains(event.relatedTarget)
      )
        close();
    });
  }
  document.addEventListener("pointermove", (event) => {
    if (!open || pinned || menu.contains(document.activeElement) || event.pointerType === "touch")
      return;
    const inside =
      event.clientX >= area.left &&
      event.clientX <= area.right &&
      event.clientY >= area.top &&
      event.clientY <= area.bottom;
    if (inside) {
      clearTimeout(closeTimer);
      closeTimer = undefined;
    } else if (closeTimer === undefined) closeTimer = setTimeout(close, 130);
  });
  document.addEventListener("pointerdown", (event) => {
    if (
      open &&
      !trigger.contains(event.target) &&
      !corner.contains(event.target) &&
      !menu.contains(event.target)
    )
      close();
  });
  boundary.addEventListener("scroll", layout, { passive: true });
  window.addEventListener("resize", layout);
  function translate() {
    label.textContent = t("shelfNew");
    hint.textContent = t("shelfPickType");
    trigger.setAttribute("aria-label", label.textContent);
    corner.setAttribute("aria-label", label.textContent);
    corner.title = label.textContent;
    menu.setAttribute("aria-label", label.textContent);
    buttons.forEach((button, index) => {
      button.querySelector(".library-choice-label").textContent = t("shelf" + TYPES[index]);
    });
  }
  menu.hidden = true;
  menu.dataset.anchor = anchor;
  translate();
  close();
  return {
    host,
    trigger,
    translate,
    close,
    layout,
    /** Focus whichever New document control is in view: the deck or the corner button. */
    focus() {
      layout();
      owner().focus({ preventScroll: true });
    },
    open() {
      layout();
      owner().focus({ preventScroll: true });
      pinned = true;
      show(true);
    },
  };
}
