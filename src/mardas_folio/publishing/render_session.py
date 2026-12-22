"""The thread a render worker runs its exports on."""

from __future__ import annotations

import threading


class RenderSession:
    """Thread-affine context for the exports one render worker runs in sequence.

    The native typesetter starts no helper process and keeps its caches in the engine
    itself, so a session holds no resources. It keeps the contract render workers rely
    on: a session belongs to the thread that first uses it, and ``close`` and
    ``restart`` are safe at any point in its life.
    """

    def __init__(self) -> None:
        self._owner_thread: threading.Thread | None = None
        self._claim_lock = threading.Lock()

    def __enter__(self) -> "RenderSession":
        self.claim_thread()
        return self

    def __exit__(self, exc_type: object, exc: object, traceback: object) -> None:
        self.close()

    def claim_thread(self) -> None:
        """Bind the first caller or verify ownership before using the session."""
        current = threading.current_thread()
        with self._claim_lock:
            if self._owner_thread is None:
                self._owner_thread = current
            elif self._owner_thread is not current:
                raise RuntimeError("RenderSession must only be used from its owning thread.")

    def close(self) -> None:
        self.claim_thread()

    def restart(self) -> None:
        """Start the next export from a clean state."""
        self.claim_thread()
