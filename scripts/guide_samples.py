"""Build or list the six public guide samples. Run from the repository root."""

from __future__ import annotations

import argparse
import os
import shutil
import sys
import tempfile
from pathlib import Path

from pypdf import PdfReader
from visual_qa import run_command

from lib.build.paths import check_directory

GUIDES = tuple(
    Path("docs/guides") / f"GUIDE.{language}.{extension}"
    for extension in ("md", "sheet.json", "resume.json")
    for language in ("en", "fa")
)
EXAMPLES = Path("examples")
MARKDOWN_OPTIONS = ["--toc", "--style", "modern", "--palette", "amber", "--mode", "light"]


def pdf_name(source: Path) -> str:
    return source.with_suffix(".pdf").name


def render(source: Path, output: Path) -> None:
    timeout_ms = int(os.environ.get("MARDAS_TIMEOUT_MS", "180000"))
    timeout = int(
        os.environ.get("MARDAS_BUILD_EXAMPLES_COMMAND_TIMEOUT", max(120, timeout_ms // 1000 + 60))
    )
    command = [
        sys.executable,
        "-m",
        "mardas_folio.cli",
        str(source),
        "-o",
        str(output),
        *(MARKDOWN_OPTIONS if source.suffix == ".md" else []),
        "--timeout-ms",
        str(timeout_ms),
        "--progress",
        "off",
    ]
    print(f"Rendering {source} -> {output.name}", flush=True)
    result = run_command(command, timeout=timeout, description=f"guide render for {source}")
    if result.stderr:
        print(result.stderr, end="", file=sys.stderr)


def verify(source: Path, pdf: Path) -> None:
    check_directory(pdf)
    if not pdf.is_file():
        raise ValueError(f"Missing guide PDF: {pdf.name}")
    language = source.name.split(".")[1]
    with pdf.open("rb") as stream:
        reader = PdfReader(stream, strict=True)
        if reader.is_encrypted or reader.root_object.get("/Lang") != language:
            raise ValueError(f"Unexpected language or encryption: {pdf.name}")
        if not reader.metadata or not reader.metadata.title or not reader.outline:
            raise ValueError(f"Missing title or outline: {pdf.name}")
        if not reader.pages or any(
            (stream_data := page.get_contents()) is None or not stream_data.get_data().strip()
            for page in reader.pages
        ):
            raise ValueError(f"Missing page content: {pdf.name}")
        print(f"Verified {pdf.name} ({len(reader.pages)} pages)", flush=True)


def install(staging: Path, destination: Path) -> None:
    # Never replace the whole examples directory. It also contains tracked fixtures.
    targets = [destination / pdf_name(source) for source in GUIDES]
    for target in targets:
        check_directory(target)
        if target.exists() and not target.is_file():
            raise ValueError(f"Expected a regular file: {target}")
    destination.mkdir(parents=True, exist_ok=True)
    backups = staging / "previous"
    backups.mkdir()
    installed = []
    try:
        for target in targets:
            if target.exists():
                shutil.copyfile(target, backups / target.name)
            os.replace(staging / target.name, target)
            installed.append(target)
    except OSError:
        for target in reversed(installed):
            previous = backups / target.name
            if previous.exists():
                os.replace(previous, target)
            else:
                target.unlink()
        raise


def build(destination: Path) -> None:
    check_directory(destination)
    destination.mkdir(parents=True, exist_ok=True)
    # Atomic renames need the same filesystem, even when TMPDIR is on another drive.
    scratch = Path(tempfile.gettempdir()).resolve()
    if scratch.stat().st_dev != destination.stat().st_dev:
        scratch = destination
    with tempfile.TemporaryDirectory(dir=scratch, prefix=".folio-guides-") as folder:
        staging = Path(folder)
        for source in GUIDES:
            pdf = staging / pdf_name(source)
            render(source, pdf)
            verify(source, pdf)
        install(staging, destination)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--list", action="store_true", help="List the six expected PDF paths")
    mode.add_argument("--site", type=Path, help="Build a new, isolated Pages directory")
    args = parser.parse_args()
    if args.list:
        for source in GUIDES:
            print((EXAMPLES / pdf_name(source)).as_posix())
    elif args.site:
        check_directory(args.site)
        args.site.mkdir()
        build(args.site)
        shutil.copyfile("docs/guide-samples.html", args.site / "index.html")
        expected = {"index.html", *(pdf_name(source) for source in GUIDES)}
        if {item.name for item in args.site.iterdir()} != expected:
            raise ValueError("Unexpected file in the guide site")
    else:
        build(EXAMPLES)


if __name__ == "__main__":
    main()
