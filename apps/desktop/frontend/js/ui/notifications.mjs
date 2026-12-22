import { spriteIcon } from "./icons.mjs";

const styles = {
  info: { icon: "info", duration: 4800 },
  success: { icon: "check", duration: 4800 },
  warning: { icon: "alert", duration: 6800 },
  error: { icon: "alert", duration: 9000 },
};

export function announceMessage(region, message) {
  if (region && region.textContent !== message) region.textContent = message;
}

export function createNotifications({ query: $, t }) {
  const notices = new Map();
  const announcedCards = new WeakMap();

  function dismiss(card) {
    const notice = notices.get(card);
    if (!notice) return;
    clearTimeout(notice.timer);
    notices.delete(card);
    if (announcedCards.get(notice.announcement) === card) {
      announceMessage(notice.announcement, "");
      announcedCards.delete(notice.announcement);
    }
    const restore = card.contains(document.activeElement);
    card.remove();
    if (restore) notice.returnFocus?.focus?.({ preventScroll: true });
  }
  function pause(notice) {
    if (!notice.timer) return;
    clearTimeout(notice.timer);
    notice.timer = 0;
    notice.remaining = Math.max(0, notice.deadline - performance.now());
  }
  function schedule(card, notice) {
    pause(notice);
    if (notice.hovered || card.contains(document.activeElement)) return;
    notice.deadline = performance.now() + notice.remaining;
    notice.timer = setTimeout(() => dismiss(card), notice.remaining);
  }
  function localize({ close, badge, count }) {
    close.title = t("dismissNotification");
    close.setAttribute("aria-label", close.title);
    badge.hidden = count === 1;
    if (count > 1)
      badge.textContent =
        "×" + new Intl.NumberFormat(document.documentElement.lang || "en").format(count);
  }
  function translate() {
    for (const notice of notices.values()) localize(notice);
  }
  function toast(message, kind = "info") {
    const region = $("#toast-region");
    const text = String(message ?? "").trim();
    if (!region || !text) return;
    if (!Object.hasOwn(styles, kind)) kind = "info";
    const { icon, duration } = styles[kind];
    const duplicate = [...notices].find(
      ([, notice]) => notice.text === text && notice.kind === kind,
    );
    if (duplicate) {
      const [card, notice] = duplicate;
      pause(notice);
      notice.remaining = duration;
      notice.count += 1;
      localize(notice);
      schedule(card, notice);
      return;
    }

    if (notices.size >= 3) {
      const evictable = [...notices].find(
        ([card, notice]) => !notice.hovered && !card.contains(document.activeElement),
      );
      if (evictable) dismiss(evictable[0]);
    }

    const card = document.createElement("div");
    card.classList.add("toast", kind);
    const indicator = document.createElement("span");
    indicator.className = "toast-indicator";
    indicator.append(spriteIcon(icon));
    const label = document.createElement("span");
    label.className = "toast-text";
    label.dir = "auto";
    label.textContent = text;
    const badge = document.createElement("span");
    badge.className = "toast-count";
    badge.dir = "ltr";
    const close = document.createElement("button");
    close.className = "icon-button toast-close";
    close.type = "button";
    close.append(spriteIcon("close"));
    card.append(indicator, label, badge, close);

    const announcement = $(kind === "error" ? "#toast-alert" : "#toast-status");
    const notice = { text, kind, badge, close, count: 1, remaining: duration, announcement };
    localize(notice);
    notices.set(card, notice);
    close.addEventListener("click", () => dismiss(card));
    card.addEventListener("pointerenter", () => {
      notice.hovered = true;
      pause(notice);
    });
    card.addEventListener("pointerleave", () => {
      notice.hovered = false;
      schedule(card, notice);
    });
    card.addEventListener("focusin", (event) => {
      notice.returnFocus = event.relatedTarget;
      pause(notice);
    });
    card.addEventListener("focusout", () =>
      queueMicrotask(() => {
        if (notices.has(card)) schedule(card, notice);
      }),
    );
    region.append(card);
    if (announcement) {
      announceMessage(announcement, text);
      announcedCards.set(announcement, card);
    }
    schedule(card, notice);
  }
  return { toast, translate };
}
