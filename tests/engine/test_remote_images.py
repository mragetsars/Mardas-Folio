"""Remote images reach the publication only when the document allows them."""

from __future__ import annotations

import base64
import struct
import subprocess
import sys
import threading
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from pypdf import PdfReader

from mardas_folio.application import render_document
from mardas_folio.publishing import remote_images
from mardas_folio.render_contracts import PdfOptions

# A 2x2 red PNG.
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=="
)


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


# A whole 2x2 RGBA PNG file whose pixel stream stops short: every chunk is intact, but the
# compressed data inside IDAT cannot be inflated.
DAMAGED_PNG = (
    b"\x89PNG\r\n\x1a\n"
    + _chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 6, 0, 0, 0))
    + _chunk(b"IDAT", zlib.compress(b"\x00" + b"\xff\x00\x00\x80" * 2 + b"\x00" + b"\x00" * 8)[:-6])
    + _chunk(b"IEND", b"")
)


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch):
    # The server is local; a proxy in the environment must not relay it (or rewrite its headers).
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.setenv(name, "127.0.0.1,localhost")
    requests: list[str] = []
    connection_headers: list[str | None] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 - the http.server contract
            requests.append(self.path)
            connection_headers.append(self.headers.get("Connection"))
            if self.path.startswith("/to-file"):
                self.send_response(302)
                self.send_header("Location", "file:///etc/hostname")
                self.end_headers()
                return
            if self.path.startswith("/huge"):
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.end_headers()
                self.wfile.write(PNG + b"\0" * (remote_images.MAX_IMAGE_BYTES + 16))
                return
            body = DAMAGED_PNG if self.path.startswith("/damaged") else PNG
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.path.startswith("/cut-short"):
                # The connection closes before the declared length arrives.
                body = body[: len(body) // 2]
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}", requests, connection_headers
    finally:
        httpd.shutdown()
        remote_images._cache.clear()


def _images(pdf: Path) -> int:
    page = PdfReader(pdf).pages[0]
    objects = page["/Resources"].get("/XObject") or {}
    return sum(1 for item in objects.values() if item.get_object()["/Subtype"] == "/Image")


def _source(tmp_path: Path, url: str) -> Path:
    source = tmp_path / "remote.md"
    source.write_text(f"# Remote\n\n![A picture]({url})\n", encoding="utf-8")
    return source


def test_remote_images_stay_out_unless_allowed(tmp_path: Path, server) -> None:
    base, requests, _ = server
    source = _source(tmp_path, f"{base}/picture.png")
    render_document(PdfOptions(source, tmp_path / "private.pdf", cover=False))
    assert requests == [] and _images(tmp_path / "private.pdf") == 0
    options = PdfOptions(source, tmp_path / "allowed.pdf", cover=False, allow_remote_assets=True)
    render_document(options)
    assert requests == ["/picture.png"] and _images(tmp_path / "allowed.pdf") == 1
    # A second export reuses the download.
    render_document(
        PdfOptions(source, tmp_path / "again.pdf", cover=False, allow_remote_assets=True)
    )
    assert requests == ["/picture.png"]


@pytest.mark.parametrize("path", ["/to-file", "/huge", "/cut-short"])
def test_unsafe_oversized_or_cut_off_downloads_are_left_out(
    tmp_path: Path, server, path: str
) -> None:
    base, *_ = server
    assert remote_images.fetch_image(f"{base}{path}") is None


def test_a_download_does_not_ask_the_server_to_close_first(tmp_path: Path, server) -> None:
    """A server told 'Connection: close' closes as its last bytes leave, and a local proxy that
    tears its tunnel down on that close loses the end of the picture. The body is read to its
    declared length either way, so the request leaves the connection open."""
    base, requests, connection_headers = server
    assert remote_images.fetch_image(f"{base}/picture.png") is not None
    assert requests == ["/picture.png"]
    assert [str(value).lower() for value in connection_headers] != ["close"]


def test_a_damaged_image_is_left_out_with_a_warning(tmp_path: Path, server) -> None:
    """A picture that downloads whole but cannot be decoded costs the picture, not the export."""
    base, *_ = server
    source = _source(tmp_path, f"{base}/damaged.png")
    options = PdfOptions(source, tmp_path / "damaged.pdf", cover=False, allow_remote_assets=True)
    render_document(options)
    assert _images(tmp_path / "damaged.pdf") == 0
    messages = [event["message"] for event in options.quality_log.events]
    assert any("image/png was left out" in message for message in messages), messages


_WITHOUT_TLS = """
import ssl

def refuse(*args, **kwargs):
    raise FileNotFoundError("this runtime cannot make a TLS context")

ssl.create_default_context = refuse
ssl._create_default_https_context = refuse
import mardas_folio.sidecar
from mardas_folio.publishing import remote_images

assert remote_images._opener is None
assert remote_images.fetch_image("https://images.example.invalid/a.png") is None
"""


def test_the_engine_starts_and_degrades_without_tls() -> None:
    """Only a download needs TLS: a runtime that cannot make a context still starts, and the
    image is reported missing instead of breaking the export."""
    completed = subprocess.run(
        [sys.executable, "-c", _WITHOUT_TLS], capture_output=True, text=True, timeout=120
    )
    assert completed.returncode == 0, completed.stderr


def test_latex_embeds_an_allowed_remote_image(tmp_path: Path, server) -> None:
    base, *_ = server
    source = _source(tmp_path, f"{base}/figure.png")
    render_document(
        PdfOptions(source, tmp_path / "remote.tex", cover=False, allow_remote_assets=True)
    )
    (asset,) = (tmp_path / "remote-assets").glob("*.png")
    assert asset.read_bytes() == PNG
