"""Publication options, callbacks, and exceptions shared by every output format."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from threading import Lock
from typing import Callable, TypedDict

from .quality import RenderQualityLog

ProgressCallback = Callable[[str, float], None]
CancellationCallback = Callable[[], bool]
BRANDING_MODES = ("off", "subtle", "full")
BODY_TYPOGRAPHY_FIELDS = ("body_font", "body_size_pt", "body_leading", "paragraph_align")


class DocumentAssetError(ValueError):
    """Raised when document metadata references an unsafe local asset."""


class OutputPathError(ValueError):
    """Raised when conversion paths overlap or target invalid filesystem objects."""


class OutputExistsError(OutputPathError):
    """A create-only output could not be committed without overwriting a file."""


class OutputSidecarUnsupportedError(OutputPathError):
    """A create-only export includes an auxiliary output without safe commit support."""


class RenderCancelledError(RuntimeError):
    """Raised when a caller cancels rendering at a safe checkpoint."""


class PublicationCancellation:
    """Arbitrate a sidecar cancellation request and final publication."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._requested = False
        self._committing = False

    def __call__(self) -> bool:
        with self._lock:
            return self._requested

    def request(self) -> bool:
        with self._lock:
            if self._committing:
                return False
            self._requested = True
            return True

    def begin_commit(self) -> None:
        with self._lock:
            if self._requested:
                raise RenderCancelledError("Publication was cancelled.")
            self._committing = True


def begin_publication_commit(cancelled: CancellationCallback | None) -> None:
    if isinstance(cancelled, PublicationCancellation):
        cancelled.begin_commit()
    elif cancelled is not None and cancelled():
        raise RenderCancelledError("Publication was cancelled.")


def validate_branding_mode(value: str | None) -> str:
    """Validate and normalize cover branding mode names."""
    normalized = str(value or "off").strip().lower()
    if normalized not in BRANDING_MODES:
        allowed = ", ".join(BRANDING_MODES)
        raise ValueError(f"must be one of: {allowed}")
    return normalized


@dataclass(frozen=True, slots=True)
class WatermarkOptions:
    """The document-level watermark request before format-specific drawing."""

    text: str
    image: Path | None
    opacity: float
    width: str

    @classmethod
    def from_options(cls, options: object) -> WatermarkOptions:
        return cls(
            text=str(getattr(options, "watermark_text", "") or ""),
            image=getattr(options, "watermark_image", None),
            opacity=getattr(options, "watermark_opacity", 0.065),
            width=getattr(options, "watermark_width", "105mm"),
        )

    @property
    def enabled(self) -> bool:
        return bool(self.image or self.text) and float(self.opacity) != 0


class MarkdownReferenceSettings(TypedDict, total=False):
    """Unresolved references and citation choices passed to Markdown composition."""

    references_enabled: bool | None
    numbering_scope: str | None
    list_of_figures: bool | None
    list_of_tables: bool | None
    list_of_equations: bool | None
    list_of_listings: bool | None
    citations_enabled: bool | None
    bibliography_sources: tuple[Path, ...] | None
    citation_style: str | None
    bibliography_title: str | None
    bibliography_include_uncited: bool | None


@dataclass(slots=True)
class PdfOptions:
    input_path: Path
    output_path: Path
    title: str | None = None
    author: str | None = None
    description: str | None = None
    toc: bool = False
    toc_depth: int = 6
    toc_page_break: bool = False
    h1_page_break: bool = False
    debug_html: Path | None = None
    page_size: str = "A4"
    document_language: str | None = None
    document_direction: str | None = None
    margin_top: str = "18mm"
    margin_bottom: str = "20mm"
    margin_x: str = "16mm"
    body_font: str = "theme"
    body_size_pt: float = 11.0
    body_leading: float = 1.6
    paragraph_align: str = "justify"
    # Semantic design of the canonical template; None follows the legacy style's defaults.
    heading_font: str | None = None
    type_scale: str | None = None
    accent_color: str | None = None
    # Distinguish an intentional export setting from an equal template default.
    explicit_options: frozenset[str] = frozenset()
    project_typography: frozenset[str] = frozenset()
    font_dir: Path | None = None
    # Legacy browser settings: accepted from older projects and requests, and ignored.
    chromium_path: str | None = None
    chromium_sandbox: str = "auto"
    no_header_footer: bool = False
    no_mathjax: bool = False
    timeout_ms: int = 120_000  # legacy browser timeout; ignored
    style: str | None = None
    palette: str | None = None
    mode: str | None = None
    cover: bool = True
    cover_logo: Path | None = None
    cover_logo_enabled: bool = True
    branding: str | None = None
    brand_name: str | None = None
    brand_logo: Path | None = None
    brand_footer: str | None = None
    watermark_text: str | None = None
    watermark_image: Path | None = None
    watermark_opacity: float = 0.065
    watermark_width: str = "105mm"
    unsafe_html: bool = False
    allow_remote_assets: bool = False
    references_enabled: bool | None = None
    numbering_scope: str | None = None
    list_of_figures: bool | None = None
    list_of_tables: bool | None = None
    list_of_equations: bool | None = None
    list_of_listings: bool | None = None
    citations_enabled: bool | None = None
    bibliography_sources: tuple[Path, ...] = ()
    citation_style: str | None = None
    bibliography_title: str | None = None
    bibliography_include_uncited: bool | None = None
    quality_profile: str = "standard"
    math_error_policy: str | None = None
    font_error_policy: str | None = None
    navigation_error_policy: str | None = None
    required_fonts: tuple[str, ...] = ()
    quality_report: Path | None = None
    quality_log: RenderQualityLog = field(default_factory=RenderQualityLog, repr=False)
    progress: ProgressCallback | None = None
    cancelled: CancellationCallback | None = None
    protected_inputs: tuple[tuple[str, Path], ...] = field(default_factory=tuple, repr=False)
    output_create_only: bool = False
    output_pdf_only: bool = False

    def markdown_reference_settings(self, *, cell: bool = False) -> MarkdownReferenceSettings:
        """Pass the citation and reference choices supported by each Markdown surface."""
        settings: MarkdownReferenceSettings = {
            "references_enabled": self.references_enabled,
            "citations_enabled": self.citations_enabled,
            "bibliography_sources": self.bibliography_sources or None,
            "citation_style": self.citation_style,
        }
        # Sheet cells are independent fragments. They don't take document-wide lists
        # or bibliography display settings from the publication request.
        if not cell:
            settings.update(
                numbering_scope=self.numbering_scope,
                list_of_figures=self.list_of_figures,
                list_of_tables=self.list_of_tables,
                list_of_equations=self.list_of_equations,
                list_of_listings=self.list_of_listings,
                bibliography_title=self.bibliography_title,
                bibliography_include_uncited=self.bibliography_include_uncited,
            )
        return settings

    @property
    def artwork_inputs(self) -> tuple[tuple[str, Path], ...]:
        """Source artwork supplied by the caller, including disabled cover artwork."""
        return tuple(
            (label, path)
            for label, path in (
                ("cover logo", self.cover_logo),
                ("brand logo", self.brand_logo),
                ("watermark image", self.watermark_image),
            )
            if path is not None
        )

    @property
    def auxiliary_source_files(self) -> tuple[tuple[str, Path], ...]:
        """Files supplied by the request that a publication must preserve."""
        bibliography = tuple(
            ("bibliography source", Path(path)) for path in self.bibliography_sources
        )
        artwork = tuple((label, Path(path)) for label, path in self.artwork_inputs)
        return bibliography + self.protected_inputs + artwork


@contextmanager
def publication_execution(request: PdfOptions) -> Iterator[PdfOptions]:
    """Give each invocation a fresh report while preserving its cancellation controller."""
    execution = replace(request, quality_log=RenderQualityLog())
    try:
        yield execution
    finally:
        # Legacy Python callers read the last completed attempt from the request.
        # Rebind it instead of changing a report another request may still hold.
        request.quality_log = execution.quality_log
