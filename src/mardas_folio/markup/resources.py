"""Resolve document-local images and normalize links in rendered Markdown."""

from __future__ import annotations

import base64
import mimetypes
import re
import warnings
from pathlib import Path
from typing import TYPE_CHECKING, cast
from urllib.parse import unquote, urlparse

from bs4 import BeautifulSoup
from bs4.element import NavigableString, Tag

from .bidi import _add_classes
from .frontmatter import MarkdownInputError

if TYPE_CHECKING:
    from bs4.element import AttributeValueList

MAX_EMBED_IMAGE_BYTES = 20 * 1024 * 1024
TRANSPARENT_IMAGE_DATA_URI = (
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
)


def _is_path_inside(path: Path, root: Path) -> bool:
    """Return whether a possibly symlinked path stays under the document root."""
    try:
        path.resolve(strict=False).relative_to(root.resolve(strict=False))
    except ValueError:
        return False
    return True


def _local_image_candidates(
    src: str,
    base_dir: Path,
    *,
    document_root: Path | None = None,
) -> list[Path]:
    """Return safe local filesystem candidates for an image src.

    Markdown image paths are treated as document-local assets. Remote URLs and
    existing data URIs are intentionally left untouched, while absolute paths,
    ``file:`` URLs, and parent-directory escapes are ignored so a Markdown file
    cannot silently embed arbitrary files from the host machine.
    """
    parsed = urlparse(src.strip())
    if parsed.scheme in {"http", "https", "data", "mailto"}:
        return []
    if parsed.scheme:
        return []

    clean_src = unquote(src.split("#", 1)[0].split("?", 1)[0]).strip()
    if not clean_src:
        return []

    raw_path = Path(clean_src)
    if raw_path.is_absolute():
        return []

    base_dir = base_dir.resolve(strict=False)
    allowed_root = (document_root or base_dir).resolve(strict=False)
    if not _is_path_inside(base_dir, allowed_root):
        return []
    candidates = [base_dir / raw_path]

    # A common authoring mistake is to keep the Markdown reference as
    # images/foo.png while exporting or copying foo.png beside the Markdown file.
    # Falling back to the basename keeps the converter forgiving while still
    # limiting all lookups to the Markdown document directory.
    if len(raw_path.parts) > 1:
        candidates.append(base_dir / raw_path.name)

    unique: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        if not _is_path_inside(candidate, allowed_root):
            continue
        key = str(candidate.resolve(strict=False))
        if key not in seen:
            unique.append(candidate)
            seen.add(key)
    return unique


def _image_file_to_data_uri(path: Path) -> str | None:
    try:
        if not path.is_file():
            return None
        mime_type = mimetypes.guess_type(str(path))[0] or "image/png"
        if not mime_type.startswith("image/"):
            return None
        if path.stat().st_size > MAX_EMBED_IMAGE_BYTES:
            data = None
        else:
            with path.open("rb") as handle:
                data = handle.read(MAX_EMBED_IMAGE_BYTES + 1)
    except OSError as exc:
        warnings.warn(
            f"Skipping image that could not be read: {path}: {exc}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    if data is None or len(data) > MAX_EMBED_IMAGE_BYTES:
        warnings.warn(
            f"Skipping image larger than {MAX_EMBED_IMAGE_BYTES} bytes: {path}",
            RuntimeWarning,
            stacklevel=2,
        )
        return None
    encoded = base64.b64encode(data).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def block_local_file_links(body_html: str) -> str:
    """Remove local filesystem-style links while preserving anchors and web URLs.

    Chromium resolves relative links against the page URL. Historically the
    renderer supplied an absolute ``file://`` base URL, which leaked the build
    machine path into PDF annotations. Local links are now kept visible but made
    inert; fragment links, web links, and mail links remain functional.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    block_local_file_links_soup(soup)
    return str(soup)


def block_local_file_links_soup(soup: BeautifulSoup) -> None:
    """``block_local_file_links`` against a tree the caller already parsed."""

    for link in soup.find_all("a", href=True):
        href = str(link.get("href") or "").strip()
        if not href or href.startswith("#"):
            continue
        parsed = urlparse(href)
        if parsed.scheme.lower() in {"http", "https", "mailto"}:
            continue
        if parsed.scheme:
            continue
        del link["href"]
        _add_classes(link, "md2pdf-local-link-blocked")
        link["title"] = "Local file link omitted from portable PDF output"
        link["data-md2pdf-source"] = href


def _is_local_image_reference(src: str) -> bool:
    """Return whether an image source would ask Chromium to read local files."""
    parsed = urlparse(src.strip())
    if parsed.scheme.lower() in {"http", "https", "data", "mailto"}:
        return False
    return True


def _is_remote_image_reference(src: str) -> bool:
    return urlparse(src.strip()).scheme.lower() in {"http", "https"}


def _short_blocked_image_source(src: str, *, limit: int = 120) -> str:
    text = re.sub(r"\s+", " ", str(src or "").strip())
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _block_image_reference(soup: BeautifulSoup, img: Tag, src: str, *, reason: str) -> None:
    """Prevent Chromium from resolving an image source outside the asset boundary."""
    label = "Remote image blocked" if reason == "remote" else "Image blocked or missing"
    detail = _short_blocked_image_source(src)

    placeholder = soup.new_tag("span")
    placeholder["class"] = cast(
        "AttributeValueList", ["md2pdf-image-placeholder", "md2pdf-image--blocked"]
    )
    placeholder["role"] = "note"
    placeholder["data-md2pdf-blocked-src"] = src
    placeholder["data-md2pdf-blocked-reason"] = reason

    title = soup.new_tag("strong")
    title.string = label
    placeholder.append(title)
    if detail:
        body = soup.new_tag("span")
        body.string = detail
        placeholder.append(body)

    img.replace_with(placeholder)


def block_remote_images(body_html: str) -> str:
    """Replace remote image sources with visible placeholders.

    ``render_markdown_file`` resolves local files later because it knows the
    Markdown file location.  ``render_markdown`` has no filesystem boundary, but
    it still exposes the same privacy boundary for network images by default.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    block_remote_images_soup(soup)
    return str(soup)


def block_remote_images_soup(soup: BeautifulSoup) -> None:
    """``block_remote_images`` against a tree the caller already parsed."""

    for img in soup.find_all("img"):
        src = str(img.get("src") or "").strip()
        if src and _is_remote_image_reference(src):
            _block_image_reference(soup, img, src, reason="remote")


def embed_local_images(
    body_html: str,
    base_dir: str | Path,
    *,
    document_root: str | Path | None = None,
    allow_remote_images: bool = False,
    max_embedded_image_chars: int | None = None,
) -> str:
    """Inline document-local images and block unsafe unresolved image reads.

    Chromium can render relative image paths when every asset is present beside
    the Markdown file. In practice, reports are often copied without their
    ``images/`` directory, or generated from a temporary working directory. This
    pass resolves local ``<img src=...>`` values against the Markdown location and
    embeds the image bytes directly into the HTML, so the PDF no longer depends
    on external files during the print step.

    If a local image source cannot be embedded safely, it is replaced with a
    transparent placeholder. This keeps the renderer from falling back to the
    document ``<base>`` URL and reading parent-directory or absolute paths during
    Chromium's print step. Remote URLs are blocked by default for privacy and can
    be allowed explicitly by trusted callers. Existing data URIs are left unchanged.
    """
    soup = BeautifulSoup(body_html, "html.parser")
    embed_local_images_soup(
        soup,
        base_dir,
        document_root=document_root,
        allow_remote_images=allow_remote_images,
        max_embedded_image_chars=max_embedded_image_chars,
    )
    return str(soup)


def embed_local_images_soup(
    soup: BeautifulSoup,
    base_dir: str | Path,
    *,
    document_root: str | Path | None = None,
    allow_remote_images: bool = False,
    max_embedded_image_chars: int | None = None,
) -> None:
    """In-place form of :func:`embed_local_images` for a tree the caller serializes."""
    root = Path(base_dir)
    image_cache: dict[Path, str | None] = {}
    remaining = max_embedded_image_chars
    for img in soup.find_all("img"):
        src = str(img.get("src") or "").strip()
        if not src:
            continue
        embedded = False
        for candidate in _local_image_candidates(
            src,
            root,
            document_root=Path(document_root) if document_root is not None else None,
        ):
            if candidate not in image_cache:
                image_cache[candidate] = _image_file_to_data_uri(candidate)
            data_uri = image_cache[candidate]
            if not data_uri:
                continue
            if remaining is not None:
                remaining -= len(data_uri)
                if remaining < 0:
                    raise MarkdownInputError("Embedded images exceed the publication size limit.")
            img["src"] = data_uri
            img["data-md2pdf-source"] = src
            _add_classes(img, "md2pdf-image")
            embedded = True
            break
        if not embedded and _is_local_image_reference(src):
            _block_image_reference(soup, img, src, reason="local")
        elif not allow_remote_images and _is_remote_image_reference(src):
            _block_image_reference(soup, img, src, reason="remote")


AUTOLINK_RE = re.compile(
    r"(?P<url>https?://[^\s<]+|www\.[^\s<]+)|(?P<email>[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})"
)
AUTOLINK_SKIP_PARENTS = {"a", "code", "pre", "script", "style", "kbd"}


def apply_literal_autolinks(soup: BeautifulSoup) -> None:
    """Link bare URLs, www-prefixed domains, and email addresses outside code."""
    for node in list(soup.find_all(string=True)):
        text = str(node)
        if not text or not AUTOLINK_RE.search(text):
            continue
        if any(
            parent.name in AUTOLINK_SKIP_PARENTS
            for parent in node.parents
            if isinstance(parent, Tag)
        ):
            continue
        fragment = soup.new_tag("span")
        pos = 0
        for match in AUTOLINK_RE.finditer(text):
            if match.start() > pos:
                fragment.append(NavigableString(text[pos : match.start()]))
            label = match.group(0).rstrip(".,);:!?")
            trailing = match.group(0)[len(label) :]
            href = label
            if match.group("email"):
                href = f"mailto:{label}"
            elif label.startswith("www."):
                href = f"https://{label}"
            link = soup.new_tag("a", href=href)
            link.string = label
            fragment.append(link)
            if trailing:
                fragment.append(NavigableString(trailing))
            pos = match.end()
        if pos < len(text):
            fragment.append(NavigableString(text[pos:]))
        node.replace_with(fragment)
        fragment.unwrap()
