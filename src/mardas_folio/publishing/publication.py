"""Output selection and atomic publication for text-based formats."""

from __future__ import annotations

import os
import re
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Literal

from ..diagnostics import Diagnostic
from ..file_io import atomic_write_bytes
from ..markdown import MarkdownRenderResult
from ..render_contracts import (
    OutputExistsError,
    OutputPathError,
    OutputSidecarUnsupportedError,
    PdfOptions,
    RenderCancelledError,
)
from .html_document import build_html
from .latex import asset_directory, build_latex
from .pdf_output import _paths_refer_to_same_file

PublicationFormat = Literal["pdf", "html", "latex"]
_OWN_ASSET = re.compile(r"(?:img|dgm)-[0-9a-f]{16}\.(?:png|jpg|pdf)\Z")
_FORMATS: dict[str, PublicationFormat] = {
    ".pdf": "pdf",
    ".html": "html",
    ".htm": "html",
    ".tex": "latex",
}


def publication_format(path: Path) -> PublicationFormat:
    try:
        return _FORMATS[path.suffix.casefold()]
    except KeyError as exc:
        raise OutputPathError("Choose a .pdf, .html, or .tex output file.") from exc


def requested_format(options: PdfOptions) -> PublicationFormat:
    """Classify the publication after rejecting an output that would replace its source."""
    if _paths_refer_to_same_file(options.input_path, options.output_path):
        raise OutputPathError(
            "The input document and output publication paths must reference different files."
        )
    return publication_format(options.output_path)


def _check_destination(target: Path, inputs: tuple[Path, ...]) -> None:
    if target.is_symlink() or (target.exists() and not target.is_file()):
        raise OutputPathError(
            "The publication destination must be a regular file, without a symbolic link."
        )
    for source in inputs:
        try:
            if target == source.resolve() or (target.exists() and target.samefile(source)):
                raise OutputPathError(
                    "The publication destination overlaps a source file or resource."
                )
        except FileNotFoundError:
            continue


def _write_assets(
    folder: Path,
    assets: dict[str, bytes],
    inputs: tuple[Path, ...],
    before_commit: Callable[[], None],
) -> None:
    """Write content-addressed companion files; identical files are left untouched."""
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
        raise OutputPathError("The companion asset folder must be a regular directory.")
    folder.mkdir(exist_ok=True)
    for name, data in assets.items():
        path = folder / name
        _check_destination(path, inputs)
        if path.is_file() and path.stat().st_size == len(data) and path.read_bytes() == data:
            continue
        atomic_write_bytes(path, data, before_replace=before_commit, preserve_leaf=True)


def _prune_assets(folder: Path, keep: set[str]) -> None:
    """Remove earlier exports' files by this writer's own naming, never anything else."""
    try:
        entries = list(folder.iterdir())
    except OSError:
        return
    for entry in entries:
        if entry.name not in keep and _OWN_ASSET.fullmatch(entry.name) and entry.is_file():
            try:
                entry.unlink()
            except OSError:
                continue


def publish_text(
    result: MarkdownRenderResult, options: PdfOptions, *, book: bool = False
) -> tuple[Path, tuple[Diagnostic, ...]]:
    requested = options.output_path.expanduser()
    target = requested.parent.resolve() / requested.name
    output_format = publication_format(target)
    if output_format == "pdf":
        raise ValueError("PDF publication requires the paginated renderer.")
    if options.debug_html is not None or options.quality_report is not None:
        raise OutputSidecarUnsupportedError(
            "Clear the PDF debug HTML and quality report paths for this output format."
        )
    inputs = (
        options.input_path,
        *options.bibliography_sources,
        *result.bibliography_sources,
        *result.source_assets,
        *(path for _, path in options.protected_inputs),
        *(
            path
            for path in (options.cover_logo, options.brand_logo, options.watermark_image)
            if path
        ),
    )

    def before_commit() -> None:
        if options.cancelled and options.cancelled():
            raise RenderCancelledError("Publication was cancelled.")
        _check_destination(target, inputs)

    before_commit()
    if options.output_create_only and os.path.lexists(target):
        raise OutputExistsError("The publication destination already exists.")

    warnings: tuple[str, ...] = ()
    assets: dict[str, bytes] = {}
    directory = ""
    if output_format == "html":
        has_math = bool(re.search(r'class="[^"\n]*\bmath (?:inline|display)\b', result.body_html))
        rendered = build_html(
            result,
            replace(options, unsafe_html=False),
            include_mathjax=has_math and not options.no_mathjax,
            portable=True,
        )
    else:
        directory = asset_directory(target.stem)
        latex = build_latex(result, options, book=book, directory=directory)
        rendered, warnings, assets = latex.source, latex.warnings, latex.assets

    before_commit()
    try:
        if assets:
            _write_assets(target.parent / directory, assets, inputs, before_commit)
        atomic_write_bytes(
            target,
            rendered.encode("utf-8"),
            before_replace=before_commit,
            create_only=options.output_create_only,
            preserve_leaf=True,
        )
    except FileExistsError as exc:
        if not options.output_create_only:
            raise
        raise OutputExistsError("The publication destination already exists.") from exc
    if directory:
        _prune_assets(target.parent / directory, set(assets))
    diagnostics = tuple(Diagnostic("MARDAS-W610", "warning", message) for message in warnings)
    return target, diagnostics
