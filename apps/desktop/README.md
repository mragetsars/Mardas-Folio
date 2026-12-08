# Mardas Folio Desktop

This directory contains the native desktop product shipped with Mardas Folio.

```text
frontend/       offline Start Center, Quick Export, and bundled CodeMirror workspace
src-tauri/      native Tauri shell and sidecar process manager
tests/          Node.js frontend contract tests
dist/           generated frontend output; never commit
```

`frontend/js/core/` contains state, schemas and host adapters; `frontend/js/ui/`
contains DOM components with explicit dependencies and teardown. `main.mjs`
composes the workspace. Export controls share the radio-group and icon primitives.
Behavioral component tests live in `tests/browser/` at the repository root and run
with `MARDAS_BROWSER_TESTS=1 python -m pytest -q tests/browser`. See the
[engineering guide](../../docs/ENGINEERING.md) for ownership and fixture rules.

Published packages target Windows 11 x86-64 (or Windows Server 2019+),
macOS 14+ on ARM64 and x86-64, and x86-64 Linux with Ubuntu 22.04 as the
release-tested baseline. Native runtimes and packages are built on their target
operating system; they are not cross-compiled release evidence.

## Product name and bundle identifier

The product is **Mardas Folio**: `productName`, `mainBinaryName`, every release
artifact (`Mardas-Folio-X.Y.Z-*`), the window title and the whole interface.

The bundle identifier is `io.github.mragetsars.mardas-folio`. It is the key the
updater matches an installed application by, and the name of the per-user config
and data directory, so it is the one identifier here that cannot be changed
cheaply: to an installed client a new identifier is a different application,
which stops updates arriving and orphans saved preferences, recent documents and
recovery snapshots. It was moved onto the product name before the first release,
while no published artifact and no install addressed the old one. Changing it
again is a migration, not a rebrand, and needs its own change with a
data-migration path.

Note that `tauri.conf.json` rejects unknown keys, so this rationale cannot live
in the file as a comment — `cargo check` fails on any extra field.

## Authoring workspace

The authoring workspace provides a conflict-safe document lifecycle on top of the sidecar API:

- multiple Markdown tabs and saved-session restore;
- bounded local recovery snapshots for dirty buffers;
- atomic Markdown and supported-text saves with revision-based external-change detection;
- outline, top-level front-matter form, assets, citations, and diagnostics panels;
- literal find/replace and Markdown formatting commands;
- validation and sanitized preview of unsaved text without overwriting the source file.

The former textarea foundation is now replaced by CodeMirror 6 behind the editor adapter. The editor source is bundled deterministically into `frontend/js/vendor/`, committed with third-party notices, and loaded only from application resources; no CDN or runtime network dependency is used. PDF export remains authoritative for MathJax, Mermaid, pagination, and print fidelity.

## Interface design

The desktop interface uses Geist Sans, Geist Mono, and the Geist neutral and status scales.
`frontend/design/tokens.css` owns light and dark colors, typography, spacing, and control sizes.
Use its `--ui-*` roles in the workbench and feature styles. [Geist foundations](https://vercel.com/geist/introduction) · [Geist colors](https://vercel.com/geist/colors)

`frontend/design/components.css` defines buttons, fields, switches, focus rings, panels, and dialogs.
Use the shared classes for appearance and set placement and sizing in the feature stylesheet.
The interface accent supplies primary action fills, ink and tints for selected controls, links,
focus indicators, and editor selection. The original Trial palette supplies the eight accent options.
Black and white (`monochrome`) is the default for a new installation and after resetting preferences.
Document palettes are configured in the publishing engine.

## Local contract checks

```bash
npm --prefix apps/desktop ci --no-audit --no-fund
npm --prefix apps/desktop run check:editor
python scripts/build_desktop_frontend.py
python scripts/verify_desktop_frontend.py apps/desktop/dist
node --test apps/desktop/tests/*.test.mjs
python -m pytest -q tests/desktop/test_desktop_app.py
```

## Windows installer build

First build the frozen sidecar runtime, which carries the typesetter and its fonts. Then install Rust and Tauri CLI and run:

```powershell
cargo install tauri-cli --version 2.11.4 --locked
python scripts/build_desktop_app.py `
  --runtime build/standalone-runtime/Mardas-Folio-X.Y.Z-runtime-windows-x86_64 `
  --clean
```

The checked-in `rust-toolchain.toml` pins Rust 1.97.1 and `Cargo.lock` pins the application graph. Both desktop builders pass `--locked`; update and review the lockfile explicitly whenever Rust dependencies change.

Do not commit `dist/`, `src-tauri/target/`, or staged files below `src-tauri/resources/sidecar/`.
