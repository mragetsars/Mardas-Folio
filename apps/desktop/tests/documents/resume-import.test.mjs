import assert from "node:assert/strict";
import test from "node:test";

import {
  importReferenceResume,
  ReferenceResumeError,
} from "../../frontend/js/features/documents/resume-import.mjs";
import { resumeData } from "../../frontend/js/features/documents/resume-source.mjs";

const identity = {
  name: "Aria Fiction",
  role: "Systems Engineer",
  contact: {
    location: "Example City",
    email: "aria@example.test",
    phone: "+1-202-555-0148",
    github: "https://github.com/example",
  },
};

function convert(data) {
  const { source, issues } = importReferenceResume(JSON.stringify(data));
  const native = resumeData(source);
  assert.ok(native);
  return { ...native, issues };
}

test("imports typed multilingual sections in source order without interpreting ambiguous dates", () => {
  const result = convert({
    ...identity,
    language: "fa",
    photo: { enabled: true, path: "../../private/avatar.png" },
    watermark: { enabled: false, path: "assets/logo.png" },
    sections: [
      {
        type: "timeline",
        title: "تحصیلات",
        items: [{ title: "کارشناسی", subtitle: "رایانش", period: "۱۳۹۷ تا ۱۴۰۱" }],
      },
      { type: "paragraph", title: "خلاصه", content: "مهندسی با C++\n\nپژوهش" },
      { type: "skills", title: "مهارت‌ها", columns: [["Py", "Go"], ["SQL"]] },
      {
        type: "entries",
        title: "سوابق کاری",
        items: [{ title: "توسعه‌دهنده", bullets: ["بازبینی کد"] }],
      },
      {
        type: "activities",
        title: "فعالیت‌های دانشگاهی",
        items: [{ title: "رویداد", subtitle: "گروه داوطلب", bullets: ["ارائه"] }],
      },
      { type: "bullets", title: "پروژه‌ها", items: ["ابزار", "سند"] },
      {
        type: "languages",
        title: "زبان‌ها",
        items: [
          { name: "فارسی", level: "مادری" },
          { name: "English", level: "C1" },
          { name: "Arabic", level: "Intermediate" },
          { name: "French", level: "Beginner" },
        ],
      },
    ],
  });
  assert.equal(result.lang, "fa");
  assert.deepEqual(result.basics.profiles, [
    { label: "GitHub", url: "https://github.com/example" },
  ]);
  assert.deepEqual(
    result.sections.map(({ kind, structure, layout }) => [kind, structure, layout]),
    [
      ["education", "entries", "timeline"],
      ["summary", "paragraph", undefined],
      ["skills", "skills", "columns"],
      ["work", "entries", undefined],
      ["activities", "entries", undefined],
      ["projects", "bullets", undefined],
      ["languages", "entries", undefined],
    ],
  );
  assert.deepEqual(result.sections[0].entries, [
    { title: "کارشناسی", subtitle: "رایانش", period: "۱۳۹۷ تا ۱۴۰۱" },
  ]);
  assert.equal(result.sections[1].entries[0].summary, "مهندسی با C++\n\nپژوهش");
  assert.deepEqual(
    result.sections[2].entries.map(({ keywords }) => keywords),
    [["Py", "Go"], ["SQL"]],
  );
  assert.deepEqual(result.sections[4].entries[0].highlights, ["ارائه"]);
  assert.deepEqual(result.sections[5].entries, [{ summary: "ابزار" }, { summary: "سند" }]);
  assert.equal(result.sections[6].entries.length, 4);
  assert.deepEqual(result.issues, [{ code: "reselectAsset", path: "$.photo" }]);
  assert.doesNotMatch(JSON.stringify(result), /private\/avatar|assets\/logo/);
});

test("imports earlier English files in their publication order", () => {
  const result = convert({
    ...identity,
    activities: "Mentoring and reading",
    languages: [{ name: "English", level: "Fluent" }],
    projects: ["Open source tooling"],
    education: [{ title: "Example University", bullets: ["Research award"] }],
    experience: [{ title: "Example Labs | Developer", bullets: ["Built tools"] }],
    skills: [["SQL"], ["Python"], ["Docker"]],
    summary: "Backend developer",
  });
  assert.deepEqual(
    result.sections.map(({ title }) => title),
    [
      "Summary",
      "Skills",
      "Experience",
      "Education",
      "Projects",
      "Languages",
      "Activities and Interests",
    ],
  );
  assert.equal(result.sections[2].entries[0].title, "Example Labs | Developer");
  assert.equal(result.sections[1].columns, 3);
  assert.deepEqual(result.issues, [{ code: "reselectAsset", path: "$.watermark" }]);
});

test("reports unsupported fields, unknown sections and unsafe links without retaining their values", () => {
  const result = convert({
    ...identity,
    language: "en",
    contact: { github: "javascript:alert(1)", custom: "private identifier" },
    personal: { image: "secret.jpg" },
    sections: [
      { type: "unrecognized", title: "Unknown" },
      {
        type: "paragraph",
        title: "Custom",
        content: "<script>literal text</script>",
        extra: "secret",
      },
    ],
  });
  assert.deepEqual(result.issues, [
    { code: "unsupportedField", path: "$.contact.custom" },
    { code: "unsupportedLink", path: "$.contact.github" },
    { code: "unsupportedField", path: "$.personal" },
    { code: "unsupportedSection", path: "$.sections[0].type" },
    { code: "unsupportedField", path: "$.sections[1].extra" },
  ]);
  assert.equal(result.sections[0].entries[0].summary, "<script>literal text</script>");
  assert.doesNotMatch(JSON.stringify(result), /alert\(1\)|private identifier|secret/);
});

test("rejects malformed, ambiguous or oversized inputs and recognizes native JSON separately", () => {
  assert.equal(importReferenceResume('{"kind":"mardas-resume","version":1,"basics":{}}'), null);
  assert.equal(importReferenceResume('{"firstName":"Example"}'), null);
  assert.throws(() => importReferenceResume("{broken"), { code: "invalidJson" });
  assert.throws(
    () =>
      importReferenceResume(
        '{"name":"A","name":"B","role":"Writer","contact":{},"summary":"Text"}',
      ),
    { code: "duplicateKey", path: "$" },
  );
  assert.throws(
    () => convert({ ...identity, language: "fa", sections: [{ type: {}, title: "" }] }),
    {
      code: "invalidValue",
      path: "$.sections[0].type",
    },
  );
  assert.throws(
    () =>
      convert({ ...identity, language: "en", sections: Array.from({ length: 101 }, () => ({})) }),
    { code: "size", path: "$.sections" },
  );
  assert.throws(
    () => convert({ ...identity, summary: "م".repeat((4 * 1024 * 1024) / 2) }),
    ReferenceResumeError,
  );
});
