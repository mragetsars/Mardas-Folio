import {
  OPTION_FIELDS,
  OPTION_GROUP_BY_KEY,
  OPTION_GROUPS,
  collectRenderOptions,
  fieldIsActive,
  modifiedCountsByGroup,
  searchOptions,
  validateOptionValue,
} from "./render-options.mjs";
import { spriteIcon } from "../../ui/icons.mjs";
import { bindRadioGroup } from "../../ui/radio-group.mjs";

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
  onNavigateToGroup,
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
  let appearance = {};
  const defaults = { mode: "light", palette: "neutral", body_font: "theme", body_size_pt: 11 };
  function effective(key) {
    return (
      advancedValues.get(key) ??
      appearance[key] ??
      effectiveTypography?.[key]?.value ??
      defaults[key]
    );
  }

  function selectedValue(key) {
    return advancedValues.get(key);
  }

  /** Which category the settings browser is showing. */
  let activeOptionGroup = "appearance";
  let optionSearchQuery = "";
  let showExpertOptions = false;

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
    const entry = effectiveTypography?.[row.dataset.optionKey];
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
    const value =
      typeof entry.value === "number"
        ? new Intl.NumberFormat(documentRef.documentElement.lang).format(entry.value)
        : choiceLabel(entry.value);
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
    group.className = "tri-toggle";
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
      button.className = "tri-toggle-option";
      button.setAttribute("aria-label", label);
      button.textContent = label;
      if (paper) button.dataset.paper = value;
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

  function buildSelectControl(field) {
    const control = documentRef.createElement("select");
    control.id = advancedControlId(field.key);
    const inherit = documentRef.createElement("option");
    inherit.value = "";
    inherit.textContent = field.key === "body_font" ? t("automatic") : "— " + t("inherit");
    control.append(inherit);
    for (const choice of field.choices) {
      const option = documentRef.createElement("option");
      option.value = choice;
      option.textContent = choiceLabel(choice);
      control.append(option);
    }
    control.value = String(selectedValue(field.key) ?? "");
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
    wrapper.className = "swatch-row";
    wrapper.setAttribute("role", "radiogroup");
    wrapper.setAttribute("aria-labelledby", `${advancedControlId(field.key)}-label`);
    const current = effective(field.key);
    const choices = field.choices;
    const buttons = choices.map((choice) => {
      const button = documentRef.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.setAttribute("aria-label", choice ? choiceLabel(choice) : t("inherit"));
      button.title = button.getAttribute("aria-label");
      button.style.setProperty("--swatch", PALETTE_ACCENTS[choice]);
      wrapper.append(button);
      return button;
    });
    bindRadioGroup(wrapper, {
      buttons,
      selectedIndex: choices.indexOf(current),
      onSelect(index) {
        setOptionValue(field.key, choices[index] || undefined);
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
    const control = documentRef.createElement("input");
    control.type = "color";
    control.id = advancedControlId(field.key);
    const stored = selectedValue(field.key);
    const palette = effective("palette");
    control.value = hexColor(stored) || PALETTE_ACCENTS[palette] || PALETTE_ACCENTS.neutral;
    const readout = documentRef.createElement("output");
    readout.htmlFor = control.id;
    readout.dir = "ltr";
    readout.textContent = stored ? control.value : t("inherit");
    control.addEventListener("input", () => {
      readout.textContent = control.value;
    });
    control.addEventListener("change", () =>
      setOptionValue(field.key, control.value, { keepControls: true }),
    );
    wrapper.append(control, readout);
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
    const stored = selectedValue(field.key);
    slider.value = String(stored ?? field.max ?? 1);
    readout.textContent = stored === undefined ? "—" : String(stored);
    slider.addEventListener("input", () => {
      readout.textContent = slider.value;
    });
    slider.addEventListener("change", () => setOptionValue(field.key, Number(slider.value)));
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
    if (field.kind === "path") control.dir = "ltr";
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

    let committing = false;
    const commit = () => {
      // Replacing a focused input can synchronously fire another native change.
      if (committing || lifecycle.signal.aborted) return;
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
    control.addEventListener("change", commit);

    wrapper.append(control);
    if (field.unit) {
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
    badge.textContent =
      key === "palette" ? t(effective(key)) : t(isSet ? "exportCustomizedValue" : "inherit");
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
    source.className = "option-badge";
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

    const active = fieldIsActive(field, requestedValues());
    const control = buildOptionControl(field);
    row.append(head, help, control);
    const interactive = control.matches("input, select, [role=radiogroup]")
      ? control
      : control.querySelector("input, select");
    const problem = control.querySelector(".option-problem");
    const descriptions = [help.id, problem?.id].filter(Boolean);
    if (!active) {
      row.dataset.inactive = "true";
      const reason = documentRef.createElement("p");
      reason.className = "option-inactive";
      reason.id = `${advancedControlId(field.key)}-inactive`;
      reason.textContent = t("inactiveOption").replace("%s", t(`opt.${field.dependsOn}`));
      descriptions.push(reason.id);
      row.append(reason);
      row.querySelectorAll("input, select, textarea, button").forEach((control) => {
        control.disabled = true;
      });
    }

    interactive?.setAttribute("aria-describedby", descriptions.join(" "));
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
    return applicableValues(values);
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
          fieldIsActive(field, values),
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
    if (!shortcuts || !onNavigateToGroup) return;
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
        button.addEventListener("click", () => onNavigateToGroup(id));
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
      const points = size.valueAsNumber || effective("body_size_pt");
      slider.value = String(points);
      value.textContent = Math.round((points / defaults.body_size_pt) * 100) + "%";
      slider.setAttribute("aria-valuetext", value.textContent + " · " + points + " pt");
    };
    caption.htmlFor = slider.id;
    size.placeholder = String(effective("body_size_pt"));
    size.addEventListener("input", update);
    slider.addEventListener("input", () => {
      size.value = slider.value;
      update();
    });
    slider.addEventListener("change", () => {
      size.dispatchEvent(new documentRef.defaultView.Event("change"));
    });
    update();
    label.append(caption, slider, value);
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

  return {
    render: renderAdvancedOptions,
    showGroup,
    focusInvalidOption() {
      const [field] = invalidOptions();
      if (!field) return;
      const group = OPTION_GROUP_BY_KEY[field.key];
      if (field.expert || group.expert) {
        showExpertOptions = true;
        $("#show-expert").checked = true;
      }
      showGroup(group.id);
      documentRef.getElementById(advancedControlId(field.key))?.focus();
    },
    reset,
    setAppearance(next = {}) {
      const changed = ["mode", "palette"].some((key) => appearance[key] !== next[key]);
      appearance = next;
      if (changed) {
        for (const key of ["mode", "palette"]) {
          const row = root.querySelector('[data-option-key="' + key + '"]');
          if (row && !advancedValues.has(key) && !row.contains(documentRef.activeElement))
            row.replaceWith(buildOptionRow(OPTION_FIELDS[key], OPTION_GROUP_BY_KEY[key]));
        }
      }
    },
    setEffectiveTypography(typography) {
      effectiveTypography = typography;
      const size = $("#export-essentials #adv-body-size-pt");
      if (size && !size.value) {
        size.placeholder = String(effective("body_size_pt"));
        size.dispatchEvent(new documentRef.defaultView.Event("input"));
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
