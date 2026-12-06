"""Unicode Bidirectional Algorithm (UAX #9) for the Folio typesetter.

The paragraph is resolved once (rules P2-I2) and every line is reordered on its
own (rules L1-L2), the way a typesetter needs it: line breaking works on the
logical text, drawing works on the visual order of each line.
"""

from __future__ import annotations

import unicodedata
from functools import lru_cache

__all__ = ["BidiParagraph", "bidi_class", "has_rtl", "resolve", "visual_order"]

MAX_DEPTH = 125
# Opening and closing brackets in pairs (BidiBrackets.txt, Unicode 15.1).
_PAIRS = (
    "()[]{}༺༻༼༽᚛᚜⁅⁆⁽⁾₍₎"
    "⌈⌉⌊⌋〈〉❨❩❪❫❬❭❮❯"
    "❰❱❲❳❴❵⟅⟆⟦⟧⟨⟩⟪⟫"
    "⟬⟭⟮⟯⦃⦄⦅⦆⦇⦈⦉⦊⦋⦌"
    "⦍⦐⦏⦎⦑⦒⦓⦔⦕⦖⦗⦘⧘⧙"
    "⧚⧛⧼⧽⸢⸣⸤⸥⸦⸧⸨⸩⹕⹖"
    "⹗⹘⹙⹚⹛⹜〈〉《》「」『』"
    "【】〔〕〖〗〘〙〚〛﹙﹚﹛﹜"
    "﹝﹞（）［］｛｝｟｠｢｣"
)
_CANONICAL = {"〈": "〈", "〉": "〉"}
_OPENING = {
    _CANONICAL.get(_PAIRS[i], _PAIRS[i]): _CANONICAL.get(_PAIRS[i + 1], _PAIRS[i + 1])
    for i in range(0, len(_PAIRS), 2)
}
_CLOSING = set(_OPENING.values())

_STRONG_RTL = frozenset({"R", "AL"})
_EXPLICIT = frozenset({"RLE", "LRE", "RLO", "LRO", "PDF"})
_REMOVED = _EXPLICIT | {"BN"}
_ISOLATE_START = frozenset({"LRI", "RLI", "FSI"})
_NEUTRAL = frozenset({"B", "S", "WS", "ON", "LRI", "RLI", "FSI", "PDI"})
_RTL_TRIGGER = frozenset({"R", "AL", "AN", "RLE", "RLO", "RLI", "FSI"})
_COMPLEX = _RTL_TRIGGER | _EXPLICIT | _ISOLATE_START


@lru_cache(maxsize=8192)
def bidi_class(char: str) -> str:
    """Return the Bidi_Class of one character, with the derived defaults for unassigned ones."""
    value = unicodedata.bidirectional(char)
    if value:
        return value
    code = ord(char)
    if (
        0x0590 <= code <= 0x05FF
        or 0x07C0 <= code <= 0x085F
        or 0xFB1D <= code <= 0xFB4F
        or 0x10800 <= code <= 0x10FFF
        or 0x1E800 <= code <= 0x1EFFF
    ):
        return "R"
    if (
        0x0600 <= code <= 0x07BF
        or 0x0860 <= code <= 0x08FF
        or 0xFB50 <= code <= 0xFDCF
        or 0xFDF0 <= code <= 0xFDFF
        or 0xFE70 <= code <= 0xFEFF
    ):
        return "AL"
    if 0x20A0 <= code <= 0x20CF:
        return "ET"
    if unicodedata.category(char) == "Cf" or 0xFDD0 <= code <= 0xFDEF or (code & 0xFFFE) == 0xFFFE:
        return "BN"
    return "L"


def has_rtl(text: str) -> bool:
    """Return whether the text needs the full algorithm in a left-to-right paragraph."""
    return any(bidi_class(char) in _RTL_TRIGGER for char in text if ord(char) >= 0x0590)


def _matching_pdis(classes: list[str]) -> dict[int, int]:
    """Pair every isolate initiator with its matching PDI (BD9)."""
    matches: dict[int, int] = {}
    stack: list[int] = []
    for index, kind in enumerate(classes):
        if kind in _ISOLATE_START:
            stack.append(index)
        elif kind == "PDI" and stack:
            matches[stack.pop()] = index
        elif kind == "B":
            stack.clear()
    return matches


def _first_strong(classes: list[str], start: int, end: int) -> int | None:
    """Rules P2-P3: the level of the first strong character outside nested isolates."""
    depth = 0
    for index in range(start, end):
        kind = classes[index]
        if kind in _ISOLATE_START:
            depth += 1
        elif kind == "PDI":
            if depth:
                depth -= 1
            elif start:
                return None
        elif kind == "B":
            return None
        elif depth == 0 and kind == "L":
            return 0
        elif depth == 0 and kind in _STRONG_RTL:
            return 1
    return None


class BidiParagraph:
    """Resolved embedding levels of one paragraph."""

    __slots__ = ("base", "classes", "levels")

    def __init__(self, base: int, classes: list[str], levels: list[int]) -> None:
        self.base = base
        self.classes = classes
        self.levels = levels

    @property
    def is_simple(self) -> bool:
        return self.base == 0 and not any(self.levels)

    def line_levels(self, start: int, end: int) -> list[int]:
        """Rule L1 for the line ``start:end``: separators and trailing white space reset."""
        levels = self.levels[start:end]
        if self.is_simple:
            return levels
        classes = self.classes
        trailing = True
        for offset in range(end - start - 1, -1, -1):
            kind = classes[start + offset]
            if kind in ("S", "B"):
                levels[offset] = self.base
                trailing = True
            elif trailing and (kind in ("WS", "LRI", "RLI", "FSI", "PDI") or kind in _REMOVED):
                levels[offset] = self.base
            else:
                trailing = False
        return levels


def resolve(text: str, direction: str | None = None) -> BidiParagraph:
    """Resolve the embedding levels of ``text`` (one paragraph).

    ``direction`` is ``"ltr"``, ``"rtl"`` or ``None``/``"auto"`` for rules P2-P3.
    """
    classes = [bidi_class(char) for char in text]
    if direction == "rtl":
        base = 1
    elif direction == "ltr":
        base = 0
    else:
        base = _first_strong(classes, 0, len(classes)) or 0
    if base == 0 and not any(kind in _COMPLEX for kind in classes):
        return BidiParagraph(0, classes, [0] * len(text))
    levels = _resolve_levels(text, classes, base)
    return BidiParagraph(base, classes, levels)


def _explicit_levels(
    classes: list[str], types: list[str], base: int, matches: dict[int, int]
) -> list[int]:
    """Rules X1-X8."""
    count = len(classes)
    levels = [base] * count
    stack: list[tuple[int, str | None, bool]] = [(base, None, False)]
    overflow_isolate = overflow_embedding = valid_isolate = 0
    for index, kind in enumerate(classes):
        level, override, _isolate = stack[-1]
        if kind in ("RLE", "LRE", "RLO", "LRO"):
            new = (level + 1) | 1 if kind in ("RLE", "RLO") else (level + 2) & ~1
            if new <= MAX_DEPTH and not overflow_isolate and not overflow_embedding:
                stack.append((new, "R" if kind == "RLO" else "L" if kind == "LRO" else None, False))
            elif not overflow_isolate:
                overflow_embedding += 1
            levels[index] = level
        elif kind in _ISOLATE_START:
            levels[index] = level
            if override:
                types[index] = override
            if kind == "FSI":
                end = matches.get(index, count)
                kind = "RLI" if _first_strong(classes, index + 1, end) == 1 else "LRI"
            new = (level + 1) | 1 if kind == "RLI" else (level + 2) & ~1
            if new <= MAX_DEPTH and not overflow_isolate and not overflow_embedding:
                valid_isolate += 1
                stack.append((new, None, True))
            else:
                overflow_isolate += 1
        elif kind == "PDI":
            if overflow_isolate:
                overflow_isolate -= 1
            elif valid_isolate:
                overflow_embedding = 0
                while not stack[-1][2]:
                    stack.pop()
                stack.pop()
                valid_isolate -= 1
            level, override, _isolate = stack[-1]
            levels[index] = level
            if override:
                types[index] = override
        elif kind == "PDF":
            if overflow_isolate:
                pass
            elif overflow_embedding:
                overflow_embedding -= 1
            elif not stack[-1][2] and len(stack) >= 2:
                stack.pop()
            levels[index] = stack[-1][0]
        elif kind == "B":
            levels[index] = base
        else:
            levels[index] = level
            if override and kind != "BN":
                types[index] = override
    return levels


def _isolating_sequences(
    classes: list[str], levels: list[int], matches: dict[int, int]
) -> list[list[int]]:
    """Rule X10 with BD13: level runs chained through matching isolates."""
    runs: list[list[int]] = []
    current: list[int] = []
    previous_level = -1
    for index, kind in enumerate(classes):
        if kind in _REMOVED:
            continue
        if levels[index] != previous_level and current:
            runs.append(current)
            current = []
        current.append(index)
        previous_level = levels[index]
    if current:
        runs.append(current)
    run_starting_at = {run[0]: run for run in runs}
    matched_pdis = set(matches.values())
    sequences: list[list[int]] = []
    for run in runs:
        if classes[run[0]] == "PDI" and run[0] in matched_pdis:
            continue
        sequence = list(run)
        while classes[sequence[-1]] in _ISOLATE_START and sequence[-1] in matches:
            following = run_starting_at.get(matches[sequence[-1]])
            if following is None:
                break
            sequence.extend(following)
        sequences.append(sequence)
    return sequences


def _resolve_levels(text: str, classes: list[str], base: int) -> list[int]:
    matches = _matching_pdis(classes)
    types = list(classes)
    levels = _explicit_levels(classes, types, base, matches)
    count = len(classes)
    kept = [index for index in range(count) if classes[index] not in _REMOVED]
    position = {index: order for order, index in enumerate(kept)}
    for sequence in _isolating_sequences(classes, levels, matches):
        level = levels[sequence[0]]
        first = position[sequence[0]]
        before = levels[kept[first - 1]] if first > 0 else base
        last = sequence[-1]
        if classes[last] in _ISOLATE_START and last in matches:
            after = base
        elif classes[last] in _ISOLATE_START:
            after = base
        else:
            order = position[last]
            after = levels[kept[order + 1]] if order + 1 < len(kept) else base
        sos = "R" if max(level, before) & 1 else "L"
        eos = "R" if max(level, after) & 1 else "L"
        _resolve_sequence(text, classes, types, sequence, level, sos, eos)
    for index in range(count):
        kind = types[index]
        level = levels[index]
        if classes[index] in _REMOVED:
            continue
        if level & 1:
            if kind in ("L", "EN", "AN"):
                levels[index] = level + 1
        elif kind == "R":
            levels[index] = level + 1
        elif kind in ("AN", "EN"):
            levels[index] = level + 2
    previous = base
    for index in range(count):
        if classes[index] in _REMOVED:
            levels[index] = previous
        else:
            previous = levels[index]
    return levels


def _resolve_sequence(
    text: str,
    classes: list[str],
    types: list[str],
    sequence: list[int],
    level: int,
    sos: str,
    eos: str,
) -> None:
    """Rules W1-W7, N0-N2 for one isolating run sequence."""
    seq = [types[index] for index in sequence]
    size = len(seq)
    # W1
    previous = sos
    for i in range(size):
        if seq[i] == "NSM":
            seq[i] = "ON" if previous in ("LRI", "RLI", "FSI", "PDI") else previous
        previous = seq[i]
    # W2, W3
    strong = sos
    for i in range(size):
        kind = seq[i]
        if kind == "EN" and strong == "AL":
            seq[i] = "AN"
        elif kind in ("L", "R", "AL"):
            strong = kind
    for i in range(size):
        if seq[i] == "AL":
            seq[i] = "R"
    # W4
    for i in range(1, size - 1):
        kind = seq[i]
        if kind == "ES" and seq[i - 1] == "EN" and seq[i + 1] == "EN":
            seq[i] = "EN"
        elif kind == "CS" and seq[i - 1] == seq[i + 1] and seq[i - 1] in ("EN", "AN"):
            seq[i] = seq[i - 1]
    # W5
    i = 0
    while i < size:
        if seq[i] == "ET":
            end = i
            while end < size and seq[end] == "ET":
                end += 1
            if (i > 0 and seq[i - 1] == "EN") or (end < size and seq[end] == "EN"):
                for j in range(i, end):
                    seq[j] = "EN"
            i = end
        else:
            i += 1
    # W6
    for i in range(size):
        if seq[i] in ("ES", "ET", "CS"):
            seq[i] = "ON"
    # W7
    strong = sos
    for i in range(size):
        kind = seq[i]
        if kind == "EN" and strong == "L":
            seq[i] = "L"
        elif kind in ("L", "R"):
            strong = kind
    embedding = "R" if level & 1 else "L"
    _resolve_brackets(text, classes, sequence, seq, sos, embedding)
    # N1, N2
    i = 0
    while i < size:
        if seq[i] in _NEUTRAL:
            end = i
            while end < size and seq[end] in _NEUTRAL:
                end += 1
            lead = sos if i == 0 else seq[i - 1]
            trail = eos if end == size else seq[end]
            lead = "R" if lead in ("R", "EN", "AN") else lead
            trail = "R" if trail in ("R", "EN", "AN") else trail
            value = lead if lead == trail else embedding
            for j in range(i, end):
                seq[j] = value
            i = end
        else:
            i += 1
    for offset, index in enumerate(sequence):
        types[index] = seq[offset]


def _strong_of(kind: str) -> str | None:
    if kind == "L":
        return "L"
    if kind in ("R", "AL", "EN", "AN"):
        return "R"
    return None


def _resolve_brackets(
    text: str,
    classes: list[str],
    sequence: list[int],
    seq: list[str],
    sos: str,
    embedding: str,
) -> None:
    """Rule N0: paired brackets take the direction of their content or context."""
    pairs: list[tuple[int, int]] = []
    stack: list[tuple[str, int]] = []
    for offset, index in enumerate(sequence):
        if seq[offset] != "ON":
            continue
        char = _CANONICAL.get(text[index], text[index])
        if char in _OPENING:
            if len(stack) == 63:
                break
            stack.append((_OPENING[char], offset))
        elif char in _CLOSING:
            for depth in range(len(stack) - 1, -1, -1):
                if stack[depth][0] == char:
                    pairs.append((stack[depth][1], offset))
                    del stack[depth:]
                    break
    if not pairs:
        return
    pairs.sort()
    opposite = "L" if embedding == "R" else "R"
    for opening, closing in pairs:
        found_opposite = False
        resolved: str | None = None
        for offset in range(opening + 1, closing):
            strong = _strong_of(seq[offset])
            if strong == embedding:
                resolved = embedding
                break
            if strong == opposite:
                found_opposite = True
        if resolved is None and found_opposite:
            context = sos
            for offset in range(opening - 1, -1, -1):
                strong = _strong_of(seq[offset])
                if strong:
                    context = strong
                    break
            resolved = opposite if context == opposite else embedding
        if resolved is None:
            continue
        for offset in (opening, closing):
            seq[offset] = resolved
            follow = offset + 1
            while follow < len(seq) and classes[sequence[follow]] == "NSM":
                seq[follow] = resolved
                follow += 1


def visual_order(levels: list[int]) -> list[int]:
    """Rule L2: indices of ``levels`` in visual (left-to-right) order."""
    order = list(range(len(levels)))
    if not levels:
        return order
    highest = max(levels)
    lowest_odd = min(level for level in levels) | 1
    for level in range(highest, lowest_odd - 1, -1):
        i = 0
        count = len(levels)
        while i < count:
            if levels[order[i]] >= level:
                end = i
                while end < count and levels[order[end]] >= level:
                    end += 1
                order[i:end] = order[i:end][::-1]
                i = end
            else:
                i += 1
    return order
