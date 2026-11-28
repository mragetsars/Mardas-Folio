import { diagramTemplate, directions } from "./diagram-model.mjs";
import { editorDialog } from "./editor-dialog.mjs";

export function openDiagramInsert(view, insert) {
  const fa = document.documentElement.lang.startsWith("fa");
  const t = (en, persian) => (fa ? persian : en);
  const panel = editorDialog(view, t("Insert flowchart", "درج فلوچارت"));
  panel.apply.textContent = t("Insert", "درج");
  const field = (title, options) => {
    const label = document.createElement("label");
    label.textContent = title;
    const control = document.createElement("select");
    for (const [value, text] of options) control.add(new Option(text, value));
    label.append(control);
    panel.body.append(label);
    return control;
  };
  const template = field(t("Starting point", "نقطهٔ شروع"), [
    ["basic", t("Two connected nodes", "دو گره متصل")],
    ["branch", t("Decision and branches", "تصمیم و شاخه‌ها")],
    ["blank", t("Empty flowchart", "فلوچارت خالی")],
  ]);
  const direction = field(
    t("Flow direction", "جهت فلوچارت"),
    directions.map(([key, en, persian]) => [key, t(en, persian)]),
  );
  panel.open(() => {
    const failure = insert(diagramTemplate(template.value, direction.value, fa));
    if (!failure) return true;
    panel.message.textContent =
      failure === "open-fence"
        ? t(
            "Close the current code block before inserting the flowchart.",
            "پیش از درج فلوچارت، بلوک کد فعلی را ببندید.",
          )
        : t(
            "The document changed. Reopen this dialog.",
            "سند تغییر کرده است. این پنجره را دوباره باز کنید.",
          );
    return false;
  });
  template.focus();
  return true;
}
