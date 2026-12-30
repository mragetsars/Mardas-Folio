#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import zipfile
from importlib import import_module
from pathlib import Path
from typing import Iterable

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from verify_standalone_runtime import load_and_verify_manifest  # noqa: E402

from lib.build.paths import mark_output, prepare_output, validate_output  # noqa: E402
from lib.build.publish import publish_directory  # noqa: E402
from lib.build.runtime_manifest import (  # noqa: E402
    RUNTIME_FILE_TYPE,
    RUNTIME_MANIFEST_SCHEMA,
    RUNTIME_SYMLINK_TYPE,
    normalize_symlink_target,
    validate_local_symlink,
    validate_symlink_graph,
)

ROOT = SCRIPT_DIR.parent
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))
DEFAULT_BUILD_ROOT = ROOT / "build" / "standalone-runtime"
MAX_RUNTIME_FILES = 20_000


def _platform_tag() -> str:
    system = platform.system().lower() or sys.platform
    machine = (platform.machine() or "unknown").lower().replace(" ", "-")
    aliases = {"amd64": "x86_64", "x64": "x86_64", "aarch64": "arm64"}
    return f"{system}-{aliases.get(machine, machine)}"


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _iter_runtime_paths(root: Path, *, include_manifest: bool = False) -> Iterable[Path]:
    count = 0
    root_manifest = root / "runtime-manifest.json"
    for path in sorted(
        root.rglob("*"),
        key=lambda item: (item.as_posix().casefold(), item.as_posix()),
    ):
        is_root_manifest = path == root_manifest
        if not include_manifest and is_root_manifest:
            continue
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            yield path
            continue
        if not stat.S_ISREG(mode) and not stat.S_ISLNK(mode):
            raise RuntimeError(f"Runtime contains an unsupported filesystem entry: {path}")
        if not is_root_manifest:
            count += 1
            if count > MAX_RUNTIME_FILES:
                raise RuntimeError(f"Runtime contains more than {MAX_RUNTIME_FILES} entries.")
        yield path


def _write_manifest(runtime_dir: Path) -> Path:
    from mardas_folio import __version__
    from mardas_folio.application import ENGINE_API_VERSION
    from mardas_folio.protocol import PROTOCOL_NAME, PROTOCOL_VERSION

    entries: list[dict[str, object]] = []
    symlinks: dict[str, str] = {}
    directories: list[str] = []
    for path in _iter_runtime_paths(runtime_dir):
        relative = path.relative_to(runtime_dir).as_posix()
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            directories.append(relative)
        elif stat.S_ISLNK(mode):
            target = validate_local_symlink(runtime_dir, path)
            symlinks[relative] = target
            entries.append({"path": relative, "type": RUNTIME_SYMLINK_TYPE, "target": target})
        else:
            entries.append(
                {
                    "path": relative,
                    "type": RUNTIME_FILE_TYPE,
                    "size": path.lstat().st_size,
                    "sha256": _sha256(path),
                }
            )
    validate_symlink_graph(
        (str(entry["path"]) for entry in entries),
        symlinks,
        directories=directories,
    )
    manifest = {
        "schema_version": RUNTIME_MANIFEST_SCHEMA,
        "product": "Mardas Folio standalone sidecar runtime",
        "version": __version__,
        "engine_api_version": ENGINE_API_VERSION,
        "protocol": PROTOCOL_NAME,
        "protocol_version": PROTOCOL_VERSION,
        "platform": _platform_tag(),
        "python": platform.python_version(),
        "typesetter": "native",
        "files": entries,
    }
    path = runtime_dir / "runtime-manifest.json"
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def _archive_runtime(runtime_dir: Path, archive_path: Path) -> None:
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    raw_epoch = os.environ.get("SOURCE_DATE_EPOCH", "946684800")
    try:
        epoch = int(raw_epoch)
    except ValueError as exc:
        raise RuntimeError("SOURCE_DATE_EPOCH must be an integer") from exc
    # ZIP timestamps range from 1980 through 2107 and have a two-second resolution.
    epoch = min(max(epoch, 315532800), 4_354_819_198)
    date_time = time.gmtime(epoch)[:6]
    descriptor, name = tempfile.mkstemp(prefix=".mardas-runtime-archive-", dir=archive_path.parent)
    os.close(descriptor)
    temporary = Path(name)
    try:
        with zipfile.ZipFile(
            temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
        ) as archive:
            for path in _iter_runtime_paths(runtime_dir, include_manifest=True):
                relative = path.relative_to(runtime_dir).as_posix()
                archive_name = f"{runtime_dir.name}/{relative}"
                mode = path.lstat().st_mode
                if stat.S_ISDIR(mode):
                    info = zipfile.ZipInfo(f"{archive_name}/", date_time=date_time)
                    info.create_system = 3
                    info.external_attr = ((stat.S_IFDIR | 0o755) << 16) | 0x10
                    info.compress_type = zipfile.ZIP_STORED
                    archive.writestr(info, b"")
                elif stat.S_ISLNK(mode):
                    target = validate_local_symlink(runtime_dir, path)
                    info = zipfile.ZipInfo(archive_name, date_time=date_time)
                    info.create_system = 3
                    info.external_attr = (stat.S_IFLNK | 0o777) << 16
                    info.compress_type = zipfile.ZIP_STORED
                    archive.writestr(info, normalize_symlink_target(target).encode("utf-8"))
                else:
                    permissions = 0o755 if stat.S_IMODE(mode) & 0o111 else 0o644
                    info = zipfile.ZipInfo(archive_name, date_time=date_time)
                    info.create_system = 3
                    info.external_attr = (stat.S_IFREG | permissions) << 16
                    info.compress_type = zipfile.ZIP_DEFLATED
                    with path.open("rb") as source, archive.open(info, "w") as destination:
                        shutil.copyfileobj(source, destination, length=1024 * 1024)
        os.replace(temporary, archive_path)
    finally:
        temporary.unlink(missing_ok=True)


def build(args: argparse.Namespace) -> tuple[Path, Path | None]:
    try:
        import_module("PyInstaller")
    except ImportError as exc:
        raise SystemExit(
            "PyInstaller is required. Install the desktop build dependencies with "
            "`python -m pip install -e '.[desktop]'`."
        ) from exc

    build_root = prepare_output(args.build_root, workspace=ROOT, clean=args.clean)
    dist_root = build_root / "dist"
    work_root = build_root / "work"
    dist_root.mkdir(parents=True, exist_ok=True)
    work_root.mkdir(parents=True, exist_ok=True)

    environment = os.environ.copy()
    environment["MARDAS_PROJECT_ROOT"] = str(ROOT)

    command = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--distpath",
        str(dist_root),
        "--workpath",
        str(work_root),
        str(ROOT / "packaging" / "pyinstaller" / "mardas-sidecar.spec"),
    ]
    subprocess.run(command, cwd=ROOT, env=environment, check=True)

    from mardas_folio import __version__

    produced = dist_root / "mardas-sidecar"
    if not produced.is_dir():
        raise SystemExit(f"PyInstaller did not create the expected runtime directory: {produced}")
    final_dir = build_root / f"Mardas-Folio-{__version__}-runtime-{_platform_tag()}"
    validate_output(final_dir, workspace=ROOT, generated=(build_root,))

    def verify_produced(directory: Path) -> None:
        mark_output(directory, workspace=ROOT)
        _write_manifest(directory)
        load_and_verify_manifest(directory, expected_version=__version__)

    publish_directory(produced, final_dir, verify_produced)

    archive = None
    if not args.no_archive:
        archive = build_root / f"{final_dir.name}.zip"
        _archive_runtime(final_dir, archive)
    return final_dir, archive


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Build a self-contained PyInstaller onedir runtime for the Mardas desktop sidecar."
        )
    )
    parser.add_argument("--build-root", type=Path, default=DEFAULT_BUILD_ROOT)
    parser.add_argument("--no-archive", action="store_true")
    parser.add_argument("--clean", action="store_true", default=True)
    parser.add_argument("--no-clean", dest="clean", action="store_false")
    return parser


def main(argv: list[str] | None = None) -> int:
    runtime_dir, archive = build(build_parser().parse_args(argv))
    print(f"Standalone runtime: {runtime_dir}")
    if archive is not None:
        print(f"Portable archive: {archive}")
        print(f"SHA-256: {_sha256(archive)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
