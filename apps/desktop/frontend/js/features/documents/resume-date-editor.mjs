import { resumeData, patchResumeFields } from "./resume-source.mjs";
import { openResumeCalendar } from "./resume-calendar.mjs";

export function createResumeDateEditor({
  getMounted,
  openDialog,
  t,
  locale,
  local,
  contentLanguage,
  closeDialog,
  complete,
}) {
  function showDates(origin, path, key) {
    // Read from the live source: editing a period or title does not rebuild the block.
    const entry = path.reduce((value, part) => value?.[part], resumeData(getMounted().content));
    if (!entry) return;
    const active = getMounted();
    openDialog(
      t("resumeDates"),
      origin,
      (root) =>
        openResumeCalendar(root, {
          entry,
          locale,
          local,
          t,
          defaultCalendar: contentLanguage ? "persian" : "gregorian",
          close: () => closeDialog(),
          apply: (values) => {
            if (getMounted() !== active || active.model.content !== active.content) return;
            if (!values.startDate && !values.endDate && !entry.calendar) delete values.calendar;
            const changed = Object.fromEntries(
              Object.entries(values).filter(
                ([field, value]) =>
                  value !==
                  (entry[field] ??
                    (field === "calendar" ? "gregorian" : typeof value === "boolean" ? false : "")),
              ),
            );
            if (!Object.keys(changed).length) {
              closeDialog();
              return;
            }
            complete(patchResumeFields(active.content, path, changed), key + "-dates");
          },
        }),
      "dates",
    );
  }
  return { showDates };
}
