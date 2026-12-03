import { updateResumeFields } from "../documents/json-source.mjs";
import { resumeData } from "../documents/resume-source.mjs";

export const sectionLabels = {
  work: ["Experience", "سوابق کاری"],
  education: ["Education", "تحصیلات"],
  skills: ["Skills", "مهارت‌ها"],
  languages: ["Languages", "زبان‌ها"],
  projects: ["Projects", "پروژه‌ها"],
  certificates: ["Certifications", "گواهی‌ها"],
  licenses: ["Licenses", "مجوزها"],
  awards: ["Awards", "افتخارات"],
  publications: ["Publications", "انتشارات"],
  research: ["Research", "پژوهش"],
  volunteer: ["Volunteer experience", "فعالیت داوطلبانه"],
  teaching: ["Teaching experience", "سوابق تدریس"],
  memberships: ["Memberships", "عضویت‌ها"],
  courses: ["Courses and training", "دوره‌ها و آموزش‌ها"],
  references: ["References", "معرف‌ها"],
  custom: ["Custom section", "بخش دلخواه"],
};
export const labels = {
  personal: ["Personal details", "اطلاعات شخصی"],
  lang: ["Document language", "زبان سند"],
  phone: ["Phone", "تلفن"],
  url: ["Website or link", "وب‌سایت یا پیوند"],
  location: ["Location", "موقعیت مکانی"],
  section: ["Section", "بخش"],
  sectionTitle: ["Section heading", "عنوان بخش"],
  addSection: ["Add section", "افزودن بخش"],
  removeSection: ["Remove section", "حذف بخش"],
  entry: ["Entry", "مورد"],
  addEntry: ["Add entry", "افزودن مورد"],
  removeEntry: ["Remove entry", "حذف مورد"],
  up: ["Move earlier", "انتقال به قبل"],
  down: ["Move later", "انتقال به بعد"],
  title: ["Title", "عنوان"],
  organization: ["Organization", "سازمان"],
  subtitle: ["Specialization or level", "زمینه یا سطح"],
  startDate: [
    "Start date (YYYY, YYYY-MM or YYYY-MM-DD)",
    "تاریخ شروع (YYYY، YYYY-MM یا YYYY-MM-DD)",
  ],
  endDate: ["End date (YYYY, YYYY-MM or YYYY-MM-DD)", "تاریخ پایان (YYYY، YYYY-MM یا YYYY-MM-DD)"],
  summary: ["Description", "شرح"],
  highlights: ["Highlights, one per line", "دستاوردها، هرکدام در یک سطر"],
  keywords: ["Keywords, one per line", "کلیدواژه‌ها، هرکدام در یک سطر"],
  current: ["Ongoing", "در جریان"],
  publish: ["Show section in output", "نمایش بخش در خروجی"],
  template: ["Publication template", "قالب انتشار"],
  minimal: ["Minimal", "ساده"],
  professional: ["Professional", "حرفه‌ای"],
  classic: ["Classic (centered, serif)", "کلاسیک (وسط‌چین، با سریف)"],
  modern: ["Modern (accent color)", "مدرن (رنگ تأکیدی)"],
  compact: ["Compact (dense)", "فشرده (متراکم)"],
  ats: ["Plain for applicant-tracking systems (ATS)", "ساده برای سامانه‌های ردیابی متقاضی (ATS)"],
  fit: ["Page fit", "برازش صفحه"],
  fitNone: ["Flow across as many pages as needed", "ادامه در هر تعداد صفحهٔ لازم"],
  fitOnePage: ["Try one page in PDF (8 pt minimum)", "تلاش برای یک صفحه در PDF (حداقل ۸ پوینت)"],
  fitHelp: [
    "If the résumé still needs more room at 8 pt, PDF continues on additional pages. HTML and LaTeX use the template’s normal size.",
    "اگر رزومه با اندازهٔ ۸ پوینت هم به فضای بیشتری نیاز داشته باشد، PDF در صفحه‌های بعد ادامه می‌یابد. HTML و LaTeX از اندازهٔ عادی قالب استفاده می‌کنند.",
  ],
  pageNumbers: ["Page numbers", "شمارهٔ صفحه"],
  pageNumbersAuto: ["Only when there are several pages", "فقط وقتی چند صفحه است"],
  pageNumbersAlways: ["Always", "همیشه"],
  pageNumbersNever: ["Never", "هرگز"],
  malformed: [
    "Correct the résumé structure in JSON source to edit these fields.",
    "برای ویرایش این فیلدها ساختار رزومه را در منبع JSON اصلاح کنید.",
  ],
};

export function updateBasics(source, values) {
  return resumeData(source) ? updateResumeFields(source, values) : null;
}

export const RESUME_TEMPLATES = ["minimal", "professional", "classic", "modern", "compact", "ats"];

export const resumeEntryLabels = {
  work: {
    add: ["Add a position", "افزودن سابقهٔ کاری"],
    title: ["Job title", "عنوان شغلی"],
    organization: ["Employer", "کارفرما"],
  },
  education: {
    add: ["Add education", "افزودن سابقهٔ تحصیلی"],
    title: ["Degree or program", "مدرک یا رشته"],
    organization: ["School or university", "دانشگاه یا مؤسسه"],
  },
  skills: { add: ["Add a skill", "افزودن مهارت"], title: ["Skill", "مهارت"] },
  languages: { add: ["Add a language", "افزودن زبان"], title: ["Language", "نام زبان"] },
  projects: {
    add: ["Add a project", "افزودن پروژه"],
    title: ["Project name", "نام پروژه"],
    organization: ["Client or team", "کارفرما یا تیم"],
  },
  certificates: { title: ["Certificate name", "نام گواهی"], organization: ["Issuer", "صادرکننده"] },
  publications: { title: ["Publication title", "عنوان اثر"], organization: ["Publisher", "ناشر"] },
  awards: { title: ["Award name", "عنوان افتخار"], organization: ["Awarded by", "اعطاکننده"] },
};
