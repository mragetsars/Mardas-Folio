#!/usr/bin/env python3
"""Build every logo and native icon from the canonical Folio mark.

Edit mardas-folio-mark.svg, then run this script. The app tile, white
variants, transparent PNGs, guide copy and desktop icons share its geometry.
Repository illustrations have their own SVG sources and Chromium builders.
"""

from __future__ import annotations

import copy
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

from generate_desktop_icons import generate

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src/mardas_folio/assets"
TILE_INK = "#00B8A9"
WHITE = "#FFFFFF"
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)


def _svg(mark: ET.Element, *, title: str, tile: bool = False) -> str:
    drawing = ET.Element(
        f"{{{SVG}}}svg",
        {
            "width": "1024",
            "height": "1024",
            "viewBox": "0 0 1024 1024",
            "role": "img",
            "aria-labelledby": "brand-title",
        },
    )
    ET.SubElement(drawing, f"{{{SVG}}}title", {"id": "brand-title"}).text = title
    glyph = copy.deepcopy(mark)
    if tile:
        # Match the reference tile at 256 px: a 4 px rim, 56 px outer radius
        # and a 190 px tall mark centred on the original Illustrator artboard.
        defs = ET.SubElement(drawing, f"{{{SVG}}}defs")
        for name, top, bottom in (
            ("rim", "#393640", "#29282C"),
            ("surface", "#1B1824", "#09080D"),
        ):
            gradient = ET.SubElement(defs, f"{{{SVG}}}linearGradient", id=name, x2="0", y2="1")
            ET.SubElement(gradient, f"{{{SVG}}}stop", offset="0", **{"stop-color": top})
            ET.SubElement(gradient, f"{{{SVG}}}stop", offset="1", **{"stop-color": bottom})
        ET.SubElement(
            drawing,
            f"{{{SVG}}}rect",
            {
                "x": "8",
                "y": "8",
                "width": "1008",
                "height": "1008",
                "rx": "216",
                "fill": "url(#surface)",
                "stroke": "url(#rim)",
                "stroke-width": "16",
            },
        )
        glyph.set("transform", "translate(512 512) scale(0.855) translate(-512 -512)")
        glyph.set("fill", TILE_INK)
    drawing.append(glyph)
    ET.indent(drawing, space="  ")
    return ET.tostring(drawing, encoding="unicode") + "\n"


def build() -> None:
    import cairosvg

    source = ASSETS / "mardas-folio-mark.svg"
    root = ET.parse(source).getroot()
    mark = root.find(f"{{{SVG}}}path[@id='folio-mark']")
    if mark is None or root.get("viewBox") != "0 0 1024 1024":
        raise ValueError("Expected folio-mark on a 1024 × 1024 artboard")
    white = copy.deepcopy(mark)
    white.set("fill", WHITE)
    for filename, title, variant, tile in (
        ("mardas-folio-mark-white.svg", "Mardas Folio", white, False),
        ("mardas-folio-mark-gui-mask.svg", "Mardas Folio white mark mask", white, False),
        ("mardas-folio-app-icon.svg", "Mardas Folio", mark, True),
    ):
        (ASSETS / filename).write_text(_svg(variant, title=title, tile=tile), encoding="utf-8")
    for name, svg in (
        ("mardas-folio-logo.png", source),
        ("mardas-folio-logo-white.png", ASSETS / "mardas-folio-mark-white.svg"),
    ):
        cairosvg.svg2png(
            url=str(svg), write_to=str(ASSETS / name), output_width=768, output_height=768
        )
    shutil.copyfile(ASSETS / "mardas-folio-logo.png", ROOT / "docs/guides/images/logo.png")
    shutil.copyfile(
        ASSETS / "mardas-folio-app-icon.svg", ROOT / "apps/desktop/frontend/assets/app-icon.svg"
    )
    shutil.copyfile(
        ASSETS / "mardas-folio-app-icon.svg",
        ROOT / "apps/desktop/frontend/assets/workspace-mark.svg",
    )
    generate()


if __name__ == "__main__":
    build()
    print("Brand assets generated from the canonical Folio mark")
