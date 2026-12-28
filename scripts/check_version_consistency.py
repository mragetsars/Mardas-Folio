#!/usr/bin/env python3
"""Check all product version declarations and print the canonical SemVer."""

from __future__ import annotations

import argparse
import json
import plistlib
import re
import sys
from datetime import date
from importlib import metadata
from pathlib import Path

from packaging.version import Version

from lib.paths import ROOT
from lib.versions import (
    PRODUCT_VERSION,
    macos_versions,
    project_version,
    python_version,
)

if sys.version_info >= (3, 11):
    import tomllib
else:
    import tomli as tomllib

TAURI = "apps/desktop/src-tauri"
CHANGELOG = "docs/CHANGELOG.md"
GUIDES = ("docs/guides/GUIDE.en.md", "docs/guides/GUIDE.fa.md")
FILES = (
    "src/mardas_folio/__init__.py",
    "pyproject.toml",
    "apps/desktop/package.json",
    "apps/desktop/package-lock.json",
    f"{TAURI}/tauri.conf.json",
    f"{TAURI}/Cargo.toml",
    f"{TAURI}/Cargo.lock",
    f"{TAURI}/Info.plist",
    "README.md",
    *GUIDES,
    CHANGELOG,
)


def changelog_versions(text: str) -> list[str]:
    versions = []
    for heading in re.findall(r"^## (.+)$", text, re.MULTILINE):
        match = re.fullmatch(rf"({PRODUCT_VERSION}) - ([0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}})", heading)
        if not match:
            raise ValueError(f"Invalid changelog heading {heading!r}")
        date.fromisoformat(match[2])
        versions.append(match[1])
    if not versions or versions != sorted(set(versions), key=Version, reverse=True):
        raise ValueError("Changelog versions must be unique and strictly descending")
    return versions


def guide_status(version: str) -> str:
    return "Prerelease" if Version(version).is_prerelease else "Stable"


def check_versions(root: Path, *, installed: bool = False) -> str:
    version = project_version(root)
    python = python_version(version)

    def read(name: str) -> str:
        return (root / name).read_text(encoding="utf-8")

    def expect(name: str, actual: object, expected: object = version) -> None:
        if actual != expected:
            raise ValueError(f"{name}: expected {expected!r}, found {actual!r}")

    expect("pyproject.toml", tomllib.loads(read("pyproject.toml"))["project"]["version"], python)
    if installed:
        expect("installed mardas-folio", metadata.version("mardas-folio"), python)
    for name in (
        "apps/desktop/package.json",
        "apps/desktop/package-lock.json",
        f"{TAURI}/tauri.conf.json",
    ):
        payload = json.loads(read(name))
        expect(name, payload["version"])
        if name.endswith("package-lock.json"):
            expect(f"{name} root package", payload["packages"][""]["version"])
    expect("Cargo.toml", tomllib.loads(read(f"{TAURI}/Cargo.toml"))["package"]["version"])
    packages = tomllib.loads(read(f"{TAURI}/Cargo.lock"))["package"]
    expect("Cargo.lock", [p["version"] for p in packages if p["name"] == "mardas-folio"], [version])
    plist = plistlib.loads(read(f"{TAURI}/Info.plist").encode())
    for name, value in macos_versions(version).items():
        expect(name, plist[name], value)
    badge = version.replace("-", "--")
    if not re.search(rf"/badge/Version-v{re.escape(badge)}-[A-Za-z0-9]+[?)]", read("README.md")):
        raise ValueError(f"README.md: expected a version badge for {version}")
    for name in ("README.md", *GUIDES):
        text = read(name)
        paths = re.findall(r"Mardas-Folio-([^/\s]+?)-runtime-", text)
        expect(f"{name} runtime examples", set(paths), {version})
        if name in GUIDES:
            front, _, _ = text.partition("\n---")
            expect(
                f"{name} cover status",
                re.findall(r'^status: "([^"]+)"$', front, re.MULTILINE),
                [guide_status(version)],
            )
            expect(
                f"{name} front matter", text.split("\n---", 1)[0].count(f'version: "{version}"'), 1
            )
            expect(name, set(re.findall(r'^version: "([^"]+)"$', text, re.MULTILINE)), {version})
    expect(CHANGELOG, changelog_versions(read(CHANGELOG))[0])
    return version


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--installed", action="store_true", help="Also check installed Python metadata"
    )
    parser.add_argument("--tag", help="Require this exact v-prefixed tag and reviewed notes")
    args = parser.parse_args()
    try:
        version = check_versions(ROOT, installed=args.installed)
        if args.tag is not None:
            if args.tag != f"v{version}":
                raise ValueError(f"Expected tag v{version}, found {args.tag!r}")
            from extract_release_notes import extract_release_notes

            extract_release_notes((ROOT / CHANGELOG).read_text(encoding="utf-8"), version=version)
    except (ValueError, KeyError, TypeError, OSError, metadata.PackageNotFoundError) as exc:
        parser.error(str(exc))
    print(version)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
