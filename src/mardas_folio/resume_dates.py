"""Compare résumé dates at the precision the author supplied."""

from __future__ import annotations

from calendar import monthrange
from collections import deque
from datetime import date
from heapq import heappop, heappush

# Borkowski, The Persian calendar for 3000 years (1996), §§1–3. The 33-year cycle is
# documented for 1178–1634 SH, with the earliest possible later discrepancy in 2124 CE.
# Stop before that boundary, including the end of the last supported Solar Hijri year.
# https://www.astro.uni.torun.pl/~kb/Papers/EMP/PersianC-EMP.htm
SOLAR_HIJRI_FIRST_YEAR = 1178
SOLAR_HIJRI_LAST_YEAR = 1501
_SOLAR_LEAP_REMAINDERS = (1, 5, 9, 13, 17, 22, 26, 30)
_SOLAR_ANCHOR_YEAR = 1375
_SOLAR_ANCHOR = date(1996, 3, 20).toordinal()

# Month names a reader expects on a résumé, by the language it is printed in and the calendar
# its dates were written in.
_MONTHS = {
    ("en", "gregorian"): (
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ),
    ("en", "persian"): (
        "Farvardin", "Ordibehesht", "Khordad", "Tir", "Mordad", "Shahrivar",
        "Mehr", "Aban", "Azar", "Dey", "Bahman", "Esfand",
    ),
    ("fa", "gregorian"): (
        "ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن",
        "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر",
    ),
    ("fa", "persian"): (
        "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
        "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
    ),
}  # fmt: skip
_PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def display_date(value: str, calendar: str, *, persian: bool) -> str:
    """A validated partial date as a reader writes it, at the precision the author gave.

    ``2015`` stays a year, ``2015-09`` becomes "Sep 2015" and ``2015-09-01`` "1 Sep 2015";
    a Persian résumé names the month in Persian and prints Persian digits. Any other text is
    returned unchanged.
    """
    parts = value.split("-")
    if not 1 <= len(parts) <= 3 or not all(part.isdigit() for part in parts):
        return value
    months = _MONTHS[
        ("fa" if persian else "en", "persian" if calendar == "persian" else "gregorian")
    ]
    year = str(int(parts[0]))
    words = [year]
    if len(parts) >= 2 and 1 <= int(parts[1]) <= 12:
        words.insert(0, months[int(parts[1]) - 1])
        if len(parts) == 3:
            words.insert(0, str(int(parts[2])))
    text = " ".join(words)
    return text.translate(_PERSIAN_DIGITS) if persian else text


def _leaps_before(year: int) -> int:
    cycles, remainder = divmod(year, 33)
    return cycles * len(_SOLAR_LEAP_REMAINDERS) + sum(
        leap < remainder for leap in _SOLAR_LEAP_REMAINDERS
    )


def solar_hijri_supported(year: int) -> bool:
    return SOLAR_HIJRI_FIRST_YEAR <= year <= SOLAR_HIJRI_LAST_YEAR


def solar_hijri_month_days(year: int, month: int) -> int:
    if month <= 6:
        return 31
    if month < 12 or not solar_hijri_supported(year):
        # Older native sources allowed a possible Esfand 30 in years outside verified conversion.
        return 30
    return 30 if year % 33 in _SOLAR_LEAP_REMAINDERS else 29


def date_interval(value: str, calendar: str) -> tuple[int, int]:
    """Return inclusive ordinal bounds for a validated, convertible partial date."""
    parts = [int(part) for part in value.split("-")]
    year = parts[0]
    month = parts[1] if len(parts) >= 2 else 1
    last_month = 12 if len(parts) == 1 else month
    if calendar == "persian":
        anchor = (
            _SOLAR_ANCHOR
            + 365 * (year - _SOLAR_ANCHOR_YEAR)
            + _leaps_before(year)
            - _leaps_before(_SOLAR_ANCHOR_YEAR)
        )

        def month_start(index: int) -> int:
            return anchor + (index - 1) * 31 - max(index - 7, 0)

        if len(parts) == 3:
            day = month_start(month) + parts[2] - 1
            return day, day
        return month_start(month), month_start(last_month) + solar_hijri_month_days(
            year, last_month
        ) - 1
    if len(parts) == 3:
        day = date(year, month, parts[2]).toordinal()
        return day, day
    return date(year, month, 1).toordinal(), date(
        year, last_month, monthrange(year, last_month)[1]
    ).toordinal()


def order_intervals(intervals: list[tuple[int, int, int]], *, reverse: bool) -> list[int]:
    """Stable order where one entry is earlier only if its entire interval is earlier."""
    if reverse:
        intervals = [(-end, -start, index) for start, end, index in intervals]
    starts = deque(sorted(intervals))
    eligible: list[int] = []
    seen: set[int] = set()
    order: list[int] = []
    for end, earliest_end_index in sorted((end, index) for _, end, index in intervals):
        # An entry can go next if no remaining entry ends before its earliest possible day.
        # Source position breaks ties between eligible entries. This also handles a wide interval
        # that overlaps two otherwise disjoint entries without hiding their known order.
        while starts and starts[0][0] <= end:
            heappush(eligible, starts.popleft()[2])
        while earliest_end_index not in seen:
            index = heappop(eligible)
            order.append(index)
            seen.add(index)
    return order
