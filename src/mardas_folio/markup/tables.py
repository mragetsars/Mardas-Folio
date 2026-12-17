"""Semantic direction, alignment and print density hints for the Markdown table tree."""

from __future__ import annotations

import unicodedata
from typing import TYPE_CHECKING, cast

from bs4 import BeautifulSoup, Tag
from bs4.element import Comment, NavigableString

from .bidi import (
    _add_classes,
    direction_profile,
    has_ascii_rtl_punctuation,
    has_persian,
    has_persian_punctuation,
    language_family,
    mixed_text_direction,
    numeral_profile,
    text_quality_classes,
)

if TYPE_CHECKING:
    from bs4.element import AttributeValueList


def _table_column_count(table: Tag) -> int:
    """Return the widest row width, honoring simple colspan values."""
    max_columns = 0
    for row in table.find_all("tr"):
        columns = 0
        for cell in row.find_all(["th", "td"], recursive=False):
            try:
                colspan = int(str(cell.get("colspan") or "1"))
            except ValueError:
                colspan = 1
            columns += max(1, colspan)
        max_columns = max(max_columns, columns)
    return max_columns


def _table_row_count(table: Tag) -> int:
    """Return the number of rendered rows for print-flow hints."""
    return len(table.find_all("tr"))


def profile_tables(soup: BeautifulSoup, *, lang: str | None) -> None:
    """Annotate cells and wrap each table in place for HTML and print layout."""
    # Wrap tables for visual polish, safe overflow, and stable RTL/LTR behavior.
    for table in soup.find_all("table"):
        if (
            isinstance(table.parent, Tag)
            and table.parent.name == "div"
            and "table-wrap" in (table.parent.get("class") or ())
        ):
            continue
        columns = _table_column_count(table)
        rows = _table_row_count(table)
        table_text = table.get_text(" ", strip=True)
        table_profile = direction_profile(table_text)
        table_number_profile = numeral_profile(table_text)
        classes = ["table-wrap", "table-wrap--profiled", f"table-wrap--{table_profile}"]
        classes.extend(text_quality_classes(table_text))
        if columns >= 6 or rows >= 12:
            classes.append("table-wrap--compact")
        if rows >= 10:
            classes.append("table-wrap--medium")
        if columns >= 8:
            classes.append("table-wrap--wide")
        if columns >= 12:
            classes.append("table-wrap--very-wide")
        if rows >= 18:
            classes.append("table-wrap--long")
        if table.find("caption", recursive=False):
            classes.append("table-wrap--captioned")

        rtl_cells = 0
        ltr_cells = 0
        mixed_cells = 0
        neutral_cells = 0
        rtl_direction_votes = 0
        ltr_direction_votes = 0
        numeric_cells = 0
        persian_numeric_cells = 0
        latin_numeric_cells = 0
        mixed_numeric_cells = 0
        cell_rows = [
            row.find_all(["th", "td"], recursive=False)
            for row in table.find_all("tr")
            if row.find_parent("table") is table
        ]
        rendered_cells = {
            id(cell): "".join(
                "\n" if getattr(item, "name", None) == "br" else str(item)
                for item in cell.descendants
                if (isinstance(item, NavigableString) and not isinstance(item, Comment))
                or getattr(item, "name", None) == "br"
            )
            for row in cell_rows
            for cell in row
        }
        # Markdown tables have a cell at each grid position. Merged HTML cells
        # do not correspond to a single column, so keep their normal alignment.
        centered_cells = set()
        if all(
            not (cell.get("colspan") or cell.get("rowspan")) for row in cell_rows for cell in row
        ):
            for column in range(columns):
                if all(
                    column < len(row) and len(rendered_cells[id(row[column])].split()) == 1
                    for row in cell_rows
                ):
                    centered_cells.update(id(row[column]) for row in cell_rows)
        for cell in (cell for row in cell_rows for cell in row):
            cell_text = cell.get_text(" ", strip=True)
            rendered_text = rendered_cells[id(cell)]
            if not cell.get("align"):
                if id(cell) in centered_cells:
                    _add_classes(cell, "table-cell--auto-centered")
                else:
                    first_strong = next(
                        (
                            kind
                            for character in rendered_text
                            if (kind := unicodedata.bidirectional(character)) in {"L", "R", "AL"}
                        ),
                        "",
                    )
                    cell_direction = cell.get("dir")
                    if cell_direction in {"ltr", "rtl"} or first_strong:
                        align_right = (
                            cell_direction == "rtl"
                            if cell_direction in {"ltr", "rtl"}
                            else first_strong in {"R", "AL"}
                        )
                        _add_classes(
                            cell,
                            "table-cell--auto-right" if align_right else "table-cell--auto-left",
                        )
            cell_profile = direction_profile(cell_text)
            cell["data-md2pdf-direction-profile"] = cell_profile
            if cell_profile == "rtl":
                rtl_cells += 1
                rtl_direction_votes += 1
                _add_classes(cell, "table-cell--rtl")
                if not cell.get("dir"):
                    cell["dir"] = "rtl"
            elif cell_profile == "ltr":
                ltr_cells += 1
                ltr_direction_votes += 1
                _add_classes(cell, "table-cell--ltr")
                if not cell.get("dir"):
                    cell["dir"] = "ltr"
            elif cell_profile == "mixed":
                mixed_cells += 1
                concrete_direction = mixed_text_direction(cell_text, lang=lang)
                mixed_direction_class = (
                    f"table-cell--mixed-{concrete_direction}"
                    if concrete_direction in {"rtl", "ltr"}
                    else ""
                )
                _add_classes(cell, "table-cell--mixed", mixed_direction_class, "mixed-script")
                if concrete_direction == "rtl":
                    rtl_direction_votes += 1
                elif concrete_direction == "ltr":
                    ltr_direction_votes += 1
                if not cell.get("dir") or str(cell.get("dir")).lower() == "auto":
                    cell["dir"] = concrete_direction
            else:
                neutral_cells += 1
            cell_numeric_profile = numeral_profile(cell_text)
            cell["data-md2pdf-number-profile"] = cell_numeric_profile
            if cell_numeric_profile != "none":
                numeric_cells += 1
                if cell_numeric_profile == "mixed":
                    mixed_numeric_cells += 1
                    _add_classes(cell, "mixed-numeral")
                elif cell_numeric_profile == "persian":
                    persian_numeric_cells += 1
                    _add_classes(cell, "persian-numeral")
                elif cell_numeric_profile == "latin":
                    latin_numeric_cells += 1
                    _add_classes(cell, "latin-numeral")
            if has_persian_punctuation(cell_text):
                _add_classes(cell, "persian-punctuation")
            if has_ascii_rtl_punctuation(cell_text):
                _add_classes(cell, "rtl-ascii-punctuation")

        table_direction = "auto"
        if rtl_direction_votes > ltr_direction_votes:
            table_direction = "rtl"
        elif ltr_direction_votes > rtl_direction_votes:
            table_direction = "ltr"
        elif language_family(lang, table_text) == "fa" and has_persian(table_text):
            table_direction = "rtl"
        elif ltr_direction_votes or rtl_direction_votes:
            table_direction = "ltr"

        if table_direction == "rtl":
            classes.append("table-wrap--rtl")
            table["dir"] = table.get("dir") or "rtl"
        elif table_direction == "ltr":
            classes.append("table-wrap--ltr")
            table["dir"] = table.get("dir") or "ltr"
        else:
            table["dir"] = table.get("dir") or "auto"
        if mixed_cells or (rtl_cells and ltr_cells):
            classes.append("table-wrap--mixed-direction")
        if numeric_cells:
            classes.append("table-wrap--numeric")
        if table_number_profile == "mixed" or mixed_numeric_cells:
            classes.append("table-wrap--mixed-numerals")
            classes.append("table-wrap--mixed-number")
        elif table_number_profile == "persian" or persian_numeric_cells:
            classes.append("table-wrap--persian-numerals")
            classes.append("table-wrap--persian-number")
        elif table_number_profile == "latin" or latin_numeric_cells:
            classes.append("table-wrap--latin-numerals")
            classes.append("table-wrap--latin-number")

        caption = table.find("caption", recursive=False)
        if caption:
            caption_text = caption.get_text(" ", strip=True)
            caption_profile = direction_profile(caption_text)
            classes.append(f"table-wrap--caption-{caption_profile}")
            if has_persian(caption_text):
                classes.append("table-wrap--persian-caption")

        wrapper = soup.new_tag("div")
        wrapper["class"] = cast("AttributeValueList", sorted(set(classes)))
        wrapper["dir"] = table.get("dir") or "auto"
        wrapper["data-md2pdf-direction-profile"] = table_profile
        wrapper["data-md2pdf-number-profile"] = table_number_profile
        wrapper["data-md2pdf-rtl-cells"] = str(rtl_cells)
        wrapper["data-md2pdf-ltr-cells"] = str(ltr_cells)
        wrapper["data-md2pdf-mixed-cells"] = str(mixed_cells)
        wrapper["data-md2pdf-neutral-cells"] = str(neutral_cells)
        wrapper["data-md2pdf-rtl-direction-votes"] = str(rtl_direction_votes)
        wrapper["data-md2pdf-ltr-direction-votes"] = str(ltr_direction_votes)
        wrapper["data-md2pdf-numeric-cells"] = str(numeric_cells)
        if columns:
            wrapper["data-md2pdf-columns"] = str(columns)
        if rows:
            wrapper["data-md2pdf-rows"] = str(rows)
        table.wrap(wrapper)
