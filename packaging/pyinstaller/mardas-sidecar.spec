# -*- mode: python ; coding: utf-8 -*-
from __future__ import annotations

import os
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, copy_metadata

project_root = Path(os.environ["MARDAS_PROJECT_ROOT"]).resolve()
entrypoint = project_root / "packaging" / "pyinstaller" / "entrypoint.py"

# Use assets from the same checkout as the modules being frozen. Collecting
# by package name may resolve an older installation in the build environment.
assets = project_root / "src" / "mardas_folio" / "assets"
# The typesetter's fonts are .ttf and .otf files listed in fonts/fonts.json.
asset_suffixes = {".css", ".png", ".svg", ".html", ".js", ".json", ".ttf", ".otf", ".txt", ".md"}
datas = [
    (str(path), str(Path("mardas_folio/assets") / path.relative_to(assets).parent))
    for path in sorted(assets.rglob("*"))
    if not path.is_symlink()
    and path.is_file()
    and path.suffix in asset_suffixes
    and not any(part.startswith(".") for part in path.relative_to(assets).parts)
    and (path.suffix != ".md" or path.relative_to(assets).as_posix() == "mathjax/NOTICE.md")
]
datas += copy_metadata("mardas-folio")
binaries = []
for package in ("pypdfium2", "pypdfium2_raw"):
    datas += collect_data_files(package)
    binaries += collect_dynamic_libs(package)
datas += copy_metadata("pypdfium2")

license_path = project_root / "LICENSE"
if license_path.is_file():
    datas.append((str(license_path), "."))

a = Analysis(
    [str(entrypoint)],
    pathex=[str(project_root / "src")],
    binaries=binaries,
    datas=datas,
    hiddenimports=[],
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
        # Earlier releases printed through a browser; the native typesetter needs none.
        "playwright",
        "greenlet",
        "pyee",
    ],
    noarchive=False,
    optimize=1,
)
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
