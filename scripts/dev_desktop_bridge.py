#!/usr/bin/env python3
"""Run the desktop frontend in an ordinary browser against the real rendering engine.

The native shell is replaced by a small loopback server that speaks to the engine the
same way `src-tauri/src/sidecar.rs` does: one `mardas_folio.sidecar` process over
newline-delimited JSON-RPC, with progress notifications forwarded as `sidecar-progress`
events. The frontend source is served as-is, so CSS and module edits show up on reload.

Native dialogs have no browser equivalent. A picker first consumes
`globalThis.__bridgePick` (a path, or a list of paths for multi-file pickers) when a
test or automation set it, and otherwise asks with `prompt()`.

This is a development tool: it binds to 127.0.0.1, requires a per-run token for every
engine call and only serves local files below the `--documents` directory.
"""

from __future__ import annotations

import argparse
import itertools
import json
import mimetypes
import os
import queue
import secrets
import subprocess
import sys
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "apps" / "desktop" / "frontend"
MATHJAX = ROOT / "src" / "mardas_folio" / "assets" / "mathjax"
REQUEST_TIMEOUT_S = 600
SHIM = r"""
(() => {
  const token = document.currentScript.dataset.token;
  const listeners = new Map();
  const events = new EventSource(`/__bridge/events?token=${token}`);
  events.onmessage = (message) => {
    const { event, payload } = JSON.parse(message.data);
    for (const callback of listeners.get(event) || []) callback({ event, payload });
  };
  const MULTI = new Set(["pick_library_files", "pick_markdown_files"]);
  function pick(command, args) {
    const queued = globalThis.__bridgePick;
    if (queued !== undefined) {
      delete globalThis.__bridgePick;
      return queued;
    }
    const answer = prompt(`${command} — path`, args?.suggested_path || "");
    if (!answer) return MULTI.has(command) ? [] : null;
    return MULTI.has(command) ? answer.split(/\n|;/).map((item) => item.trim()).filter(Boolean) : answer;
  }
  async function invoke(command, args = {}) {
    if (command.startsWith("pick_")) return pick(command, args);
    const response = await fetch("/__bridge/invoke", {
      method: "POST",
      headers: { "content-type": "application/json", "x-bridge-token": token },
      body: JSON.stringify({ command, args }),
    });
    const body = await response.json();
    if (!body.ok) throw body.error;
    return body.result;
  }
  globalThis.__TAURI__ = {
    core: {
      invoke,
      convertFileSrc: (path) => `/__bridge/file?token=${token}&path=${encodeURIComponent(path)}`,
    },
    event: {
      listen: async (event, callback) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(callback);
        return () => listeners.get(event)?.delete(callback);
      },
    },
  };
})();
"""


class Engine:
    """One sidecar process with the native shell's request/response routing."""

    def __init__(self, environment: dict[str, str], publish: Any) -> None:
        self._publish = publish
        self._pending: dict[str, queue.Queue[dict[str, Any]]] = {}
        self._lock = threading.Lock()
        self._ids = itertools.count(1)
        self._process = subprocess.Popen(
            [sys.executable, "-m", "mardas_folio.sidecar"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            env=environment,
            cwd=ROOT,
        )
        self._ready = threading.Event()
        threading.Thread(target=self._read, name="bridge-engine-stdout", daemon=True).start()
        if not self._ready.wait(60):
            raise RuntimeError("The engine did not complete its startup handshake.")

    def _read(self) -> None:
        assert self._process.stdout is not None
        for line in self._process.stdout:
            payload = json.loads(line)
            key = json.dumps(payload.get("id"))
            with self._lock:
                waiter = self._pending.pop(key, None) if "id" in payload else None
            if waiter is not None:
                waiter.put(payload)
            elif payload.get("method") == "system.ready":
                self._ready.set()
            elif payload.get("method") == "job.progress":
                self._publish("sidecar-progress", payload)
            else:
                self._publish("sidecar-notification", payload)
        with self._lock:
            pending, self._pending = self._pending, {}
        for waiter in pending.values():
            waiter.put({"error": {"code": -32000, "message": "The rendering engine has stopped."}})

    def request(self, request_id: Any, method: str, params: Any) -> Any:
        waiter: queue.Queue[dict[str, Any]] = queue.Queue(maxsize=1)
        key = json.dumps(request_id)
        with self._lock:
            self._pending[key] = waiter
            assert self._process.stdin is not None
            message = {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params}
            self._process.stdin.write((json.dumps(message, ensure_ascii=False) + "\n").encode())
            self._process.stdin.flush()
        response = waiter.get(timeout=REQUEST_TIMEOUT_S)
        if "error" in response:
            raise BridgeError(json.dumps(response["error"], ensure_ascii=False))
        return response.get("result")

    def close(self) -> None:
        try:
            self.request(f"bridge-shutdown-{next(self._ids)}", "system.shutdown", {"force": True})
        except Exception:
            pass
        try:
            self._process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self._process.kill()


class BridgeError(Exception):
    pass


class Bridge:
    def __init__(self, documents: Path, library: Path) -> None:
        self.token = secrets.token_urlsafe(18)
        self.documents = documents.resolve()
        self._subscribers: set[queue.Queue[str]] = set()
        self._subscriber_lock = threading.Lock()
        environment = dict(os.environ)
        environment["MARDAS_FOLIO_LIBRARY_DIR"] = str(library)
        environment["PYTHONPATH"] = os.pathsep.join(
            filter(None, [str(ROOT / "src"), environment.get("PYTHONPATH")])
        )
        self.engine = Engine(environment, self.publish)
        self._control_ids = itertools.count(1)

    def publish(self, event: str, payload: Any) -> None:
        data = json.dumps({"event": event, "payload": payload}, ensure_ascii=False)
        with self._subscriber_lock:
            for subscriber in list(self._subscribers):
                subscriber.put(data)

    def subscribe(self) -> queue.Queue[str]:
        subscriber: queue.Queue[str] = queue.Queue()
        with self._subscriber_lock:
            self._subscribers.add(subscriber)
        return subscriber

    def unsubscribe(self, subscriber: queue.Queue[str]) -> None:
        with self._subscriber_lock:
            self._subscribers.discard(subscriber)

    def invoke(self, command: str, args: dict[str, Any]) -> Any:
        if command == "sidecar_request":
            if args.get("method") in {"system.shutdown", "job.cancel"}:
                raise BridgeError("Control methods must use their dedicated desktop command.")
            return self.engine.request(
                args.get("request_id"), args["method"], args.get("params", {})
            )
        if command == "sidecar_cancel":
            return self.engine.request(
                f"bridge-cancel-{next(self._control_ids)}",
                "job.cancel",
                {"request_id": args.get("request_id")},
            )
        if command == "desktop_info":
            return {"name": "mardas-folio", "version": "dev-bridge", "native_shell": False}
        if command == "take_launch_files":
            return []
        if command in {"allow_document_images", "open_path", "reveal_path"}:
            return None
        if command == "updater_status":
            return {"enabled": False, "reason": "Development bridge"}
        if command.startswith("updater_"):
            raise BridgeError("Updates are not available in the development bridge.")
        raise BridgeError(f"Unknown desktop command: {command}")

    def readable(self, value: str) -> Path | None:
        candidate = Path(value).expanduser().resolve()
        if candidate.is_file() and candidate.is_relative_to(self.documents):
            return candidate
        return None


def handler_for(bridge: Bridge, frontend: Path) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self, value: str | None) -> bool:
            return bool(value) and secrets.compare_digest(str(value), bridge.token)

        def do_POST(self) -> None:  # noqa: N802
            if urlparse(self.path).path != "/__bridge/invoke" or not self._authorized(
                self.headers.get("x-bridge-token")
            ):
                self._send(HTTPStatus.FORBIDDEN, b"{}", "application/json")
                return
            length = int(self.headers.get("Content-Length") or 0)
            request = json.loads(self.rfile.read(length) or b"{}")
            try:
                result = {
                    "ok": True,
                    "result": bridge.invoke(request["command"], request.get("args") or {}),
                }
            except BridgeError as exc:
                result = {"ok": False, "error": str(exc)}
            except Exception as exc:  # noqa: BLE001 - surfaced to the page like a native error
                result = {"ok": False, "error": f"Bridge failure: {exc}"}
            self._send(
                HTTPStatus.OK, json.dumps(result, ensure_ascii=False).encode(), "application/json"
            )

        def do_GET(self) -> None:  # noqa: N802
            url = urlparse(self.path)
            query = parse_qs(url.query)
            if url.path == "/__bridge/events":
                if not self._authorized((query.get("token") or [None])[0]):
                    self._send(HTTPStatus.FORBIDDEN, b"", "text/plain")
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                subscriber = bridge.subscribe()
                try:
                    while True:
                        try:
                            data = subscriber.get(timeout=15)
                            self.wfile.write(f"data: {data}\n\n".encode())
                        except queue.Empty:
                            self.wfile.write(b": keep-alive\n\n")
                        self.wfile.flush()
                except OSError:
                    pass
                finally:
                    bridge.unsubscribe(subscriber)
                return
            if url.path == "/__bridge/file":
                path = bridge.readable(unquote((query.get("path") or [""])[0]))
                if path is None or not self._authorized((query.get("token") or [None])[0]):
                    self._send(HTTPStatus.NOT_FOUND, b"", "text/plain")
                    return
                kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
                self._send(HTTPStatus.OK, path.read_bytes(), kind)
                return
            if url.path == "/__bridge/tauri.js":
                self._send(HTTPStatus.OK, SHIM.encode(), "text/javascript; charset=utf-8")
                return
            if url.path in {"/", "/index.html"}:
                html = (frontend / "index.html").read_text(encoding="utf-8")
                html = html.replace("__MARDAS_VERSION__", "dev")
                html = html.replace(
                    '<script type="module" src="./js/main.mjs"></script>',
                    f'<script src="/__bridge/tauri.js" data-token="{bridge.token}"></script>\n'
                    '<script type="module" src="./js/main.mjs"></script>',
                )
                self._send(HTTPStatus.OK, html.encode(), "text/html; charset=utf-8")
                return
            if url.path.startswith("/js/vendor/mathjax/"):
                target = (MATHJAX / url.path.rsplit("/", 1)[-1]).resolve()
                if target.parent == MATHJAX.resolve() and target.is_file():
                    data = target.read_bytes()
                    if target.name == "tex-svg-full.js":
                        sys.path.insert(0, str(ROOT / "scripts"))
                        from prepare_preview_mathjax import prepare_preview_mathjax

                        data = prepare_preview_mathjax(data)
                    self._send(HTTPStatus.OK, data, "text/javascript; charset=utf-8")
                    return
            target = (frontend / unquote(url.path).lstrip("/")).resolve()
            if target.is_file() and target.is_relative_to(frontend):
                kind = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                if target.suffix == ".mjs":
                    kind = "text/javascript; charset=utf-8"
                self._send(HTTPStatus.OK, target.read_bytes(), kind)
                return
            self._send(HTTPStatus.NOT_FOUND, b"", "text/plain")

    return Handler


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--documents", type=Path, required=True, help="Root of readable files")
    parser.add_argument(
        "--library",
        type=Path,
        default=ROOT / "build" / "local-containment" / "dev-bridge" / "library",
    )
    parser.add_argument("--frontend", type=Path, default=FRONTEND)
    args = parser.parse_args(argv)
    args.library.mkdir(parents=True, exist_ok=True)
    bridge = Bridge(args.documents, args.library)
    server = ThreadingHTTPServer(
        ("127.0.0.1", args.port), handler_for(bridge, args.frontend.resolve())
    )
    server.daemon_threads = True
    print(f"Mardas Folio development bridge: http://127.0.0.1:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        bridge.engine.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
