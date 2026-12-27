"""Raster previews of repository and guide vector artwork."""

from __future__ import annotations

from pathlib import Path


def render_svg(source: Path, output: Path, *, width: int, height: int) -> Path:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:  # pragma: no cover - dependency is declared
        raise SystemExit("Playwright is required to render the SVG preview") from exc

    source = source.expanduser().resolve(strict=True)
    output = output.expanduser().resolve(strict=False)
    if output == source:
        raise ValueError("The PNG preview must have its own destination")
    output.parent.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            viewport = {"width": width, "height": height}
            page = browser.new_page(viewport=viewport, device_scale_factor=1)
            page.goto(source.as_uri())
            page.screenshot(path=str(output), clip={"x": 0, "y": 0, **viewport})
        finally:
            browser.close()
    return output
