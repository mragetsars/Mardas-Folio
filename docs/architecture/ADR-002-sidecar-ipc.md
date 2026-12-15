# ADR-002: Versioned sidecar IPC over standard streams

- **Status:** Accepted
- **Date:** 2026-07-30

## Decision

The desktop process communicates with the rendering engine through newline-delimited JSON-RPC 2.0 over `stdin` and `stdout`.

- Protocol name: `mardas-sidecar`
- Protocol version: `1`
- Engine API version at the document API milestone: `1.5.0`
- Maximum request line/envelope: 64 MiB
- Maximum UTF-8 document text: 8 MiB
- Maximum active heavy application job: one
- Logs: `stderr` only
- Structured messages: `stdout` only

The schemas in `schemas/sidecar/v1/` define the stable envelope. `system.capabilities` advertises available methods and render options. Document, project, bibliography, book, support, preview, validation, and rendering methods share the single heavy-job executor; health, capabilities, cancellation, and shutdown remain responsive control methods. Long operations publish `job.progress` notifications and can be interrupted through `job.cancel`.

## Rationale

Standard streams avoid localhost ports, browser-origin concerns, port collisions, and firewall prompts. They also make child-process lifecycle, cancellation, test fixtures, and Tauri sidecar integration explicit.

## Compatibility rule

Adding optional result fields or methods is backward compatible. Engine API 1.5.0 adds `document.read_text` and `document.save_text` for supported non-Markdown UTF-8 files while retaining `document.read` and `document.save` for Markdown. Removing or changing required fields requires a new protocol version. Desktop clients must call `system.health` and compare the protocol and engine API versions before submitting work.


## Current runtime

The app version, engine API version and wire protocol version are independent.
For the current values, use the live system.health result or the constants in
application.py and protocol.py. Use system.capabilities to determine which
optional methods the engine can execute. In particular, the PDF raster preview
methods require PDFium. The desktop uses the document layout fallback if the
engine cannot advertise a PDF preview capability.
