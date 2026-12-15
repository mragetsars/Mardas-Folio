"""Download the remote images of a publication that allows them (``allow_remote_assets``).

Remote images are off by default. When a document opts in, each ``http(s)`` image is fetched
once per engine run and embedded as a ``data:`` URI before typesetting, so the PDF, its preview
and the LaTeX companion files all carry the same picture. Only http and https are followed,
redirects included; a download is bounded in size and time; nothing is ever executed.
"""

from __future__ import annotations

import base64
import http.client
import threading
import urllib.parse
import urllib.request
from collections import OrderedDict
from dataclasses import replace

from bs4 import BeautifulSoup, Tag

from ..markdown import MarkdownRenderResult
from ..render_contracts import PdfOptions

MAX_IMAGE_BYTES = 16 * 1024 * 1024
TIMEOUT_SECONDS = 15.0
_SCHEMES = ("http", "https")
_CACHE_LIMIT = 64
_cache: OrderedDict[str, tuple[str, bytes]] = OrderedDict()
_lock = threading.Lock()


class _WebOnlyRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        if urllib.parse.urlsplit(newurl).scheme.lower() not in _SCHEMES:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class _KeepOpenHTTP(http.client.HTTPConnection):
    """Send no ``Connection: close``, which urllib adds to every request.

    A server told to close does so as the last bytes leave, and a local proxy that tears its
    tunnel down on that close drops the end of the body (seen on Windows: three downloads in four
    lost their last kilobytes). Every body here is read to its declared length, and urllib closes
    the socket with the response, so nothing waits on the open connection.
    """

    def request(self, method, url, body=None, headers=None, *, encode_chunked=False):  # type: ignore[override]
        kept = {
            name: value for name, value in (headers or {}).items() if name.lower() != "connection"
        }
        super().request(method, url, body, kept, encode_chunked=encode_chunked)


class _KeepOpenHTTPS(_KeepOpenHTTP, http.client.HTTPSConnection):
    pass


class _HTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):  # type: ignore[override]
        return self.do_open(_KeepOpenHTTP, req)


class _HTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):  # type: ignore[override]
        return self.do_open(_KeepOpenHTTPS, req, context=getattr(self, "_context"))


# Built on the first download, never at import: its HTTPS handler makes a TLS context, and a
# runtime that cannot make one must still start and publish everything that is local.
_opener: urllib.request.OpenerDirector | None = None


def _web_opener() -> urllib.request.OpenerDirector:
    global _opener
    with _lock:
        if _opener is None:
            _opener = urllib.request.build_opener(_WebOnlyRedirects, _HTTPHandler, _HTTPSHandler)
        return _opener


def is_remote(src: str) -> bool:
    return urllib.parse.urlsplit(src.strip()).scheme.lower() in _SCHEMES


def _media_type(data: bytes, declared: str) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    head = data[:512].lstrip().lower()
    if head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in data[:4096].lower()):
        return "image/svg+xml"
    declared = declared.split(";", 1)[0].strip().lower()
    return declared if declared.startswith("image/") else None


def fetch_image(url: str) -> tuple[str, bytes] | None:
    """The media type and bytes of a remote image, or ``None`` when it cannot be had."""
    if not is_remote(url):
        return None
    with _lock:
        if url in _cache:
            _cache.move_to_end(url)
            return _cache[url]
    request = urllib.request.Request(
        url, headers={"User-Agent": "Mardas-Folio", "Accept": "image/*"}
    )
    try:
        with _web_opener().open(request, timeout=TIMEOUT_SECONDS) as response:
            declared = str(response.headers.get("Content-Type") or "")
            data = response.read(MAX_IMAGE_BYTES + 1)
            if len(data) <= MAX_IMAGE_BYTES:
                # A bounded read returns whatever arrived before the connection closed; reading
                # on raises IncompleteRead when that is less than the declared length.
                data += response.read()
    except (OSError, ValueError, http.client.HTTPException):
        return None
    if not data or len(data) > MAX_IMAGE_BYTES:
        return None
    media = _media_type(data, declared)
    if media is None:
        return None
    with _lock:
        _cache[url] = (media, data)
        while len(_cache) > _CACHE_LIMIT:
            _cache.popitem(last=False)
    return media, data


def embed_remote_images(result: MarkdownRenderResult, options: PdfOptions) -> MarkdownRenderResult:
    """``result`` with its remote images embedded, when the publication allows them."""
    html = result.body_html or ""
    if not options.allow_remote_assets or "http" not in html:
        return result
    soup = BeautifulSoup(html, "html.parser")
    missing: list[str] = []
    changed = False
    for image in soup.find_all("img"):
        if not isinstance(image, Tag):
            continue
        src = str(image.get("src") or "")
        if not is_remote(src):
            continue
        if options.cancelled and options.cancelled():
            break
        fetched = fetch_image(src)
        if fetched is None:
            missing.append(urllib.parse.urlsplit(src).netloc or "?")
            continue
        media, data = fetched
        image["src"] = f"data:{media};base64,{base64.b64encode(data).decode('ascii')}"
        image["data-md2pdf-source"] = src
        changed = True
    if missing:
        hosts = ", ".join(sorted(set(missing)))
        options.quality_log.record(
            "assets",
            "warning",
            f"{len(missing)} remote image(s) could not be downloaded and were left out ({hosts}).",
            details={"hosts": sorted(set(missing))},
        )
    return replace(result, body_html=str(soup)) if changed else result
