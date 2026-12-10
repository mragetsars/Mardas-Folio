"""The vertical list: boxes and gaps stacked down the page, and breaking them into pages.

Layout produces a flat list of boxes (a line of a paragraph, a table row, a line of
code, a picture) separated by gaps, the way TeX's vertical mode does. Containers
such as call-outs or code blocks do not own their children; each child box lists
the frames it sits in, and a frame is drawn behind whatever run of its boxes landed
on a page. That keeps page breaking a single linear pass with no tree to split.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from .canvas import Color, Page

DrawFn = Callable[[Page, float, float], None]


@dataclass(eq=False, slots=True)
class Frame:
    """A container decoration drawn behind every run of its boxes on a page.

    ``x`` and ``width`` are measured from the left edge of the text block. ``pad``
    is the space kept between the frame's edge and a run cut by a page break.
    """

    x: float
    width: float
    fill: Color | None = None
    stroke: Color | None = None
    line_width: float = 0.75
    radius: float = 0.0
    bar: Color | None = None
    bar_width: float = 0.0
    bar_side: str = "left"
    pad: float = 0.0
    first: Box | None = None
    last: Box | None = None

    def draw(
        self, page: Page, x: float, top: float, bottom: float, opened: bool, closed: bool
    ) -> None:
        left = x + self.x
        height = bottom - top
        if height <= 0:
            return
        if self.fill is not None or self.stroke is not None:
            page.rect(
                left,
                top,
                self.width,
                height,
                fill=self.fill,
                stroke=self.stroke,
                line_width=self.line_width if self.stroke is not None else 0.0,
                radius=min(self.radius, height / 2),
            )
        if self.bar is not None and self.bar_width > 0:
            inset = self.line_width / 2 if self.stroke is not None else 0.0
            bar_x = (
                left + inset
                if self.bar_side == "left"
                else left + self.width - inset - self.bar_width
            )
            radius = min(self.radius, self.bar_width / 2)
            page.rect(
                bar_x,
                top + inset,
                self.bar_width,
                height - 2 * inset,
                fill=self.bar,
                radius=radius,
            )


@dataclass(eq=False, slots=True)
class Box:
    """Something with a height that is drawn at the top-left of the text block plus its own offsets."""

    height: float
    draw: DrawFn | None = None
    frames: tuple[Frame, ...] = ()
    keep: bool = False
    names: tuple[str, ...] = ()
    dests: tuple[str, ...] = ()
    header: Box | None = None
    baseline: float = 0.0
    notes: tuple[Box, ...] = ()


@dataclass(eq=False, slots=True)
class Gap:
    height: float
    frames: tuple[Frame, ...] = ()


@dataclass(eq=False, slots=True)
class PageBreak:
    pass


Item = Box | Gap | PageBreak


@dataclass(slots=True)
class Placement:
    box: Box
    y: float
    gap: float = 0.0


@dataclass(slots=True)
class FlowPage:
    placements: list[Placement] = field(default_factory=list)

    @property
    def notes(self) -> list[Box]:
        return [note for placement in self.placements for note in placement.box.notes]

    def notes_height(self, separator: float) -> float:
        heights = [note.height for note in self.notes]
        return sum(heights) + separator if heights else 0.0


def _top_pad(box: Box) -> float:
    return sum(frame.pad for frame in box.frames if frame.first is not box)


def _bottom_reserve(box: Box) -> float:
    return sum(frame.pad for frame in box.frames if frame.last is not box)


def paginate(items: list[Item], body_height: float, note_separator: float = 0.0) -> list[FlowPage]:
    """Break the vertical list into pages, honouring keep-with-next chains, table headers
    and footnotes, which travel with the line that cites them to the foot of its page."""
    pages: list[FlowPage] = [FlowPage()]
    y = 0.0
    gap = 0.0

    def place(box: Box, before: float) -> None:
        nonlocal y
        page = pages[-1]
        if not page.placements:
            y = _top_pad(box)
            if box.header is not None and box.header is not box:
                page.placements.append(Placement(box.header, y, 0.0))
                y += box.header.height
            before = 0.0
        y += before
        page.placements.append(Placement(box, y, before))
        y += box.height

    for item in items:
        if isinstance(item, PageBreak):
            if pages[-1].placements:
                pages.append(FlowPage())
            gap = 0.0
            continue
        if isinstance(item, Gap):
            if pages[-1].placements:
                gap = max(gap, item.height) if gap else item.height
            continue
        box = item
        page = pages[-1]
        notes = page.notes_height(note_separator)
        if box.notes:
            notes += sum(note.height for note in box.notes) + (0.0 if notes else note_separator)
        if (
            page.placements
            and y + gap + box.height + _bottom_reserve(box) + notes > body_height + 0.01
        ):
            carried: list[Placement] = []
            while len(page.placements) > 1 and page.placements[-1].box.keep:
                carried.insert(0, page.placements.pop())
            if len(page.placements) == 1 and page.placements[0].box.keep and carried:
                # The whole page is one keep chain: break at the end instead.
                page.placements.extend(carried)
                carried = []
            pages.append(FlowPage())
            for placement in carried:
                place(placement.box, placement.gap)
            # Only the page's first box loses its gap: below a carried heading the gap stays.
            place(box, gap)
        else:
            place(box, gap)
        gap = 0.0
    if not pages[-1].placements and len(pages) > 1:
        pages.pop()
    return pages


def draw_flow_page(
    page: Page,
    flow: FlowPage,
    x: float,
    top: float,
    *,
    body_height: float = 0.0,
    note_separator: float = 0.0,
    note_rule: DrawFn | None = None,
) -> None:
    """Draw frames, then boxes, then destinations, then the page's footnotes."""
    placements = flow.placements
    depth = max((len(p.box.frames) for p in placements), default=0)
    for level in range(depth):
        index = 0
        while index < len(placements):
            frames = placements[index].box.frames
            if len(frames) <= level:
                index += 1
                continue
            frame = frames[level]
            end = index
            while (
                end + 1 < len(placements)
                and len(placements[end + 1].box.frames) > level
                and placements[end + 1].box.frames[level] is frame
            ):
                end += 1
            first = placements[index]
            last = placements[end]
            opened = first.box is frame.first
            closed = last.box is frame.last
            run_top = top + first.y - (0.0 if opened else frame.pad)
            run_bottom = top + last.y + last.box.height + (0.0 if closed else frame.pad)
            frame.draw(page, x, run_top, run_bottom, opened, closed)
            index = end + 1
    for placement in placements:
        _draw_box(page, placement.box, x, top + placement.y)
    notes = flow.notes
    if notes:
        y = top + body_height - flow.notes_height(note_separator)
        if note_rule is not None:
            note_rule(page, x, y)
        y += note_separator
        for note in notes:
            _draw_box(page, note, x, y)
            y += note.height


def _draw_box(page: Page, box: Box, x: float, y: float) -> None:
    for name in box.dests:
        page.dest(name, x, y)
    if box.draw is not None:
        box.draw(page, x, y)


def page_of_names(pages: list[FlowPage]) -> dict[str, int]:
    """The index of the first page each named destination lands on."""
    found: dict[str, int] = {}
    for number, flow in enumerate(pages):
        for placement in flow.placements:
            for name in placement.box.names:
                found.setdefault(name, number)
            for note in placement.box.notes:
                for name in note.names:
                    found.setdefault(name, number)
    return found
