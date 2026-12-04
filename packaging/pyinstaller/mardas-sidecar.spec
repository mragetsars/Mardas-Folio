# -*- mode: python ; coding: utf-8 -*-
from __future__ import annotations

import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_dynamic_libs, copy_metadata

project_root = Path(os.environ["MARDAS_PROJECT_ROOT"]).resolve()
entrypoint = project_root / "packaging" / "pyinstaller" / "entrypoint.py"

sys.path.insert(0, str(project_root / "scripts"))
from chromium_payload import chromium_datas, is_driver_tooling, payload_summary  # noqa: E402

# Use assets from the same checkout as the modules being frozen. Collecting
# by package name may resolve an older installation in the build environment.
assets = project_root / "src" / "mardas_folio" / "assets"
asset_suffixes = {".css", ".png", ".svg", ".html", ".js", ".ttf", ".txt", ".md"}
datas = [
    (str(path), str(Path("mardas_folio/assets") / path.relative_to(assets).parent))
    for path in sorted(assets.rglob("*"))
    if path.is_file() and path.suffix in asset_suffixes
]
datas += copy_metadata("mardas-folio")
playwright_datas, playwright_binaries, playwright_hiddenimports = collect_all("playwright")
datas += playwright_datas
binaries = list(playwright_binaries)
hiddenimports = list(playwright_hiddenimports)
for package in ("pypdfium2", "pypdfium2_raw"):
    datas += collect_data_files(package)
    binaries += collect_dynamic_libs(package)
datas += copy_metadata("pypdfium2")

chromium_source = os.environ.get("MARDAS_CHROMIUM_SOURCE")
if chromium_source:
    browser_root = Path(chromium_source).resolve()
    if not browser_root.is_dir():
        raise SystemExit(f"MARDAS_CHROMIUM_SOURCE is not a directory: {browser_root}")
    # Copy the payload file by file rather than wholesale: the browser ships a
    # translated UI this engine never displays and GPU backends it launches
    # with --disable-gpu, together about a quarter of the download.
    summary = payload_summary(browser_root)
    saved = summary["total_bytes"] - summary["kept_bytes"]
    print(
        f"Chromium payload: {summary['total_bytes'] / 1e6:.1f} MB"
        f" -> {summary['kept_bytes'] / 1e6:.1f} MB"
        f" (dropped {summary['total_files'] - summary['kept_files']} files,"
        f" {saved / 1e6:.1f} MB)"
    )
    datas.extend(chromium_datas(browser_root))

license_path = project_root / "LICENSE"
if license_path.is_file():
    datas.append((str(license_path), "."))

a = Analysis(
    [str(entrypoint)],
    pathex=[str(project_root / "src")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    # PDF preview encodes PDFium's RGB bitmap directly. Neither the PDF writer
    # nor the preview needs the optional Pillow integration.
    #
    # The rest never had a caller; they are listed so a transitive import
    # cannot quietly pull a GUI toolkit or the standard library's test corpus
    # into a published installer.
    excludes=[
        "PIL",
        # Optional accelerators that no code path asks for: Beautiful Soup runs on
        # html.parser (see markdown.py) and PDFium output is encoded without NumPy.
        # A build machine that happens to have them installed would otherwise
        # ship them, which the 2.1.0 Windows runtime did (about 34 MB).
        "numpy",
        "lxml",
        "tkinter",
        "test",
        "unittest",
        "pydoc_data",
        "lib2to3",
        "idlelib",
        "pytest",
        "_pytest",
    ],
    noarchive=False,
    optimize=1,
)
# The driver's trace viewer, recorder, reports and type declarations are
# developer tools the engine never loads (see chromium_payload.py). Filter the
# analysed data rather than the spec's own list: PyInstaller's Playwright hook
# collects the driver as well.
driver_tooling = [entry for entry in a.datas if is_driver_tooling(entry[1])]
print(
    f"Playwright driver tooling: dropped {len(driver_tooling)} files,"
    f" {sum(Path(entry[1]).stat().st_size for entry in driver_tooling) / 1e6:.1f} MB"
)
a.datas = [entry for entry in a.datas if not is_driver_tooling(entry[1])]
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="mardas-sidecar",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="mardas-sidecar",
)
