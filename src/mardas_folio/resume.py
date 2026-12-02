"""Parse and compose versioned professional profiles without mutating their source."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from html import escape
from importlib import resources
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .markdown import MarkdownRenderResult

RESUME_KIND = "mardas-resume"
MAX_SOURCE_BYTES = 4 * 1024 * 1024
MAX_SECTIONS = 100
MAX_ENTRIES = 1000
SECTION_TITLES = {
    "work": ("Experience", "سوابق کاری"),
    "education": ("Education", "تحصیلات"),
    "skills": ("Skills", "مهارت‌ها"),
    "languages": ("Languages", "زبان‌ها"),
    "projects": ("Projects", "پروژه‌ها"),
    "certificates": ("Certifications", "گواهی‌ها"),
    "licenses": ("Licenses", "مجوزها"),
    "awards": ("Awards", "افتخارات"),
    "publications": ("Publications", "انتشارات"),
    "research": ("Research", "پژوهش"),
    "volunteer": ("Volunteer Experience", "فعالیت داوطلبانه"),
    "teaching": ("Teaching Experience", "سوابق تدریس"),
    "memberships": ("Memberships", "عضویت‌ها"),
    "courses": ("Courses and Training", "دوره‌ها و آموزش‌ها"),
    "references": ("References", "معرف‌ها"),
}
_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}\Z")
_DATE = re.compile(r"[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?\Z")
_LANGUAGE = re.compile(r"[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*\Z")
_BASIC_FIELDS = ("name", "label", "email", "phone", "url", "summary", "location")
_LEGACY_BASICS = ("name", "label", "summary", "email")


class ResumeValidationError(ValueError):
    def __init__(self, path: str, message: str):
        self.path = path
        super().__init__(f"Résumé {path}: {message}")


@dataclass(frozen=True, slots=True)
class ResumeEntry:
    title: str
    organization: str
    subtitle: str
    location: str
    start_date: str
    end_date: str
    current: bool
    summary: str
    highlights: tuple[str, ...]
    keywords: tuple[str, ...]
    url: str


@dataclass(frozen=True, slots=True)
class ResumeSection:
    id: str
    kind: str
    title: str
    entries: tuple[ResumeEntry, ...]


@dataclass(frozen=True, slots=True)
class Resume:
    basics: dict[str, str]
    profiles: tuple[tuple[str, str], ...]
    sections: tuple[ResumeSection, ...]
    language: str
    template: str
    hidden_sections: frozenset[str]
    source: dict[str, Any]
    legacy: bool


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ResumeValidationError("$", "JSON object keys must be unique.")
        result[key] = value
    return result


def _invalid_constant(_value: str) -> None:
    raise ResumeValidationError("$", "JSON numbers must be finite.")


def _object(value: Any, path: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ResumeValidationError(path, "expected an object.")
    return value


def _array(value: Any, path: str, *, limit: int = MAX_ENTRIES) -> list[Any]:
    if not isinstance(value, list):
        raise ResumeValidationError(path, "expected an array.")
    if len(value) > limit:
        raise ResumeValidationError(path, f"expected at most {limit} items.")
    return value


def _string(value: Any, path: str) -> str:
    if not isinstance(value, str):
        raise ResumeValidationError(path, "expected text.")
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]", value):
        raise ResumeValidationError(path, "contains an unsupported control character.")
    return value


def _optional_text(data: dict[str, Any], key: str, parent: str) -> str:
    return _string(data.get(key, ""), f"{parent}.{key}")


def _text_array(value: Any, path: str) -> tuple[str, ...]:
    return tuple(_string(item, f"{path}[{i}]") for i, item in enumerate(_array(value, path)))


def _partial_date(value: str, path: str) -> str:
    if not value:
        return value
    if not _DATE.fullmatch(value):
        raise ResumeValidationError(path, "use YYYY, YYYY-MM or YYYY-MM-DD.")
    try:
        parts = [int(part) for part in value.split("-")]
        date(*(parts + [1] * (3 - len(parts))))
    except ValueError as exc:
        raise ResumeValidationError(path, "expected a valid calendar date.") from exc
    return value


def _url(value: str, path: str, *, strict: bool) -> str:
    if not value:
        return value
    try:
        parsed = urlsplit(value)
        if (
            "\\" not in value
            and not any(ch.isspace() or ord(ch) < 32 for ch in value)
            and parsed.scheme in {"https", "http"}
            and parsed.hostname
            and parsed.username is None
            and parsed.password is None
        ):
            return value
    except ValueError:
        pass
    if strict:
        raise ResumeValidationError(path, "expected an HTTP or HTTPS link without credentials.")
    return ""


def _entry(raw: dict[str, Any], path: str, *, legacy: bool) -> ResumeEntry:
    text = {
        key: _optional_text(raw, key, path)
        for key in (
            "title",
            "organization",
            "subtitle",
            "location",
            "startDate",
            "endDate",
            "summary",
            "url",
        )
    }
    current = raw.get("current", False)
    if not isinstance(current, bool):
        raise ResumeValidationError(f"{path}.current", "expected true or false.")
    if not legacy:
        for key in ("startDate", "endDate"):
            _partial_date(text[key], f"{path}.{key}")
        if current and text["endDate"]:
            raise ResumeValidationError(
                f"{path}.endDate", "clear the end date for an ongoing entry."
            )
        if text["endDate"] and text["endDate"] < text["startDate"][: len(text["endDate"])]:
            raise ResumeValidationError(f"{path}.endDate", "must be on or after the start date.")
    return ResumeEntry(
        text["title"],
        text["organization"],
        text["subtitle"],
        text["location"],
        text["startDate"],
        text["endDate"],
        current,
        text["summary"],
        _text_array(raw.get("highlights", []), f"{path}.highlights"),
        _text_array(raw.get("keywords", []), f"{path}.keywords"),
        _url(text["url"], f"{path}.url", strict=not legacy),
    )


def _legacy_entry(value: Any, path: str, kind: str) -> ResumeEntry:
    if isinstance(value, str) and kind == "skills":
        return _entry({"title": value}, path, legacy=True)
    raw = _object(value, path)
    entry = dict(raw)
    fields = {
        "title": ("position", "studyType", "name", "title", "language", "reference"),
        "organization": ("institution", "organization", "publisher", "issuer", "affiliation"),
        "subtitle": ("area", "level", "fluency", "score"),
        "startDate": ("startDate", "date", "releaseDate"),
        "summary": ("summary", "description", "reference"),
    }
    if kind == "work":
        fields["organization"] = ("name", "company", "organization")
    elif kind == "references":
        fields["title"] = ("name",)
    for target, keys in fields.items():
        entry[target] = next((raw[key] for key in keys if key in raw), "")
    if entry["title"] == entry["summary"]:
        entry["title"] = ""
    if "keywords" not in entry and kind in {"education", "courses"}:
        entry["keywords"] = raw.get("courses", [])
    return _entry(entry, path, legacy=True)


def _sections(source: dict[str, Any], *, legacy: bool) -> tuple[ResumeSection, ...]:
    if legacy:
        return tuple(
            ResumeSection(
                kind,
                kind,
                "",
                tuple(
                    _legacy_entry(item, f"$.{kind}[{i}]", kind)
                    for i, item in enumerate(_array(items, f"$.{kind}"))
                ),
            )
            for kind, items in source.items()
            if kind in SECTION_TITLES
        )
    sections = []
    seen = set()
    total_entries = 0
    for index, value in enumerate(
        _array(source.get("sections", []), "$.sections", limit=MAX_SECTIONS)
    ):
        path = f"$.sections[{index}]"
        raw = _object(value, path)
        id_ = _optional_text(raw, "id", path)
        kind = _optional_text(raw, "kind", path)
        title = _optional_text(raw, "title", path)
        if not _ID.fullmatch(id_) or id_ in seen:
            raise ResumeValidationError(
                f"{path}.id", "use a unique identifier of up to 64 characters."
            )
        if kind not in SECTION_TITLES and kind != "custom":
            raise ResumeValidationError(f"{path}.kind", "unknown section kind.")
        if kind == "custom" and not title.strip():
            raise ResumeValidationError(f"{path}.title", "custom sections require a title.")
        seen.add(id_)
        raw_entries = _array(raw.get("entries", []), f"{path}.entries")
        total_entries += len(raw_entries)
        if total_entries > MAX_ENTRIES:
            raise ResumeValidationError(
                "$.sections", f"expected at most {MAX_ENTRIES} total entries."
            )
        entries = []
        for i, item in enumerate(raw_entries):
            entry_path = f"{path}.entries[{i}]"
            entries.append(_entry(_object(item, entry_path), entry_path, legacy=False))
        sections.append(ResumeSection(id_, kind, title, tuple(entries)))
    return tuple(sections)


def parse_resume(text: str) -> Resume:
    """Validate the v1 envelope and profiles already recognized by the Library."""
    if (
        len(text) > MAX_SOURCE_BYTES
        or len(text.encode("utf-8", errors="surrogatepass")) > MAX_SOURCE_BYTES
    ):
        raise ResumeValidationError("$", "source exceeds 4 MiB.")
    try:
        data = json.loads(
            text.removeprefix("\ufeff"),
            object_pairs_hook=_unique_object,
            parse_constant=_invalid_constant,
        )
    except ResumeValidationError:
        raise
    except json.JSONDecodeError as exc:
        raise ResumeValidationError(
            "$", f"invalid JSON at line {exc.lineno}, column {exc.colno}."
        ) from exc
    except (RecursionError, ValueError) as exc:
        raise ResumeValidationError("$", "JSON exceeds supported complexity.") from exc
    source = _object(data, "$")
    legacy = "kind" not in source and "version" not in source
    if not legacy and source.get("kind") != RESUME_KIND:
        raise ResumeValidationError("$.kind", f"expected {RESUME_KIND}.")
    if not legacy and (type(source.get("version")) is not int or source["version"] != 1):
        raise ResumeValidationError("$.version", "unsupported schema version.")
    raw_basics = _object(source.get("basics"), "$.basics")
    if legacy and not any(isinstance(raw_basics.get(key), str) for key in _LEGACY_BASICS):
        raise ResumeValidationError(
            "$.basics", "expected a versioned or legacy professional profile."
        )
    basics = {
        key: _optional_text(raw_basics, key, "$.basics")
        for key in _BASIC_FIELDS
        if key != "location"
    }
    location = raw_basics.get("location", "")
    if legacy and isinstance(location, dict):
        location = ", ".join(
            part
            for key in ("city", "region", "countryCode")
            if (part := _optional_text(location, key, "$.basics.location"))
        )
    basics["location"] = _string(location, "$.basics.location")
    basics["url"] = _url(basics["url"], "$.basics.url", strict=not legacy)
    profiles = []
    for index, value in enumerate(_array(raw_basics.get("profiles", []), "$.basics.profiles")):
        path = f"$.basics.profiles[{index}]"
        profile = _object(value, path)
        label = _optional_text(profile, "label", path)
        if legacy and not label:
            label = _optional_text(profile, "network", path) or _optional_text(
                profile, "username", path
            )
        url = _url(_optional_text(profile, "url", path), f"{path}.url", strict=not legacy)
        if label or url:
            profiles.append((label, url))
    language = _optional_text(source, "lang", "$")
    if language and not _LANGUAGE.fullmatch(language):
        raise ResumeValidationError("$.lang", "expected a language tag such as fa or en-US.")
    publication = {} if legacy else _object(source.get("publication", {}), "$.publication")
    template = _optional_text(publication, "template", "$.publication") or "minimal"
    if template not in {"minimal", "professional"}:
        raise ResumeValidationError("$.publication.template", "expected minimal or professional.")
    hidden = _text_array(publication.get("hiddenSections", []), "$.publication.hiddenSections")
    sections = _sections(source, legacy=legacy)
    if invalid := set(hidden) - {section.id for section in sections}:
        raise ResumeValidationError(
            "$.publication.hiddenSections", f"unknown section ID: {min(invalid)}."
        )
    return Resume(
        basics, tuple(profiles), sections, language, template, frozenset(hidden), source, legacy
    )


def _paragraph(value: str, *, class_name: str = "") -> str:
    if not value.strip():
        return ""
    formatted = "<br>".join(escape(line) for line in value.splitlines())
    attr = f' class="{class_name}"' if class_name else ""
    return f'<p dir="auto"{attr}>{formatted}</p>'


def _link(label: str, url: str) -> str:
    if not url:
        return escape(label)
    return f'<a href="{escape(url, quote=True)}">{escape(label or url)}</a>'


def _item_list(values: tuple[str, ...]) -> str:
    items = "".join(f'<li dir="auto">{escape(value)}</li>' for value in values if value.strip())
    return f"<ul>{items}</ul>" if items else ""


def _render_section(id_: str, title: str, content: str) -> str:
    permalink = (
        f'<a class="md2pdf-permalink folio-resume-anchor" href="#{id_}" '
        'tabindex="-1" aria-hidden="true"></a>'
    )
    return (
        f'<section aria-labelledby="{id_}"><h2 dir="auto" id="{id_}">'
        f"{escape(title)}{permalink}</h2>{content}</section>"
    )


def _render_entry(entry: ResumeEntry, *, persian: bool) -> str:
    label = entry.title or entry.organization
    date_end = ("اکنون" if persian else "Present") if entry.current else entry.end_date
    dates = " – ".join(escape(value) for value in (entry.start_date, date_end) if value)
    details = " · ".join(
        escape(value)
        for value in (entry.organization if entry.title else "", entry.subtitle, entry.location)
        if value.strip()
    )
    if dates:
        details = " · ".join(filter(None, (details, f'<bdi dir="auto">{dates}</bdi>')))
    parts = [
        f'<h3 dir="auto">{_link(label, entry.url)}</h3>' if label or entry.url else "",
        f'<p dir="auto" class="folio-resume-detail">{details}</p>' if details else "",
        _paragraph(entry.summary),
        _item_list(entry.highlights),
        _paragraph(", ".join(value for value in entry.keywords if value.strip())),
    ]
    return f'<div class="folio-resume-entry">{"".join(parts)}</div>' if any(parts) else ""


@lru_cache(maxsize=1)
def _publication_css() -> str:
    return (resources.files("mardas_folio.assets") / "resume-layout.css").read_text(
        encoding="utf-8"
    )


def render_resume(text: str, *, source_path: str | Path) -> MarkdownRenderResult:
    """Compose a text-oriented HTML body shared by preview, PDF, HTML and LaTeX."""
    resume = parse_resume(text)
    person = resume.basics
    persian = resume.language.lower().split("-")[0] == "fa"
    if not resume.language:
        persian = bool(re.search(r"[\u0600-\u06ff]", person["name"] or person["label"]))
    title = person["name"].strip() or ("رزومه" if persian else "Résumé")
    parts = [
        f'<h1 dir="auto" id="resume-name">{escape(title)}</h1>',
        _paragraph(person["label"], class_name="folio-resume-role"),
    ]
    contacts = [
        escape(person[key]) for key in ("email", "phone", "location") if person[key].strip()
    ]
    if person["url"]:
        contacts.append(_link("", person["url"]))
    contacts.extend(_link(label, url) for label, url in resume.profiles)
    if contacts:
        parts.append(
            '<p dir="auto" class="folio-resume-contacts">'
            + " · ".join(f'<bdi dir="auto">{item}</bdi>' for item in contacts)
            + "</p>"
        )
    toc_entries = []
    if summary := _paragraph(person["summary"]):
        label = "خلاصه حرفه‌ای" if persian else "Professional Summary"
        toc_entries.append((2, label, "resume-summary", ""))
        parts.append(_render_section("resume-summary", label, summary))
    for section in resume.sections:
        if section.id in resume.hidden_sections:
            continue
        entries = "".join(_render_entry(entry, persian=persian) for entry in section.entries)
        if not entries:
            continue
        id_ = f"resume-section-{section.id}"
        label = section.title or SECTION_TITLES[section.kind][int(persian)]
        toc_entries.append((2, label, id_, ""))
        parts.append(_render_section(id_, label, entries))
    body = f'<div class="folio-resume folio-resume-{resume.template}">{"".join(parts)}</div>'
    return MarkdownRenderResult(
        body_html=body,
        title=title,
        metadata={"lang": resume.language or ("fa" if persian else "en")},
        toc_entries=toc_entries,
        publication_css=_publication_css(),
    )
