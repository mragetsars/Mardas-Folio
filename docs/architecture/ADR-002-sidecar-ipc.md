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

Adding optional result fields or methods is backward compatible. Engine API 1.5.0 adds `document.read_text` and `document.save_text` for supported non-Markdown UTF-8 files while retaining `document.read` and `document.save` for Markdown. Removing or changing required fields requires a new protocol version. The native desktop adapter validates the
protocol name and version in the first `system.ready` frame before making the
process available to any caller. An invalid or missing handshake fails startup
before an application request is sent.


## Current runtime

The app version, engine API version and wire protocol version are independent.
For the current values, use the live system.health result or the constants in
`application.py` and `protocol.py`. Health reports runtime information.
A compatible older engine can serve baseline requests after its handshake,
including Library and document recovery during startup. The desktop checks
`system.capabilities` before using optional methods. An absent, failed or
malformed capability response leaves optional methods unavailable. PDF raster
preview requires PDFium and all three preview methods. The desktop uses its
document layout fallback if any method is missing, then falls back to the
baseline document text preview if page composition is also unavailable.
