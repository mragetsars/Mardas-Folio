import { spriteIcon } from "../../ui/icons.mjs";
import { isResumeDate, monthLength } from "./resume-source.mjs";

const pad = (value, n = 2) => String(value).padStart(n, "0");
const iso = (year, month, day) =>
  [pad(year, 4), month && pad(month), day && pad(day)].filter(Boolean).join("-");

// Saturday is the first day of the solar week. 1 Farvardin 1375 was a
// Wednesday. Use the same leap cycle as the publication engine.
export function monthOffset(year, month, calendar) {
  if (calendar !== "persian") {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, 1);
    return date.getUTCDay();
  }
  const leaps = (y) =>
    8 * Math.floor(y / 33) + [1, 5, 9, 13, 17, 22, 26, 30].filter((n) => n < y % 33).length;
  const days =
    4 + 365 * (year - 1375) + leaps(year) - leaps(1375) + 31 * (month - 1) - Math.max(0, month - 7);
  return ((days % 7) + 7) % 7;
}

const calendarId = (calendar) => (calendar === "persian" ? "persian" : "gregory");
const monthNames = new Map();
function today(calendar) {
  const parts = new Intl.DateTimeFormat("en-u-nu-latn", {
    calendar: calendarId(calendar),
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  return Object.fromEntries(
    parts.filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]),
  );
}

function months(locale, calendar) {
  const key = locale + calendarId(calendar);
  if (monthNames.has(key)) return monthNames.get(key);
  const formatter = new Intl.DateTimeFormat(locale, {
    calendar: calendarId(calendar),
    month: "long",
    timeZone: "UTC",
  });
  // Use the middle of each month to obtain localized names in both calendars.
  const names = Array.from({ length: 12 }, (_, i) =>
    formatter.format(new Date(Date.UTC(2024, i + (calendar === "persian" ? 3 : 0), 10))),
  );
  monthNames.set(key, names);
  return names;
}

export function dateLabel(value, calendar, locale) {
  if (!value || !isResumeDate(value, calendar)) return value || "";
  const [y, m, d] = value.split("-").map(Number);
  const fmt = (n) => new Intl.NumberFormat(locale, { useGrouping: false }).format(n);
  return [d && fmt(d), m && months(locale, calendar)[m - 1], fmt(y)].filter(Boolean).join(" ");
}

const copy = {
  startDate: ["Start", "شروع"],
  endDate: ["End", "پایان"],
  year: ["Year", "سال"],
  month: ["Month", "ماه"],
  chooseYear: ["Use year", "انتخاب سال"],
  chooseMonth: ["Use month", "انتخاب ماه"],
  clear: ["Clear", "پاک کردن"],
  previous: ["Previous month", "ماه قبل"],
  next: ["Next month", "ماه بعد"],
  apply: ["Apply", "اعمال"],
  present: ["Present", "اکنون"],
  switching: [
    "Pick dates in the new calendar. Applying will replace the previous dates.",
    "تاریخ را در تقویم جدید انتخاب کنید. با اعمال، تاریخ‌های قبلی جایگزین می‌شوند.",
  ],
  custom: [
    "The document uses a custom period. Edit that text on the page to change the printed label.",
    "در خروجی، متن دلخواهِ بازه نشان داده می‌شود. آن را روی سند ویرایش کنید.",
  ],
};

export function openResumeCalendar(
  root,
  { entry, locale, local, t, apply, close, defaultCalendar },
) {
  const words = (id) => copy[id]?.[Number(locale === "fa")] || local(id);
  const fmt = new Intl.NumberFormat(locale, { useGrouping: false });
  const initial =
    entry.calendar || (entry.startDate || entry.endDate ? "gregorian" : defaultCalendar);
  let calendar = initial;
  const draft = {
    startDate: entry.startDate || "",
    endDate: entry.endDate || "",
    current: entry.current === true,
    expected: entry.expected === true,
  };
  const saved = new Map([[calendar, draft]]);
  let active = "startDate";
  let year, month, day;
  const data = () => saved.get(calendar);
  function viewDate() {
    const v = data()[active] || data().startDate || data().endDate;
    const now = today(calendar);
    const [y, m, d] = isResumeDate(v, calendar) && v ? v.split("-").map(Number) : [];
    year = y || now.year;
    month = m || (y ? 1 : now.month);
    day = d || (y ? 1 : now.day);
  }
  function add(parent, tag, name, value) {
    const el = document.createElement(tag);
    el.className = name;
    if (value != null) el.textContent = value;
    parent.append(el);
    return el;
  }
  function button(parent, name, label, run, icon) {
    const el = add(parent, "button", "button secondary compact " + name);
    el.type = "button";
    if (icon) {
      el.append(spriteIcon(icon));
      el.setAttribute("aria-label", words(label));
      el.title = words(label);
    } else el.textContent = words(label);
    el.onclick = run;
    return el;
  }
  function choice(parent, key, values, selected, change) {
    const el = add(parent, "select", "resume-date-select");
    el.setAttribute("aria-label", words(key));
    el.dataset.resumeFocus = "date-" + key;
    for (const [value, label] of values)
      el.add(new Option(label, value, false, value === selected));
    el.onchange = () => change(el.value);
    return el;
  }
  function choose(value) {
    data()[active] = value;
    if (active === "startDate" && !data().current) active = "endDate";
    viewDate();
    draw("day");
  }
  function shift(delta) {
    const n = year * 12 + month - 1 + delta;
    if (n < 12 || n >= 120000) return false;
    year = Math.floor(n / 12);
    month = (n % 12) + 1;
    day = Math.min(day, monthLength(year, month, calendar));
    return true;
  }
  function draw(focus) {
    root.replaceChildren();
    const header = add(root, "div", "resume-date-header");
    choice(
      header,
      "calendar",
      ["gregorian", "persian"].map((c) => [c, words(c)]),
      calendar,
      (value) => {
        calendar = value;
        if (!saved.has(value)) saved.set(value, { ...draft, startDate: "", endDate: "" });
        if (data().current) active = "startDate";
        viewDate();
        draw("calendar");
      },
    );
    const d = data();
    const tabs = add(root, "div", "resume-date-range");
    for (const key of ["startDate", "endDate"]) {
      const tab = button(tabs, "resume-date-tab", key, () => {
        active = key;
        viewDate();
        draw("day");
      });
      tab.dataset.resumeFocus = key;
      tab.setAttribute("aria-pressed", String(active === key));
      tab.disabled = key === "endDate" && d.current;
      add(
        tab,
        "strong",
        "",
        tab.disabled ? words("present") : dateLabel(d[key], calendar, locale) || "—",
      );
    }
    const monthRow = add(root, "div", "resume-date-navigation");
    const rtl = root.closest("[dir]")?.dir === "rtl";
    for (const delta of [-1, 1]) {
      const name = delta < 0 ? "previous" : "next";
      const arrow = button(
        monthRow,
        "",
        name,
        () => {
          if (shift(delta)) draw(name);
        },
        delta < 0 !== rtl ? "chevron-left" : "chevron-right",
      );
      arrow.dataset.resumeFocus = "date-" + name;
      arrow.disabled = delta < 0 ? year === 1 && month === 1 : year === 9999 && month === 12;
      if (delta === -1) {
        const names = months(locale, calendar);
        choice(
          monthRow,
          "month",
          names.map((name, i) => [i + 1, name]),
          month,
          (value) => {
            month = Number(value);
            draw("month");
          },
        );
        const current = today(calendar).year;
        const years = [];
        for (
          let y = Math.min(9999, Math.max(current + 30, year + 10));
          y >= Math.max(1, Math.min(current - 110, year - 10));
          y--
        )
          years.push([y, fmt.format(y)]);
        choice(monthRow, "year", years, year, (value) => {
          year = Number(value);
          draw("year");
        });
      }
    }
    const grid = add(root, "div", "resume-date-days");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", dateLabel(iso(year, month), calendar, locale));
    const weekday = new Intl.DateTimeFormat(locale, {
      weekday: locale === "fa" ? "narrow" : "short",
      timeZone: "UTC",
    });
    for (let n = 0; n < 7; n++)
      add(
        grid,
        "span",
        "",
        weekday.format(new Date(Date.UTC(2024, 0, (calendar === "persian" ? 6 : 7) + n))),
      );
    const count = monthLength(year, month, calendar);
    day = Math.min(day, count);
    for (let n = 1; n <= count; n++) {
      const date = iso(year, month, n);
      const el = add(grid, "button", "", fmt.format(n));
      el.type = "button";
      el.dataset.date = date;
      el.setAttribute("aria-label", dateLabel(date, calendar, locale));
      el.setAttribute("aria-pressed", String([d.startDate, d.endDate].includes(date)));
      el.tabIndex = n === day ? 0 : -1;
      if (n === 1) el.style.gridColumnStart = String(1 + monthOffset(year, month, calendar));
      if (d.startDate && d.endDate && date > d.startDate && date < d.endDate)
        el.dataset.between = "";
      el.onclick = () => choose(date);
      el.onkeydown = (event) => {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        let next = n;
        const amount = {
          ArrowLeft: rtl ? 1 : -1,
          ArrowRight: rtl ? -1 : 1,
          ArrowUp: -7,
          ArrowDown: 7,
        }[event.key];
        if (amount) next += amount;
        else if (event.key === "Home") next = 1;
        else if (event.key === "End") next = count;
        else if (["PageUp", "PageDown"].includes(event.key)) {
          shift((event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
          next = day;
        } else return;
        event.preventDefault();
        if (next < 1) {
          if (!shift(-1)) return;
          next += monthLength(year, month, calendar);
        }
        if (next > count && amount) {
          if (!shift(1)) return;
          next -= count;
        }
        day = next;
        draw("day");
      };
    }
    const shortcuts = add(root, "div", "resume-date-precision");
    button(shortcuts, "", "chooseYear", () => choose(iso(year))).dataset.precision = "year";
    button(shortcuts, "", "chooseMonth", () => choose(iso(year, month))).dataset.precision =
      "month";
    button(shortcuts, "", "clear", () => {
      d[active] = "";
      viewDate();
      draw("day");
    }).disabled = !d[active];
    const toggles = add(root, "div", "resume-date-flags");
    for (const key of ["current", "expected"]) {
      const label = add(toggles, "label", "");
      const check = add(label, "input", "");
      check.type = "checkbox";
      check.checked = d[key];
      check.dataset.resumeFocus = key;
      check.disabled = key === "expected" && d.current;
      label.append(words(key));
      check.onchange = () => {
        d[key] = check.checked;
        if (d.current) {
          d.expected = false;
          active = "startDate";
          viewDate();
        }
        draw(key);
      };
    }
    const start = d.startDate,
      end = d.current ? "" : d.endDate;
    const precision = Math.min(start.length, end.length);
    const invalid = ![start, end].every((v) => isResumeDate(v, calendar));
    const order = precision && start.slice(0, precision) > end.slice(0, precision);
    const switching = calendar !== initial && (entry.startDate || entry.endDate);
    const message = invalid
      ? t("resumeDateInvalid")
      : order
        ? t("resumeDateOrder")
        : switching
          ? words("switching")
          : d.current && d.endDate
            ? t("resumeClearEndDate")
            : entry.period
              ? words("custom")
              : "";
    const hint = add(root, "p", "resume-date-hint", message);
    hint.setAttribute("role", "status");
    if (invalid || order) hint.dataset.error = "";
    const footer = add(root, "div", "resume-date-footer");
    button(footer, "", "cancel", close);
    const accept = button(footer, "", "apply", () => apply({ ...d, endDate: end, calendar }));
    accept.classList.replace("secondary", "primary");
    accept.dataset.resumeFocus = "dates-apply";
    accept.disabled = Boolean(invalid || order || (switching && !start && !end));
    const key = ["calendar", "month", "year", "previous", "next"].includes(focus)
      ? "date-" + focus
      : focus;
    const target =
      focus === "day"
        ? grid.querySelector('[tabindex="0"]')
        : root.querySelector('[data-resume-focus="' + key + '"]');
    target?.focus({ preventScroll: true });
  }
  viewDate();
  draw("day");
}
