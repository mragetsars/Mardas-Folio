"""Knuth-Plass total-fit line breaking over boxes, glue and penalties."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

INFINITY = 10000
BOX, GLUE, PENALTY = 0, 1, 2


@dataclass(slots=True)
class Items:
    """Parallel arrays describing the horizontal list of one paragraph."""

    kinds: list[int]
    widths: list[float]
    stretch: list[float]
    shrink: list[float]
    penalties: list[float]
    flagged: list[bool]

    @classmethod
    def empty(cls) -> Items:
        return cls([], [], [], [], [], [])

    def add(
        self,
        kind: int,
        width: float,
        stretch: float = 0.0,
        shrink: float = 0.0,
        penalty: float = 0.0,
        flagged: bool = False,
    ) -> int:
        self.kinds.append(kind)
        self.widths.append(width)
        self.stretch.append(stretch)
        self.shrink.append(shrink)
        self.penalties.append(penalty)
        self.flagged.append(flagged)
        return len(self.kinds) - 1

    def __len__(self) -> int:
        return len(self.kinds)


@dataclass(slots=True)
class _Node:
    position: int
    line: int
    fitness: int
    width: float
    stretch: float
    shrink: float
    demerits: float
    previous: _Node | None


def _fitness(ratio: float) -> int:
    if ratio < -0.5:
        return 0
    if ratio <= 0.5:
        return 1
    if ratio <= 1:
        return 2
    return 3


def break_lines(
    items: Items,
    line_width: Callable[[int], float],
    *,
    tolerance: float = 2.0,
    line_stretch: float = 0.0,
    line_penalty: float = 10.0,
    flagged_demerits: float = 3000.0,
    fitness_demerits: float = 3000.0,
) -> list[int] | None:
    """Return the item indices of the chosen breaks, or ``None`` when no feasible set exists.

    ``line_stretch`` is extra stretchability every line receives at its end, the way
    TeX's ragged-right ``\\rightskip`` works.
    """
    kinds, widths, stretch, shrink = items.kinds, items.widths, items.stretch, items.shrink
    penalties, flagged = items.penalties, items.flagged
    count = len(kinds)
    sum_width = sum_stretch = sum_shrink = 0.0
    active: list[_Node] = [_Node(0, 0, 1, 0.0, 0.0, 0.0, 0.0, None)]
    for index in range(count):
        kind = kinds[index]
        legal = False
        if kind == BOX:
            sum_width += widths[index]
        elif kind == GLUE:
            legal = index > 0 and kinds[index - 1] == BOX
        else:
            legal = penalties[index] < INFINITY
        if legal:
            active = _try_break(
                index,
                active,
                kinds,
                widths,
                stretch,
                shrink,
                penalties,
                flagged,
                sum_width,
                sum_stretch,
                sum_shrink,
                line_width,
                tolerance,
                line_stretch,
                line_penalty,
                flagged_demerits,
                fitness_demerits,
            )
            if not active:
                return None
        if kind == GLUE:
            sum_width += widths[index]
            sum_stretch += stretch[index]
            sum_shrink += shrink[index]
    best = min(
        (node for node in active if node.position == count - 1),
        key=lambda node: node.demerits,
        default=None,
    )
    if best is None:
        return None
    breaks: list[int] = []
    node: _Node | None = best
    while node is not None and node.previous is not None:
        breaks.append(node.position)
        node = node.previous
    breaks.reverse()
    return breaks


def _try_break(
    index: int,
    active: list[_Node],
    kinds: list[int],
    widths: list[float],
    stretch: list[float],
    shrink: list[float],
    penalties: list[float],
    flagged: list[bool],
    sum_width: float,
    sum_stretch: float,
    sum_shrink: float,
    line_width: Callable[[int], float],
    tolerance: float,
    line_stretch: float,
    line_penalty: float,
    flagged_demerits: float,
    fitness_demerits: float,
) -> list[_Node]:
    penalty = penalties[index] if kinds[index] == PENALTY else 0.0
    extra = widths[index] if kinds[index] == PENALTY else 0.0
    is_flagged = kinds[index] == PENALTY and flagged[index]
    survivors: list[_Node] = []
    candidates: dict[int, _Node] = {}
    for node in active:
        natural = sum_width - node.width + extra
        available = line_width(node.line)
        if natural < available:
            line_total_stretch = sum_stretch - node.stretch + line_stretch
            ratio = (
                (available - natural) / line_total_stretch
                if line_total_stretch > 0
                else float(INFINITY)
            )
        elif natural > available:
            line_total_shrink = sum_shrink - node.shrink
            ratio = (
                (available - natural) / line_total_shrink
                if line_total_shrink > 0
                else -float(INFINITY)
            )
        else:
            ratio = 0.0
        if ratio < -1 or penalty == -INFINITY:
            pass
        else:
            survivors.append(node)
        if -1 <= ratio <= tolerance:
            badness = 100 * abs(ratio) ** 3
            base = line_penalty + badness
            if penalty >= 0:
                demerits = base * base + penalty * penalty
            elif penalty > -INFINITY:
                demerits = base * base - penalty * penalty
            else:
                demerits = base * base
            if is_flagged and kinds[node.position] == PENALTY and flagged[node.position]:
                demerits += flagged_demerits
            fitness = _fitness(ratio)
            if abs(fitness - node.fitness) > 1:
                demerits += fitness_demerits
            demerits += node.demerits
            current = candidates.get(fitness)
            if current is None or demerits < current.demerits:
                candidates[fitness] = _Node(
                    index, node.line + 1, fitness, 0.0, 0.0, 0.0, demerits, node
                )
    if candidates:
        width, total_stretch, total_shrink = sum_width, sum_stretch, sum_shrink
        for after in range(index, len(kinds)):
            kind = kinds[after]
            if kind == BOX:
                break
            if kind == GLUE:
                width += widths[after]
                total_stretch += stretch[after]
                total_shrink += shrink[after]
            elif penalties[after] == -INFINITY and after > index:
                break
        for node in candidates.values():
            node.width, node.stretch, node.shrink = width, total_stretch, total_shrink
            survivors.append(node)
    return survivors


def greedy_breaks(items: Items, line_width: Callable[[int], float]) -> list[int]:
    """First-fit breaking that always succeeds, allowing overfull lines as a last resort."""
    kinds, widths, penalties = items.kinds, items.widths, items.penalties
    count = len(kinds)
    breaks: list[int] = []
    line = 0
    width = 0.0
    last_legal: int | None = None
    index = 0
    while index < count:
        kind = kinds[index]
        if kind == PENALTY and penalties[index] == -INFINITY:
            breaks.append(index)
            line, width, last_legal = line + 1, 0.0, None
            index += 1
            continue
        legal = (kind == GLUE and index > 0 and kinds[index - 1] == BOX) or (
            kind == PENALTY and penalties[index] < INFINITY
        )
        if legal:
            extra = widths[index] if kind == PENALTY else 0.0
            if width + extra <= line_width(line) or last_legal is None:
                last_legal = index
        if kind != PENALTY:
            width += widths[index]
        if kind == BOX and width > line_width(line) and last_legal is not None:
            breaks.append(last_legal)
            line, width = line + 1, 0.0
            index = last_legal + 1
            last_legal = None
            while (
                index < count
                and kinds[index] != BOX
                and not (kinds[index] == PENALTY and penalties[index] == -INFINITY)
            ):
                index += 1
            continue
        index += 1
    if not breaks or breaks[-1] != count - 1:
        breaks.append(count - 1)
    return breaks
