"""Preview or remove completed, unchanged outputs in known disposable locations."""

from __future__ import annotations

import argparse
import shutil
import time
from pathlib import Path

from lib.build.paths import Inventory, check_directory, inventory, verify_completed
from lib.paths import ROOT

CATEGORIES = {
    "packages": ("dist",),
    "qa": (
        "build/visual-qa/full",
        "build/release/visual-qa",
        "build/release/visual-qa-smoke",
        "build/release/studio-project",
    ),
    "cache": (".pytest_cache", ".ruff_cache"),
}


def cache_inventory(path: Path) -> Inventory:
    result = inventory(path)
    tag = path / "CACHEDIR.TAG"
    if not tag.is_file() or not tag.read_bytes().startswith(
        b"Signature: 8a477f597d28d172789f06886806bc55"
    ):
        raise ValueError("missing cache signature")
    pytest = path.name == ".pytest_cache"
    sentinel = (
        "# Created by pytest automatically." if pytest else "# Automatically created by ruff."
    )
    if (path / ".gitignore").read_text(encoding="utf-8").splitlines() != [sentinel, "*"]:
        raise ValueError("unrecognized cache producer")
    for entry in path.rglob("*"):
        name = entry.relative_to(path).as_posix()
        if name in {"CACHEDIR.TAG", ".gitignore"}:
            continue
        if pytest:
            if name in {"v", "v/cache"} and entry.is_dir():
                continue
            if (
                name in {"README.md", "v/cache/lastfailed", "v/cache/nodeids", "v/cache/stepwise"}
                and entry.is_file()
            ):
                continue
        else:
            version = name.split("/")[0].split(".")
            if len(version) == 3 and all(part.isdecimal() for part in version):
                if entry.parent == path and entry.is_dir():
                    continue
                if entry.parent.parent == path and entry.name.isdecimal() and entry.is_file():
                    continue
        raise ValueError(f"unrecognized cache entry: {name}")
    return result


def main(argv: list[str] | None = None, *, root: Path = ROOT) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="preview only (default)")
    mode.add_argument("--apply", action="store_true", help="remove eligible directories")
    parser.add_argument(
        "--category",
        action="append",
        choices=CATEGORIES,
        help="repeat to select multiple categories",
    )
    parser.add_argument(
        "--older-than",
        type=int,
        default=14,
        metavar="DAYS",
        help="retain newer entries (default 14 days, 0 disables the age filter)",
    )
    args = parser.parse_args(argv)
    if args.older_than < 0:
        parser.error("--older-than must be non-negative")
    if args.apply and not args.category:
        parser.error("--apply needs an explicit --category")
    cutoff = time.time() - args.older_than * 86400
    total = 0
    failures = 0
    for category in dict.fromkeys(args.category or CATEGORIES):
        inspect = cache_inventory if category == "cache" else verify_completed
        for relative in CATEGORIES[category]:
            path = root / relative
            try:
                check_directory(path)
                if not path.exists():
                    continue
                result = inspect(path)
                if args.older_than > 0 and result.latest > cutoff:
                    print(f"KEEP {relative} (modified within {args.older_than} days)")
                    continue
                reason = (
                    "recognized tool cache" if category == "cache" else "unchanged build inventory"
                )
                if args.apply:
                    if inspect(path) != result:
                        raise ValueError("changed during cleanup")
                    shutil.rmtree(path)
                total += result.size
                print(
                    f"{'REMOVED' if args.apply else 'WOULD REMOVE'} {relative} ({result.size} bytes, {reason})"
                )
            except (OSError, ValueError) as exc:
                print(f"SKIP {relative} ({exc})")
                failures += 1
    print(f"{'Removed' if args.apply else 'Eligible'} logical bytes: {total}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
