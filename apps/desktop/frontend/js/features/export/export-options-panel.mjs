import {
  OPTION_FIELDS,
  OPTION_GROUP_BY_KEY,
  OPTION_GROUPS,
  collectRenderOptions,
  fieldIsActive,
  inactiveReason,
  modifiedCountsByGroup,
  optionSearchText,
  searchOptions,
  validateOptionValue,
} from "./render-options.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { bindRadioGroup } from "../../ui/radio-group.mjs";
import { createColorInput } from "../../ui/color-input.mjs";

/** Publication colors, checked against appearance.PALETTES by test_desktop_app.py. */
const PALETTE_ACCENTS = Object.freeze({
  blue: "#2563eb",
  emerald: "#047857",
  violet: "#7c3aed",
  amber: "#b45309",
  rose: "#e11d48",
  slate: "#475569",
  neutral: "#404040",
});

/** A colour as the engine stores it, #rrggbb, or empty when it is not one. */
function hexColor(value) {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  if (!match) return "";
  const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  return `#${digits.toLowerCase()}`;
}

/**
 * Own the publishing settings draft and its controls.
 * The shell supplies translation, and native path picking.
 * Rendering the panel alone never changes the export request.
 */
export function createExportOptionsPanel({
  root,
  t,
  optionApplies = () => true,
  onChange,
  onRevealSetup = () => {},
  onCloseSettings = () => {},
  pickPath,
  onError,
}) {
  const documentRef = root.ownerDocument;
  const $ = (selector) => root.querySelector(selector);
  const lifecycle = new documentRef.defaultView.AbortController();
  /**
   * Values the user has typed into the settings panel, keyed by option.
   *
   * Absent means "inherit"; the panel never sends a key the user did not touch,
   * so opening it cannot overwrite what mardas.toml already configured.
   */
  const advancedValues = new Map();
  const invalidValues = new Map();
  let effectiveTypography = null;
  let inherited = {};
  const defaults = {
    mode: "light",
    palette: "neutral",
    body_font: "theme",
    body_size_pt: 11,
    body_leading: 1.6,
    toc_depth: 6,
    watermark_opacity: 0.065,
    watermark_width: "105mm",
  };
  function effective(key) {
    return advancedValues.get(key) ?? inherited[key] ?? defaults[key];
  }

  function effectiveValues() {
    const values = { ...defaults, ...inherited, ...requestedValues() };
    if (advancedValues.has("palette") && !advancedValues.has("accent_color"))
      delete values.accent_color;
    return values;
  }

  function selectedValue(key) {
    return advancedValues.get(key);
  }

  /** Which category the settings browser is showing. */
  let activeOptionGroup = "appearance";
  let optionSearchQuery = "";
  let showExpertOptions = false;
  let settingsOrigin = null;

  function advancedControlId(key) {
    return `adv-${key.replaceAll("_", "-")}`;
  }

  /** A translated label for an engine enum value, falling back to the identifier. */
  function choiceLabel(value) {
    const label = t(value);
    return label === value ? value : label;
  }

  function renderTypographyValue(readout) {
    const row = readout.closest("[data-option-key]");
    const key = row.dataset.optionKey;
    const entry = effectiveTypography?.[key];
    readout.hidden = !entry;
    if (!entry) {
      readout.textContent = "";
      return;
    }
    const source =
      row.dataset.source === "override"
        ? "typographyOutput"
        : entry.from_project
          ? "typographyProject"
          : "typographyDefault";
    const current = effective(key) ?? entry.value;
    const value =
      OPTION_FIELDS[key].kind === "number"
        ? new Intl.NumberFormat(documentRef.documentElement.lang).format(current)
        : choiceLabel(current);
    const unit = row.dataset.optionKey === "body_size_pt" ? " pt" : "";
    readout.textContent = t("typographyEffective").replace("%s", value + unit) + " · " + t(source);
  }

  function optionControlIdentity(control) {
    if (!control) return "";
    if (control.id) return `id:${control.id}`;
    const role = control.getAttribute("role") || control.tagName;
    const label = control.getAttribute("aria-label");
    if (label) return `${role}:${label}`;
    return `${role}:${control.className}:${control.textContent.trim()}`;
  }

  function setOptionValue(key, value, { reset = false, keepControls = false } = {}) {
    if (lifecycle.signal.aborted) return;
    const active = documentRef.activeElement;
    const row = [...root.querySelectorAll("[data-option-key]")].find(
      (element) => element.dataset.optionKey === key,
    );
    const controls = row ? [...row.querySelectorAll("input, select, textarea, button")] : [];
    const focusIndex = controls.indexOf(active);
    const focusIdentity = focusIndex >= 0 ? optionControlIdentity(active) : "";
    invalidValues.delete(key);
    if (key === "palette" && value !== undefined) advancedValues.delete("accent_color");
    if (reset || value === undefined) advancedValues.delete(key);
    else advancedValues.set(key, value);
    renderOptionCategories();
    if (keepControls && row) {
      renderOptionState(row, key);
      syncDependencies();
      if (key === "accent_color") syncPalette();
      renderGroupReset();
      onChange();
      return;
    }
    renderOptionPane();
    if (focusIndex >= 0) {
      const nextRow = [...root.querySelectorAll("[data-option-key]")].find(
        (element) => element.dataset.optionKey === key,
      );
      const nextControls = nextRow
        ? [...nextRow.querySelectorAll("input, select, textarea, button")].filter(
            (control) => !control.hidden && !control.disabled,
          )
        : [];
      const nextControl =
        nextControls.find((control) => optionControlIdentity(control) === focusIdentity) ||
        nextControls[focusIndex] ||
        nextRow?.querySelector("input, select, textarea, button");
      nextControl?.focus({ preventScroll: true });
    }
    onChange();
  }

  /** Omitted, false, and true remain distinct in the engine request. */
  function buildToggleControl(field) {
    const group = documentRef.createElement("div");
    group.className = field.widget === "paper" ? "theme-switcher" : "tri-toggle";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-labelledby", `${advancedControlId(field.key)}-label`);
    const current = selectedValue(field.key) ?? null;
    const paper = field.widget === "paper";
    const states = paper
      ? field.choices.map((value) => [value, t(value)])
      : [
          [null, t("inherit")],
          [false, t("off")],
          [true, t("on")],
        ];
    const buttons = states.map(([value, label]) => {
      const button = documentRef.createElement("button");
      button.type = "button";

      button.setAttribute("aria-label", label);
      if (paper) {
        button.dataset.paper = value;
        button.title = label;
        const icon = documentRef.createElement("span");
        icon.append(spriteIcon(value === "dark" ? "moon" : "sun", documentRef));
        button.append(icon);
      } else {
        button.className = "tri-toggle-option";
        button.textContent = label;
      }
      group.append(button);
      return button;
    });
    bindRadioGroup(group, {
      buttons,
      selectedIndex: states.findIndex(
        ([value]) => (paper ? effective(field.key) : current) === value,
      ),
      onSelect(index) {
        setOptionValue(field.key, states[index][0] ?? undefined);
        focusRadio(field.key, index);
      },
    });
    return group;
  }

  function focusRadio(key, index) {
    root
      .querySelector(`[data-option-key="${key}"] [role="radiogroup"]`)
      ?.querySelectorAll('[role="radio"]')
      [index]?.focus({ preventScroll: true });
  }

  function inheritLabel(field) {
    const value = inherited[field.key];
    if (value) return choiceLabel(value) + " · " + t("inherit");
    return t("inherit");
  }

  function buildSelectControl(field) {
    const control = documentRef.createElement("select");
    control.id = advancedControlId(field.key);
    const inherit = documentRef.createElement("option");
    inherit.value = "";
    inherit.textContent = inheritLabel(field);
    if (field.key !== "body_font") control.append(inherit);
    for (const choice of field.choices) {
      const option = documentRef.createElement("option");
      option.value = choice;
      option.textContent = choiceLabel(choice);
      control.append(option);
    }
    control.value = String(
      field.key === "body_font" ? effective(field.key) : (selectedValue(field.key) ?? ""),
    );
    control.addEventListener("change", () => {
      setOptionValue(field.key, control.value === "" ? undefined : control.value);
    });
    if (field.key !== "page_size") return control;
    const layout = documentRef.createElement("div");
    layout.className = "export-paper-control";
    const paper = documentRef.createElement("div");
    paper.className = "export-paper-sample";
    paper.dataset.orientation = / landscape$/i.test(control.value) ? "landscape" : "portrait";
    paper.hidden = !control.value;
    paper.setAttribute("aria-hidden", "true");
    layout.append(control, paper);
    return layout;
  }

  /** A palette is a colour decision, so it is made against colour. */
  function buildSwatchControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "settings-accent-control swatch-row";
    wrapper.setAttribute("role", "radiogroup");
    wrapper.setAttribute("aria-labelledby", `${advancedControlId(field.key)}-label`);
    const accent = hexColor(effectiveValues().accent_color);
    const current = accent ? "custom" : effective(field.key);
    const choices = accent ? [...field.choices, "custom"] : field.choices;
    const buttons = choices.map((choice) => {
      const button = documentRef.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.setAttribute(
        "aria-label",
        choice === "custom" ? t("opt.accent_color") + " " + accent : choiceLabel(choice),
      );
      button.title = button.getAttribute("aria-label");
      button.style.setProperty(
        "--settings-accent-sample",
        choice === "neutral" ? "var(--ui-accent-monochrome)" : PALETTE_ACCENTS[choice] || accent,
      );
      const sample = documentRef.createElement("span");
      sample.setAttribute("aria-hidden", "true");
      button.append(sample);
      wrapper.append(button);
      return button;
    });
    bindRadioGroup(wrapper, {
      buttons,
      selectedIndex: choices.indexOf(current),
      onSelect(index) {
        if (choices[index] !== "custom") setOptionValue(field.key, choices[index]);
        focusRadio(field.key, index);
      },
    });
    return wrapper;
  }

  /**
   * A custom accent replaces the palette's own. Until one is chosen the picker shows the
   * palette's accent, so the first change starts from the colour already on the page.
   */
  function buildColorControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "color-row";
    const color = createColorInput(documentRef, { id: advancedControlId(field.key) });
    const stored = effectiveValues().accent_color;
    const palette = effective("palette");
    color.setValue(hexColor(stored) || PALETTE_ACCENTS[palette] || PALETTE_ACCENTS.neutral);
    color.input.addEventListener("change", () =>
      setOptionValue(field.key, color.input.value, { keepControls: true }),
    );
    wrapper.append(color.input, color.output);
    return wrapper;
  }

  function buildSliderControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "slider-row";
    const slider = documentRef.createElement("input");
    slider.type = "range";
    slider.id = advancedControlId(field.key);
    slider.min = String(field.min ?? 0);
    slider.max = String(field.max ?? 1);
    slider.step = String(field.step ?? 0.05);
    const readout = documentRef.createElement("output");
    readout.htmlFor = slider.id;
    slider.value = String(effective(field.key));
    function update() {
      readout.textContent = new Intl.NumberFormat(documentRef.documentElement.lang, {
        style: "percent",
        maximumFractionDigits: 1,
      }).format(slider.valueAsNumber);
      slider.setAttribute("aria-valuetext", readout.textContent);
    }
    update();
    slider.addEventListener("input", update);
    slider.addEventListener("change", () =>
      setOptionValue(field.key, slider.valueAsNumber, { keepControls: true }),
    );
    wrapper.append(slider, readout);
    return wrapper;
  }

  function buildTextControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "text-row";
    const control = documentRef.createElement("input");
    control.id = advancedControlId(field.key);
    control.type = field.kind === "number" ? "number" : "text";
    if (field.min !== undefined) control.min = String(field.min);
    if (field.max !== undefined) control.max = String(field.max);
    if (field.step !== undefined) control.step = String(field.step);
    if (field.placeholder) control.placeholder = field.placeholder;
    if (["path", "length", "number"].includes(field.kind)) control.dir = "ltr";
    if (field.kind === "length")
      control.placeholder = String(
        inherited[field.key] ?? defaults[field.key] ?? field.placeholder ?? "",
      );
    control.value = String(selectedValue(field.key) ?? "");
    const problem = documentRef.createElement("small");
    problem.className = "option-problem";
    problem.id = `${control.id}-problem`;
    const invalid = invalidValues.get(field.key);
    if (invalid) {
      control.value = invalid.raw;
      control.setAttribute("aria-invalid", "true");
      problem.textContent = t(invalid.reason);
      wrapper.classList.add("has-problem");
    }

    // A real numeric value makes the keyboard and stepper start at the displayed size.
    // Preview updates must not commit inherited values as explicit overrides.
    let committed = control.value;
    let badInput = control.validity.badInput;
    if (field.kind === "number") {
      const syncNumber = () => {
        if (advancedValues.has(field.key) || invalidValues.has(field.key)) return;
        const value = String(effective(field.key) ?? "");
        control.placeholder = value;
        if (documentRef.activeElement === control && !control.value) return;
        control.value = value;
        committed = control.value;
        badInput = false;
      };
      syncNumber();
      control.addEventListener("syncnumber", syncNumber);
      control.addEventListener("blur", syncNumber);
    }
    let committing = false;
    const commit = () => {
      if (committing || lifecycle.signal.aborted) return;
      if (control.value === committed && control.validity.badInput === badInput) return;
      committed = control.value;
      badInput = control.validity.badInput;
      committing = true;
      try {
        const raw = control.value.trim();
        const complaint = control.validity.badInput
          ? "invalidNumber"
          : validateOptionValue(field.key, raw);
        problem.textContent = complaint ? t(complaint) : "";
        control.setAttribute("aria-invalid", String(Boolean(complaint)));
        wrapper.classList.toggle("has-problem", Boolean(complaint));
        // An invalid value is kept in the control so it can be corrected, but it is
        // never sent to the engine, which would only fail the render later.
        if (complaint) {
          invalidValues.set(field.key, { raw, reason: complaint });
          renderOptionState(control.closest("[data-option-key]"), field.key);
          renderOptionCategories();
          renderGroupReset();
          onChange();
          return;
        }
        setOptionValue(field.key, raw === "" ? undefined : raw, { keepControls: true });
      } finally {
        committing = false;
      }
    };
    control.addEventListener("input", (event) => {
      if (!event.isComposing) commit();
    });
    control.addEventListener("compositionend", commit);
    control.addEventListener("change", commit);

    wrapper.append(control);
    if (field.unit && field.kind !== "length") {
      const unit = documentRef.createElement("span");
      unit.className = "option-unit";
      unit.textContent = field.unit;
      wrapper.append(unit);
    }
    if (field.kind === "path") {
      const browse = documentRef.createElement("button");
      browse.type = "button";
      browse.className = "button secondary compact";
      browse.textContent = t("browse");
      browse.addEventListener("click", async () => {
        browse.disabled = true;
        try {
          const picked = await pickPath(field);
          // A file change, category change, or disposal invalidates this draft.
          if (!picked || !control.isConnected || lifecycle.signal.aborted) return;
          setOptionValue(field.key, picked);
        } catch (error) {
          if (control.isConnected && !lifecycle.signal.aborted) onError(error);
        } finally {
          browse.disabled = false;
        }
      });
      wrapper.append(browse);
    }
    wrapper.append(problem);
    return wrapper;
  }

  function buildOptionControl(field) {
    if (field.kind === "toggle" || field.widget === "paper") return buildToggleControl(field);
    if (field.widget === "swatches") return buildSwatchControl(field);
    if (field.widget === "slider") return buildSliderControl(field);
    if (field.widget === "color") return buildColorControl(field);
    if (field.kind === "select") return buildSelectControl(field);
    return buildTextControl(field);
  }

  function renderOptionState(row, key) {
    const isSet = advancedValues.has(key);
    row.dataset.modified = String(isSet);
    row.dataset.source = isSet ? "override" : "inherited";
    const badge = row.querySelector("[data-option-source]");
    badge.dataset.origin = row.dataset.source;
    badge.textContent = t(isSet ? "exportCustomizedValue" : "inherit");
    row.querySelector(".option-reset").hidden = !isSet && !invalidValues.has(key);
    const readout = row.querySelector("[data-typography-value]");
    if (readout) renderTypographyValue(readout);
  }

  function buildOptionRow(field, group) {
    const row = documentRef.createElement("div");
    row.className = "option-row";
    row.dataset.optionKey = field.key;
    const head = documentRef.createElement("div");
    head.className = "option-head";
    const label = documentRef.createElement("label");
    label.className = "option-label";
    label.id = `${advancedControlId(field.key)}-label`;
    label.textContent = t(`opt.${field.key}`);
    if (field.kind !== "toggle" && !["swatches", "paper"].includes(field.widget)) {
      label.setAttribute("for", advancedControlId(field.key));
    }
    head.append(label);

    if (field.risky) {
      const badge = documentRef.createElement("span");
      badge.className = "option-badge risky";
      badge.textContent = t("riskyBadge");
      head.append(badge);
    }
    const source = documentRef.createElement("span");
    source.className = "sr-only";
    source.dataset.optionSource = "";
    head.append(source);
    const resetLabel = t("resetOption");
    const reset = documentRef.createElement("button");
    reset.type = "button";
    reset.className = "option-reset";
    reset.title = resetLabel;
    reset.setAttribute("aria-label", `${resetLabel} · ${t(`opt.${field.key}`)}`);
    reset.append(spriteIcon("undo", documentRef));
    reset.addEventListener("click", () => setOptionValue(field.key, undefined, { reset: true }));
    head.append(reset);

    const help = documentRef.createElement("p");
    help.className = "option-help";
    help.id = `${advancedControlId(field.key)}-help`;
    help.textContent = field.helpKey ? t(field.helpKey) : "";

    const control = buildOptionControl(field);
    row.append(head, help, control);
    const interactive = control.matches("input, select, [role=radiogroup]")
      ? control
      : control.querySelector("input, select");
    const problem = control.querySelector(".option-problem");
    const descriptions = [help.id, problem?.id].filter(Boolean);
    const reason = documentRef.createElement("p");
    reason.className = "option-inactive";
    reason.id = `${advancedControlId(field.key)}-inactive`;
    row.append(reason);
    interactive?.setAttribute("aria-describedby", [...descriptions, reason.id].join(" "));
    syncDependency(row, field, customValues());
    if (group?.id === "typography") {
      const readout = documentRef.createElement("small");
      readout.className = "option-help";
      readout.dataset.typographyValue = "";
      row.append(readout);
    }
    if (group) row.dataset.group = group.id;
    renderOptionState(row, field.key);
    return row;
  }

  function syncDependency(row, field, values) {
    const problem = inactiveReason(field, values, inherited);
    const reason = row.querySelector(".option-inactive");
    reason.hidden = !problem;
    reason.textContent = problem
      ? t(problem).replace("%s", field.dependsOn ? t("opt." + field.dependsOn) : "")
      : "";
    if (Boolean(problem) === (row.dataset.inactive === "true")) return;
    row.dataset.inactive = String(Boolean(problem));
    row
      .querySelectorAll("input, select, textarea, button:not(.option-reset)")
      .forEach((control) => {
        control.disabled = Boolean(problem);
      });
  }

  function syncDependencies() {
    const values = customValues();
    for (const row of root.querySelectorAll(".option-row[data-option-key]")) {
      syncDependency(row, OPTION_FIELDS[row.dataset.optionKey], values);
    }
  }

  function syncPalette() {
    const palette = $(".swatch-row");
    if (palette && !palette.contains(documentRef.activeElement)) {
      palette.replaceWith(buildSwatchControl(OPTION_FIELDS.palette));
    }
  }

  /** Fields of a group the user should currently see. */
  function visibleFields(group) {
    return group.fields.filter(
      (field) =>
        !field.legacy && optionApplies(field.key, group.id) && (showExpertOptions || !field.expert),
    );
  }

  function visibleGroups() {
    return OPTION_GROUPS.filter(
      (group) => (showExpertOptions || !group.expert) && visibleFields(group).length,
    );
  }

  function applicableValues(values) {
    return Object.fromEntries(
      Object.entries(values).filter(([key]) => {
        const group = OPTION_GROUP_BY_KEY[key];
        return group && optionApplies(key, group.id);
      }),
    );
  }

  function requestedValues() {
    const values = Object.fromEntries(advancedValues);
    for (const key of invalidValues.keys()) delete values[key];
    const applicable = applicableValues(values);
    return Object.fromEntries(
      Object.entries(applicable).filter(([key]) =>
        fieldIsActive(OPTION_FIELDS[key], applicable, inherited),
      ),
    );
  }

  function customValues() {
    return applicableValues(Object.fromEntries(advancedValues));
  }

  function invalidOptions() {
    const values = requestedValues();
    return OPTION_GROUPS.flatMap((group) =>
      group.fields.filter(
        (field) =>
          invalidValues.has(field.key) &&
          optionApplies(field.key, group.id) &&
          fieldIsActive(field, values, inherited),
      ),
    );
  }

  function renderOptionCategories() {
    const select = $("#option-category");
    const counts = modifiedCountsByGroup(customValues());
    const groups = visibleGroups();
    if (!groups.some((group) => group.id === activeOptionGroup)) activeOptionGroup = groups[0]?.id;
    const options = groups.map((group) => {
      const count = counts[group.id];
      return new documentRef.defaultView.Option(
        t(group.labelKey) + (count ? ` (${count})` : ""),
        group.id,
      );
    });
    select.replaceChildren(...options);
    select.value = activeOptionGroup;
    $("#reset-advanced").disabled = !Object.keys(customValues()).length && !invalidOptions().length;
    const shortcuts = $("#export-shortcut-grid");
    if (!shortcuts) return;
    const focused = documentRef.activeElement?.dataset.exportGroup;
    shortcuts.replaceChildren(
      ...["appearance", "typography", "page", "document", "contents", "branding"].flatMap((id) => {
        const group = groups.find((candidate) => candidate.id === id);
        if (!group) return [];
        const button = documentRef.createElement("button");
        button.type = "button";
        button.className = "button secondary export-shortcut";
        button.dataset.exportGroup = id;
        button.title = t(group.descriptionKey);
        if (id === "typography") button.id = "export-type-settings";
        const label = documentRef.createElement("span");
        label.textContent = t(group.labelKey);
        button.append(spriteIcon(group.icon, documentRef), label);
        return [button];
      }),
    );
    if (focused)
      shortcuts.querySelector(`[data-export-group="${focused}"]`)?.focus({ preventScroll: true });
  }

  function renderGroupReset() {
    const reset = $("[data-reset-group]");
    if (!reset) return;
    const group = OPTION_GROUPS.find(({ id }) => id === reset.dataset.resetGroup);
    reset.hidden = !group.fields.some(
      (field) => advancedValues.has(field.key) || invalidValues.has(field.key),
    );
  }

  // The slider and the point field edit a single value. Dragging only updates the
  // readout until the user releases the thumb, so it schedules one new preview.
  function buildFontScale(size) {
    const label = documentRef.createElement("div");
    label.className = "export-font-scale";
    const caption = documentRef.createElement("label");
    caption.textContent = t("exportFontScale");
    const slider = documentRef.createElement("input");
    slider.type = "range";
    slider.id = "export-font-scale";
    slider.min = size.min;
    slider.max = size.max;
    slider.step = size.step;
    const value = documentRef.createElement("output");
    value.setAttribute("for", slider.id + " " + size.id);
    const update = () => {
      const points = size.valueAsNumber || inherited.body_size_pt || defaults.body_size_pt;
      slider.value = String(points);
      value.textContent = Math.round((points / defaults.body_size_pt) * 100) + "%";
      slider.setAttribute("aria-valuetext", value.textContent + " · " + points + " pt");
    };
    caption.htmlFor = slider.id;
    size.addEventListener("input", update);
    size.addEventListener("syncnumber", update);
    size.addEventListener("blur", update);
    slider.addEventListener("input", () => {
      size.value = slider.value;
      update();
    });
    slider.addEventListener("change", () => {
      size.dispatchEvent(new documentRef.defaultView.Event("change"));
    });
    update();
    const control = documentRef.createElement("div");
    control.className = "scale-control";
    control.append(slider, value);
    label.append(caption, control);
    return label;
  }

  function renderOptionPane() {
    const pane = $("#option-pane");
    if (!pane) return;
    pane.replaceChildren();
    const essentials = $("#export-essentials");
    if (essentials) {
      essentials.replaceChildren();
      if ($("#export-settings").hidden) {
        for (const key of ["mode", "palette", "body_font", "body_size_pt"]) {
          const group = OPTION_GROUP_BY_KEY[key];
          if (!optionApplies(key, group.id)) continue;
          const row = buildOptionRow(OPTION_FIELDS[key], group);
          essentials.append(row);
          if (key === "body_size_pt") essentials.append(buildFontScale(row.querySelector("input")));
        }
        return;
      }
    }

    if (optionSearchQuery) {
      pane.setAttribute("aria-labelledby", "option-search-label");
      const matches = (searchOptions(optionSearchQuery, t) || []).filter(({ field, group }) =>
        optionApplies(field.key, group.id),
      );
      if (!matches.length) {
        const empty = documentRef.createElement("p");
        empty.className = "option-empty";
        empty.textContent = t("noOptionsMatch");
        pane.append(empty);
        return;
      }
      let lastGroup = null;
      for (const { group, field } of matches) {
        if (group !== lastGroup) {
          const caption = documentRef.createElement("p");
          caption.className = "option-search-group";
          caption.textContent = t(group.labelKey);
          pane.append(caption);
          lastGroup = group;
        }
        pane.append(buildOptionRow(field, group));
      }
      return;
    }

    const group = OPTION_GROUPS.find((item) => item.id === activeOptionGroup) || OPTION_GROUPS[0];
    pane.setAttribute("aria-labelledby", "option-category-title");
    const header = documentRef.createElement("header");
    header.className = "option-pane-head";
    const heading = documentRef.createElement("div");
    const title = documentRef.createElement("h3");
    title.id = "option-category-title";
    title.tabIndex = -1;
    title.textContent = t(group.labelKey);
    const description = documentRef.createElement("small");
    description.textContent = group.descriptionKey ? t(group.descriptionKey) : "";
    heading.append(title, description);
    header.append(heading);

    const reset = documentRef.createElement("button");
    reset.type = "button";
    reset.className = "text-button";
    reset.dataset.resetGroup = group.id;
    reset.textContent = t("resetGroup");
    reset.addEventListener("click", () => {
      for (const field of group.fields) {
        invalidValues.delete(field.key);
        advancedValues.delete(field.key);
      }
      renderOptionCategories();
      renderOptionPane();
      onChange();
      $("#option-category").focus({ preventScroll: true });
    });
    header.append(reset);
    pane.append(header);
    renderGroupReset();

    const fields = visibleFields(group);
    for (const field of fields) pane.append(buildOptionRow(field, group));
    if (!fields.length) {
      const empty = documentRef.createElement("p");
      empty.className = "option-empty";
      empty.textContent = t("noOptionsMatch");
      pane.append(empty);
    }
  }

  function renderAdvancedOptions() {
    if (lifecycle.signal.aborted) return;
    renderOptionCategories();
    renderOptionPane();
  }

  function setOpen(open, { focus = true, returnFocus = settingsOrigin } = {}) {
    if (lifecycle.signal.aborted) return;
    const settings = $("#export-settings");
    if (!open && !settings.hidden) onCloseSettings();
    settingsOrigin = open ? returnFocus : null;
    $("#export-setup").hidden = open;
    settings.hidden = !open;
    renderAdvancedOptions();
    const entry = $("#export-open-settings");
    entry.setAttribute("aria-expanded", String(open));
    $("#export-close-settings").hidden = !open;
    const title = $("#export-inspector-title");
    title.dataset.i18n = open ? "documentSettings" : "exportSetup";
    title.textContent = t(title.dataset.i18n);
    if (open) settings.scrollTop = 0;
    if (!focus) return;
    if (open) {
      $("#option-category").focus();
      return;
    }
    const origin = returnFocus ? $(returnFocus) : null;
    const target = origin?.getClientRects().length ? origin : entry;
    target.focus();
  }

  $("#export-open-settings").addEventListener("click", () => setOpen(true, { returnFocus: null }), {
    signal: lifecycle.signal,
  });
  $("#export-close-settings").addEventListener("click", () => setOpen(false), {
    signal: lifecycle.signal,
  });
  $("#export-fix-settings").addEventListener(
    "click",
    () => {
      onRevealSetup();
      setOpen(true, { focus: false, returnFocus: "#export-fix-settings" });
      const [field] = invalidOptions();
      if (field) focusField(field);
    },
    { signal: lifecycle.signal },
  );
  $("#export-shortcut-grid")?.addEventListener(
    "click",
    (event) => {
      const group = event.target.closest("button[data-export-group]")?.dataset.exportGroup;
      if (!group) return;
      setOpen(true, { focus: false, returnFocus: `[data-export-group="${group}"]` });
      showGroup(group, { focus: true });
    },
    { signal: lifecycle.signal },
  );
  $("#export-settings").addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target === $("#option-search") && event.target.value) return;
      event.preventDefault();
      setOpen(false);
    },
    { signal: lifecycle.signal },
  );
  $("#reset-advanced").addEventListener("click", reset, { signal: lifecycle.signal });

  $("#option-search").addEventListener(
    "input",
    (event) => {
      optionSearchQuery = event.target.value.trim();
      renderOptionPane();
    },
    { signal: lifecycle.signal },
  );
  $("#option-category").addEventListener(
    "change",
    (event) => {
      activeOptionGroup = event.target.value;
      $("#option-search").value = "";
      optionSearchQuery = "";
      renderOptionPane();
    },
    { signal: lifecycle.signal },
  );
  $("#show-expert").addEventListener(
    "change",
    (event) => {
      showExpertOptions = event.target.checked;
      // A hidden expert group must not stay selected, or the pane would be empty.
      const group = OPTION_GROUPS.find((item) => item.id === activeOptionGroup);
      if (group?.expert && !showExpertOptions) activeOptionGroup = OPTION_GROUPS[0].id;
      renderAdvancedOptions();
    },
    { signal: lifecycle.signal },
  );
  root.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key !== "Enter" ||
        !event.target.closest("#export-settings, #export-essentials") ||
        event.isComposing ||
        !event.target.matches('input[type="search"], input[type="text"], input[type="number"]')
      )
        return;
      event.preventDefault();
      if (event.target.type !== "search")
        event.target.dispatchEvent(new documentRef.defaultView.Event("change"));
    },
    { signal: lifecycle.signal },
  );

  function reset() {
    if (lifecycle.signal.aborted) return;
    invalidValues.clear();
    advancedValues.clear();
    renderAdvancedOptions();
    onChange();
  }

  function showGroup(group, { focus = false } = {}) {
    activeOptionGroup = group;
    optionSearchQuery = "";
    $("#option-search").value = "";
    $("#export-settings").scrollTop = 0;
    renderAdvancedOptions();
    if (focus) documentRef.getElementById("option-category-title")?.focus({ preventScroll: true });
  }

  function focusField(field) {
    const group = OPTION_GROUP_BY_KEY[field.key];
    if (field.expert || group.expert) {
      showExpertOptions = true;
      $("#show-expert").checked = true;
    }
    showGroup(group.id);
    const row = $(`[data-option-key="${field.key}"]`);
    if (!row) return;
    const target = row.querySelector(
      '[aria-checked="true"]:enabled, input:enabled, select:enabled, textarea:enabled, button:enabled:not(.option-reset):not([role="radio"])',
    );
    if (!target) row.tabIndex = -1;
    (target || row).focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }

  function searchEntries(reveal) {
    return OPTION_GROUPS.flatMap((group) =>
      group.fields
        .filter((field) => !field.legacy && optionApplies(field.key, group.id))
        .map((field) => ({
          id: "export-" + field.key,
          label: t("opt." + field.key),
          detail: t("publishArea") + " · " + t(group.labelKey),
          keywords: optionSearchText(field, group, t),
          symbol: "export",
          priority: 40,
          run() {
            reveal();
            focusField(field);
          },
        })),
    );
  }

  return {
    render: renderAdvancedOptions,
    searchEntries,
    setOpen,
    reset,
    effectiveValues,
    setAppearance(next, settings) {
      const before = effectiveValues();
      if (!next && !settings) inherited = {};
      for (const [key, value] of Object.entries({ ...next, ...settings })) {
        if (advancedValues.has(key) || (key === "accent_color" && advancedValues.has("palette")))
          continue;
        inherited[key] = OPTION_FIELDS[key]?.invert ? !value : value;
      }
      const after = effectiveValues();
      for (const key of [
        "mode",
        "palette",
        "accent_color",
        "watermark_opacity",
        "watermark_width",
        "toc_depth",
        "page_size",
        "quality_profile",
        "branding",
      ]) {
        const row = root.querySelector('[data-option-key="' + key + '"]');
        if (
          row &&
          !advancedValues.has(key) &&
          !invalidValues.has(key) &&
          !row.contains(documentRef.activeElement) &&
          (before[key] !== after[key] ||
            (key === "palette" && before.accent_color !== after.accent_color) ||
            (key === "accent_color" && before.palette !== after.palette))
        ) {
          row.replaceWith(buildOptionRow(OPTION_FIELDS[key], OPTION_GROUP_BY_KEY[key]));
        }
      }
      syncDependencies();
    },
    setEffectiveTypography(typography) {
      effectiveTypography = typography;
      for (const [key, entry] of Object.entries(typography ?? {})) {
        if (!advancedValues.has(key)) inherited[key] = entry.value;
        const field = OPTION_FIELDS[key];
        if (!field) continue;
        const control = $("#" + advancedControlId(key));
        if (control?.tagName === "SELECT") {
          if (key === "body_font") control.value = effective(key);
          else control.options[0].textContent = inheritLabel(field);
        }
        if (control?.type === "number")
          control.dispatchEvent(new documentRef.defaultView.Event("syncnumber"));
      }
      for (const readout of root.querySelectorAll("[data-typography-value]")) {
        renderTypographyValue(readout);
      }
    },
    hasInvalidOptions: () => Boolean(invalidOptions().length),
    overrides: () => collectRenderOptions(requestedValues()),
    modifiedCount: () => Object.keys(customValues()).length,
    destroy() {
      lifecycle.abort();
      $("#option-pane").replaceChildren();
    },
  };
}
