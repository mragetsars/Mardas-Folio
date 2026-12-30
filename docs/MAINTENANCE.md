# Maintenance Workflow

This document keeps routine project work predictable and patch-friendly.

See [Engineering](./ENGINEERING.md) for module ownership, test and fixture rules,
and the independently runnable browser component suite for the desktop interface.

## Desktop document lifecycle checks

After changing editor state, tab activation, metadata forms or undo behavior,
build the committed editor bundle and exercise the actual browser interface:

```bash
npm --prefix apps/desktop run build:editor
npm --prefix apps/desktop test
python scripts/build_desktop_frontend.py
python scripts/audit_desktop_documents.py
```

The document audit types through CodeMirror, keeps a separate history in two
tabs, restores caret and scroll, follows tab focus after keyboard activation,
and edits metadata while preserving structured YAML. It runs in English and
Persian, in light and dark themes. It also suspends native image grants while
typing, opening multiple files, closing a tab and returning Home, to verify
that the visible buffer always belongs to the selected document.
Directly assigning the hidden mirror textarea
does not exercise CodeMirror's document state or undo history.

To regenerate desktop icons, install the optional artwork tools with
`python -m pip install -e '.[artwork]'`, then run
`python scripts/generate_desktop_icons.py`. CairoSVG and Pillow belong to this
development workflow; the PDF publishing runtime does not require them.

## Local checks

Run the default quality gate before creating a patch or tag:

```bash
./scripts/check.sh
./scripts/check_critical_coverage.sh
python -m pytest -q tests/engine/test_project_config.py tests/engine/test_book_mode.py tests/engine/test_cross_references.py
```

The script runs Ruff, the scoped Pyright contract, and pytest from the repository root. `check_critical_coverage.sh` separately measures line and branch coverage across publication quality, PDF navigation, protocol, application and workspace operations, and the extracted file, request and layout services. It disables third-party pytest plugin autoload by default so local virtualenv plugins cannot change release-gate behavior; set `MARDAS_ALLOW_PYTEST_PLUGINS=1` only when intentionally debugging pytest plugins. To include real render smoke tests, including PDF metadata and outline inspection, enable the optional environment flag:

```bash
MARDAS_RENDER_SMOKE=1 ./scripts/check.sh
```

For slow CI runners, `MARDAS_RENDER_SMOKE_TIMEOUT` controls the outer smoke-command timeout:

```bash
MARDAS_RENDER_SMOKE=1 MARDAS_TIMEOUT_MS=600000 MARDAS_RENDER_SMOKE_TIMEOUT=420 ./scripts/check.sh
```

## Book Mode checks

Changes to the book manifest, chapter assembly, ID namespacing, shared asset resolution, or cross-chapter links require the focused suite:

```bash
python -m pytest -q tests/engine/test_book_mode.py tests/engine/test_pdf_toc_destinations.py
```

Before release, create a representative book with at least two chapters, duplicate heading text, a shared project-root image, and a link from one chapter to a heading in another. Verify the combined HTML contains no absolute machine paths and inspect the PDF TOC, outline, page breaks, named destinations, and link annotations. The consolidated release gate also builds the starter Book Mode project from the cleanly installed wheel.

## Cross-reference checks

Changes to semantic labels, caption normalization, reference localization, generated lists, Book Mode assembly, or PDF destination writing require the focused suite:

```bash
python -m pytest -q tests/engine/test_cross_references.py tests/engine/test_book_mode.py tests/engine/test_pdf_toc_destinations.py
```

Before release, render a representative English/Persian book containing a labeled figure, table, display equation, and code listing. Verify global and chapter-scoped numbering, a reference that crosses chapter boundaries, duplicate/unresolved diagnostics, all requested generated lists, and the corresponding `xref-*` named destinations and link annotations in the PDF. Official guide builds also enable all four reference lists as live renderer samples.

## Bibliography and citation checks

When changing `src/mardas_folio/citations.py`, bibliography configuration, or Book Mode citation assembly, run:

```bash
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python -m pytest -q \
  tests/engine/test_citations.py \
  tests/engine/test_book_mode.py \
  tests/engine/test_project_config.py \
  tests/engine/test_security_boundaries.py \
  tests/tooling/test_documentation_integrity.py
```

Also rebuild both guides. They load `docs/guides/GUIDE.references.bib` as a live offline source and must produce author-year disambiguation, narrative/grouped citation links, one generated bibliography, and stable `/bib-*` PDF destinations. No release check may require DOI lookup or network metadata retrieval.

## Studio Project Workspace checks

Changes to `src/mardas_folio/workspace.py`, project API routes, Project Explorer, Problems Panel, safe file saving, or Book preview/export require:

```bash
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python -m pytest -q \
  tests/engine/test_studio_project_workspace.py \
  tests/engine/test_gui_assets.py \
  tests/engine/test_studio_sidebar_layout.py \
  tests/tooling/test_visual_qa_scripts.py
```

Run both the ordinary Studio browser audit and the project-aware audit against a representative Book Mode project:

```bash
python scripts/audit_studio_visual.py --output-dir build/studio-audit --clean
python scripts/audit_studio_visual.py \
  --project path/to/book-project \
  --output-dir build/studio-project-audit \
  --clean
```

Verify project-relative diagnostics, safe navigation to a chapter line, external-change conflict handling, UTF-8/size boundaries, project-root and symlink rejection, renderer-backed active-file preview, and saved full-book preview/export. The installed-wheel release gate also imports `mardas_folio.workspace`, performs a hash-guarded atomic save, checks `folio-gui --help` for `--project`, and captures a Chromium project-workspace audit.

## Performance and large-document checks

Performance changes require a before/after benchmark using the same source tree, Python version, machine load, profile set, and repeat count. Run the deterministic helper from the repository root:

```bash
python scripts/benchmark_large_documents.py \
  --profiles small,pages50,pages250,pages500,editor-loop \
  --mode both \
  --repeats 3 \
  --output-dir build/performance \
  --output build/performance/report.json
```

The `cold` mode runs every conversion in a fresh process, so it includes start-up and font loading; `peak_cold_process_rss_kib` reports the largest of those processes. The `session` mode repeats the conversion in one process. Compare wall-clock distributions, page counts, PDF sizes, process counts, and peak RSS; do not claim an optimization from one run or from different input profiles.

For targeted reliability checks:

```bash
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python -m pytest -q \
  tests/engine/test_performance_reliability.py \
  tests/engine/test_studio_export_jobs.py \
  tests/tooling/test_performance_benchmark.py

MARDAS_RENDER_SMOKE=1 PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
  python -m pytest -q tests/engine/test_performance_reliability.py
```

Verify that Studio returns `429 export_queue_full` when the bounded queue is exhausted, queued cancellation prevents work from starting, running cancellation is reported as cooperative, completed PDFs are streamed from disk, and an idle worker releases its render session after the configured timeout.

## Generated examples

Run the helper from the repository root to rebuild all six PDFs in `examples/`. It renders Markdown, Sheet and Résumé in English and Persian, with a default `SOURCE_DATE_EPOCH` for repeatable metadata dates. It checks language, title, outline and page content before replacing any previous output. List the exact paths with `./scripts/build_examples.sh --list`.

```bash
./scripts/build_examples.sh
```

Override `SOURCE_DATE_EPOCH` only when a release intentionally needs a different deterministic metadata date. Use `MARDAS_BUILD_EXAMPLES_COMMAND_TIMEOUT` when CI or a slow local machine needs a longer outer timeout for each guide render:

```bash
MARDAS_BUILD_EXAMPLES_COMMAND_TIMEOUT=300 ./scripts/build_examples.sh
```

### Publishing the current samples

On pushes to `master`, [Guide PDFs](../.github/workflows/guides.yml) validates the native fixtures and renders into a new directory with `--site`. Poppler checks fonts and rasterizes the first three pages of each PDF. Only the landing page and the six checked PDFs go to [GitHub Pages](https://mragetsars.github.io/Mardas-Folio/). Keep Pages configured for GitHub Actions. No publication branch or release attachment is needed.

If a build fails, the previous site stays live. Fix the source and push again, or run **Guide PDFs** manually on the latest `master`. Older commits skip deployment. After deployment the workflow removes its transfer archive. A one-day retention limit covers interrupted runs. Verify all six README links and check that `git ls-files -- 'examples/*.pdf' 'docs/guides/*.pdf'` prints nothing.

### Native document guides

The Sheet and Résumé guides in `docs/guides/*.sheet.json` and `docs/guides/*.resume.json` are editable sources. For additional HTML and LaTeX checks, choose the output format with the extension of `-o`.

```bash
for guide in docs/guides/GUIDE.*.sheet.json docs/guides/GUIDE.*.resume.json; do
  name=$(basename "$guide" .json)
  for ext in html tex; do
    folio "$guide" -o "build/guides/$name.$ext"
  done
done
```

`tests/engine/test_native_guides.py` checks that each guide is valid, fictional and publishable; run it with `MARDAS_RENDER_SMOKE=1` to also measure every Sheet cell and print both résumés. After a Sheet or Résumé change, look at the PDFs as well: every page of the Sheet guides, a Persian page with mixed text, and the last page of each résumé. To check the LaTeX, compile each `.tex` file twice with `xelatex -no-shell-escape`.


## Publication-quality diagnostics

Renderer, MathJax, font, or PDF-navigation changes require a strict smoke artifact and its structured report:

```bash
folio docs/guides/GUIDE.en.md \
  -o build/quality-smoke.pdf \
  --quality-profile strict-publication \
  --require-font Vazirmatn \
  --quality-report build/quality-smoke.json
```

Do not override a strict failure merely to make a release pass. Confirm that each report has no error event, that MathJax detected/rendered counts match, and that named destinations and internal links are preserved. Preserve the bundled fonts and their licenses. Keep local font experiments out of patch bundles.

## Appearance matrix audit

When changing `src/mardas_folio/appearance.py` or any `src/mardas_folio/assets/style-*.css` file, render
every built-in style, palette, and mode combination before shipping the patch:

```bash
python scripts/audit_appearance_matrix.py --output-dir build/appearance-audit --render-png --resume
```

After artifact generation, run `scripts/check_visual_contracts.py` against the appearance, feature, and Studio manifests. Review the cover and content PNGs for contrast, palette accents, code blocks,
callouts, tables, formulas, and dark-mode background consistency. This audit is
intentionally not part of the default CI path because it renders and rasterizes
every combination.

For the complete style/palette/mode and feature-heavy matrix, use the chunked
runner. It skips already completed child manifests when `--resume` is set and
writes active-chunk heartbeat data to `summary.json` while long chunks run:

```bash
python scripts/run_visual_qa_matrix.py --output-dir build/visual-qa/full --render-png --resume
```

## Python distributions

Build wheel and source distribution artifacts with:

```bash
./scripts/build_dist.sh
```

The script verifies the previous `dist/` inventory before replacing it. Move any unrecognized, modified or incomplete output to a safe location before rebuilding. It derives `SOURCE_DATE_EPOCH` from the current commit when possible, fixes locale/timezone-sensitive build inputs, and normalizes the source archive so repeated wheel and sdist builds from the same tree are byte-identical.

## Release artifacts workflow

The `Release Artifacts` GitHub Actions workflow runs on `v*` tags and manual dispatch. It invokes `scripts/release_gate.sh` as the single release contract, including render smoke, guide rebuild and PDF preflight, Visual QA, deterministic distribution builds, clean-wheel installation, packaged-asset and entry-point verification, SPDX SBOM generation, release-manifest validation, and checksum generation.

After the core artifacts pass, Linux, Windows, and macOS runners each resolve a platform-specific offline wheelhouse and build a deterministic offline Python bundle with `scripts/build_offline_bundle.py`. A final Linux job combines the core files and offline bundles, revalidates the complete manifest, then creates SLSA provenance and SBOM attestations through GitHub's OIDC/Sigstore service.

Useful local commands:

```bash
python scripts/generate_sbom.py --help
python scripts/build_offline_bundle.py --help
python scripts/finalize_release_artifacts.py --help
```

`CHECKSUMS.sha256` covers every file in the manifest-governed `release-X.Y.Z` artifact plus `RELEASE-MANIFEST.json`, but never includes itself. Signed Sigstore bundles are uploaded separately as `release-attestations-X.Y.Z` with their own checksum inventory, because attestations are created only after the release payload has been finalized. Offline bundles contain another checksum inventory for their internal files. The offline bundle needs no browser: the typesetter and its fonts are part of the wheel.

## Standalone sidecar runtime

The standalone runtime is a target-platform artifact. Install the optional desktop build dependency, then build and verify the `onedir` runtime:

```bash
python -m pip install -e '.[desktop]'
python scripts/build_standalone_runtime.py --clean
python scripts/verify_standalone_runtime.py \
  build/standalone-runtime/Mardas-Folio-X.Y.Z-runtime-<platform>-<arch> \
  --render
```

The schema-v2 verifier checks every regular-file digest and declared relative symlink target before launching the frozen sidecar. It rejects escapes, dangling links, cycles, traversal through links, and inventory mismatches; legacy schema-v1 manifests may contain regular files only. The runtime carries no browser: the native typesetter publishes every format with the fonts in `mardas_folio/assets/fonts/`, which the PyInstaller specification collects together with their `fonts.json` catalogue and licences. Build each platform runtime on that platform because PyInstaller is not a cross-compiler.

### What the frozen sidecar leaves out

Playwright, its driver and its `greenlet` and `pyee` dependencies are development tools for the desktop interface tests and are excluded from the frozen sidecar.

The frozen sidecar also excludes Pillow, roughly 18 MB. It is not a dependency of this engine; it arrives because pypdf offers optional image extraction, and the engine only reads a finished PDF back for its outline and links. The typesetter decodes PNG and JPEG itself, and the LaTeX export converts GIF, WebP, BMP, AVIF, and TIFF to PNG only where Pillow happens to be installed; the frozen runtime reports those images instead. Check the exclusion against a document whose PDF really carries image XObjects if pypdf's usage here ever widens.

## Patch set hygiene

Keep each patch focused on one change. Use a scoped subject such as
`fix(editor): restore focus after closing search`. Run `./scripts/check.sh` before
formatting patches. Keep the guide sources and required media in Git. The
Guide PDFs workflow updates all six samples together on GitHub Pages.

## Workspace cleanup

Run the preview before selecting a category for deletion.

```bash
./scripts/clean_workspace.sh --dry-run
./scripts/clean_workspace.sh --category qa --older-than 14 --apply
./scripts/clean_workspace.sh --category cache --older-than 30 --apply
```

The default retention period is 14 days since the newest entry changed.
`--older-than 0` includes recent outputs. Repeat `--category` to combine groups.
Stop writers first. A skipped unsafe path produces a nonzero exit status.

| Category | Eligible output |
| --- | --- |
| `packages` | A complete, unchanged wheel and source distribution build in `dist/` |
| `qa` | Completed, unchanged visual matrices under `build/visual-qa/full` or `build/release/visual-qa*` and the release Studio project capture |
| `cache` | Recognized pytest and Ruff caches at the repository root with their original producer tags and file layouts |

The helper compares a content inventory before removing build outputs.
It skips incomplete runs, unknown cache entries, links and modified outputs.
Preserve patches, archives, failure evidence, profiles, documents and recovery
data separately. The helper never selects the whole build tree or persistent
application data.

Reuse one virtual environment and the locked desktop dependencies. Keep temporary
runs under `build/local-containment/`. Direct `TEMP`, `TMP` and `TMPDIR` to a
dedicated working directory before tests and builds. Remove temporary files
created by successful runs after recording results. Review failure evidence
after 14 days and preserve unresolved cases until they can be reproduced.
Keep backups outside disposable outputs. Reuse Cargo targets only across builds
with compatible toolchains, platforms and profiles. Keep release targets separate.

## Finding a verification tool

The commands in `scripts/` keep stable entry points. Shared code lives under
`scripts/lib/audit/` and `scripts/lib/build/`. Use `--help` on individual Python
commands for fixture and output options.

| Task | Entry points |
| --- | --- |
| Editor interactions | `audit_editor_*.py`, `audit_table_*.py`, `audit_write_code_blocks.py` |
| Document and book workflows | `audit_document_*.py`, `audit_book_workflow.py`, `audit_authoring_workspace.py` |
| Desktop UI, accessibility and bidirectional text | `audit_desktop_*.py`, `audit_bidi_*.py`, `audit_shell_architecture.py` |
| Engine and application state | `audit_engine_queue.py`, `audit_frontend_integrity.py`, `audit_update_safety.py` |
| PDF and Studio appearance | `run_visual_qa_matrix.py`, `audit_studio_visual.py`, `check_visual_contracts.py`, `compare_visual_snapshots.py` |
| Distribution | `build_dist.sh`, `build_offline_bundle.py`, `build_standalone_runtime.py`, `build_native_desktop.py` |

## Release gate

Run `./scripts/security_audit.sh` to record installed dependency vulnerabilities, then run `./scripts/release_gate.sh` before tagging a release. The gate installs the newly built wheel into a fresh virtual environment, verifies both console entry points and required packaged assets, and writes `dist/CHECKSUMS.sha256`. Set `MARDAS_RELEASE_VISUAL_QA=1` when the full chunked visual matrix is required instead of the reduced smoke matrix.

## Accessibility and archival-readiness checks

Changes to Markdown semantics, captions, tables, images, link processing, language metadata, PDF post-processing, fonts, or document metadata require:

```bash
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python -m pytest -q \
  tests/tooling/test_accessibility_audit.py \
  tests/tooling/test_pdf_accessibility_audit.py \
  tests/engine/test_markdown.py \
  tests/engine/test_pdf_output.py

folio audit-accessibility docs/guides/GUIDE.en.md --format json --fail-on error
folio audit-accessibility docs/guides/GUIDE.fa.md --format json --fail-on error
folio audit-pdf examples/GUIDE.en.pdf --profile all --format json --fail-on never
folio audit-pdf examples/GUIDE.fa.pdf --profile all --format json --fail-on never
```

Review source diagnostics for language, heading order, alternative text, link purpose, table headers/captions, and palette contrast. Review PDF metrics for `/Lang`, XMP, font embedding, ToUnicode, tagging, output intents, JavaScript, and attachments. Do not convert the absence of a structure tree or PDF/A identifier into a passing result by adding unsupported catalog flags. Independent PDF/UA/PDF/A validation remains outside the built-in audit.

## Native desktop maintenance

The native application is split into `apps/desktop/frontend/` and `apps/desktop/src-tauri/`. Install the locked build dependencies, prove the committed CodeMirror 6 bundle is reproducible, then build and verify the fully offline frontend:

```bash
npm --prefix apps/desktop ci --no-audit --no-fund
npm --prefix apps/desktop run check:editor
python scripts/build_desktop_frontend.py
python scripts/verify_desktop_frontend.py apps/desktop/dist
npm --prefix apps/desktop test
python -m pytest -q tests/desktop/test_desktop_app.py
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked
```

Rust is pinned by `apps/desktop/src-tauri/rust-toolchain.toml`; the committed `Cargo.lock` is part of the release input and native builders fail unless Cargo accepts it with `--locked`. Regenerate and review that lockfile only as an explicit dependency update. On Windows, stage only a runtime that passes its complete SHA-256 manifest and carries the typesetter's fonts. `scripts/build_desktop_app.py` performs frontend verification and runtime staging before invoking Tauri. Do not commit `apps/desktop/dist/`, Rust `target/`, or staged sidecar files. Regenerate checked-in application icons from the canonical SVG with `python scripts/generate_desktop_icons.py`.

Authoring changes must keep the document lifecycle tests green. In particular, verify atomic save, revision conflicts, unsaved-buffer preview/validation, symlink rejection for imported assets, bounded recovery/session storage, literal find/replace, and the static no-localhost/no-external-browser contracts. The top-level front-matter form intentionally edits only scalar fields; preserve unknown and nested YAML rather than trying to flatten it in the frontend.

## Cross-platform native desktop package checks

Native desktop changes require the target-platform builder and verifier:

```bash
python scripts/build_native_desktop.py --help
python scripts/verify_native_desktop.py --help
python -m pytest -q tests/desktop/test_native_desktop.py tests/tooling/test_release_provenance.py
```

The standalone sidecar runtime must be built on the same operating system as the native package. The commands above are required checks, not evidence that a particular Windows/macOS/Linux job has run. Linux release CI intentionally uses Ubuntu 22.04 as the compatibility baseline. Windows Setup embeds the WebView2 offline installer, while the portable ZIP expects a system WebView2 runtime. Signing and notarization evidence must come from the credentialed target-platform release run.

Support-bundle changes additionally require:

```bash
python -m pytest -q tests/engine/test_support_bundle.py tests/engine/test_sidecar_protocol.py
```

Do not add document paths, document contents, home paths, environment variables, tokens, or credentials to the support archive.

## Updater metadata checks

When updater signing keys are unavailable, update support is readiness-only. Validate the static manifest tool independently:

```bash
python -m pytest -q tests/tooling/test_update_manifest.py
python scripts/generate_update_manifest.py --help
```

Never commit `TAURI_SIGNING_PRIVATE_KEY` or its password. See `docs/UPDATES.md`.
