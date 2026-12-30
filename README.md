# Mardas Folio

![Mardas Folio](./assets/readme/mardas-folio.svg)

> Desktop Markdown authoring and publishing for Persian, English, and mixed RTL/LTR technical documents

![Language](https://img.shields.io/badge/Python-3.10%2B-00786e?style=flat-square&labelColor=292929) ![Typesetter](https://img.shields.io/badge/Typesetter-Native%20%2B%20HarfBuzz-00786e?style=flat-square&labelColor=292929) ![Desktop](https://img.shields.io/badge/Desktop-Tauri-00786e?style=flat-square&labelColor=292929) ![Version](https://img.shields.io/badge/Version-v1.0.0--beta.16-00786e?style=flat-square&labelColor=292929) ![License](https://img.shields.io/badge/License-MIT-00786e?style=flat-square&labelColor=292929)

## Overview

This repository contains **Mardas Folio**, a Markdown authoring and PDF publishing application for Persian, English, and mixed-language technical documents. It combines a native desktop editor with a local rendering engine that turns single documents or ordered multi-file books into print-ready PDF files.

The system is built around its own typesetter. Markdown is parsed and normalized into structured HTML carrying cover metadata, contents, and print rules; the engine then shapes every line with HarfBuzz, breaks paragraphs with the Knuth–Plass algorithm, sets mathematics from OpenType MATH fonts, paginates, and writes the PDF itself. No browser takes part in publishing. Everything runs on the local machine: no document is uploaded, and normal workflows require no network access.

```text
Markdown -> Structured HTML -> Folio typesetter -> PDF
```

The project ships three process interfaces around one engine — a native desktop application, a command-line interface for automation, and a JSON-RPC sidecar that the desktop shell speaks to over standard streams.

## Design

The workspace uses Geist typography and neutral surfaces, with semantic color, spacing, and control tokens shared by light and dark themes. A monochrome accent is the default; eight accent colors are available in Appearance. The turquoise Folio mark stays consistent across workspace themes. Interface colors and publication palettes have separate roles, so changing the workspace theme does not change the document's PDF appearance.

Write and Source edit the same Markdown file; Read presents its content without editing. The optional side preview shares Read's rendering and typography. Document width and text zoom change the workspace view, while publishing settings control the PDF. See the [current design system](./docs/DESIGN_SYSTEM_2.1.fa.md) and [engineering guide](./docs/ENGINEERING.md).

## Features

- **Bidirectional typography.** Per-line direction detection, Persian-aware fonts and punctuation grouping, and separate control of document language and document direction.
- **Desktop authoring.** A CodeMirror 6 editor that renders formatting in place, with callouts, tables, task checkboxes, images, collapsed front matter, and code-language chips shown as the engine will publish them.
- **True-to-output preview.** The export screen composes the real published page — cover, contents, watermark, running footer — on sheets of the configured size with the configured margins, paginated by the document's own page-break rules.
- **Complete option surface.** All 56 publishing options are exposed in a searchable, categorised settings browser; every option carries a one-sentence explanation and inherits from the project file when left untouched.
- **Book projects.** Ordered multi-file books with namespaced identifiers, cross-chapter links, one contents, one bibliography, and a single PDF artifact.
- **Semantic numbering.** Deterministic figure, table, equation, and listing numbers with `@fig:`, `@tbl:`, `@eq:`, and `@lst:` cross-references and generated lists.
- **Offline citations.** Local BibTeX and CSL JSON sources resolved to author-date or numeric citations with a generated bibliography and no network lookup.
- **Rich Markdown.** GitHub-flavoured syntax, natively typeset formulas, offline Mermaid flowchart diagrams, enhanced code blocks with titles and line highlighting, footnotes, callouts, and bounded local images.
- **PDF navigation.** Outline bookmarks, internal link destinations, page labels, and running footers that stay consistent after cover and content merging.
- **Publication quality gates.** A strict profile that fails instead of silently degrading when maths, fonts, or navigation cannot be produced, with a structured JSON evidence report.

## Architecture

### Markdown processing

The Markdown layer handles front matter, heading collection, contents and PDF outline generation, GitHub-style task lists and alerts, autolinks, heading anchors, image captions, enhanced code blocks, Mermaid diagrams, extended callouts, footnotes, safe HTML, local image embedding with blocked placeholders, print-fit wide tables, math protection, and direction-aware metadata. It normalizes captions for images, tables, listings, and diagrams so the PDF layer can keep a caption with its block.

The reference engine assigns stable numbers and destinations to labelled objects and resolves semantic references before bidi isolation. The citation engine loads bounded local sources, resolves citations after book assembly, and generates one linked bibliography.

### PDF rendering

The typesetter validates page size and margins, applies the template's design (palette or accent colour, body and heading fonts, type scale, and mode), sets formulas natively, separates the cover from numbered content pages, applies watermarks, writes PDF metadata and bookmarks, and adds page labels and running footers. Markdown, Note and Book share one canonical template; Résumé and Sheet each have their own.

Print-flow rules keep headings with their first block, protect paragraphs from orphan and widow lines, and let long code blocks or large tables split only when avoiding the split would waste a page. Both navigation layers — the visible contents and the viewer outline — resolve to the same heading destinations after metadata writing and cover merging.

### Interfaces

| Interface | Command | Purpose |
| :--- | :--- | :--- |
| Desktop application | — | Native authoring workspace, book projects, and PDF export |
| Command line | `folio` | Automation, CI, and scripted publishing |
| Browser GUI | `folio-gui` | Local single-document and project workspace in a browser |
| Sidecar | `folio-sidecar` | Versioned JSON-RPC over standard streams for desktop clients |

The sidecar opens no localhost port, reports progress, and supports cooperative cancellation. JSON-RPC messages use `stdout`; operational logs use `stderr`. Architecture decisions and the protocol contract live under [`docs/architecture/`](./docs/architecture/).

### Document safety

Saving is conflict-aware. Every write carries the revision the document was opened at, so when a file changes outside the application the save is refused and the conflict is reported instead of overwriting the external edit. Unsaved buffers are kept in per-document recovery snapshots and offered back after an unexpected exit. The editor is the bundled CodeMirror 6 build; if it cannot start, the workspace degrades to a plain `textarea` that keeps saving, recovery, and export working rather than leaving the user with no editor at all.

## Quick Start

### Desktop application

Download the package for your operating system from the [Releases](https://github.com/mragetsars/Mardas-Folio/releases) page. Each package embeds the publishing engine with Python and its fonts, so no separate installation is required.

| Platform | Package |
| :--- | :--- |
| Windows 11 or Server 2019+ | `Mardas-Folio-X.Y.Z-windows-x86_64-setup.exe` |
| macOS 14+ (Apple Silicon or Intel) | `Mardas-Folio-X.Y.Z-macos-arm64.dmg`, `-macos-x86_64.dmg` |
| Linux x86-64 (built on Ubuntu 22.04) | `Mardas-Folio-X.Y.Z-linux-x86_64.AppImage`, `.deb` |

#### Opening a release that is not yet code-signed

These packages are not signed with a Windows Authenticode certificate or an
Apple Developer ID yet, so Windows and macOS will warn that the publisher cannot
be verified. The warning is about the absence of a paid publisher certificate,
not about the contents of the package. Every release artifact is checksummed and
attested, and [Release Verification](#release-verification-and-offline-bundles)
describes how to confirm you have the file this repository built.

- **Windows** — SmartScreen shows "Windows protected your PC". Choose **More
  info**, then **Run anyway**.
- **macOS** — Gatekeeper reports that the application "cannot be opened because
  the developer cannot be verified". Open the DMG, drag the application to
  `/Applications`, then right-click it and choose **Open**, and confirm **Open**
  in the dialog. Double-clicking it will not offer that choice.
- **Linux** — unaffected; there is no publisher-trust prompt. Mark the AppImage
  executable with `chmod +x` before running it.

### Command line

```bash
git clone https://github.com/mragetsars/Mardas-Folio.git
cd Mardas-Folio
python -m venv .venv
source .venv/bin/activate
pip install -e .
```

Render a PDF:

```bash
folio input.md -o output.pdf --toc --style modern --palette emerald --mode light
```

Validate a document, inspect resolved configuration, and diagnose the environment without typesetting a PDF:

```bash
folio init
folio validate input.md
folio explain-config input.md
folio doctor input.md
```

The nearest `mardas.toml` is discovered from the document directory upward. Command-line options override project values, which override equivalent front-matter values.

Build an ordered multi-file book:

```bash
folio init my-book --book
folio validate-book my-book
folio build-book my-book
```

Enable the strict publication profile for thesis, journal, and release artifacts. It fails instead of degrading when MathJax remains unresolved, a required font is unavailable, or PDF navigation cannot be preserved:

```bash
folio input.md -o output.pdf \
  --quality-profile strict-publication \
  --require-font Vazirmatn \
  --quality-report build/output-quality.json
```

Mardas Folio does not redistribute font binaries; install the required families locally or point `--font-dir` at trusted font files.

Number figures, tables, equations, and listings and reference them semantically:

```toml
[references]
enabled = true
numbering_scope = "chapter"
list_of_figures = true
```

```markdown
See @fig:architecture for the processing pipeline.

![Architecture](assets/architecture.svg)

*Figure. Processing architecture.* {#fig:architecture}
```

Audit source accessibility and inspect a finished PDF:

```bash
folio audit-accessibility report.md
folio audit-book-accessibility path/to/book
folio audit-pdf dist/book.pdf --profile all
```

The complete option reference, including citations, branding, watermarks, and appearance, is in the guides.

### Browser workspace

The browser GUI opens a single document, or a real on-disk project:

```bash
folio-gui
folio-gui --project path/to/project
```

Project Workspace mode adds a project file tree, chapter badges, a Problems panel backed by the same diagnostics as the CLI, renderer-backed preview, and full-book preview and export. Saves use content hashes and atomic replacement, so a stale edit is rejected rather than overwriting an external change. **Open Bundle** and **Save Bundle** handle portable `.mardas.json` snapshots containing Markdown, export options, and attached assets; those are separate from the live project opened with `--project`.

### Building the runtime from source

Release engineering builds the portable rendering runtime on its target operating system, then verifies the frozen executable, its SHA-256 manifest, its fonts, and a Unicode-path render:

```bash
python -m pip install -e '.[desktop]'
python scripts/build_standalone_runtime.py --clean
python scripts/verify_standalone_runtime.py \
  build/standalone-runtime/Mardas-Folio-1.0.0-beta.16-runtime-linux-x86_64 \
  --render
```

The desktop shell lives under `apps/desktop/`. Its offline frontend is built and integrity-checked with `scripts/build_desktop_frontend.py` and `scripts/verify_desktop_frontend.py`.

## Repository Structure

The project is organized as follows:

```text
Mardas-Folio/
├── src/mardas_folio/          # Python publishing engine
│   ├── markdown.py             # Parsing, front matter, contents, math, Mermaid, footnotes, safe HTML
│   ├── renderer.py             # Conversion orchestration, quality checks, and publication
│   ├── typeset/                # Native typesetter: shaping, line breaking, math, pagination, PDF
│   ├── references.py           # Numbered objects, labels, cross-references, generated lists
│   ├── citations.py            # Offline BibTeX/CSL JSON parsing and bibliography output
│   ├── book.py                 # Chapter manifest, namespacing, cross-links, book assembly
│   ├── application.py          # Application API shared by the CLI and the sidecar
│   ├── document_store.py       # Bounded reads, revisions and conflict-aware saves
│   ├── document_assets.py      # Bounded discovery and anchored asset imports
│   ├── render_requests.py      # Request validation and publication configuration
│   ├── render_contracts.py     # Browser-independent publishing types and errors
│   ├── page_geometry.py        # Physical page sizes, units and preview geometry
│   ├── print_layout.py         # Dynamic print variables and packaged print CSS
│   ├── sidecar.py              # Stdio JSON-RPC process for the desktop client
│   ├── protocol.py             # Versioned JSON-RPC envelope and error contract
│   ├── cli.py                  # Conversion command-line interface
│   ├── config.py               # mardas.toml discovery, validation, and resolution
│   ├── workspace.py            # Bounded project tree, file I/O, preview, and book export
│   ├── gui.py                  # Local browser-based GUI backend
│   └── assets/                 # Bundled fonts, style sheets, GUI shell, logos, and vendored MathJax
├── apps/desktop/               # Native desktop application
│   ├── src-tauri/              # Rust shell, window, native dialogs, sidecar lifecycle
│   ├── frontend/               # Application interface, export preview, workspace
│   ├── editor-src/             # CodeMirror 6 editor sources bundled into the frontend
│   └── tests/                  # Node test suite for the interface contracts
├── docs/                       # Guides, architecture decisions, release and security policy
│   └── guides/                 # Complete English and Persian user guides
├── examples/                   # Typography fixture and locally generated guide PDFs
├── packaging/                  # PyInstaller entrypoint and frozen-runtime specification
├── schemas/                    # Versioned sidecar JSON-RPC schemas
├── scripts/                    # Checks, distributions, runtime builds, visual QA
├── tests/                      # Python test suite
├── assets/readme/              # Repository landing artwork
├── .github/workflows/          # Continuous integration and release automation
├── pyproject.toml              # Package metadata and dependencies
├── LICENSE                     # MIT license
└── README.md                   # Project overview and usage
```

## Documentation

Mardas Folio uses a guide-first documentation model; the guides are both the user manual and a live rendering sample.

- [English Guide](./docs/guides/GUIDE.en.md) — complete English manual.
- [راهنمای فارسی](./docs/guides/GUIDE.fa.md) — complete Persian/RTL manual.
- Native guides you can open in the app or publish: the Sheet guide ([English](./docs/guides/GUIDE.en.sheet.json), [فارسی](./docs/guides/GUIDE.fa.sheet.json)) and the Résumé guide ([English](./docs/guides/GUIDE.en.resume.json), [فارسی](./docs/guides/GUIDE.fa.resume.json)).
- [Documentation map](./docs/README.md) — index for release, maintenance, security, and documentation policy.

### PDF samples

[Browse all six guides](https://mragetsars.github.io/Mardas-Folio/) or open a PDF directly.

| Document | English | فارسی |
| --- | --- | --- |
| Markdown | [English PDF](https://mragetsars.github.io/Mardas-Folio/GUIDE.en.pdf) | [راهنمای مارک‌داون](https://mragetsars.github.io/Mardas-Folio/GUIDE.fa.pdf) |
| Sheet | [English PDF](https://mragetsars.github.io/Mardas-Folio/GUIDE.en.sheet.pdf) | [راهنمای برگه](https://mragetsars.github.io/Mardas-Folio/GUIDE.fa.sheet.pdf) |
| Résumé | [English PDF](https://mragetsars.github.io/Mardas-Folio/GUIDE.en.resume.pdf) | [راهنمای رزومه](https://mragetsars.github.io/Mardas-Folio/GUIDE.fa.resume.pdf) |

These links always point to the latest verified set. To build all six locally, install the development dependencies and run `./scripts/build_examples.sh`. The PDFs go into `examples/` and stay out of Git.

Operations references: [Changelog](./docs/CHANGELOG.md), [Release checklist](./docs/RELEASE.md), [Maintenance workflow](./docs/MAINTENANCE.md), [Distribution](./docs/DISTRIBUTION.md), [Updates](./docs/UPDATES.md), [Security policy](./docs/SECURITY.md), [Release signing](./docs/RELEASE_SIGNING.md), and [Documentation policy](./docs/DOCUMENTATION.md).

## Release Verification and Offline Bundles

Tagged releases are verified on Linux, Windows, and macOS. The workflow builds deterministic wheel and source distributions, an SPDX 2.3 SBOM, platform-specific offline Python wheel bundles, the frozen sidecar runtime, and the native desktop packages, then stages a GitHub draft release. A source checkout is not evidence that those target-platform jobs, installer smoke tests, signing, or notarization completed for a particular release.

Verify a downloaded release directory before installing:

```bash
sha256sum -c CHECKSUMS.sha256
python scripts/finalize_release_artifacts.py \
  --artifact-dir . \
  --version X.Y.Z \
  --require-sbom \
  --verify-only
```

Official artifacts can also be checked against their signed provenance:

```bash
gh attestation verify mardas_folio-X.Y.Z-py3-none-any.whl \
  --repo mragetsars/Mardas-Folio
```

An offline Python bundle is installed from its extracted directory with `python install.py --target mardas-folio-venv`. The installer verifies the embedded checksums and invokes pip with `--no-index`; nothing else is needed, because PDF, HTML, and LaTeX export run on the bundled typesetter.

## Testing

```bash
pip install -e .[dev]
./scripts/check.sh                     # Ruff, scoped Pyright, and the Python suite
npm --prefix apps/desktop test         # Desktop interface contracts
npm --prefix apps/desktop run check:editor   # Committed editor bundle matches its sources
```

The Python suite covers Markdown transformation, direction handling, contents and outline generation, code highlighting, Mermaid rendering, MathJax preservation, callouts, safe HTML, footnotes, image boundaries, renderer options, page-size handling, wide-table fitting, workspace persistence, appearance validation, the sidecar protocol, and packaging contracts. The Node suite covers the export option schema, page geometry and pagination, editor commands, preview security, and interface state.

Before tagging a release, run the consolidated gate rather than the individual commands:

```bash
./scripts/release_gate.sh
```

Continuous integration runs the full suite on Linux, Windows, and macOS across Python 3.10 through 3.13, plus a wheel-render smoke that produces a Unicode-path mixed RTL/LTR PDF from the built wheel on all three systems.

## Security Model

Mardas Folio is a local publishing tool. Local Markdown images and front-matter branding logos are resolved relative to the document, restricted to supported regular image files inside that document root, and embedded before typesetting. Out-of-bound paths, symlink escapes, unsupported files, and oversized images are rejected or drawn as visible blocked placeholders.

Remote `http(s)` images are blocked by default; `--allow-remote-assets` opts in for trusted documents, and the engine then downloads each image itself (http(s) only, at most 16 MiB, with redirects to other schemes refused) and embeds it. Raw HTML is sanitized unless `--unsafe-html` is used, and no script in a document is ever run. Bibliography sources are bounded local files and citation rendering performs no network lookup. No browser or other external program takes part in publishing. Output files are written atomically, and the CLI rejects input, output, and debug paths that resolve to the same file.

See [docs/SECURITY.md](./docs/SECURITY.md) for the full trust boundary.

## Limitations

- Accessibility and PDF audits are readiness checks. The project does **not** claim PDF/UA or PDF/A conformance without an independent standards validator, and the PDF output is not tagged.
- Desktop packages are code-signed and notarized only when a release is built with the corresponding credentials. An unsigned package will show an operating-system warning on first launch.
- The typesetter bundles its fonts, all under the SIL Open Font License: IBM Plex Sans and Mono, Libertinus Serif and Math, Caladea, Vazirmatn, and Noto Naskh Arabic. Other families come from a document's font folder (`--font-dir`); a font whose licence forbids embedding is left out.
- The Linux AppImage is built and tested on Ubuntu 22.04. Newer glibc distributions may work, but that is the published acceptance baseline.
- Equations are typeset by MathJax during export; the editor's export preview shows their source and reports how many are pending.

## Contributors

This project was developed and maintained by:

- **[mragetsars](https://github.com/mragetsars)**

## License

This project is licensed under the MIT License. See [LICENSE](./LICENSE) for details.
