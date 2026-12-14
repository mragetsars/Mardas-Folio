const templates = {
  blank: {
    id: "blank",
    symbol: "plus",
    titleKey: "templateBlank",
    descriptionKey: "templateBlankHelp",
    content: {
      fa: '---\ntitle: ""\nlang: fa\ndir: rtl\n---\n\n# سند جدید\n\n',
      en: '---\ntitle: ""\nlang: en\ndir: ltr\n---\n\n# New document\n\n',
    },
  },
};

export const DOCUMENT_TEMPLATES = Object.freeze(templates);

export function templateById(id) {
  return templates[id] || templates.blank;
}

export function templateContent(id, locale = "fa") {
  const template = templateById(id);
  return template.content[String(locale).toLowerCase().startsWith("fa") ? "fa" : "en"];
}

export function templateList() {
  return Object.values(templates).map(({ content: _content, ...metadata }) => ({ ...metadata }));
}
