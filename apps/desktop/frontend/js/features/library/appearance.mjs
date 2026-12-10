import { enableDialogBackdrop } from "../../ui/dialog-backdrop.mjs";
import { element, libraryIcon, shelfObject, useHandwriting } from "./objects.mjs";
import { avatarArt, binderArt, coverPattern, paperClipArt } from "./specimen-art.mjs";
import { primaryType, shelfTypeLabel } from "./catalog.mjs";
import {
  choices,
  defaults,
  FONT_SOURCE_LIMIT,
  noteColor,
  notePalette,
  palette,
  paperKey,
} from "./appearance-options.mjs";

const stackPanels = {
  Stack: ["fastener", "sheets", "color"],
  Letterhead: ["letterhead", "mark", "logo"],
};
const panels = {
  book: { Cover: ["variant", "texture", "color"], Artwork: ["pattern", "picture", "mark", "logo"] },
  document: { ...stackPanels, Letterhead: [...stackPanels.Letterhead, "chart"] },
  sheet: stackPanels,
  note: { Paper: ["material", "color", "ruling"], Details: ["tape", "handFont"] },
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
]);

async function thumbnail(file) {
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
  const scale = Math.min(1, 280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/jpeg", 0.74);
  if (data.length > 98304 || !data.startsWith("data:image/jpeg;")) throw new Error("image");
  return data;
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
export function editAppearance(item, t, save, restore, { heading, submit, remove } = {}) {
  let type = item.type;
  const dialog = element("dialog", "library-form library-appearance");
  const form = element("form");
  const title = element("h2", "", heading || t("shelfAppearance"));
  title.id = "shelf-appearance-heading";
  dialog.setAttribute("aria-labelledby", title.id);
  const section = element("div", "library-appearance-main");
  const body = element("div", "library-form-fields");
  const controls = element("div", "library-controls");
  const tabs = element("div", "library-panel-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", t("shelfAppearance"));
  controls.append(tabs, body);
  let currentPanel;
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
  section.append(controls, proof);
  const error = element("div", "library-form-error");
  error.setAttribute("role", "alert");
  const actions = element("div", "library-form-actions");
  const reset = element("button", "library-action", t("shelfAuto"));
  const cancel = element("button", "library-action", t("cancel"));
  const apply = element("button", "button primary", submit || t("save"));
  const removal = remove
    ? element("button", "library-action library-remove-entry", remove.label)
    : null;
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
    controls.inert = saving;
    const typeSelect = body.querySelector("#shelf-appearance-type");
    if (typeSelect) typeSelect.disabled = Boolean(busy) || saving;
  }
  function updateProof() {
    stage.dataset.type = type;
    caption.textContent =
      values.privacy === "hidden"
        ? t("shelfPrivate")
        : values.label || item.title || t(shelfTypeLabel(item));
    body.style.setProperty("--cover", values.color || defaults(type).color);
    sample.replaceChildren(shelfObject({ ...item, type, appearance: values }, t));
  }
  function change(key, value) {
    if (value) values[key] = value;
    else delete values[key];
    updateProof();
  }
  function choiceGroup(key, fieldLabel, value) {
    const group = element("fieldset", "library-appearance-choices wide");
    const legend = element("legend", "", fieldLabel);
    const row = element(
      "div",
      ["texture", "avatar", "fastener", "pattern"].includes(key)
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
      if (["avatar", "fastener", "pattern"].includes(key)) {
        const art = element("span", "library-option-art");
        art.dataset.art = key;
        art.setAttribute("aria-hidden", "true");
        if (key === "avatar") art.innerHTML = avatarArt(option);
        if (key === "pattern") art.innerHTML = coverPattern(option);
        if (option === "clip") art.innerHTML = paperClipArt(true);
        if (option === "binder") art.innerHTML = binderArt;
        if (option === "staple") art.append(element("i", "folio-staple"));
        button.append(art);
      }
      button.append(element("span", "", t("sv" + option)));
      button.addEventListener("click", () => {
        if (key === "material") {
          values.material = option;
          build();
          body.querySelector(`[data-field="material"] button[value="${option}"]`)?.focus();
          return;
        }
        if (key === "avatar" || key === "pattern") {
          if (values.picture) {
            values.pictureSource = "preset";
            body.querySelector('[data-field="picture"] select').value = "preset";
          }
        }
        change(key, option);
        for (const peer of row.children) peer.setAttribute("aria-pressed", String(peer === button));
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
    if (key === "color") {
      for (const chip of body.querySelectorAll(".library-texture-chip"))
        chip.style.backgroundColor = selected;
    }
  }
  function colors(fieldLabel) {
    const a = { ...defaults(type), ...values };
    const isNote = type === "note";
    const key = isNote ? paperKey(a.material) : "color";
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
    for (const color of isNote ? notePalette : palette) {
      const button = element("button", "library-swatch");
      button.type = "button";
      button.value = color;
      button.title = color;
      button.setAttribute("aria-label", fieldLabel + " " + color);
      button.style.setProperty("--swatch", color);
      button.addEventListener("click", () => select(color));
      list.append(button);
    }
    input.addEventListener("input", () => select(input.value));
    const picker = element("label", "library-color-picker");
    picker.title = input.title;
    picker.append(libraryIcon("eyedropper"), input);
    list.append(picker);
    pressColors(key, isNote ? noteColor(a) : a.color, list);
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
    source.addEventListener("change", () => change(sourceKey, source.value));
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
        values[key] = await (font ? fontSource(input.files[0]) : thumbnail(input.files[0]));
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
    if (key === "color") return colors(type === "note" ? t("shelfPaperColor") : fieldLabel);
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
    if (key === "chart") label.append(element("small", "", t("shelfChartHint")));
    return label;
  }
  function build() {
    const groups = { ...panels[type], Shelf: ["label", "privacy"] };
    const names = Object.keys(groups);
    if (!names.includes(currentPanel)) currentPanel = names[0];
    tabs.replaceChildren();
    body.replaceChildren();
    const sections = [];
    function activate(index) {
      currentPanel = names[index];
      sections.forEach((panel, i) => {
        panel.hidden = i !== index;
        tabs.children[i].tabIndex = i === index ? 0 : -1;
        tabs.children[i].setAttribute("aria-selected", String(i === index));
      });
      body.scrollTop = 0;
    }
    names.forEach((name, index) => {
      const tab = element("button", "", t("shelfTab" + name));
      tab.type = "button";
      tab.id = "shelf-tab-" + name;
      tab.setAttribute("role", "tab");
      const panel = element("div", "library-control-panel");
      panel.id = "shelf-panel-" + name;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      tab.setAttribute("aria-controls", panel.id);
      tab.addEventListener("click", () => activate(index));
      tab.addEventListener("keydown", (event) => {
        const forward = document.documentElement.dir === "rtl" ? -1 : 1;
        const next = {
          ArrowRight: index + forward,
          ArrowLeft: index - forward,
          Home: 0,
          End: names.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = (next + names.length) % names.length;
        activate(target);
        tabs.children[target].focus();
      });
      for (const key of groups[name]) {
        if (key === "tape" && values.material === "cotton") continue;
        const field = control(key);
        field.dataset.field = key;
        panel.append(field);
      }
      sections.push(panel);
      tabs.append(tab);
      body.append(panel);
    });
    activate(names.indexOf(currentPanel));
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
      sections[0].prepend(label);
    }
    disabled();
    updateProof();
  }
  reset.addEventListener("click", () => {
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
    void settle(() => save({ ...values }, type));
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
