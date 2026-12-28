#!/usr/bin/env python3
"""Advance all application version declarations as one checked change."""

from __future__ import annotations

import argparse
import json
import os
import plistlib
import re
import shutil
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path

from check_version_consistency import CHANGELOG, FILES, GUIDES, check_versions, guide_status
from packaging.version import Version

from lib.paths import ROOT
from lib.versions import PENDING_NOTES, macos_versions, python_version, validate_version


def updated(name: str, text: str, old: str, new: str, day: date, notes: str) -> str:
    if name == CHANGELOG:
        first = text.index(f"## {old} - ")
        return text[:first] + f"## {new} - {day}\n\n{notes}\n\n" + text[first:]
    if name.endswith(".json"):
        payload = json.loads(text)
        payload["version"] = new
        if name.endswith("package-lock.json"):
            payload["packages"][""]["version"] = new
        # Keep formatting and all dependency records byte-for-byte intact.
        result = re.sub(
            rf'("version"\s*:\s*"){re.escape(old)}"',
            rf'\g<1>{new}"',
            text,
            count=2 if name.endswith("package-lock.json") else 1,
        )
        if json.loads(result) != payload:
            raise ValueError(f"{name}: could not isolate application version fields")
        return result
    if name.endswith(".plist"):
        plist = plistlib.loads(text.encode())
        plist.update(macos_versions(new))
        return plistlib.dumps(plist, sort_keys=False).decode()
    if name == "README.md":
        text = text.replace(
            "Version-v" + old.replace("-", "--") + "-", "Version-v" + new.replace("-", "--") + "-"
        )
    if name in GUIDES:
        front, separator, body = text.partition("\n---")
        front = front.replace(f'status: "{guide_status(old)}"', f'status: "{guide_status(new)}"')
        text = front + separator + body
        text = text.replace(f'version: "{old}"', f'version: "{new}"')
        text = re.sub(rf"(\b[Vv]ersion |نسخه ){re.escape(old)}(?![.\d-])", rf"\g<1>{new}", text)
    if name in GUIDES or name == "README.md":
        return text.replace(f"Mardas-Folio-{old}-runtime-", f"Mardas-Folio-{new}-runtime-")
    if name == "pyproject.toml":
        old, new = python_version(old), python_version(new)
        prefix = r'^\[project\]\nname = "mardas-folio"\nversion'
    elif name.endswith("Cargo.toml"):
        prefix = r'^\[package\]\nname = "mardas-folio"\nversion'
    elif name.endswith("Cargo.lock"):
        prefix = r'^\[\[package\]\]\nname = "mardas-folio"\nversion'
    else:
        prefix = r"^__version__"
    new_text, count = re.subn(
        rf'({prefix} = "){re.escape(old)}"$', rf'\g<1>{new}"', text, flags=re.MULTILINE
    )
    if count != 1:
        raise ValueError(f"{name}: expected one application declaration, found {count}")
    return new_text


def bump(
    root: Path, new: str, *, day: date, notes: str = PENDING_NOTES, dry_run: bool = False
) -> list[str]:
    validate_version(new)
    root = root.resolve(strict=True)
    if not notes.strip() or re.search(r"^## ", notes, re.MULTILINE):
        raise ValueError("Supply a non-empty changelog body without version headings")
    for name in FILES:
        path = root / name
        if path.resolve(strict=True) != path or not path.is_file():
            raise ValueError(f"Unsafe version target: {name}")
    old = check_versions(root)
    if Version(new) <= Version(old):
        raise ValueError(f"New version {new} must be greater than {old}")
    changes = {}
    for name in FILES:
        original = (root / name).read_bytes()
        text = original.decode("utf-8").replace("\r\n", "\n")
        result = updated(name, text, old, new, day, notes.strip())
        if b"\r\n" in original:
            result = result.replace("\n", "\r\n")
        changes[name] = (original, result.encode("utf-8"))
    if dry_run:
        return list(changes)

    # Stage and verify the entire set before the first replacement. Keep originals
    # on the same filesystem so a failed write can roll back with atomic renames.
    stage = Path(tempfile.mkdtemp(dir=root, prefix=".folio-version-"))
    recover = False
    try:
        pending = stage / "pending"
        backup = stage / "original"
        for name, (before, after) in changes.items():
            for folder, content in ((pending, after), (backup, before)):
                destination = folder / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(content)
                shutil.copymode(root / name, destination)
        check_versions(pending)
        written = []
        try:
            for name, (before, _) in changes.items():
                target = root / name
                if target.resolve(strict=True) != target or target.read_bytes() != before:
                    raise ValueError(f"File changed while preparing update: {name}")
                os.replace(pending / name, target)
                written.append(name)
            check_versions(root)
        except BaseException:
            for name in reversed(written):
                try:
                    os.replace(backup / name, root / name)
                except OSError:
                    recover = True
            if recover:
                raise OSError(f"Incomplete rollback. Recover remaining originals from {backup}")
            raise
    finally:
        if not recover:
            shutil.rmtree(stage)
    return list(changes)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="Product SemVer, e.g. 1.0.0-rc.1")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--date", type=date.fromisoformat, default=datetime.now(timezone.utc).date()
    )
    parser.add_argument("--notes-file", type=Path, help="Reviewed Markdown body for this milestone")
    args = parser.parse_args()
    try:
        notes = args.notes_file.read_text(encoding="utf-8") if args.notes_file else PENDING_NOTES
        old = check_versions(ROOT)
        names = bump(ROOT, args.version, day=args.date, notes=notes, dry_run=args.dry_run)
    except (ValueError, KeyError, TypeError, OSError) as exc:
        parser.error(str(exc))
    action = "Would update" if args.dry_run else "Updated"
    print(f"{action} {old} -> {args.version} (Python {python_version(args.version)})")
    print("\n".join(f"  {name}" for name in names))
    if notes == PENDING_NOTES:
        print("Complete the new changelog section before tagging.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
