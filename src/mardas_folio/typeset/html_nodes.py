"""Element classes and visible text shared by the typesetter."""

from __future__ import annotations

from bs4.element import (
    Comment,
    Declaration,
    Doctype,
    NavigableString,
    ProcessingInstruction,
    Tag,
)


def is_text(node: object) -> bool:
    return isinstance(node, NavigableString) and not isinstance(
        node, (Comment, Declaration, Doctype, ProcessingInstruction)
    )


def classes(node: Tag) -> list[str]:
    value = node.get("class")
    if isinstance(value, str):
        return value.split()
    return list(value or ())
