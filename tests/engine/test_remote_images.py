"""Remote images reach the publication only when the document allows them."""

from __future__ import annotations

import base64
import subprocess
import sys
import threading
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


@pytest.fixture
def server():
    requests: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 - the http.server contract
            requests.append(self.path)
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
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.end_headers()
            self.wfile.write(PNG)

        def log_message(self, *args: object) -> None:
            pass

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}", requests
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
    base, requests = server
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


@pytest.mark.parametrize("path", ["/to-file", "/huge"])
def test_unsafe_or_oversized_downloads_are_left_out(tmp_path: Path, server, path: str) -> None:
    base, _ = server
    assert remote_images.fetch_image(f"{base}{path}") is None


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
    base, _ = server
    source = _source(tmp_path, f"{base}/figure.png")
    render_document(
        PdfOptions(source, tmp_path / "remote.tex", cover=False, allow_remote_assets=True)
    )
    (asset,) = (tmp_path / "remote-assets").iterdir()
    assert asset.read_bytes() == PNG
