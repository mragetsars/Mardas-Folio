#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import re
import stat
import sys
from pathlib import Path

from lib.versions import PRODUCT_VERSION

MIN_INSTALLER_BYTES = 1024 * 1024
MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024
_NAME_RE = re.compile(
    rf"^Mardas-Folio-(?P<version>{PRODUCT_VERSION})-windows-(?P<arch>[^-]+)-setup\.exe$"
)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_installer(path: Path, *, expected_version: str) -> dict[str, object]:
    candidate = path.expanduser()
    metadata = candidate.lstat()
    if stat.S_ISLNK(metadata.st_mode) or not stat.S_ISREG(metadata.st_mode):
        raise ValueError(f"Desktop installer is missing or unsafe: {candidate}")
    path = candidate.resolve(strict=True)
    match = _NAME_RE.fullmatch(path.name)
    if match is None or match.group("version") != expected_version:
        raise ValueError("Desktop installer filename or version is invalid")
    size = path.stat().st_size
    if size < MIN_INSTALLER_BYTES or size > MAX_INSTALLER_BYTES:
        raise ValueError(f"Desktop installer size is outside the allowed range: {size}")
    with path.open("rb") as handle:
        if handle.read(2) != b"MZ":
            raise ValueError("Desktop installer does not contain a Windows PE header")
    return {
        "schema_version": 1,
        "product": "Mardas Folio Windows installer",
        "version": expected_version,
        "platform": "windows",
        "architecture": match.group("arch"),
        "name": path.name,
        "size": size,
        "sha256": sha256(path),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify a Mardas Folio NSIS installer")
    parser.add_argument("installer", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        payload = verify_installer(args.installer, expected_version=args.version)
    except (OSError, ValueError) as exc:
        print(f"Desktop installer verification failed: {exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print(f"Desktop installer verified: {args.installer.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
