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
  summary: ["Professional summary", "خلاصه حرفه‌ای"],
  activities: ["Academic activities", "فعالیت‌های دانشگاهی"],
  conferences: ["Conferences", "همایش‌ها"],
  interests: ["Interests", "علایق"],
  custom: ["Custom section", "بخش دلخواه"],
};

export const resumeContentLabels = {
  entries: ["Records", "سوابق"],
  paragraph: ["Paragraph", "پاراگراف"],
  bullets: ["Bullet list", "فهرست نشانه‌دار"],
  skills: ["Skill groups", "گروه‌های مهارت"],
  "key-value": ["Label and value", "برچسب و مقدار"],
};

export const resumeLayoutLabels = {
  list: ["List", "فهرست"],
  compact: ["Compact", "فشرده"],
  timeline: ["Timeline", "خط زمانی"],
  columns: ["Columns", "ستون‌ها"],
  tags: ["Tags", "برچسب‌ها"],
};

const presetStructures = {
  summary: "paragraph",
  skills: "skills",
  languages: "key-value",
  interests: "bullets",
};

const presetLayouts = {
  education: "timeline",
  languages: "compact",
  skills: "columns",
};

const sectionIcons = {
  summary: "format-text",
  work: "folder",
  education: "book",
  skills: "table",
  projects: "code-block",
  activities: "contents",
  research: "maths",
  teaching: "outline",
  publications: "citation",
  certificates: "check",
  licenses: "file",
  awards: "highlight",
  volunteer: "metadata",
  memberships: "metadata",
  conferences: "page",
  courses: "footnote",
  languages: "format-text",
  interests: "list-task",
  references: "quote",
};

export const resumeSectionPresets = Object.entries(sectionIcons).flatMap(([kind, icon]) => {
  const preset = {
    id: kind,
    kind,
    icon,
    title: sectionLabels[kind],
    structure: presetStructures[kind],
    layout: presetLayouts[kind],
  };
  if (kind !== "skills") return preset;
  return [
    { ...preset, customTitle: true, title: ["Technical skills", "مهارت‌های فنی"] },
    {
      ...preset,
      id: "professional-skills",
      customTitle: true,
      title: ["Professional skills", "مهارت‌های حرفه‌ای"],
    },
  ];
});

export const resumeCustomPresets = [
  { id: "records", structure: "entries", icon: "contents", title: resumeContentLabels.entries },
  {
    id: "paragraph",
    structure: "paragraph",
    icon: "format-text",
    title: resumeContentLabels.paragraph,
  },
  { id: "bullets", structure: "bullets", icon: "list-task", title: resumeContentLabels.bullets },
  {
    id: "pairs",
    structure: "key-value",
    icon: "metadata",
    title: resumeContentLabels["key-value"],
  },
  {
    id: "grid",
    structure: "skills",
    layout: "columns",
    icon: "table",
    title: ["Skill grid", "شبکهٔ مهارت‌ها"],
  },
  {
    id: "timeline",
    structure: "entries",
    layout: "timeline",
    icon: "diagram",
    title: ["Timeline", "خط زمانی"],
  },
].map((preset) => ({ kind: "custom", ...preset }));
export const labels = {
  personal: ["Personal details", "اطلاعات شخصی"],
  lang: ["Document language", "زبان سند"],
  phone: ["Phone", "تلفن"],
  url: ["Website or link", "وب‌سایت یا پیوند"],
  location: ["Location", "موقعیت مکانی"],
  section: ["Section", "بخش"],
  sectionTitle: ["Section heading", "عنوان بخش"],
  addSection: ["Add section", "افزودن بخش"],
  findSection: ["Search sections", "جست‌وجوی بخش‌ها"],
  noSectionMatch: ["No sections match your search.", "بخشی مطابق جست‌وجو پیدا نشد."],
  sectionPresets: ["Professional sections", "بخش‌های حرفه‌ای"],
  customPresets: ["Custom sections", "بخش‌های دلخواه"],
  sectionStructure: ["Content structure", "ساختار محتوا"],
  sectionLayout: ["Section layout", "چیدمان بخش"],
  sectionOrder: ["Publication order", "ترتیب در خروجی"],
  sectionSettings: ["Heading, content and layout", "عنوان، محتوا و چیدمان"],
  orderManual: ["As arranged", "مطابق ترتیب ویرایش"],
  orderChronological: ["Oldest first", "قدیمی‌ترین ابتدا"],
  orderReverse: ["Newest first", "جدیدترین ابتدا"],
  columns: ["Number of columns", "تعداد ستون‌ها"],
  addParagraph: ["Add a paragraph", "افزودن پاراگراف"],
  paragraphText: ["Paragraph text", "متن پاراگراف"],
  addBullet: ["Add a bullet", "افزودن نشانه"],
  bulletText: ["Bullet text", "متن نشانه"],
  addKeyValue: ["Add a label and value", "افزودن برچسب و مقدار"],
  pairLabel: ["Label", "برچسب"],
  pairValue: ["Value", "مقدار"],
  skillGroup: ["Skill or group name", "مهارت یا نام گروه"],
  addSkillGroup: ["Add a skill or group", "افزودن مهارت یا گروه"],
  skillGroupItems: ["Skills in this group, one per line", "مهارت‌های این گروه، هرکدام در یک سطر"],
  entryFullDetails: ["Additional record fields", "فیلدهای تکمیلی سابقه"],
  addRecordField: ["Add a custom field", "افزودن فیلد دلخواه"],
  removeRecordField: ["Remove custom field", "حذف فیلد دلخواه"],
  customField: ["Custom field", "فیلد دلخواه"],
  displayName: ["Name in publication", "نام در خروجی"],
  headline: ["Additional headline", "عنوان تکمیلی"],
  contacts: ["Additional contact methods", "راه‌های تماس دیگر"],
  addContact: ["Add a contact method", "افزودن راه تماس"],
  removeContact: ["Remove contact method", "حذف راه تماس"],
  contactMethod: ["Contact method", "راه تماس"],
  publishContact: ["Show in export", "نمایش در خروجی"],
  contactLinkInvalid: [
    "Enter an HTTP, HTTPS, mailto or tel address.",
    "نشانی HTTP،‏ HTTPS،‏ mailto یا tel وارد کنید.",
  ],
  calendar: ["Calendar", "تقویم"],
  gregorian: ["Gregorian", "میلادی"],
  persian: ["Solar Hijri", "هجری شمسی"],
  persianDateHint: [
    "Solar Hijri year or date, for example 1403 or 1403-05",
    "سال یا تاریخ هجری شمسی، مانند ۱۴۰۳ یا ۱۴۰۳-۰۵",
  ],
  persianDateInvalid: ["Enter a valid Solar Hijri date.", "تاریخ معتبر هجری شمسی وارد کنید."],
  period: ["Period as shown in publication", "عبارت بازه در خروجی"],
  periodHelp: [
    "Optional text that takes precedence over the date display.",
    "عبارت اختیاری که در خروجی به‌جای تاریخ‌های این سابقه می‌آید.",
  ],
  expected: ["Expected completion", "پایان مورد انتظار"],
  images: ["Photo and watermark", "عکس و واترمارک"],
  photo: ["Include profile photo", "نمایش عکس پروفایل"],
  watermark: ["Include watermark", "نمایش واترمارک"],
  photoPath: ["Profile photo file", "فایل عکس پروفایل"],
  watermarkPath: ["Watermark image file", "فایل تصویر واترمارک"],
  choosePhoto: ["Choose profile photo", "انتخاب عکس پروفایل"],
  chooseWatermark: ["Choose watermark image", "انتخاب تصویر واترمارک"],
  assetPathHelp: [
    "Use a PNG or JPEG path relative to the résumé file.",
    "مسیر PNG یا JPEG را نسبت به فایل رزومه وارد کنید.",
  ],
  assetPathInvalid: [
    "Enter a relative PNG or JPEG path inside the résumé folder.",
    "مسیر نسبی PNG یا JPEG را در پوشهٔ رزومه وارد کنید.",
  ],
  saveForImage: [
    "Save the résumé before choosing an image.",
    "پیش از انتخاب تصویر، رزومه را ذخیره کنید.",
  ],
  imageImportFailed: [
    "Could not import the image. Choose a readable PNG or JPEG.",
    "واردکردن تصویر ممکن نشد. یک فایل PNG یا JPEG خواندنی انتخاب کنید.",
  ],
  imageShape: ["Photo shape", "شکل عکس"],
  circle: ["Circle", "دایره"],
  rounded: ["Rounded rectangle", "مستطیل با گوشهٔ گرد"],
  square: ["Square", "مربع"],
  imageSize: ["Size", "اندازه"],
  small: ["Small", "کوچک"],
  medium: ["Medium", "متوسط"],
  large: ["Large", "بزرگ"],
  photoPosition: ["Photo position", "جای عکس"],
  start: ["Start of header", "ابتدای سربرگ"],
  end: ["End of header", "انتهای سربرگ"],
  watermarkText: ["Watermark text", "متن واترمارک"],
  watermarkTextHelp: [
    "Used when no image is available.",
    "وقتی تصویری در دسترس نباشد استفاده می‌شود.",
  ],
  watermarkTextInvalid: [
    "Use one line of up to 160 characters.",
    "حداکثر ۱۶۰ نویسه در یک سطر وارد کنید.",
  ],
  watermarkOpacity: ["Watermark opacity (%)", "کدری واترمارک (درصد)"],
  watermarkOpacityInvalid: ["Enter a percentage from 0 to 25.", "عددی از ۰ تا ۲۵ وارد کنید."],
  reviewError: ["Fix", "نیازمند اصلاح"],
  reviewInvalidEmail: ["Check the email address.", "نشانی ایمیل را بررسی کنید."],
  reviewInvalidLink: ["Check the link address.", "نشانی پیوند را بررسی کنید."],
  reviewInvalidDate: [
    "Check this date against its selected calendar.",
    "تاریخ را با تقویم انتخاب‌شده بررسی کنید.",
  ],
  reviewDateOrder: [
    "Check the date order and whether the record is ongoing or expected.",
    "ترتیب تاریخ‌ها و وضعیت دورهٔ جاری یا مورد انتظار را بررسی کنید.",
  ],
  reviewEmptyAsset: ["Select a file for the enabled photo.", "برای عکس فعال‌شده فایل انتخاب کنید."],
  reviewEmptyWatermark: [
    "Select an image or enter text for the enabled watermark.",
    "برای واترمارک فعال‌شده تصویر انتخاب کنید یا متنی بنویسید.",
  ],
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
  hideSection: ["Hide section in export", "پنهان‌کردن بخش در خروجی"],
  showSection: ["Show section in export", "نمایش بخش در خروجی"],
  template: ["Publication template", "قالب انتشار"],
  publicationLang: ["Publication language", "زبان انتشار"],
  publicationLangHelp: [
    "Controls headings and date labels. Leave blank to use the document language.",
    "زبان عنوان‌ها و برچسب تاریخ را تعیین می‌کند. برای استفاده از زبان سند، خالی بگذارید.",
  ],
  minimal: ["Minimal", "ساده"],
  professional: ["Professional", "حرفه‌ای"],
  classic: ["Classic (centered, serif)", "کلاسیک (وسط‌چین، با سریف)"],
  modern: ["Modern (accent color)", "مدرن (رنگ تأکیدی)"],
  compact: ["Compact (dense)", "فشرده (متراکم)"],
  ats: ["Plain for applicant-tracking systems (ATS)", "ساده برای سامانه‌های ردیابی متقاضی (ATS)"],
  academic: ["Academic", "دانشگاهی"],
  academicHelp: [
    "Teal section rules and a clear hierarchy for longer CVs.",
    "خطوط جداکنندهٔ سبزآبی و سلسله‌مراتب روشن برای رزومه‌های بلند.",
  ],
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

export const RESUME_TEMPLATES = [
  "minimal",
  "professional",
  "classic",
  "modern",
  "compact",
  "academic",
  "ats",
];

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
    subtitle: ["Field of study", "رشته یا زمینهٔ تحصیل"],
  },
  skills: { add: ["Add a skill", "افزودن مهارت"], title: ["Skill", "مهارت"] },
  languages: { add: ["Add a language", "افزودن زبان"], title: ["Language", "نام زبان"] },
  projects: {
    add: ["Add a project", "افزودن پروژه"],
    title: ["Project name", "نام پروژه"],
    organization: ["Client or team", "کارفرما یا تیم"],
    subtitle: ["Project role", "نقش در پروژه"],
  },
  certificates: {
    title: ["Certificate name", "نام گواهی"],
    organization: ["Issuer", "صادرکننده"],
    subtitle: ["Credential ID", "شناسهٔ مدرک"],
  },
  publications: {
    title: ["Publication title", "عنوان اثر"],
    organization: ["Venue or publisher", "محل انتشار یا ناشر"],
    subtitle: ["Contributors", "پدیدآورندگان"],
  },
  research: {
    title: ["Research title", "عنوان پژوهش"],
    organization: ["Institution or group", "مؤسسه یا گروه"],
    subtitle: ["Role or supervisor", "نقش یا استاد راهنما"],
  },
  awards: { title: ["Award name", "عنوان افتخار"], organization: ["Awarded by", "اعطاکننده"] },
};
