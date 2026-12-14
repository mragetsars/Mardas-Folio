"""Output selection and atomic publication for text-based formats."""

from __future__ import annotations

import os
import re
import secrets
import stat
from collections.abc import Callable
from contextlib import ExitStack, suppress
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
    begin_publication_commit,
)
from .html_document import build_html, html_publication_payload, preview_design
from .latex import asset_directory, build_latex
from .pdf_output import _paths_refer_to_same_file

PublicationFormat = Literal["pdf", "html", "latex"]
_ASSET_NAME = (
    r"(?P<stem>(?:img|dgm|font|lic)-[0-9a-f]{16})(?:-[0-9a-f]{16})?"
    r"(?P<extension>\.(?:png|jpg|pdf|otf|ttf|txt))"
)
_TEX_REUSE_LIMIT = 16 * 1024 * 1024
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


_TEX_PACKAGE = re.compile(r"\\usepackage(?:\[[^\]]*\])?\{([^{}]+)\}")


def publication_preview(
    result: MarkdownRenderResult, options: PdfOptions, output_format: str
) -> dict[str, object]:
    """What an HTML or LaTeX export of ``result`` writes, without writing anything.

    Both come from the composition ``publish_text`` uses, so the preview cannot
    drift from the file. LaTeX is returned as source: compiling it is the
    user's TeX installation's work, so the preview names what that needs (the
    compiler, the packages, the fonts the source looks for) instead of showing
    pages it did not typeset.
    """

    options = replace(options, unsafe_html=False)
    if output_format == "html":
        return html_publication_payload(result, options)
    if output_format != "latex":
        raise ValueError(f"No text preview for {output_format!r} publications.")
    stem = Path(options.output_path).stem if options.output_path else options.input_path.stem
    latex = build_latex(result, options, directory=asset_directory(stem))
    source = latex.source
    packages = {
        name.strip()
        for group in _TEX_PACKAGE.findall(source)
        for name in group.split(",")
        if name.strip()
    }
    return {
        "format": "latex",
        **preview_design(options, result.metadata),
        "source": source,
        "lines": source.count("\n") + 1,
        "size_bytes": len(source.encode("utf-8")),
        "compiler": "xelatex",
        "packages": sorted(packages, key=str.casefold),
        # The typefaces travel with the source, so nothing has to be installed.
        "fonts": sorted(set(latex.fonts), key=str.casefold),
        "assets": sorted(f"{latex.directory}/{name}" for name in latex.assets),
        "warnings": list(latex.warnings),
    }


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


def _asset_references(directory: str) -> re.Pattern[str]:
    # The résumé crop macro receives its image path before the display settings; background
    # images use graphicx sizing options. Both must reference the atomically staged filename.
    # Typefaces name their files inside the companion folder that their Path= option gives.
    return re.compile(
        r"(?P<command>"
        rf"(?:(?:\\includegraphics(?:\[[^\]\n]*\])?|\\FolioResumePhoto|\\foliolicense)"
        rf"\{{{re.escape(directory)}/)"
        r"|(?:(?:Upright|Bold|Italic|BoldItalic)Font=\{|\\setmathfont\{)"
        rf"){_ASSET_NAME}\}}"
    )


def _published_assets(target: Path, pattern: re.Pattern[str]) -> dict[str, str]:
    """Use only references from an already committed source as reuse candidates."""
    try:
        with target.open("rb") as handle:
            data = handle.read(_TEX_REUSE_LIMIT + 1)
    except OSError:
        return {}
    if len(data) > _TEX_REUSE_LIMIT:
        return {}
    return {
        f"{match['stem']}{match['extension']}": match[0][len(match["command"]) : -1]
        for match in pattern.finditer(data.decode("utf-8", errors="replace"))
    }


def _asset_folder_identity(folder: Path) -> tuple[int, int]:
    info = folder.lstat()
    if not stat.S_ISDIR(info.st_mode) or (
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise OutputPathError("The companion asset folder must be a regular directory.")
    return info.st_dev, info.st_ino


def _stage_assets(
    target: Path,
    directory: str,
    rendered: str,
    assets: dict[str, bytes],
    inputs: tuple[Path, ...],
    before_commit: Callable[[], None],
    rollback: ExitStack,
) -> tuple[str, Callable[[], None]]:
    """Stage private files while keeping assets of previously committed sources immutable."""
    pattern = _asset_references(directory)
    published = _published_assets(target, pattern)
    folder = target.parent / directory
    try:
        folder.mkdir(parents=True)
        created = True
    except FileExistsError:
        created = False
    identity = _asset_folder_identity(folder)

    def check_folder() -> None:
        if _asset_folder_identity(folder) != identity:
            raise OutputPathError("The companion asset folder changed during publication.")

    def remove_private(path: Path) -> None:
        with suppress(OSError, OutputPathError):
            check_folder()
            if path == folder:
                path.rmdir()
            else:
                path.unlink()

    if created:
        rollback.callback(remove_private, folder)
    transaction = secrets.token_hex(8)
    replacements: dict[str, str] = {}
    for name, data in assets.items():
        before_commit()
        check_folder()
        if existing := published.get(name):
            prior = folder / existing
            with suppress(OSError):
                if not prior.is_symlink() and prior.is_file() and prior.stat().st_size == len(data):
                    with prior.open("rb") as handle:
                        if handle.read(len(data) + 1) == data:
                            replacements[name] = prior.name
            if name in replacements:
                continue
        stem, suffix = name.rsplit(".", 1)
        path = folder / f"{stem}-{transaction}.{suffix}"
        _check_destination(path, inputs)

        def before_asset_commit() -> None:
            before_commit()
            check_folder()

        atomic_write_bytes(
            path, data, before_replace=before_asset_commit, create_only=True, preserve_leaf=True
        )
        rollback.callback(remove_private, path)
        replacements[name] = path.name

    def use_staged_name(match: re.Match[str]) -> str:
        name = f"{match['stem']}{match['extension']}"
        return f"{match['command']}{replacements.get(name, name)}}}"

    return pattern.sub(use_staged_name, rendered), check_folder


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
            web=True,
        )
    else:
        directory = asset_directory(target.stem)
        latex = build_latex(result, options, book=book, directory=directory)
        rendered, warnings, assets = latex.source, latex.warnings, latex.assets

    with ExitStack() as rollback:
        check_assets = None
        if assets:
            rendered, check_assets = _stage_assets(
                target, directory, rendered, assets, inputs, before_commit, rollback
            )

        def before_source_commit() -> None:
            _check_destination(target, inputs)
            if check_assets is not None:
                check_assets()
            begin_publication_commit(options.cancelled)

        try:
            atomic_write_bytes(
                target,
                rendered.encode("utf-8"),
                before_replace=before_source_commit,
                create_only=options.output_create_only,
                preserve_leaf=True,
            )
        except FileExistsError as exc:
            if not options.output_create_only:
                raise
            raise OutputExistsError("The publication destination already exists.") from exc
        rollback.pop_all()
    diagnostics = tuple(Diagnostic("MARDAS-W610", "warning", message) for message in warnings)
    return target, diagnostics
