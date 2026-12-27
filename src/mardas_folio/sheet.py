"""Versioned source and physical grid model for a Sheet document."""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, fields, replace
from typing import Any
from uuid import uuid4

from .document_limits import MAX_CELL_MARKDOWN
from .document_limits import MAX_SHEET_CELLS as MAX_SHEET_CELLS
from .document_limits import MAX_SHEET_PAGES as MAX_SHEET_PAGES
from .document_limits import MAX_SHEET_TRACKS as MAX_SHEET_TRACKS
from .document_store import MAX_DOCUMENT_BYTES
from .engine_errors import EngineError
from .page_geometry import _css_length_mm, _css_page_size, validate_page_size
from .render_contracts import PdfOptions

SHEET_TYPE = "mardas-folio-sheet"
SHEET_VERSION = 1
SHEET_EXTENSION = ".sheet.json"
DEFAULT_MIN_FONT_PT = 7.0  # smallest size the fit policy shrinks to unless a Sheet allows less
_IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,64}")
_LANGUAGE = re.compile(r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,7}")


class SheetSourceError(EngineError):
    """A validation failure in a Sheet source or grid change."""

    def __init__(self, field: str, message: str, *, code: str = "MARDAS-SHEET-SOURCE") -> None:
        super().__init__(f"{field}: {message}", code=code, details={"field": field})


@dataclass(frozen=True, slots=True)
class SheetLayout:
    page_size: str = "A4"
    margin_mm: float = 0.0
    rows: tuple[float, ...] = (1.0,)
    columns: tuple[float, ...] = (1.0, 1.0)
    gap_mm: float = 0.0

    @property
    def dimensions_mm(self) -> tuple[float, float]:
        width, height = _css_page_size(self.page_size).split()
        return _css_length_mm(width), _css_length_mm(height)


@dataclass(frozen=True, slots=True)
class SheetLayoutOverrides:
    page_size: str | None = None
    margin_mm: float | None = None
    rows: tuple[float, ...] | None = None
    columns: tuple[float, ...] | None = None
    gap_mm: float | None = None


@dataclass(frozen=True, slots=True)
class SheetAppearance:
    font_size_pt: float | None = None
    line_height: float | None = None
    padding_mm: float | None = None
    direction: str | None = None
    align: str | None = None
    vertical_align: str | None = None
    border: bool | None = None
    fit: str | None = None
    min_font_size_pt: float | None = None


@dataclass(frozen=True, slots=True)
class SheetCell:
    id: str
    markdown: str = ""
    row: int = 0
    column: int = 0
    row_span: int = 1
    column_span: int = 1
    appearance: SheetAppearance = SheetAppearance()


@dataclass(frozen=True, slots=True)
class SheetPage:
    id: str
    cells: tuple[SheetCell, ...] = ()
    title: str = ""
    layout: SheetLayoutOverrides = SheetLayoutOverrides()
    appearance: SheetAppearance = SheetAppearance()


@dataclass(frozen=True, slots=True)
class Sheet:
    id: str
    pages: tuple[SheetPage, ...]
    title: str = ""
    language: str | None = None
    layout: SheetLayout = SheetLayout()
    appearance: SheetAppearance = SheetAppearance()

    def layout_for(self, page: SheetPage) -> SheetLayout:
        return replace(self.layout, **_overrides(page.layout))

    def page_appearance(self, page: SheetPage | None) -> SheetAppearance:
        inherited = replace(SheetAppearance(border=True), **_overrides(self.appearance))
        if page is not None:
            inherited = replace(inherited, **_overrides(page.appearance))
        return inherited

    def appearance_for(self, cell: SheetCell, page: SheetPage | None = None) -> SheetAppearance:
        """Sheet values, then the page's, then the cell's own; an explicit value always wins."""
        return replace(self.page_appearance(page), **_overrides(cell.appearance))

    def publication_appearance(
        self, cell: SheetCell, page: SheetPage, options: PdfOptions
    ) -> SheetAppearance:
        """Scale the sheet's type hierarchy without changing the saved cell styles."""
        look = self.appearance_for(cell, page)
        explicit = options.explicit_options
        return replace(
            look,
            font_size_pt=look.font_size_pt * (options.body_size_pt / 11)
            if look.font_size_pt
            else None,
            align=options.paragraph_align if "paragraph_align" in explicit else look.align,
            line_height=options.body_leading if "body_leading" in explicit else look.line_height,
        )

    def empty_slots(self, page: SheetPage) -> list[tuple[int, int]]:
        """Unoccupied grid positions that still need a border, excluding merged cells."""
        if not self.page_appearance(page).border:
            return []
        layout = self.layout_for(page)
        occupied = {
            (row, column)
            for cell in page.cells
            for row in range(cell.row, cell.row + cell.row_span)
            for column in range(cell.column, cell.column + cell.column_span)
        }
        return [
            (row, column)
            for row in range(len(layout.rows))
            for column in range(len(layout.columns))
            if (row, column) not in occupied
        ]

    def to_json(self) -> str:
        """Serialize UTF-8 JSON with stable page order, cell order, and identities."""
        data: dict[str, Any] = {
            "type": SHEET_TYPE,
            "version": SHEET_VERSION,
            "id": self.id,
            "title": self.title,
            "layout": asdict(self.layout),
            "pages": [],
        }
        if self.language is not None:
            data["language"] = self.language
        if appearance := _overrides(self.appearance):
            data["appearance"] = appearance
        for page in self.pages:
            page_data: dict[str, Any] = {"id": page.id, "title": page.title, "cells": []}
            if layout := _overrides(page.layout):
                page_data["layout"] = layout
            if appearance := _overrides(page.appearance):
                page_data["appearance"] = appearance
            for cell in page.cells:
                cell_data = asdict(cell)
                if appearance := _overrides(cell.appearance):
                    cell_data["appearance"] = appearance
                else:
                    cell_data.pop("appearance")
                page_data["cells"].append(cell_data)
            data["pages"].append(page_data)
        return json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def _overrides(options: SheetLayoutOverrides | SheetAppearance) -> dict[str, Any]:
    values = {field.name: getattr(options, field.name) for field in fields(options)}
    return {name: value for name, value in values.items() if value is not None}


def _object(value: Any, path: str, allowed: set[str]) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise SheetSourceError(path, "must be an object.")
    extra = value.keys() - allowed
    if extra:
        raise SheetSourceError(path, "contains an unsupported field.")
    return value


def _json_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise SheetSourceError("Sheet", "JSON object contains a duplicate field.")
        result[key] = value
    return result


def _array(value: Any, path: str, minimum: int, maximum: int) -> list[Any]:
    if not isinstance(value, list) or not minimum <= len(value) <= maximum:
        raise SheetSourceError(path, f"must be an array with {minimum} to {maximum} entries.")
    return value


def _text(value: Any, path: str, maximum: int) -> str:
    if not isinstance(value, str) or len(value) > maximum or "\0" in value:
        raise SheetSourceError(path, f"must be text up to {maximum} characters without NUL.")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise SheetSourceError(path, "must contain valid Unicode text.") from exc
    return value


def _identifier(value: Any, path: str) -> str:
    if not isinstance(value, str) or not _IDENTIFIER.fullmatch(value):
        raise SheetSourceError(
            path, "must contain 1 to 64 ASCII letters, digits, hyphens, or underscores."
        )
    return value


def _integer(value: Any, path: str, minimum: int, maximum: int) -> int:
    if type(value) not in (int, float) or not minimum <= value <= maximum or int(value) != value:
        raise SheetSourceError(path, f"must be an integer from {minimum} to {maximum}.")
    return int(value)


def _number(value: Any, path: str, minimum: float, maximum: float) -> float:
    if type(value) not in (int, float) or not minimum <= value <= maximum:
        raise SheetSourceError(path, f"must be a number from {minimum:g} to {maximum:g}.")
    # Preserve the JSON number supplied by the editor across save and reopen.
    return value


def _choice(value: Any, path: str, choices: tuple[str, ...]) -> str:
    if value not in choices:
        raise SheetSourceError(path, f"must be one of {', '.join(choices)}.")
    return value


def _tracks(value: Any, path: str) -> tuple[float, ...]:
    return tuple(
        _number(weight, f"{path}[{index}]", 0.1, 100)
        for index, weight in enumerate(_array(value, path, 1, MAX_SHEET_TRACKS))
    )


def _parse_layout(value: Any, path: str) -> SheetLayoutOverrides:
    layout = _object(value, path, {"page_size", "margin_mm", "gap_mm", "rows", "columns"})
    rule = f"{path}.page_size"
    size = None
    if "page_size" in layout:
        raw_size = _text(layout["page_size"], rule, 80)
        try:
            size = validate_page_size(raw_size)
        except ValueError as exc:
            raise SheetSourceError(rule, str(exc)) from exc
    return SheetLayoutOverrides(
        page_size=size,
        margin_mm=_number(layout["margin_mm"], f"{path}.margin_mm", 0, 100)
        if "margin_mm" in layout
        else None,
        gap_mm=_number(layout["gap_mm"], f"{path}.gap_mm", 0, 50) if "gap_mm" in layout else None,
        rows=_tracks(layout["rows"], f"{path}.rows") if "rows" in layout else None,
        columns=_tracks(layout["columns"], f"{path}.columns") if "columns" in layout else None,
    )


def _parse_appearance(value: Any, path: str) -> SheetAppearance:
    appearance = _object(value, path, {field.name for field in fields(SheetAppearance)})
    values: dict[str, Any] = {}
    for name, bounds in {
        "font_size_pt": (7, 36),
        "line_height": (1, 2.5),
        "padding_mm": (0, 25),
        "min_font_size_pt": (5, 36),
    }.items():
        if name in appearance:
            values[name] = _number(appearance[name], f"{path}.{name}", *bounds)
    for name, choices in {
        "direction": ("auto", "ltr", "rtl"),
        "align": ("start", "center", "end", "justify"),
        "vertical_align": ("start", "center", "end"),
        "fit": ("shrink", "none"),
    }.items():
        if name in appearance:
            values[name] = _choice(appearance[name], f"{path}.{name}", choices)
    if "border" in appearance:
        border = appearance["border"]
        if not isinstance(border, bool):
            raise SheetSourceError(f"{path}.border", "must be true or false.")
        values["border"] = border
    return SheetAppearance(**values)


def _parse_cell(value: Any, path: str) -> SheetCell:
    cell = _object(value, path, {field.name for field in fields(SheetCell)})
    return SheetCell(
        id=_identifier(cell.get("id"), f"{path}.id"),
        markdown=_text(cell.get("markdown", ""), f"{path}.markdown", MAX_CELL_MARKDOWN),
        row=_integer(cell.get("row", 0), f"{path}.row", 0, MAX_SHEET_TRACKS - 1),
        column=_integer(cell.get("column", 0), f"{path}.column", 0, MAX_SHEET_TRACKS - 1),
        row_span=_integer(cell.get("row_span", 1), f"{path}.row_span", 1, MAX_SHEET_TRACKS),
        column_span=_integer(
            cell.get("column_span", 1), f"{path}.column_span", 1, MAX_SHEET_TRACKS
        ),
        appearance=_parse_appearance(cell.get("appearance", {}), f"{path}.appearance"),
    )


def _parse_page(value: Any, path: str) -> SheetPage:
    page = _object(value, path, {"id", "title", "layout", "appearance", "cells"})
    return SheetPage(
        id=_identifier(page.get("id"), f"{path}.id"),
        title=_text(page.get("title", ""), f"{path}.title", 256),
        layout=_parse_layout(page.get("layout", {}), f"{path}.layout"),
        appearance=_parse_appearance(page.get("appearance", {}), f"{path}.appearance"),
        cells=tuple(
            _parse_cell(cell, f"{path}.cells[{index}]")
            for index, cell in enumerate(
                _array(page.get("cells"), f"{path}.cells", 0, MAX_SHEET_CELLS)
            )
        ),
    )


def _validate_geometry(layout: SheetLayout, path: str) -> None:
    width, height = layout.dimensions_mm
    for dimension, tracks in ((width, layout.columns), (height, layout.rows)):
        available = dimension - 2 * layout.margin_mm - (len(tracks) - 1) * layout.gap_mm
        if available < 2:
            raise SheetSourceError(
                path, "page margins and gaps leave too little room for the grid."
            )


def _validate_grid(sheet: Sheet) -> None:
    page_ids: set[str] = set()
    cell_ids: set[str] = set()
    _validate_geometry(sheet.layout, "Sheet.layout")
    for page_index, page in enumerate(sheet.pages):
        path = f"Sheet.pages[{page_index}]"
        if page.id in page_ids:
            raise SheetSourceError(f"{path}.id", "page identifiers must be unique.")
        page_ids.add(page.id)
        layout = sheet.layout_for(page)
        _validate_geometry(layout, f"{path}.layout")
        occupied: set[tuple[int, int]] = set()
        for index, cell in enumerate(page.cells):
            cell_path = f"{path}.cells[{index}]"
            if cell.id in cell_ids:
                raise SheetSourceError(
                    f"{cell_path}.id", "cell identifiers must be unique within the Sheet."
                )
            cell_ids.add(cell.id)
            row_end = cell.row + cell.row_span
            column_end = cell.column + cell.column_span
            if row_end > len(layout.rows) or column_end > len(layout.columns):
                raise SheetSourceError(cell_path, "cell placement extends outside the page grid.")
            slots = {
                (row, column)
                for row in range(cell.row, row_end)
                for column in range(cell.column, column_end)
            }
            if occupied & slots:
                raise SheetSourceError(cell_path, "cell placement overlaps another cell.")
            occupied.update(slots)
    if len(cell_ids) > MAX_SHEET_CELLS:
        raise SheetSourceError(
            "Sheet.pages", f"a Sheet may contain at most {MAX_SHEET_CELLS} cells."
        )


def parse_sheet(source: str) -> Sheet:
    """Load a Sheet from source without guessing from its filename or rewriting data."""
    try:
        source_bytes = source.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise SheetSourceError("Sheet", "source must contain valid Unicode text.") from exc
    if len(source_bytes) > MAX_DOCUMENT_BYTES:
        raise SheetSourceError("Sheet", "source exceeds the editor size limit.")
    try:
        data = json.loads(source.removeprefix("\ufeff"), object_pairs_hook=_json_object)
    except json.JSONDecodeError as exc:
        raise SheetSourceError(
            "Sheet", f"invalid JSON at line {exc.lineno}, column {exc.colno}."
        ) from exc
    except (RecursionError, ValueError) as exc:
        raise SheetSourceError(
            "Sheet", "JSON is too deeply nested or contains an oversized number."
        ) from exc
    data = _object(
        data,
        "Sheet",
        {"type", "version", "id", "title", "language", "layout", "appearance", "pages"},
    )
    if data.get("type") != SHEET_TYPE:
        raise SheetSourceError("Sheet.type", f"must be {SHEET_TYPE}.")
    version = data.get("version")
    if type(version) not in (int, float) or version != SHEET_VERSION:
        raise SheetSourceError("Sheet.version", "unsupported version.", code="MARDAS-SHEET-VERSION")
    language = data.get("language")
    if language is not None and (
        not isinstance(language, str) or not _LANGUAGE.fullmatch(language)
    ):
        raise SheetSourceError("Sheet.language", "must be a language tag such as fa-IR or en.")
    layout = _parse_layout(data.get("layout", {}), "Sheet.layout")
    sheet = Sheet(
        id=_identifier(data.get("id"), "Sheet.id"),
        title=_text(data.get("title", ""), "Sheet.title", 256),
        language=language,
        layout=replace(SheetLayout(), **_overrides(layout)),
        appearance=_parse_appearance(data.get("appearance", {}), "Sheet.appearance"),
        pages=tuple(
            _parse_page(page, f"Sheet.pages[{index}]")
            for index, page in enumerate(
                _array(data.get("pages"), "Sheet.pages", 1, MAX_SHEET_PAGES)
            )
        ),
    )
    _validate_grid(sheet)
    return sheet


def new_sheet(title: str = "") -> Sheet:
    """Create an initial two-column page with one editable cell."""
    page = SheetPage(uuid4().hex, cells=(SheetCell(uuid4().hex),))
    return Sheet(uuid4().hex, pages=(page,), title=_text(title, "Sheet.title", 256))
