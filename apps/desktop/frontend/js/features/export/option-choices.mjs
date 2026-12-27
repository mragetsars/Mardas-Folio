import { spriteIcon } from "../../ui/icons.mjs";
import { bindRadioGroup } from "../../ui/radio-group.mjs";
import { createColorSwatches, createColorInput } from "../../ui/color-input.mjs";
import { PALETTE_ACCENTS, DEFAULT_PALETTE } from "../../core/publication-palettes.mjs";

export function createOptionChoices({
  documentRef,
  advancedControlId,
  selectedValue,
  t,
  effective,
  setOptionValue,
  root,
  choiceLabel,
  effectiveValues,
  readInherited,
}) {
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
    const value = readInherited(field.key);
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

  function hexColor(value) {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? "").trim());
    if (!match) return "";
    const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
    return `#${digits.toLowerCase()}`;
  }

  function buildSwatchControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "settings-accent-control swatch-row";
    wrapper.setAttribute("role", "radiogroup");
    wrapper.setAttribute("aria-labelledby", `${advancedControlId(field.key)}-label`);
    const accent = hexColor(effectiveValues().accent_color);
    const current = accent ? "custom" : effective(field.key);
    const choices = accent ? [...field.choices, "custom"] : field.choices;
    createColorSwatches(wrapper, {
      choices: choices.map((choice) => ({
        title: choice === "custom" ? t("opt.accent_color") + " " + accent : choiceLabel(choice),
        color:
          choice === "neutral" ? "var(--ui-accent-monochrome)" : PALETTE_ACCENTS[choice] || accent,
        sample: true,
      })),
      className: "swatch",
      property: "--settings-accent-sample",
      selectedIndex: choices.indexOf(current),
      onSelect(index) {
        if (choices[index] !== "custom") setOptionValue(field.key, choices[index]);
        focusRadio(field.key, index);
      },
    });
    return wrapper;
  }

  function buildColorControl(field) {
    const wrapper = documentRef.createElement("div");
    wrapper.className = "color-row";
    const color = createColorInput(documentRef, { id: advancedControlId(field.key) });
    const stored = effectiveValues().accent_color;
    const palette = effective("palette");
    color.setValue(
      hexColor(stored) || PALETTE_ACCENTS[palette] || PALETTE_ACCENTS[DEFAULT_PALETTE],
    );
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
  return {
    inheritLabel,
    buildToggleControl,
    buildSelectControl,
    buildSwatchControl,
    buildColorControl,
    buildSliderControl,
  };
}
