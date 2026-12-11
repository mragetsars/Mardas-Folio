import { enableDialogBackdrop } from "../../ui/dialog-backdrop.mjs";
import {
  articleBinding,
  element,
  libraryIcon,
  inkOn,
  mark,
  shelfObject,
  useHandwriting,
} from "./objects.mjs";
import { avatarArt, binderArt, coverPattern, paperClipArt, stapleArt } from "./specimen-art.mjs";
import { primaryType, shelfTypeLabel } from "./catalog.mjs";
import {
  choices,
  defaults,
  FONT_SOURCE_LIMIT,
  noteColor,
  resolvedNoteOption,
  notePalette,
  palette,
  defaultPinColor,
} from "./appearance-options.mjs";

const stackPanels = {
  Stack: ["fastener", "sheets", "color"],
  Letterhead: ["letterhead", "mark", "logo"],
};
const panels = {
  book: { Cover: ["variant", "texture", "color"], Artwork: ["pattern", "picture", "mark", "logo"] },
  document: { ...stackPanels, Letterhead: [...stackPanels.Letterhead, "chart"] },
  sheet: stackPanels,
  note: { Paper: ["material", "color", "pinColor", "tape", "ruling"], Details: ["handFont"] },
  resume: { Portrait: ["avatar", "picture"] },
  article: { Cover: ["binding", "color"], Artwork: ["pattern", "picture"] },
};
const buttonChoices = new Set([
  "variant",
  "texture",
  "fastener",
  "material",
  "binding",
  "avatar",
  "privacy",
  "ruling",
  "tape",
  "pattern",
  "mark",
]);

async function thumbnail(file, transparent) {
  if (
    !file ||
    file.size > 10 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw new Error("image");
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  let scale = Math.min(1, 280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const format = transparent ? "image/png" : "image/jpeg";
  while (scale > 0) {
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    if (!transparent) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL(format, 0.74);
    if (!data.startsWith("data:" + format + ";")) break;
    if (data.length <= 98304) return data;
    if (Math.max(canvas.width, canvas.height) === 1) break;
    scale *= 0.75;
  }
  throw new Error("image");
}
async function fontSource(file) {
  const format = /\.(woff2?|ttf|otf)$/i.exec(file.name)?.[1].toLowerCase();
  if (!format || Math.ceil(file.size / 3) * 4 + 24 > FONT_SOURCE_LIMIT) throw new Error("font");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const data =
    "data:font/" +
    format +
    ";base64," +
    btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  if (!(await useHandwriting(data))) throw new Error("font");
  return data;
}

/**
 * Edit how a document looks on the shelf. The same editor adds a document to
 * the Library (with its own heading and submit label) and, given `remove`,
 * offers to take a document off the shelf.
 */
export function editAppearance(
  item,
  t,
  save,
  restore,
  { heading, submit, remove, readPreview } = {},
) {
  let type = item.type;
  let preview;
  let revealPending = false;
  const dialog = element("dialog", "library-form library-appearance");
  const form = element("form");
  const title = element("h2", "", heading || t("shelfAppearance"));
  title.id = "shelf-appearance-heading";
  dialog.setAttribute("aria-labelledby", title.id);
  const section = element("div", "library-appearance-main");
  const body = element("div", "library-form-fields");
  const values = { ...item.appearance };
  const proof = element("aside", "library-proof-panel");
  const stage = element("button", "library-proof");
  const sample = element("span", "library-specimen");
  const proofLabel = element("span", "library-proof-label", t("shelfLiveProof"));
  stage.type = "button";
  stage.setAttribute("aria-label", t("shelfAnimate"));
  stage.setAttribute("aria-pressed", "false");
  stage.append(sample);
  stage.addEventListener("click", () =>
    stage.setAttribute("aria-pressed", String(stage.getAttribute("aria-pressed") === "false")),
  );
  const caption = element("span", "library-proof-caption");
  caption.dir = "auto";
  const captionGroup = element("div", "library-proof-caption-group");
  captionGroup.append(caption, element("small", "", t("shelfProofHint")));
  proof.append(proofLabel, stage, captionGroup);
  section.append(body, proof);
  const error = element("div", "library-form-error");
  error.setAttribute("role", "alert");
  const actions = element("div", "library-form-actions");
  const reset = element("button", "button secondary library-reset", t("shelfAuto"));
  const cancel = element("button", "button secondary", t("cancel"));
  const apply = element("button", "button primary", submit || t("save"));
  const removal = remove ? element("button", "button library-remove-entry", remove.label) : null;
  if (removal) removal.type = "button";
  reset.type = cancel.type = "button";
  apply.type = "submit";
  let busy = 0;
  let saving = false;

  function disabled() {
    apply.disabled = Boolean(busy) || saving;
    reset.disabled = Boolean(busy) || saving;
    cancel.disabled = saving;
    if (removal) removal.disabled = Boolean(busy) || saving;
    body.inert = saving || revealPending;
    const typeSelect = body.querySelector("#shelf-appearance-type");
    if (typeSelect) typeSelect.disabled = Boolean(busy) || saving;
  }
  function updateProof() {
    stage.dataset.type = type;
    caption.textContent =
      values.privacy === "hidden"
        ? t("shelfPrivate")
        : values.label || preview?.title || item.title || t(shelfTypeLabel(item));
    body.style.setProperty("--cover", values.color || defaults(type).color);
    body.style.setProperty("--art-ink", inkOn(values.color || defaults(type).color));
    sample.replaceChildren(shelfObject({ ...item, ...preview, type, appearance: values }, t));
  }
  function change(key, value) {
    if (value) values[key] = value;
    else delete values[key];
    updateProof();
    drawSpecimens();
  }
  function defaultMark() {
    if (type !== "book") return "brand";
    return (values.variant || defaults(type).variant) === "full" ? "duo" : "triangle";
  }
  // These tiles are views of the shelf object itself. CSS selects the scale and crop.
  function drawSpecimens() {
    for (const art of body.querySelectorAll("[data-specimen-option]")) {
      const key = art.dataset.art;
      const appearance = { ...values, [key]: art.dataset.specimenOption };
      const miniature = shelfObject({ ...item, ...preview, type, appearance }, t);
      art.replaceChildren(miniature);
    }
  }
  function syncChoice(key) {
    const group = body.querySelector('[data-field="' + key + '"]');
    if (!group) return;
    const upload = { avatar: "picture", pattern: "picture", mark: "logo" }[key];
    const overridden = upload && values[upload] && values[upload + "Source"] !== "preset";
    const value = values[key] ?? defaults(type)[key];
    const buttons = [...group.querySelectorAll("button[value]")];
    const hasSelection = !overridden && buttons.some((button) => button.value === value);
    buttons.forEach((button, index) => {
      const selected = !overridden && button.value === value;
      button.setAttribute("aria-pressed", String(selected));
      button.tabIndex = selected || (!hasSelection && index === 0) ? 0 : -1;
    });
  }
  async function reveal() {
    if (item.appearance?.privacy !== "hidden" || preview || !readPreview) return true;
    busy++;
    revealPending = true;
    disabled();
    error.textContent = "";
    try {
      preview = await readPreview({ ...item, type });
      const labelInput = body.querySelector('[data-field="label"] input');
      if (labelInput) labelInput.placeholder = preview.title || "";
      return true;
    } catch {
      error.textContent = t("shelfRevealError");
      return false;
    } finally {
      busy--;
      revealPending = false;
      disabled();
    }
  }
  function choiceGroup(key, fieldLabel, value) {
    const group = element("fieldset", "library-appearance-choices wide");
    const legend = element("legend", "", fieldLabel);
    const row = element(
      "div",
      [
        "texture",
        "avatar",
        "fastener",
        "pattern",
        "mark",
        "binding",
        "material",
        "variant",
        "ruling",
        "tape",
      ].includes(key)
        ? "library-textures"
        : "library-choice-row",
    );
    for (const option of choices[key]) {
      const button = element("button", "library-action");
      button.type = "button";
      button.value = option;
      button.setAttribute("aria-pressed", String(option === value));
      if (key === "texture") {
        const chip = element("span", "library-texture-chip");
        chip.dataset.texture = option;
        chip.style.backgroundColor = values.color || defaults(type).color;
        chip.append(element("span", "folio-cover-skin"));
        button.append(chip);
      }
      if (
        [
          "avatar",
          "fastener",
          "pattern",
          "mark",
          "binding",
          "material",
          "variant",
          "ruling",
          "tape",
        ].includes(key)
      ) {
        const art = element("span", "library-option-art");
        art.dataset.art = key;
        art.setAttribute("aria-hidden", "true");
        if (key === "avatar") art.innerHTML = avatarArt(option);
        if (key === "pattern") art.innerHTML = coverPattern(option);
        if (option === "clip") art.innerHTML = paperClipArt(true);
        if (option === "binder") art.innerHTML = binderArt;
        if (option === "staple") art.innerHTML = stapleArt;
        if (key === "binding") art.append(articleBinding(option, 4));
        if (["variant", "material", "ruling", "tape"].includes(key))
          art.dataset.specimenOption = option;
        if (key === "mark") {
          if (option === "none") art.classList.add("library-no-emblem");
          else art.append(mark({ mark: option }, defaultMark(), "choice-mark"));
        }
        button.append(art);
      }
      let name = t(key === "tape" && option === "none" ? "shelfNoTape" : "sv" + option);
      if ((key === "ruling" || key === "tape") && option === "auto") {
        name +=
          " · " +
          t("sv" + resolvedNoteOption(key, { ...defaults(type), ...values, [key]: option }));
      }
      button.append(element("span", "", name));
      button.addEventListener("click", async () => {
        if (key === "privacy" && option === "visible" && !(await reveal())) return;
        if (key === "material") {
          values.material = option;
          build();
          body.querySelector(`[data-field="material"] button[value="${option}"]`)?.focus();
          return;
        }
        const upload = { avatar: "picture", pattern: "picture", mark: "logo" }[key];
        if (upload && values[upload]) {
          values[upload + "Source"] = "preset";
          const field = body.querySelector(`[data-field="${upload}"]`);
          field.querySelector("select").value = "preset";
          field.querySelector(".library-file-picker").removeAttribute("data-active-upload");
        }
        change(key, option);
        if (key === "variant") {
          const auto = body.querySelector('[data-field="mark"] [value="auto"] .library-option-art');
          auto.replaceChildren(mark({ mark: "auto" }, defaultMark(), "choice-mark"));
        }
        syncChoice(key);
      });
      row.append(button);
    }
    group.dataset.field = key;
    group.append(legend, row);
    return group;
  }
  function pressColors(key, selected, list) {
    for (const button of list.querySelectorAll("button"))
      button.setAttribute("aria-pressed", String(button.value === selected.toLowerCase()));
    const input = list.querySelector("input");
    input.value = selected;
    input.parentElement.style.setProperty("--swatch", selected);
    const active = list.querySelector('button[aria-pressed="true"]');
    const tabStop = active ?? list.querySelector("button");
    for (const button of list.querySelectorAll("button"))
      button.tabIndex = button === tabStop ? 0 : -1;
    input.parentElement.toggleAttribute("data-selected", !active);
    input.parentElement.style.setProperty("--swatch-ink", inkOn(selected));
    input.title = t("shelfCustomColor") + " · " + selected;
    input.setAttribute("aria-label", input.title);
    list.querySelector("output").textContent = selected.toUpperCase();
    if (key === "color") {
      for (const chip of body.querySelectorAll(".library-texture-chip"))
        chip.style.backgroundColor = selected;
    }
  }
  function colors(fieldLabel, key) {
    const a = { ...defaults(type), ...values };
    const isNote = type === "note";

    const group = element("fieldset", "library-appearance-choices wide");
    const list = element("div", "library-swatches");
    const input = element("input", "library-custom-color");
    input.type = "color";
    input.title = t("shelfCustomColor");
    input.setAttribute("aria-label", input.title);
    function select(color) {
      change(key, color);
      pressColors(key, color, list);
    }
    const paper = isNote && key !== "pinColor";
    const colors = paper ? notePalette : palette;
    const names = t(paper ? "shelfPaperPalette" : "shelfPalette").split("|");
    for (const [index, color] of colors.entries()) {
      const button = element("button", "library-swatch");
      button.type = "button";
      button.value = color;
      button.title = names[index] + " · " + color;
      button.setAttribute("aria-label", fieldLabel + " · " + button.title);
      button.style.setProperty("--swatch", color);
      button.addEventListener("click", () => select(color));
      list.append(button);
    }
    input.addEventListener("input", () => select(input.value));
    const picker = element("label", "library-color-picker");
    picker.title = input.title;
    picker.append(libraryIcon("eyedropper"), input);
    const hex = element("output", "library-color-value");
    hex.dir = "ltr";
    list.append(picker, hex);
    pressColors(
      key,
      key === "pinColor" ? a.pinColor || defaultPinColor : isNote ? noteColor(a) : a.color,
      list,
    );
    group.append(element("legend", "", fieldLabel), list);
    return group;
  }
  function uploadControl(key, labelText) {
    const group = element("fieldset", "library-appearance-choices wide");
    const row = element("div", "library-file-row");
    const input = element("input");
    const font = key === "handFont";
    const sourceKey = key + "Source";
    const picker = element("label", "library-file-picker");
    const fileLabel = element("span");
    const thumb = element("img");
    thumb.alt = "";
    picker.append(thumb, fileLabel, input);
    input.type = "file";
    input.accept = font ? ".woff2,.woff,.ttf,.otf" : "image/jpeg,image/png,image/webp";
    input.setAttribute("aria-label", labelText);
    const remove = element("button", "library-action", t("shelfClearUpload"));
    remove.type = "button";
    const sourceLabel = element("label", "library-upload-source");
    const source = element("select");
    for (const option of ["preset", "uploaded"]) {
      const entry = element("option", "", t("sv" + option));
      entry.value = option;
      source.append(entry);
    }
    function syncPreset() {
      if (!font) syncChoice(key === "logo" ? "mark" : type === "resume" ? "avatar" : "pattern");
      drawSpecimens();
    }
    source.addEventListener("change", () => {
      change(sourceKey, source.value);
      update();
    });
    sourceLabel.append(element("span", "", t("shelfDisplaySource")), source);
    function update() {
      fileLabel.textContent = t(
        values[key] ? "shelfReplaceFile" : font ? "shelfChooseFont" : "shelfChooseImage",
      );
      thumb.hidden = font || !values[key];
      if (!thumb.hidden) thumb.src = values[key];
      else thumb.removeAttribute("src");
      remove.hidden = !values[key];
      sourceLabel.hidden = font || !values[key];
      source.value = values[sourceKey] || "uploaded";
      picker.toggleAttribute(
        "data-active-upload",
        Boolean(values[key]) && (font || source.value === "uploaded"),
      );
      syncPreset();
    }
    remove.addEventListener("click", () => {
      delete values[key];
      delete values[sourceKey];
      input.value = "";
      update();
      updateProof();
    });
    input.addEventListener("change", async () => {
      if (!input.files[0]) return;
      busy++;
      input.disabled = remove.disabled = source.disabled = true;
      const materials = [...body.querySelectorAll('[data-field="material"] button')];
      for (const button of materials) button.disabled = true;
      disabled();
      error.textContent = "";
      try {
        values[key] = await (font
          ? fontSource(input.files[0])
          : thumbnail(input.files[0], key === "logo"));
        if (!font) values[sourceKey] = "uploaded";
        update();
        updateProof();
      } catch {
        error.textContent = t(font ? "shelfFontError" : "shelfImageError");
      } finally {
        busy--;
        input.disabled = remove.disabled = source.disabled = false;
        for (const button of materials) button.disabled = false;
        disabled();
      }
    });
    row.append(picker, remove);
    if (!font) row.append(sourceLabel);
    group.append(element("legend", "", labelText), row);
    update();
    return group;
  }
  function control(key) {
    const fieldLabel =
      key === "picture"
        ? t(type === "resume" ? "shelfPortraitImage" : "shelfCoverImage")
        : t("sf" + key);
    const value = values[key] ?? defaults(type)[key];
    if (key === "pinColor") return colors(fieldLabel, key);
    if (key === "color")
      return type === "note"
        ? colors(t("shelfPaperColor"), "stickyColor")
        : colors(fieldLabel, key);
    if (buttonChoices.has(key)) return choiceGroup(key, fieldLabel, value);
    if (["picture", "logo", "handFont"].includes(key)) return uploadControl(key, fieldLabel);
    const label = element("label", choices[key] ? "" : "wide");
    label.append(element("span", "", fieldLabel));
    let input;
    if (choices[key]) {
      input = element("select");
      for (const option of choices[key]) {
        const text =
          key === "sheets"
            ? new Intl.NumberFormat(document.documentElement.lang).format(Number(option))
            : t("sv" + option);
        const entry = element("option", "", text);
        entry.value = option;
        input.append(entry);
      }
      input.value = value;
      input.addEventListener("change", () => change(key, input.value));
    } else {
      input = element("input");
      input.type = "text";
      input.maxLength = 180;
      input.dir = "auto";
      input.value = value || "";
      input.placeholder =
        key === "label"
          ? item.title || ""
          : key === "letterhead"
            ? item.organization || ""
            : "35, 55, 80";
      input.addEventListener("input", () => change(key, input.value));
    }
    label.append(input);
    if (key === "sheets") {
      const field = element("fieldset", "library-appearance-choices");
      const samples = element("div", "library-stack-samples");
      field.append(element("legend", "", fieldLabel), samples, input);
      input.setAttribute("aria-label", fieldLabel);
      for (const [count, name] of [
        ["2", "shelfThin"],
        ["6", "shelfMedium"],
        ["12", "shelfThick"],
      ]) {
        const button = element("button", "library-action");
        button.type = "button";
        button.value = count;
        const art = element("span", "library-option-art");
        art.dataset.art = "sheets";
        art.dataset.specimenOption = count;
        art.setAttribute("aria-hidden", "true");
        button.append(art, element("span", "", t(name)));
        button.addEventListener("click", () => {
          input.value = count;
          input.dispatchEvent(new Event("change"));
        });
        samples.append(button);
      }
      input.addEventListener("change", () => syncChoice("sheets"));
      return field;
    }
    if (key === "chart") label.append(element("small", "", t("shelfChartHint")));
    return label;
  }
  function build() {
    const groups = { ...panels[type], Shelf: ["label", "privacy"] };
    const material = values.material || defaults(type).material;
    body.replaceChildren();
    for (const [name, keys] of Object.entries(groups)) {
      const panel = element("section", "library-control-panel");
      const heading = element("h3", "", t("shelfSection" + name));
      panel.append(heading);
      for (const key of keys) {
        if (type === "note" && key === "color" && material !== "sticky") continue;
        if (key === "pinColor" && material !== "cotton") continue;
        if (key === "tape" && material !== "kraft") continue;
        const field = control(key);
        field.dataset.field = key;
        panel.append(field);
      }
      body.append(panel);
    }
    if (primaryType(item) === "article") {
      const label = element("label", "wide");
      const select = element("select");
      select.id = "shelf-appearance-type";
      for (const value of ["document", "article"]) {
        const option = element(
          "option",
          "",
          t(value === "document" ? "shelfStack" : "shelfBooklet"),
        );
        option.value = value;
        select.append(option);
      }
      select.value = type;
      select.addEventListener("change", () => {
        type = select.value;
        build();
        body.querySelector("#shelf-appearance-type").focus();
      });
      label.append(element("span", "", t("shelfSpecimen")), select);
      body.firstElementChild.querySelector("h3").after(label);
    }
    for (const key of [...buttonChoices, "sheets"]) syncChoice(key);
    drawSpecimens();
    disabled();
    updateProof();
  }
  body.addEventListener("keydown", (event) => {
    const button = event.target.closest("button[value]");
    if (
      !button ||
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)
    )
      return;
    const options = [...button.parentElement.querySelectorAll("button[value]")];
    const horizontal = document.documentElement.dir === "rtl" ? -1 : 1;
    const offset = { ArrowLeft: -horizontal, ArrowRight: horizontal, ArrowUp: -1, ArrowDown: 1 };
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : (options.indexOf(button) + offset[event.key] + options.length) % options.length;
    event.preventDefault();
    options[index].focus();
    options[index].click();
  });
  reset.addEventListener("click", async () => {
    if (!(await reveal())) return;
    if (primaryType(item) === "article") type = "article";
    for (const key of Object.keys(values)) delete values[key];
    error.textContent = "";
    build();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      restore();
    },
    { once: true },
  );
  async function settle(task) {
    if (busy || saving) return;
    saving = true;
    disabled();
    try {
      await task();
      dialog.close();
    } catch {
      error.textContent = t("shelfWriteError");
    } finally {
      saving = false;
      disabled();
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void settle(() => save({ ...values }, type, values.privacy === "hidden" ? undefined : preview));
  });
  removal?.addEventListener("click", () => void settle(remove.run));
  build();
  actions.append(...(removal ? [removal] : []), reset, cancel, apply);
  const typeName = element("span", "library-appearance-type", t(shelfTypeLabel(item)));
  title.append(typeName);
  form.append(title, section, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  enableDialogBackdrop(dialog, () => !saving);
  dialog.showModal();
}
