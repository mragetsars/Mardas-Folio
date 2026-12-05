"""Fit a résumé on one printed page without cropping, overlapping or hiding anything.

Chromium paginates exactly as the final PDF will, so the search asks it for the page count at each
candidate scale instead of estimating heights. The scale shrinks type and spacing together
(``--resume-scale`` on ``.folio-resume``) and stops at a readable minimum: when the content still
needs a second page there, the result says so and the pages flow normally.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from playwright.sync_api import Page

# The smallest printed text is the contact/detail line (0.92 em of the base size), and that is
# what must stay readable; the body text is then never smaller than MIN_FONT_PT / 0.92.
MIN_FONT_PT = 8.0
SMALLEST_TEXT_RATIO = 0.92
_STEPS = 6

_SET_SCALE = """(scale) => {
  const root = document.querySelector('.folio-resume');
  if (!root) return 0;
  root.style.setProperty('--resume-scale', String(scale));
  return parseFloat(getComputedStyle(root).fontSize) * 0.75;
}"""


@dataclass(frozen=True, slots=True)
class FitOutcome:
    """The scale the page was left at and how many pages it prints on at that scale."""

    scale: float
    pages: int
    base_pt: float

    @property
    def fits(self) -> bool:
        return self.pages <= 1

    @property
    def font_pt(self) -> float:
        return round(self.base_pt * self.scale, 2)


def fit_to_one_page(page: Page, count_pages: Callable[[], int]) -> FitOutcome:
    """Leave ``--resume-scale`` at the largest scale that prints on one page, or at the floor."""
    base_pt = float(page.evaluate(_SET_SCALE, 1.0) or 0)
    pages = count_pages()
    if pages <= 1 or base_pt <= 0:
        return FitOutcome(1.0, pages, base_pt)
    floor = min(1.0, MIN_FONT_PT / (base_pt * SMALLEST_TEXT_RATIO))
    page.evaluate(_SET_SCALE, floor)
    floor_pages = count_pages()
    if floor_pages > 1:
        return FitOutcome(floor, floor_pages, base_pt)
    low, high = floor, 1.0
    for _ in range(_STEPS):
        middle = (low + high) / 2
        page.evaluate(_SET_SCALE, middle)
        if count_pages() <= 1:
            low = middle
        else:
            high = middle
    # Keep the exact tested scale. Rounding up can move a boundary line to another page.
    page.evaluate(_SET_SCALE, low)
    return FitOutcome(low, 1, base_pt)
