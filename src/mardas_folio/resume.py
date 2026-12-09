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

from .diagnostics import Diagnostic
from .markdown import MarkdownRenderResult
from .resume_assets import PHOTO_SIZES, ResumePhoto, ResumeWatermark, parse_artwork, resolve_artwork
from .resume_dates import (
    SOLAR_HIJRI_FIRST_YEAR,
    SOLAR_HIJRI_LAST_YEAR,
    date_interval,
    display_date,
    order_intervals,
    solar_hijri_month_days,
    solar_hijri_supported,
)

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
    "summary": ("Professional Summary", "خلاصه حرفه‌ای"),
    "activities": ("Academic Activities", "فعالیت‌های دانشگاهی"),
    "conferences": ("Conferences", "همایش‌ها"),
    "interests": ("Interests", "علایق"),
}
TEMPLATES = ("minimal", "professional", "classic", "modern", "compact", "academic", "ats")
STRUCTURES = ("entries", "paragraph", "bullets", "skills", "key-value")
SECTION_LAYOUTS = ("list", "compact", "timeline", "columns", "tags")
ORDERS = ("manual", "chronological", "reverse")
CALENDARS = ("gregorian", "persian")
FIT_MODES = ("none", "one-page")
PAGE_NUMBER_MODES = ("auto", "always", "never")
_RTL = frozenset({"ar", "he", "ur", "ps", "sd", "ug", "yi", "dv"})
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
class ResumeField:
    label: str
    value: str
    url: str


@dataclass(frozen=True, slots=True)
class ResumeContact(ResumeField):
    hidden: bool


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
    # Kept in the source but left out of every output, like a hidden section.
    hidden: bool = False
    period: str = ""
    calendar: str = "gregorian"
    expected: bool = False
    fields: tuple[ResumeField, ...] = ()


@dataclass(frozen=True, slots=True)
class ResumeSection:
    id: str
    kind: str
    title: str
    entries: tuple[ResumeEntry, ...]
    structure: str = "entries"
    layout: str = "list"
    columns: int = 2
    order: str = "manual"


@dataclass(frozen=True, slots=True)
class Resume:
    basics: dict[str, str]
    profiles: tuple[tuple[str, str], ...]
    sections: tuple[ResumeSection, ...]
    language: str
    template: str
    hidden_sections: frozenset[str]
    fit: str
    page_numbers: str
    source: dict[str, Any]
    legacy: bool
    display_name: str = ""
    headline: str = ""
    contacts: tuple[ResumeContact, ...] = ()
    publication_lang: str = ""
    photo: ResumePhoto = ResumePhoto()
    watermark: ResumeWatermark = ResumeWatermark()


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


def _choice(data: dict[str, Any], key: str, parent: str, choices: tuple[str, ...]) -> str:
    value = _string(data.get(key, choices[0]), f"{parent}.{key}")
    if value not in choices:
        raise ResumeValidationError(f"{parent}.{key}", f"expected one of: {', '.join(choices)}.")
    return value


def _boolean(data: dict[str, Any], key: str, parent: str) -> bool:
    value = data.get(key, False)
    if not isinstance(value, bool):
        raise ResumeValidationError(f"{parent}.{key}", "expected true or false.")
    return value


def _partial_date(value: str, path: str, *, calendar: str) -> None:
    if not value:
        return
    if not _DATE.fullmatch(value):
        raise ResumeValidationError(path, "use YYYY, YYYY-MM or YYYY-MM-DD.")
    try:
        parts = [int(part) for part in value.split("-")]
        year, month, day = parts + [1] * (3 - len(parts))
        if calendar == "gregorian":
            date(year, month, day)
        elif (
            year < 1 or not 1 <= month <= 12 or not 1 <= day <= solar_hijri_month_days(year, month)
        ):
            raise ValueError
    except ValueError as exc:
        raise ResumeValidationError(path, "expected a valid calendar date.") from exc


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


def _field_parts(raw: dict[str, Any], path: str, *, contact: bool = False) -> tuple[str, str, str]:
    label = _optional_text(raw, "label", path)
    value = _optional_text(raw, "value", path)
    url = _optional_text(raw, "url", path)
    # A contact may address a mailbox or phone; general record links remain HTTP(S).
    if contact and re.fullmatch(r"mailto:[^@\s:?&#]+@[^@\s:?&#]+|tel:\+?[0-9(). -]+", url):
        return label, value, url
    return label, value, _url(url, f"{path}.url", strict=True)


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
    current = _boolean(raw, "current", path)
    hidden = False
    expected = False
    period = ""
    calendar = "gregorian"
    fields: list[ResumeField] = []
    if not legacy:
        hidden = _boolean(raw, "hidden", path)
        expected = _boolean(raw, "expected", path)
        period = _optional_text(raw, "period", path)
        calendar = _choice(raw, "calendar", path, CALENDARS)
        for key in ("startDate", "endDate"):
            _partial_date(text[key], f"{path}.{key}", calendar=calendar)
        if current and text["endDate"]:
            raise ResumeValidationError(
                f"{path}.endDate", "clear the end date for an ongoing entry."
            )
        if current and expected:
            raise ResumeValidationError(f"{path}.expected", "choose ongoing or expected.")
        start, end = text["startDate"], text["endDate"]
        precision = min(len(start), len(end))
        if precision and end[:precision] < start[:precision]:
            raise ResumeValidationError(f"{path}.endDate", "must be on or after the start date.")
        for i, item in enumerate(_array(raw.get("fields", []), f"{path}.fields", limit=64)):
            field_path = f"{path}.fields[{i}]"
            fields.append(ResumeField(*_field_parts(_object(item, field_path), field_path)))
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
        hidden,
        period,
        calendar,
        expected,
        tuple(fields),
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
        columns = raw.get("columns", 2)
        if type(columns) is not int or not 1 <= columns <= 3:
            raise ResumeValidationError(f"{path}.columns", "expected an integer from 1 to 3.")
        sections.append(
            ResumeSection(
                id_,
                kind,
                title,
                tuple(entries),
                _choice(raw, "structure", path, STRUCTURES),
                _choice(raw, "layout", path, SECTION_LAYOUTS),
                columns,
                _choice(raw, "order", path, ORDERS),
            )
        )
    return tuple(sections)


def _unsortable_solar_date(entry: ResumeEntry) -> bool:
    value = entry.start_date or entry.end_date
    return bool(value and entry.calendar == "persian" and not solar_hijri_supported(int(value[:4])))


def ordered_entries(section: ResumeSection) -> tuple[tuple[int, ResumeEntry], ...]:
    """Reorder comparable dates across calendars, retaining original source indices."""
    indexed = list(enumerate(section.entries))
    if section.order != "manual":
        intervals = [
            (*date_interval(value, entry.calendar), index)
            for index, entry in indexed
            if (value := entry.start_date or entry.end_date) and not _unsortable_solar_date(entry)
        ]
        ordered = order_intervals(intervals, reverse=section.order == "reverse")
        for (_, _, position), index in zip(intervals, ordered, strict=True):
            indexed[position] = (index, section.entries[index])
    return tuple(indexed)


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
        location_parts = [
            _optional_text(location, key, "$.basics.location")
            for key in ("city", "region", "countryCode")
        ]
        location = ", ".join(filter(None, location_parts))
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
    publication_lang = _optional_text(publication, "lang", "$.publication")
    if publication_lang and not _LANGUAGE.fullmatch(publication_lang):
        raise ResumeValidationError(
            "$.publication.lang", "expected a language tag such as fa or en-US."
        )
    display_name = "" if legacy else _optional_text(raw_basics, "displayName", "$.basics")
    headline = "" if legacy else _optional_text(raw_basics, "headline", "$.basics")
    contacts = []
    for i, value in enumerate(
        _array([] if legacy else raw_basics.get("contacts", []), "$.basics.contacts", limit=100)
    ):
        path = f"$.basics.contacts[{i}]"
        contact = _object(value, path)
        contacts.append(
            ResumeContact(
                *_field_parts(contact, path, contact=True),
                hidden=_boolean(contact, "hidden", path),
            )
        )
    template = _optional_text(publication, "template", "$.publication") or "minimal"
    if template not in TEMPLATES:
        raise ResumeValidationError(
            "$.publication.template", f"expected one of: {', '.join(TEMPLATES)}."
        )
    fit = _optional_text(publication, "fit", "$.publication") or "none"
    if fit not in FIT_MODES:
        raise ResumeValidationError(
            "$.publication.fit", f"expected one of: {', '.join(FIT_MODES)}."
        )
    page_numbers = _optional_text(publication, "pageNumbers", "$.publication")
    if page_numbers and page_numbers not in PAGE_NUMBER_MODES:
        raise ResumeValidationError(
            "$.publication.pageNumbers", f"expected one of: {', '.join(PAGE_NUMBER_MODES)}."
        )
    hidden = _text_array(publication.get("hiddenSections", []), "$.publication.hiddenSections")
    photo, watermark = parse_artwork(publication, ResumeValidationError)
    sections = _sections(source, legacy=legacy)
    if invalid := set(hidden) - {section.id for section in sections}:
        raise ResumeValidationError(
            "$.publication.hiddenSections", f"unknown section ID: {min(invalid)}."
        )
    return Resume(
        basics,
        tuple(profiles),
        sections,
        language,
        template,
        frozenset(hidden),
        fit,
        page_numbers,
        source,
        legacy,
        display_name=display_name,
        headline=headline,
        contacts=tuple(contacts),
        publication_lang=publication_lang,
        photo=photo,
        watermark=watermark,
    )


def _multiline(value: str) -> str:
    return "<br>".join(escape(line) for line in value.splitlines())


def _paragraph(value: str, *, class_name: str = "") -> str:
    """Free text: each paragraph takes its direction from its own first strong character."""
    if not value.strip():
        return ""
    attr = f' class="{class_name}"' if class_name else ""
    paragraphs = re.split(r"\n[ \t]*\n(?:[ \t]*\n)*", "\n".join(value.strip().splitlines()))
    return "".join(f'<p dir="auto"{attr}>{_multiline(part)}</p>' for part in paragraphs)


def _isolated(markup: str) -> str:
    """Wrap one structured value so it keeps its own direction inside its line's direction.

    Names, dates, places and keyword lists take the résumé's language direction, so a Persian
    résumé lines up on one edge; the isolation keeps a Latin e-mail or a date range from
    reordering the words around it.
    """
    return f'<bdi dir="auto">{markup}</bdi>'


def _line(class_name: str, parts: list[str], separator: str, direction: str) -> str:
    items = [part for part in parts if part]
    if not items:
        return ""
    return f'<p class="{class_name}" dir="{direction}">{separator.join(items)}</p>'


def _link(label: str, url: str, *, expose: bool = False) -> str:
    if not url:
        return escape(label)
    href = escape(url, quote=True)
    if expose and label and label != url and url.lower().startswith(("http://", "https://")):
        # A plain-text reader (an applicant-tracking parser) only sees the printed characters.
        return f'{escape(label)} (<a href="{href}">{escape(url)}</a>)'
    return f'<a href="{href}">{escape(label or url)}</a>'


def _item_list(values: tuple[str, ...], *, class_name: str = "", direction: str = "") -> str:
    items = "".join(f'<li dir="auto">{_multiline(value)}</li>' for value in values if value.strip())
    attr = f' class="{class_name}"' if class_name else ""
    if direction:
        attr += f' dir="{direction}"'
    return f"<ul{attr}>{items}</ul>" if items else ""


def _render_section(
    id_: str, title: str, content: str, direction: str, layout: str = "list"
) -> str:
    permalink = (
        f'<a class="md2pdf-permalink folio-resume-anchor" href="#{id_}" '
        'tabindex="-1" aria-hidden="true"></a>'
    )
    return (
        f'<section class="folio-resume-layout-{layout}" aria-labelledby="{id_}">'
        f'<h2 id="{id_}" dir="{direction}">'
        f"{_isolated(escape(title))}{permalink}</h2>{content}</section>"
    )


def _contact_markup(field: ResumeField, *, expose: bool) -> str:
    value = _link(field.value or field.label, field.url, expose=expose)
    if field.label and field.value and field.label != field.value:
        return f"{_isolated(escape(field.label))} {value}"
    return value


def _date_markup(entry: ResumeEntry, *, persian: bool, direction: str) -> str:
    date_end = ("اکنون" if persian else "Present") if entry.current else entry.end_date
    sep = " – "
    # Each date reads as words in the résumé's own language ("Sep 2015", "مهر ۱۳۸۸"), isolated so
    # a range keeps its order whichever direction the line runs in.
    dates = sep.join(
        f'<bdi dir="{direction}">{escape(display_date(value, entry.calendar, persian=persian))}'
        "</bdi>"
        if _DATE.fullmatch(value)
        else escape(value)
        for value in (entry.start_date, date_end)
        if value
    )
    if dates and entry.calendar == "persian" and not persian:
        dates += " (Solar Hijri)"
    if entry.expected:
        expected = "پیش‌بینی‌شده" if persian else "Expected"
        dates = f"{dates} ({expected})" if dates else expected
    if entry.period.strip():
        dates = _multiline(entry.period)
        direction = "auto"
    return f'<bdi dir="{direction}" class="folio-resume-dates">{dates}</bdi>' if dates else ""


def _render_entry(
    entry: ResumeEntry,
    index: int,
    *,
    persian: bool,
    expose: bool,
    direction: str,
    layout: str,
    structure: str,
) -> str:
    label = entry.title or entry.organization
    dates = _date_markup(entry, persian=persian, direction=direction)
    facts = [
        _isolated(escape(value))
        for value in (
            entry.organization if entry.title else "",
            entry.subtitle if structure != "key-value" or not label else "",
            entry.location,
        )
        if value.strip()
    ]
    timeline = layout == "timeline" and bool(dates)
    if dates and not timeline:
        facts.append(dates)
    if structure == "skills":
        keyword_line = _item_list(
            entry.keywords, class_name="folio-resume-skills", direction=direction
        )
    else:
        keywords = [_isolated(escape(value)) for value in entry.keywords if value.strip()]
        keyword_line = _line(
            "folio-resume-keywords", keywords, "، " if persian else ", ", direction
        )
    title = _isolated(_link(label, entry.url, expose=expose)) if label or entry.url else ""
    if title and structure == "key-value" and entry.subtitle:
        title += f" · {_isolated(escape(entry.subtitle))}"
    simple_bullet = (
        structure == "bullets"
        and not (facts or dates or entry.url or entry.fields or entry.highlights or keyword_line)
        and (not label or not entry.summary)
    )
    attr = f'data-resume-entry="{index}"'
    if simple_bullet:
        value = entry.summary or label
        return (
            f'<li class="folio-resume-entry" {attr}>{_isolated(_multiline(value))}</li>'
            if value.strip()
            else ""
        )
    parts = [
        f'<h3 dir="{direction}">{title}</h3>' if title else "",
        _line("folio-resume-detail", facts, " | ", direction),
        _paragraph(entry.summary),
        _item_list(entry.highlights),
        keyword_line,
        *(
            _line(
                "folio-resume-detail",
                [_isolated(_contact_markup(field, expose=expose))],
                "",
                direction,
            )
            for field in entry.fields
            if field.label.strip() or field.value.strip() or field.url
        ),
    ]
    if not any(parts) and not timeline:
        return ""
    body = "".join(parts)
    classes = "folio-resume-entry"
    if timeline:
        classes += " folio-resume-timeline"
        # The period stays attached to its own record in each publication format.
        body = (
            f'<div class="folio-resume-timeline-copy">{body}</div>'
            f'<p class="folio-resume-period" dir="{direction}">{dates}</p>'
        )
    tag = "li" if structure == "bullets" else "div"
    return f'<{tag} class="{classes}" {attr}>{body}</{tag}>'


def _render_entries(
    section: ResumeSection, *, persian: bool, plain: bool, direction: str
) -> tuple[str, str]:
    layout = "list" if plain else section.layout
    entries = "".join(
        _render_entry(
            entry,
            index,
            persian=persian,
            expose=plain,
            direction=direction,
            layout=layout,
            structure=section.structure,
        )
        for index, entry in ordered_entries(section)
        if not entry.hidden
    )
    if entries and section.structure == "bullets":
        entries = f'<ul class="folio-resume-bullets">{entries}</ul>'
    if entries and layout == "columns":
        entries = (
            f'<div class="folio-resume-columns" data-resume-columns="{section.columns}" '
            f'style="--resume-columns: {section.columns}">{entries}</div>'
        )
    return entries, layout


@lru_cache(maxsize=1)
def _publication_css() -> str:
    return (resources.files("mardas_folio.assets") / "resume-layout.css").read_text(
        encoding="utf-8"
    )


def render_resume(text: str, *, source_path: str | Path) -> MarkdownRenderResult:
    """Compose a text-oriented HTML body shared by preview, PDF, HTML and LaTeX."""
    resume = parse_resume(text)
    person = resume.basics
    language = resume.publication_lang or resume.language
    primary = language.lower().split("-")[0]
    name = resume.display_name.strip() or person["name"].strip()
    persian = primary == "fa"
    if not language:
        persian = bool(re.search(r"[\u0600-\u06ff]", name or person["label"]))
    # The plain template is for applicant-tracking systems: every link is printed in full and no
    # running footer is added unless the author asks for one.
    plain = resume.template == "ats"
    direction = "rtl" if persian or primary in _RTL else "ltr"
    title = name or ("رزومه" if persian else "Résumé")
    photo, watermark, diagnostics = resolve_artwork(
        resume.photo, resume.watermark, source_path, plain=plain
    )
    masthead = [
        f'<h1 id="resume-name" dir="{direction}">{_isolated(escape(title))}</h1>',
        _line(
            "folio-resume-role",
            [_isolated(escape(person["label"]))] if person["label"].strip() else [],
            "",
            direction,
        ),
    ]
    if resume.headline.strip():
        masthead.append(_paragraph(resume.headline, class_name="folio-resume-headline"))
    # Where, then how to reach, then where to read more: the order recruiters scan in.
    contacts = []
    if location := person["location"].strip():
        contacts.append(escape(location))
    phone = person["phone"].strip()
    if phone:
        digits = re.sub(r"[(). -]", "", phone)
        url = f"tel:{digits}" if re.fullmatch(r"\+?[0-9]+", digits) else ""
        contacts.append(_link(phone, url))
    email = person["email"].strip()
    if email:
        url = f"mailto:{email}" if re.fullmatch(r"[^@\s:?&#]+@[^@\s:?&#]+", email) else ""
        contacts.append(_link(email, url))
    if person["url"]:
        contacts.append(_link("", person["url"]))
    contacts.extend(_link(label, url, expose=plain) for label, url in resume.profiles)
    contacts.extend(
        _contact_markup(field, expose=plain)
        for field in resume.contacts
        if not field.hidden and (field.label.strip() or field.value.strip() or field.url)
    )
    if contacts:
        masthead.append(
            _line(
                "folio-resume-contacts",
                [_isolated(item) for item in contacts],
                " | ",
                direction,
            )
        )
    # The masthead is one block in every format: the name row, the headline, the accent rule
    # and the contacts, with the photo beside the name row when there is one.
    image = ""
    header_class = "folio-resume-masthead"
    if photo is not None:
        options = resume.photo
        label = "عکس نمایه" if persian else "Profile photo"
        image = (
            f'<img class="folio-resume-photo folio-resume-photo-{options.shape}" '
            f'style="--resume-photo-size: {PHOTO_SIZES[options.size]}mm" '
            f'data-resume-photo-size="{options.size}" data-resume-photo-position="{options.position}" '
            f'width="{photo.width}" height="{photo.height}" src="{photo.data_uri()}" alt="{label}">'
        )
        header_class += f" folio-resume-photo-{options.position}"
    parts = [
        f'<header class="{header_class}">'
        f'<div class="folio-resume-masthead-text">{"".join(masthead)}</div>{image}</header>'
    ]
    toc_entries = []
    unknown_chronology = False
    if summary := _paragraph(person["summary"]):
        label = "خلاصه حرفه‌ای" if persian else "Professional Summary"
        toc_entries.append((2, label, "resume-summary", ""))
        parts.append(_render_section("resume-summary", label, summary, direction))
    for section in resume.sections:
        if section.id in resume.hidden_sections:
            continue
        unknown_chronology |= section.order != "manual" and any(
            not entry.hidden and _unsortable_solar_date(entry) for entry in section.entries
        )
        entries, layout = _render_entries(
            section, persian=persian, plain=plain, direction=direction
        )
        if not entries:
            continue
        id_ = f"resume-section-{section.id}"
        label = section.title or SECTION_TITLES[section.kind][int(persian)]
        toc_entries.append((2, label, id_, ""))
        parts.append(_render_section(id_, label, entries, direction, layout))
    body = (
        f'<div class="folio-resume folio-resume-{resume.template}" dir="{direction}">'
        f"{''.join(parts)}</div>"
    )
    if unknown_chronology:
        diagnostics += (
            Diagnostic(
                "MARDAS-R203",
                "warning",
                f"Solar Hijri dates outside {SOLAR_HIJRI_FIRST_YEAR}–{SOLAR_HIJRI_LAST_YEAR} "
                "stay in their original positions when sorting by date.",
            ),
        )
    return MarkdownRenderResult(
        body_html=body,
        title=title,
        metadata={"lang": language or ("fa" if persian else "en")},
        toc_entries=toc_entries,
        diagnostics=diagnostics,
        source_assets=tuple(
            image.path for image in (photo, watermark.image if watermark else None) if image
        ),
        publication_css=_publication_css(),
        publication_watermark=watermark,
        layout=f"resume:{resume.template}",
        fit_single_page=resume.fit == "one-page",
        page_numbers=resume.page_numbers or ("never" if plain else "auto"),
    )
