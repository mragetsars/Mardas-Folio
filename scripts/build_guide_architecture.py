#!/usr/bin/env python3
"""Render a PNG preview of the self-contained guide diagram SVG in Chromium."""

from __future__ import annotations

import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "assets" / "guides" / "architecture.svg"
DEFAULT_OUTPUT = ROOT / "docs" / "guides" / "images" / "architecture.png"
WIDTH = 1200
HEIGHT = 600


def build_architecture(source: Path = DEFAULT_SOURCE, output: Path = DEFAULT_OUTPUT) -> Path:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:  # pragma: no cover - dependency is declared
        raise SystemExit("Playwright is required to render the diagram") from exc

    source = source.expanduser().resolve(strict=True)
    output = output.expanduser().resolve(strict=False)
    output.parent.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            page = browser.new_page(
                viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1
            )
            page.goto(source.as_uri())
            page.screenshot(
                path=str(output),
                clip={"x": 0, "y": 0, "width": WIDTH, "height": HEIGHT},
            )
        finally:
            browser.close()
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args(argv)
    written = build_architecture(args.source, args.output)
    print(f"Guide architecture diagram written: {written}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
