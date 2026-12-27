#!/usr/bin/env python3
"""Render a PNG preview of the self-contained repository banner SVG in Chromium."""

from __future__ import annotations

import argparse
from pathlib import Path

from lib.build.artwork import render_svg
from lib.paths import ROOT

DEFAULT_SOURCE = ROOT / "assets" / "readme" / "mardas-folio.svg"
DEFAULT_OUTPUT = ROOT / "assets" / "readme" / "mardas-folio.png"
WIDTH = 1200
HEIGHT = 400


def build_banner(source: Path = DEFAULT_SOURCE, output: Path = DEFAULT_OUTPUT) -> Path:
    return render_svg(source, output, width=WIDTH, height=HEIGHT)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args(argv)
    written = build_banner(args.source, args.output)
    print(f"README banner written: {written}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
