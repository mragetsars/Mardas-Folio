# Engineering guide

This is the development contract for Mardas Folio. User-facing behavior belongs in
the two [user guides](./README.md); release operations belong in
[Maintenance](./MAINTENANCE.md). Prefer a small, testable change to an existing
boundary over introducing a new framework or duplicating behavior.

## Ownership and dependencies

| Boundary | Responsibility |
| --- | --- |
| `markup/` | Front matter, BiDi/text isolation, math, code blocks, footnotes, heading navigation and caption semantics. `markdown.py` orders the semantic pipeline and preserves imports |
| `publishing/` | HTML/cover composition, the native PDF step, thread-affine render sessions, quality checks, PDF metadata/navigation and atomic publication; `renderer.py` preserves the API and orchestrates conversion |
| `projects/` | Workspace models, bounded discovery/search, revision-aware file I/O, loading/validation and transactional book mutations; `workspace.py` preserves imports and composes previews/exports |
| `publishing/design_context.py` | Shared appearance, direction, cover branding and running metadata |
| `typeset/table_layout.py` | Table row ordering, column widths and row drawing |
| `document_store.py`, `document_assets.py` | Document encoding/revisions/conflicts and bounded, anchored asset operations |
| `file_io.py` | Shared exact-byte writes, permissions, atomic replacement and cleanup |
| `request_validation.py`, `render_requests.py` | Request shape, options/defaults and path normalization; no transport or widget state |
| `render_contracts.py`, `page_geometry.py`, `print_layout.py` | Publication types, shared errors, physical page rules and static print CSS |
| `application.py`, `sidecar.py`, `protocol.py` | Use cases and stable facades, bounded JSON-RPC, job lifecycle/cancellation and stdout discipline |
| `apps/desktop/src-tauri/src/` | Native dialogs, process lifecycle, local file grants and updater; no publishing reimplementation |
| `frontend/js/core/` | Shared models, analysis, project membership/lifecycle and request/state policies; no feature/UI/native-command imports |
| `frontend/js/adapters/` | Native commands, RPC payloads and storage access |
| `frontend/js/features/` | Documents/tabs/persistence, book creation/chapters/operations, export, settings/updater and workspace panes/project navigation/search |
| `frontend/js/ui/` | Shared DOM components, focus, keyboard interactions and notifications with injected callbacks |
| `frontend/js/preview/` | Safe document content, sanitization, page layout, online-image controls and math |
| `frontend/js/main.mjs` | Application composition, startup and integration between feature controllers |
| `editor-src/` | CodeMirror extensions; generated bundle in `frontend/js/vendor/` |
| `scripts/`, `scripts/lib/` | Stable command entrypoints and reusable `audit/` / `build/` libraries |
| `tests/engine/`, `tests/desktop/`, `tests/tooling/`, `tests/browser/` | Engine behavior, native/frontend contracts, developer tools and real-browser integration |
| `apps/desktop/tests/` | Node suites grouped by `core/`, `adapters/`, `features/`, `ui/`, `editor/`; shared native fixtures in `fixtures/` |

`application` re-exports its existing document and option APIs. Move implementation
without forcing every CLI/sidecar consumer to migrate. Leaf modules use their dependencies directly. `test_engine_boundaries.py`
checks that they avoid importing the orchestrator. The Markdown coordinator applies
task list markers before delegating prose and code direction to `markup/bidi.py`.
Table profiles and final accessibility semantics follow on the same tree. Sheet
and Résumé measurement resolve appearance on execution options derived from the
caller's request.
`renderer` similarly re-exports publication types and page helpers. Importing
configuration or request resolution must not load Markdown, PDF or browser runtimes;
fresh-process tests verify the transitive dependency boundary.
Keep dependencies explicit in imports and component constructor arguments. Avoid
runtime import tricks, generic service locators, and unrelated catch-all utilities.

```mermaid
flowchart TD
  Desktop[Desktop components] --> Native[Tauri and JSON-RPC]
  Native --> Application[Application use cases]
  Application --> Documents[Document store and assets]
  Application --> Requests[Render request validation]
  Application --> Renderer[Publication pipeline]
  Documents --> Files[Atomic file I/O]
  Requests --> Config[Project configuration]
  Config --> Contracts[Render contracts and page geometry]
  Renderer --> Contracts
  Renderer --> Layout[Print layout CSS]
  Renderer --> Typesetter[Native typesetter]
```

Markdown records heading positions from the original lines before rewriting the
source. It then applies layout directives, extracts footnote definitions, protects
literal code, inserts reference markers, and transforms math. After parsing the
body, it adds local footnote blocks and applies link and HTML policy before
assigning unique heading IDs and building the TOC. Later semantic passes resolve
references and citations. The final source map uses that same tree. Footnote
placement lives in `markup/footnotes.py` and heading positions, anchors and TOC
generation live in `markup/headings.py`. `markup/captions.py` owns figure
and table caption promotion, direction profiles and the HTML associations used
for accessibility. `markup/github.py` handles callouts and task markers on the
existing tree before mixed-script isolation. `markup/tables.py` then profiles
cell direction and numerals and adds table alignment and print density hints.
The coordinator calls it on the existing tree before page-break and disclosure
handling.

## Naming and source organization

- Python uses `snake_case` for modules/functions/fields, `PascalCase` for classes
  and exceptions, and `UPPER_SNAKE_CASE` for constants. Private helpers start with
  `_`; public facades explicitly re-export existing symbols.
- JavaScript filenames use `kebab-case.mjs`, functions/locals use `camelCase`,
  classes use `PascalCase`, and fixed shared constants use `UPPER_SNAKE_CASE`.
  Rust follows rustfmt and the standard snake-case / PascalCase conventions.
- Names describe domain responsibility. Include units when otherwise ambiguous
  (`timeout_ms`, `maxBytes`), keep established terms such as document, chapter,
  workspace and publication, and avoid generic `utils`, redundant class prefixes
  or duplicate abbreviations.
- Prefer imports, constants/contracts, then related API/helper groups. Group by
  responsibility rather than splitting every helper into its own file.
- `.editorconfig` defines UTF-8/LF and indentation. Pinned Ruff owns Python
  formatting/import order; pinned Prettier owns authored desktop JS/CSS; rustfmt
  owns Rust. ESLint checks undeclared/unused names and frontend import boundaries.
- Do not format generated bundles, vendor code, lockfiles, semantic Markdown
  fixtures or embedded publication HTML/CSS strings. Rebuild the editor bundle
  with `npm --prefix apps/desktop run build:editor` when its authored inputs change.

## Compatibility and extending the project

Add semantic transformations to `markup/` and call them in the existing pipeline
order. Add publication behavior to the corresponding `publishing/` owner.
Project I/O and mutations belong in `projects/`; CLI commands call those services.
Implementation packages must not import their legacy facade or transport entrypoint;
the architecture tests enforce that direction. Shared cancellation types/errors come
from `render_contracts`, not the renderer facade.

| Change | Owners | Checks |
| --- | --- | --- |
| Document type | Recognize the source in `source_kind.py` and `features/documents/document-type.mjs`. Declare capabilities in `documentKinds`, register the structured view in `document-surfaces.mjs` and wire its publication parser. Keep Book at the project boundary. | Add a shared case in `tests/fixtures/document_sources.json` and exercise the relevant open and export paths. |
| Publication option | Define request and project precedence through `render_contracts.py`, `render_requests.py` and the owning publisher. Declare desktop controls in `features/export/render-options.mjs`. | Extend the shared render-option contract and compare CLI, Sidecar and preview through the affected format. |
| UI control | Put its interaction lifecycle in the feature controller or a shared `ui/` component. Keep native actions behind the relevant adapter. | Exercise keyboard focus and disposal in Chromium in English and Persian. |
| Editor command | Declare the command in `features/workspace/editor-command-actions.mjs` and implement it for the target surface. Keep pure text transforms in `core/editor-commands.mjs`. Use the same ID in the toolbar, palette and applicable key binding. | Exercise command availability and verify that the action targets the correct document and history. |
| Output format | Define the writer and preview in `publishing/`, advertise supported formats through the engine and share their desktop labels and extensions through `core/publication-formats.mjs`. | Exercise output creation, cancellation, preview and existing-file protection in the publication matrix. |

### Feature ownership in the desktop shell

- The workspace resolves the visible document through `documentMode` and `createDocumentSurfaces`. The latter owns the panel, toolbar and view instances. The structured session deactivates the old instance before mounting another document, even when both use the same renderer. Storage kind, project membership and visual presentation are independent decisions.
- `document-presenter.mjs` applies a model to the buffer and document panels. `document-view.mjs` switches modes, `authoring-mode.mjs` controls available tools, and `editor-transactions.mjs` commits edits. Use the existing transaction boundary for one logical undo step.
- A Sheet render creates its own controls and drag session. `sheet-cell-commands.mjs` owns formatting, image insertion and the table editor for the current cell. Image insertion checks the cell, selection and source again after the picker returns.
- Résumé controls use the shared element constructors. Live fields, date selection, section selection, block actions and profile editing have separate owners. Delayed calendar callbacks read the current mount through `getMounted` and check its identity before writing.
- The palette collects commands from feature modules. Give each command a stable ID. A cached result resolves the current command by ID before dispatch. Menus, keyboard shortcuts and toolbar actions share editor actions. Use the shell event scope for shell-owned subscriptions and dispose observers and scheduled frames with the same scope.
- `preview-renderer.mjs` coordinates a render with the preview session. `setup-summary.mjs` owns the displayed settings and validation. `option-choices.mjs` reads inherited values on demand. Library and Studio provide separate choices, labels and callbacks to `createColorSwatches` and `createColorInput`.
- After changing the publication palette in `appearance.py`, run `python scripts/sync_desktop_palettes.py`. The offline module uses the default palette first. CI checks the generated module with `--check`. Library material colors remain independent.

### Lifetimes and ownership

- `main.mjs` connects the shell to the workspace. Keep activation and file selection in `file-opening.mjs`, project transitions in `project-lifecycle.mjs` and `project-navigation.mjs`, draft and tab creation in `draft-actions.mjs`, and editor invalidation in `editor-changes.mjs`. The project session in `core/` stores state. Its workspace controller coordinates the UI and cancellation.
- Studio's `source-handoff.mjs` coordinates saves between the editor and Studio. `source-selection.mjs` coordinates pickers and preview invalidation. Adapters own IPC command names, request IDs, cancellation and path opening. Do not issue Tauri commands directly in feature controllers.
- Release view resources through the event scope. A subscription that resolves after disposal must be released immediately. A persisted page retains its bindings. The native close request and browser unload both pass through `recovery-on-close.mjs`. One synchronous write protects all dirty editor and Studio drafts. A capacity failure, conflict or refused commit blocks closure.
- `sheet-cell-actions.mjs` reads the live selection when an action runs. `resume-sections.mjs` reads the current mounted content. Editor modules use the same principle when history replaces the draft in `math-notation-view.mjs` and `diagram-properties.mjs`. Table changes belong to `table-model.mjs` and the editor applies them as a transaction.
- `areas.css` owns desktop rail and shell rows. `editor-header.css` owns the workspace editor rows. Keep a property's fallback next to its final value and keep breakpoint overrides in their media queries.

### Import rules

The source dependency test checks static imports, fixed dynamic imports and re-exports.
Document features cannot depend on Library or Workspace. Editor sources cannot import
desktop feature controllers. Shared document metadata lives in `core/document-kinds.mjs`.
ESLint rejects imports of `main.mjs` from implementation modules.
Feature controllers take explicit callbacks for cross-feature actions and receive
the existing application state where workflows share ownership. They must not import
`main.mjs`. Core policies remain reusable; optional locale storage in `core/i18n.mjs`
is the existing persistence boundary, not permission to put native commands in core.
Use the native/storage adapters for environment access and inject native actions
into shared UI components. Book creation owns each form, its picker and its
submission guard. Chapter commands bind and render the chapter list in the
chapter controller. Book operations bind the review and publication controls
and own save preparation, the exclusive task guard, cancellation handoff,
validation, review and the last book output. They receive document saving
and project application as callbacks. The shell delegates progress to the owner
of the request. The updater checks whether the book controller is still busy,
including preparation and the cancellation handoff. Keep task factories lazy so
claiming the guard precedes any picker, confirmation or save. The workspace editor
command catalog supplies the toolbar, insert and context
menus, and Command Palette. It rechecks permissions and the active editor surface
when a saved menu action runs. Built-in Markdown key bindings use the same
command IDs as the catalog. CodeMirror owns keys on its own surface, while
structured views retain their own history and selection. Workspace overlays
outside the workspace section share the same delegated click binding.
The Studio selection owns the source path, draft identity, format, destination
and detected source type. A format change retains the selected draft. A save
can finish after the selection changes. The picker context prevents that
earlier action from replacing the newer Studio selection.
`features/export/preview-session.mjs` owns the Studio preview revision,
scheduled requests, publication handoff, and raster cache.
`features/export/preview-view.mjs` owns the displayed status and note, toolbar,
and active preview surface. It paints the current revision through the page deck
or the HTML and LaTeX view. A superseded print can stay in the engine's cache
until release. The active view requests pages only for the current PDF.
The updater owns update checks, save preparation, install state and progress.
The shell forwards native progress and asks the updater when authoring must
be locked. Progress belongs to the selected update version during installation.
The updater renders its current state again when the interface language changes.

Both editor adapters expose the active buffer's text, selection direction,
focus element and scroll coordinates. `setDocument` updates the active buffer and
restores retained editor state when the text still matches. `retainDocuments`
lets the workspace release the states of closed documents. In both adapters,
`replaceRange` reports whether it applied the change and respects disabled and
read-only mode. The focus, selection and scroll contracts also work with the
textarea fallback. Its command table defines the operations it can run.
The command catalog checks that table before enabling a formatting control or
listing a command in the palette. The workspace handles image import separately.
Commands for visual Markdown, structured history and rich widgets use the
features provided by the active surface. `destroy` releases the editor's event
handlers and retained state.

Sheet saves editor state when a cell editor unmounts. It restores the selection
and then restores the saved viewport after CodeMirror measures the layout.
`features/workspace/editor-status.mjs` owns the current outline, local labels,
semantic counts, cursor status, and the debounce used after structured edits.
It reads the active editor surface supplied by the shell and uses the existing
outline tree for selection, filtering, and navigation.

The structured view session renders the active model, asks the current view
to commit drafts before handoff, and deactivates it when the view or its document
changes. A failed draft commit keeps the current view active.
The JSON field view keeps an invalid draft with its field path and error key.
A save reveals the field and focuses it. Redrawing the same source restores the
draft and localizes its message. A replacement source or deactivation clears the
drafts. The scalar replacement module owns source ranges and validation.

`features/documents/open-documents.mjs` owns open model membership, tab order,
the active selection and its activation generation. It writes the tab snapshot
via `session.mjs`, which retains the storage key, path cap and fallback for older
data. Loaders register models through the owner. Persistence asks it to remove
closed models after confirmation, while Library reads a fixed membership list
and may still edit the individual draft models through its own operations.

`features/documents/recents.mjs` owns the persisted recent document list. When
a Library source is deleted, the shell supplies the same catalogue path match
used to tell whether a project or chapter is still open. Book paths may include
a trailing separator in an older catalogue. Their chapter paths match on a
directory boundary. `features/library/workspace-membership.mjs` binds the
Workspace bookmark, palette action and document menu to the same catalogue
operations. It owns the labels, membership presentation and return focus for
these controls. The writing appearance panel owns the controls for editor
width, zoom, font and spacing. Workspace applies the document's view mode,
and the panel renders the matching enabled state on every document change.
Settings remains the owner of the saved preference values. The authoring
buffer presents LF text to both editor adapters, so selection offsets refer to
the displayed text. Undo back to the saved text restores the original line
endings in the source model. The file writer preserves the encoding and
line-ending policy of the destination.

Document-level watermarks use the activation policy in `WatermarkOptions`.
The HTML, PDF and LaTeX writers skip disabled artwork before loading it. Each
writer retains its own format support and width interpretation. The flat
`PdfOptions` fields remain the CLI, Python and Sidecar request contract.
`PageSettings` and `BodyTypography` capture the current options at composition
time. The preview and native engine share these immutable inputs. Their unit
conversion and validation rules remain format-specific. `PublicationPaths`
takes a snapshot of source and output paths for the current publication. It
provides collision pairs for PDF and protected paths for text formats.

`features/workspace/header-popovers.mjs` owns the open Workspace popover, its
trigger, and its keyboard and pointer listeners. Insert marks the button that
opened it. Escape returns focus to the editor for an inline Insert and to the
toolbar for a toolbar Insert. Rebinding releases the previous listeners.
Layout keeps focus until the tab boundary, and the publication menu dismisses
on Tab.

`features/workspace/area-navigation.mjs` owns area visibility, the Studio
return location, and the lifetime of each area visit. Studio's selection
model chooses the source and format for a new visit.
`features/workspace/publication.mjs` owns pending publication actions. It
checks the originating tab and area visit after saving or file selection.
Foreground document opens use the same area visit to decide whether a completed
read can select its tab. In a newer visit the file can join the open tabs
without taking focus. Session restoration retains its tab-generation guard.
The authoring adapter owns the native Markdown and text destination commands
used by document persistence and Markdown copies.

The Workspace inspector owns the requested and effective tool tabs. It selects
a supported panel when the active document changes, and its keyboard navigation
uses the enabled tabs in the current locale's direction. The Assets panel reads
the inventory only while it is visible. Its request checks the active document,
view and panel when the response arrives. File opening still grants image
references in the current buffer.

Library's Open Files button starts disabled. The shell enables it when its
click handler is in place after editor initialization, including the textarea
fallback. Library and session I/O can continue independently.

Workspace project navigation and search own their control bindings, request
generations and result UI. Search labels live in `core/messages/project-search.mjs`.
The shell updates translated notices in place, preserving search result buttons.
A folder picker belongs to the project selection that launched it. The session
in `core/project-lifecycle.mjs` owns the current snapshot, its generation, project
diagnostics and open document membership. Refresh replies must match the captured
generation even when the project path is the same. The bibliography controller
owns the current index and resets it with the project session. Open document
buffers and their read revisions survive a project change. The shell coordinates
the session handoff with feature invalidation, focus and rendering.

Preserve CLI names, Python compatibility imports, JSON-RPC schemas, Tauri commands,
storage keys/recovery payloads, installation identifiers and emitted `md2pdf-*`
HTML/CSS names. Internal moves are not a reason to rename these contracts.
Keep the old facade when moving implementation. Update imports, build inventories,
tests and CI paths in the same batch.

New tests belong beside their owning suite. Use `tests/_paths.py` for Python
repository paths; do not derive the root from a test's directory depth. Node's
`scripts/test.mjs` discovers suites recursively and works without shell globbing.
Move an existing suite only after comparing collected test identities.

CLI conversion and Sidecar use the shared project option merge to resolve an
explicit palette and its accent. Keep the provenance of explicit controls. A
CLI flag equal to a default still overrides the corresponding Sheet cell value.
Reuse the shared design context when adding support across output formats.

The loaded-project resolver supplies publication options to the CLI, Sidecar,
Book and renderer-backed Web Studio previews. Each entry point validates and
normalizes its own input before the shared merge. Book supplies
its own defaults for the contents and page breaks. The resolver keeps the
provenance of actual project values and per-request choices separate from
those defaults. Web Studio uses the resolved document language in both
Markdown composition and the publication preview. Project Web Studio and the
Article publisher share `source_documents.compose_article`. Project Web Studio
passes the workspace root for document assets. `PdfOptions.markdown_reference_settings`
passes the resolved reference and citation overrides to Markdown composition,
where omitted values can inherit frontmatter. Sheet uses the subset supported
by each cell.

The request lists explicit bibliographies, artwork and protected inputs through
`PdfOptions.auxiliary_source_files`. A composed document supplies its discovered
bibliographies and images through `MarkdownRenderResult.referenced_files`. The
writers check both lists before writing. PDF also checks the debug HTML and
quality report destinations. This applies when a caller hands the renderer an
already composed document.

A document publication creates a quality report for that invocation. The
application returns that report directly so concurrent renders cannot read one
another's evidence. Python callers of the renderer can still read the last
completed attempt from `options.quality_log`. Read it after each attempt, because a
later invocation assigns a new report. A cancellation controller supplied to
the renderer belongs to one job. Each sidecar publication receives its own
controller, including the final commit guard. PDF preview only writes in
its private temporary directory and leaves caller options and report intact.
The legacy Chromium path, sandbox and timeout settings are accepted for old
projects and requests. Native PDF publication ignores them.

### Request and rendering boundaries

`EngineService` resolves registered operations for documents, publication, books,
projects, the library and system requests. The handlers in `operations/` receive
the services they use. The browser Studio validates form fields in `studio_options.py`
and builds preview presentation in `studio_preview.py` using shared page geometry.

Keep the public `PdfOptions` input compatible. `ResolvedPrintSettings` snapshots
page and typography settings, `PublicationPaths` and `PublicationTarget` describe
paths and replacement policy, and `PublicationExecution` owns callbacks and the
quality report for one invocation. The public options object exposes the last
report for compatibility. Layout helpers use the flow's public operations for
marks, emitted items, destinations, images and inline flushing.

### Publication option owners

| Decision | Owner |
| --- | --- |
| Source type and document defaults | `source_kind.py` and `source_documents.py` |
| Page dimensions and print margins | `page_geometry.py` and `print_layout.py` |
| Theme, typography, cover and footer | `publishing/design_context.py` and the format-specific layout |
| Watermark activation | `WatermarkOptions` with drawing owned by each format |
| References, citations and source resources | `PdfOptions.markdown_reference_settings`, Markdown composition and `markup/resources.py` |
| Destination, cancellation and commit | The format writer with shared atomic write operations from `file_io.py` |
| Quality conditions and execution report | `publishing/quality.py` and `publication_execution` |

Both PDF entry points claim a supplied `RenderSession` at entry. The first
call binds it to the publishing thread. Later use is checked before source
reads, per-job report creation or file writes. A worker can reuse its session
for sequential jobs on that thread.

### Publication formats and previews

| Format | Resolved input and result | Commit and preview |
| --- | --- | --- |
| PDF | Render the composed document with native typesetting and one quality report for the job. The writer validates the publication and any diagnostic destinations against explicit and discovered inputs. | The writer commits the PDF atomically after its last cancellation check. Studio requests the rendered PDF through the preview cache and can show a paginated HTML approximation when a raster preview is unavailable. |
| HTML | The application resolves document settings and composes safe HTML from the source file or the open buffer. The web writer and Studio use the same reader markup, styles and math expression detection. | The file includes its own MathJax runtime when formulas are present and enabled. Studio receives drawable parts without scripts and typesets them with its bundled renderer. The file writer checks source and resource paths before commit. |
| LaTeX | The same text publication preparation feeds the LaTeX composer. It returns source, companion assets and warnings. | The writer stages assets and commits the source atomically. Studio returns the source and build requirements without writing or compiling them. |

Text publication does not write PDF diagnostic artifacts. The writer protects
both the explicit inputs and the resources found while composing the document.
Checks at the point of commit preserve an existing publication after
cancellation or failure before replacement.

### Markdown composition order

1. `render_markdown_file` decodes UTF-8 with an optional BOM and passes text to
   `render_markdown_text`. The latter resolves bibliography sources and
   diagnostics in the document's resource context before composing the tree.
2. `render_markdown_tree` reads frontmatter, records source-line information and
   prepares PDF directives and footnotes. It protects code when replacing
   footnote references and transforming math. MarkdownIt then renders the input.
3. Footnotes are appended to the parsed HTML. The configured HTML sanitization
   and local-link policy apply before heading IDs and the contents are assigned.
4. `postprocess_soup` normalizes captions, diagram placeholders, links, code and
   callouts, then annotates cross-references and citations. Tasks are normalized
   before direction is measured. Tables and accessibility semantics use the
   resulting tree.
5. The tree applies the remote-image policy, resolves references and citations
   in that order, and records the source map. Book may defer both resolutions
   until chapters are combined.
6. `render_markdown_text` records the selected local image paths before embedding
   them. It serializes the finished tree for the format writers.

### Native document layout and preview lifetime

`typeset/htmlflow.py` dispatches HTML blocks in document order and carries the
current layout context. The list, footnote, table, figure, formula and contents
composers live in their respective `*_blocks.py` modules. They share the active
flow through composition. `layout_primitives.py` defines the block context and
inline objects. Each composer refers to the builder type only during type
checking. The public builder still exposes the entry points used by LaTeX,
Sheet and Résumé. Paragraphs, headings, lists, callouts, footnotes and
contents use the shared flow and line boxes. `table_layout.py` owns table
geometry and row drawing. `code_layout.py` owns code normalization and wrapped
line boxes. The image, SVG and formula modules supply measured objects to
flow. Sheet placement and fit share `SheetPlan`, and résumé measurement and
publication use `ResumePlan`.

`PdfPreview` owns the temporary file, raster ID and fingerprint of the
document, settings and relevant resources. Studio's `preview-session.mjs`
owns the current revision, cancellation and release of that ID. `page-deck.mjs`
owns which pages of the current raster deck need images. `publication-view.mjs`
owns the visible HTML or LaTeX preview. Switching formats or sources
invalidates the earlier revision before its responses can change the panel.

`file_io.paths_refer_to_same_file` is the shared source and destination
identity check. It compares existing file identities before comparing
normalized spellings for paths that may not exist yet. The checks cover
relative paths, home expansion, hard-link aliases and platform case handling.

### Trial updates

The Trial identifier disables the native updater independently of compile-time
signing keys or feed configuration. The Trial status reports its own channel
and no endpoint. Released builds retain their configured signed updater.
The native contract test supplies a synthetic feed to both identifiers.

### Desktop document type and file access

The generated `core/document-limits.mjs` mirrors `document_limits.py`. Regenerate
it with `python scripts/sync_desktop_palettes.py` and check it with `--check`.
Source budgets count UTF-8 bytes. The Sheet cell text limit counts Unicode code
points. Storage for recovery has separate per-draft, count and total limits.

The library journal in `library_removal.py` stages confirmed source deletion beside
the source. The shelf update and cleanup decision share one transaction. On the
next index operation, restore an uncommitted stage or finish committed cleanup.
Check the staged identity before acting and never overwrite a replacement source.
A locked file can delay cleanup without preventing access to the committed shelf.

The document model keeps the file's storage kind. The document-type module
selects the workspace view and Studio controls from the current source. Library
labels remain card metadata. A generic .json path can hold a Sheet or a résumé.

`features/documents/document-activation.mjs` owns tab activation. It checks the
current draft before preparing the requested document and again before committing
a tab change. The pending request must still be current and its document must
still be open. Leaving the Workspace invalidates a pending selection through
`open-documents.mjs`. The app coordinates navigation, recovery and session saves
after selection. The tab strip owns focus for its tab buttons.

Publication request validation and composition share a lightweight source-kind
check. Sheets take their printable area from the document's own pages. When
generic JSON would fail ordinary page geometry validation, request resolution
uses the supplied buffer or reads the saved source through the bounded document
reader. The source parser still validates its format and schema.
The editor retains raw JSON for an ambiguous or unrecognized source. The engine's
source parsers validate the document before rendering. The engine uses the same
JSON snapshot for type-specific publication defaults and composition.

| Source | Standalone editor and Studio | Project editor |
| --- | --- | --- |
| .md, .markdown | Article | Article |
| .mdown, .mkd | Desktop file pickers exclude these extensions. Studio rejects a direct selection before preview. | Editable Markdown with whole-book publication. Use a copy saved as .md for separate publication. |
| .txt | Note | Note |
| .json | Sheet, résumé or generic JSON according to the source | Same editor, with the project save contract |

### Sheet source contract

Sheet v1 is UTF-8 JSON with the compound extension `.sheet.json`. The `type`
and `version` fields identify its structure independently of the filename.
An example with two weighted columns and a cell spanning both is:

```json
{
  "type": "mardas-folio-sheet",
  "version": 1,
  "id": "reference",
  "title": "Reference tables",
  "language": "en",
  "layout": {"page_size": "A4 landscape", "margin_mm": 10, "rows": [1], "columns": [1, 2], "gap_mm": 3},
  "appearance": {"font_size_pt": 10, "border": true},
  "pages": [{
    "id": "reference-1",
    "title": "Constants",
    "cells": [{"id": "constants", "markdown": "**Planck constant**", "row": 0, "column": 0, "row_span": 1, "column_span": 2}]
  }]
}
```

- The ordered `pages` and `cells` arrays define reading order. An ID is one to
  64 ASCII letters, digits, hyphens or underscores. Page IDs are unique among
  pages and cell IDs are unique across the entire Sheet. Preserve IDs when
  moving a page or cell. Assign fresh IDs when duplicating one.
- Rows and columns start at zero and positions are physical, with column zero
  at the left edge. Cell text direction is independent. Spans start at one.
  The engine rejects collisions, out-of-bounds placements, and dimensions
  consumed by margins and gaps. Each axis accepts one to 24 positive track
  weights in the range 0.1 to 100. A Sheet may contain up to 128 pages and 1024
  cells total.
- A page's optional `layout` overrides only supplied keys of the shared
  layout. An absent shared layout uses A4, 10 mm margins, one row, two equal
  columns, and 3 mm gaps. `page_size` uses the common named or two-length page
  size contract. `appearance` may appear on the Sheet, on a page and on a cell;
  each level inherits the one above it and an explicit value always wins, so
  removing a key resets that level to its inherited value. The keys are
  `font_size_pt` (7–36), `line_height` (1–2.5), `padding_mm` (0–25),
  `direction` (`auto`, `ltr`, `rtl`), `align` (`start`, `center`, `end`,
  `justify`), `vertical_align` (`start`, `center`, `end`), `border`
  (`true` or `false`; an explicit `false` overrides an inherited `true`),
  `fit` (`shrink`, the default, or `none`) and `min_font_size_pt` (5–36, default 7).
- Each cell stores independent Folio Markdown. Relative resource references
  resolve from the Sheet file's directory. The responsive HTML layout follows
  reading order on narrow screens. PDF and LaTeX honor the physical grid.
- Fit policy: content is never cropped, overlapped or dropped. A cell whose
  `fit` is `shrink` is reduced in measured steps until it fits, never below its
  `min_font_size_pt`; images and diagrams shrink with it (to 30 % at most) because
  they are not text. PDF records each reduction as a `sheet-fit` warning in the
  quality log, and LaTeX writes it to the compile log. When the content still does
  not fit, or `fit` is `none`, PDF stops with `MARDAS-SHEET-OVERFLOW` without
  replacing an existing successful artifact, and LaTeX falls back to the
  document's reading order with a `mardas-folio` warning for that page.
- The grid is printed where the author placed it. The PDF page footer sits
  inside the bottom margin, so when
  any page's margin is below 9.5 mm the PDF leaves page numbers out instead of
  printing them over the cells, and reports `MARDAS-W620`.
- Readers reject duplicate JSON fields and unknown versions without rewriting
  source. Keep future schema migrations explicit and preserve all recoverable
  document content.

### Résumé source contract

A Résumé is UTF-8 JSON (`kind: "mardas-resume"`, `version: 1`; schema in
`schemas/resume/v1/source.schema.json`). The fixed fields accepted by older Folio
versions remain valid. Unknown keys survive structured editing and saving. The
publisher consumes the defined keys.

- A section has a semantic `kind`, a content `structure` and an independent
  `layout`. Paragraphs, bullets, skill groups and label/value pairs share an
  entry model with work and education. Layout can be list, compact, timeline,
  columns or tags. ATS uses a single text column and full link destinations.
- Entries accept a custom `period` alongside partial dates. Date sorting uses
  the start date, falling back to the end date. A year or month is compared as
  an interval. Disjoint intervals sort across Gregorian and Solar Hijri dates.
  Where intervals overlap, source order breaks ties among entries that can go
  next. Undated entries keep their positions. Solar Hijri years 1178–1501 use
  the leap cycle documented by Borkowski. Dates outside that window keep their
  positions and trigger a warning. The source keeps its precision and calendar.
  [The Persian calendar for 3000 years](https://www.astro.uni.torun.pl/~kb/Papers/EMP/PersianC-EMP.htm)
- The `academic` template adds a ruled, teal masthead. The other templates are
  `minimal`, `professional`, `classic`, `modern`, `compact` and `ats`.
  Publication language can override the document's `lang` to change direction
  and generated labels while preserving authored text. Structured values use
  direction isolates. Paragraphs and bullets determine their own direction.
- Section, entry and repeatable contact visibility control what prints. The
  authoring preview uses the same content model. Publishing Studio generates
  the fixed-page PDF used for publication.
- PDF one-page fitting measures output at bounded type and spacing scales.
  The smallest printed text stays at or above 8 pt. When content needs more
  space, it continues on subsequent pages and emits a `resume-fit` warning.
  Editable LaTeX measures at compile time. See the compilation log for the
  chosen scale or a warning. Its timeline records can continue across pages,
  and `multicol` flows column layouts across pages and balances the last one.
  Timeline exports load `needspace` to keep record openings together. Skill
  tags export as lists. HTML uses the template's normal size.
- Profile photos and image watermarks use document-relative raster assets.
  Publication resolves them locally, and missing assets produce diagnostics.
  Text watermarks have a separate text input. ATS omits decoration.
- Persian PDF extraction can contain shaped letters. Normalize extracted text
  with Unicode NFKC before comparing it with source text.

## Files, errors and asynchronous work

- Validate untrusted parameters before scans, allocations, or writes. Reject a
  boolean where an integer is required. Preserve the distinction between an omitted
  option, `false`, and an explicit value.
- Preserve stable application error codes at the transport boundary. Keep unexpected
  exception details in diagnostic logs, not ordinary user-facing messages.
- The writer flushes a sibling temporary file, runs the caller's final revision
  check, and replaces the destination. It returns metadata from the actual written
  file. Do not reread the destination to construct the save response.
- `FILE_WRITE_LOCK` coordinates this process. Revision checks reduce external edit
  races; they are not a cross-process filesystem compare-and-swap transaction.
  Directory syncing is best effort on platforms that do not support it.
- Cancellation and exceptional exits must release descriptors, browser contexts,
  threads, listeners, and temporary files. A context manager or fixture teardown
  should own every resource whose lifetime spans more than one statement.
- Every asynchronous UI result must still belong to the initiating document or
  control when it arrives. A native path-picker result cannot update a control that
  was replaced by a different preset or category.
- Optimize a measured bottleneck. Reuse existing encoded bytes when saving, bound
  scans and queues, and preserve isolated browser contexts. Do not introduce caches
  without an invalidation policy and tests.

## Interface and design system

The stylesheet links in `frontend/index.html` load `design/tokens.css`,
`design/components.css` and `design/motion.css` before the shell and
feature styles. `styles/editor-header.css` owns the document tab strip's
height, spacing, active surface and focus treatment. `styles/shell-system.css`
supplies the rail's horizontal scroll container and the workspace sheet
handles placement of the editor and surrounding panes. The tab strip sits
in the editor header, outside the document tab panel.

`frontend/design/tokens.css` owns semantic colors, typography, spacing, and sizing.
`design/components.css` owns shared controls. `frontend/styles/` owns shell and feature layout. `index.html` is the explicit
cascade order; preserve both stylesheet order and computed styles when moving CSS.
`styles/workspace.css` is an ordered entry point shared by the shell and
browser fixtures. Its imports cover layout, collections, start, live Markdown,
publication controls, editor tools, chrome, interactions, panes, reading and
review. Keep selectors in their owning sheet and preserve that import order.
Existing `editing-polish.css` and related layered sheets retain their order. Add
rules to the responsible sheet rather than appending another override stylesheet.
`styles/editor-header.css` owns the Document and Source selector's toolbar
placement and size. The shared component rules supply command focus and disabled
states. New UI colors must use the existing `--ui-*` roles. Publication palette swatches are an
intentional exception: their values must match `appearance.PALETTES`.
Publication layout is separate: edit native CSS in `assets/print-layout.css`;
`print_layout.py` only composes option-dependent page rules and CSS variables.
The native layout builder recognizes code blocks and places their frame and
heading in page flow. `typeset/code_layout.py` reads highlighted and raw HTML
code and composes the syntax, continuation indent, row backgrounds and numbered
gutter as boxes. The flow layer paginates the boxes alongside other content.

The shared translator uses the same keys in both languages. `core/i18n.mjs`
assembles the catalogs once. Common, authoring, library, publishing, settings
and workspace strings live in their respective `core/messages/` modules. Sheet and Résumé
labels live in `core/messages/sheet.mjs` and `core/messages/resume.mjs`.
Book creation, chapters, review and publication use `core/messages/book.mjs`.
Open tabs, the New Tab page and view selection use `core/messages/document-tabs.mjs`.
Publication option labels and help live in `core/messages/publication-options.mjs`.
The option contract checks that the runtime translator resolves both for every
field declared in the schema. Keep both languages beside the feature vocabulary
and leave the document's own language in its source model. The locale contract
test includes every `core/messages/` module. Settings owns persistence of the
interface language through the optional storage adapter. The translator accepts
a locale and has no dependency on storage. The existing preference key is
shared by startup and Settings.

Use one shared interaction implementation for controls with the same semantics.
`ui/confirmation-dialog.mjs` owns the shared decision prompt, its available
actions and its listener lifetime. The modal manager handles dismissal and focus
restoration. The confirmation queue presents one decision at a time.
`ui/radio-group.mjs` supplies the roving tab stop and keyboard navigation for
tri-state toggles, palette swatches and the Document and Source selector. The
Workspace selector only moves focus to the next radio after the editor accepts the
view change. A refused change keeps focus on the draft that needs correction.
Include an explicit inherit choice where applicable. Preserve focus when rebuilding
controls, test both RTL and LTR, and associate validation messages with their inputs.

DOM components take native actions and error presentation as callbacks. They expose
a small lifecycle (`render`, feature actions, `destroy`) and own their draft state.
Displaying or translating a draft preserves the request. Settings, Studio and
the Sheet and résumé forms use `ui/field-error.mjs` to update visible messages and
invalid state. Each form associates the message with the input and defines its own
validation rules. `sheet-grid-draft.mjs` calculates one proposed layout for preview
and Apply, including track limits and existing cell fit. The Sheet view presents
the error and reveals and focuses its field when Apply is refused.
Watch for synchronous `blur`/`change` reentry when replacing a focused control.

`ui/notifications.mjs` updates live regions when their message changes. Toasts
group identical active notices and clear an announcement when its current toast
is dismissed. Library uses the same live-message update for removal and Undo.
It keeps the visible countdown and action in the shelf so timer ticks leave the
announcement stable. Library owns the Undo deadline and catalogue mutation.

## Tests and fixtures

Use the cheapest test that proves the behavior, with integration coverage where a
boundary matters:

1. Node and Python tests cover domain rules, request contracts and state transitions.
2. Temporary real files cover save conflicts, encodings, permissions, imports,
   failure cleanup, and concurrent writes. Mock a failure at the I/O boundary,
   keeping the rest of the operation real.
3. Chromium component tests cover actual DOM events, keyboard focus, disabled
   controls, native-picker races, and localized UI. They use production HTML/CSS
   and modules, with only the native boundary substituted.
4. Existing desktop browser audits and real PDF tests cover composition and the
   publishing pipeline. Native Rust tests cover process and IPC behavior. Platform
   packaging and installed-app validation remain separate release checks.

Fixtures must be small, explicit and isolated. `tests/conftest.py` offers an engine
whose session is always closed and a document factory with explicit BOM/newline
choices. `tests/browser/conftest.py` shares only the browser and HTTP server; each
case gets a fresh browser context. `apps/desktop/tests/fixtures/tauri.mjs` restores
the previous native bridge in `t.after`, including after failed assertions. Do not
hide scenario-specific assertions in a fixture or use global autouse state.

Prefer assertions on returned values, files and visible behavior over regular
expressions matching implementation source. Source contracts still suit fixed
security settings and asset manifests. Do not increase tests by repeating the
same implementation in the expected result. Use deterministic coordination
(events, barriers, controlled promises) instead of sleep-based race tests.

`features/settings/preferences.mjs` owns the current interface preferences and
exposes a read-only snapshot. The Settings controller owns its draft form until
submission. The translator owns the active locale and the onboarding controller
owns the tour step, selection, and focus. `features/workspace/panes.mjs` owns
persisted pane widths and selection, plus the compact drawer for the current
window. The desktop entry point wires changes that affect multiple features.

### Acceptance checks for editor and publishing changes

Use the [authoring scenarios](./UX_AUTHORING_AUDIT.fa.md) and
[workspace contract](./WORKSPACE_PRODUCT_CONTRACT.fa.md) alongside these checks.
Keep measured results with the build that produced them.

| Area | What to verify |
| --- | --- |
| Tabs and focus | Try duplicate file names, long paths and unsaved drafts with a narrow window. Check the full accessible name, overflow picker, keyboard order in both directions and focus after Escape. Cancel a group close and verify that all tabs remain open. |
| Editing | Switch between Source and Document with mixed Persian and Latin text. Check composition, selection across styled text, literal search with half spaces, protected syntax and a single undo for Replace All. Check the fallback editor with the main bundle unavailable. |
| Concurrent work | Delay a save, edit again and switch tabs. The later edit must remain dirty. Reject stale file dialogs, project searches, book results and preview responses after changing context. Test a revision conflict with a separate writer. |
| Publication | Exercise Article, Book, Sheet and Résumé exports to PDF, HTML and LaTeX. Check the saved snapshot, companion resources, table of contents, citations, font embedding and local image boundaries. Verify continuation and undo for overflowing Sheet cells. |
| Native shell | Exercise actual file grants, recovery across restart, queue cancellation, sidecar restart and the installed updater channel. Record the platform and distinguish emulated viewports from operating-system scaling. |

In-process locking and revision checks narrow the race with an external writer.
A separate writer can still modify a file between the last check and replacement.
Rerun platform signing, accessibility and update checks on the intended package.
An embedded font or a working outline alone cannot establish PDF/UA or PDF/A compliance.

## Local verification

Publishing Studio starts with the Automatic profile. An omitted setting lets
the engine resolve the document and project defaults. Selecting an Article
profile supplies values for its own keys. An explicit control choice wins over
that profile and remains in effect when the profile or output format changes.
A control set to Inherit omits its key and can bypass a profile value. Off and
zero are serialized as explicit values. Clearing an empty text control likewise
requests inheritance. Reset per option, per category or for the whole panel
removes the explicit choices in that scope and restores the current profile.
Sheet page layout and Résumé templates remain source-owned: the Studio edits them in the source.

The desktop adapter schedules authoring, Library, and Studio requests through the
same engine queue. Interactive requests take priority over queued preview and fit
measurements. The native process manager holds the engine work slot across a
WebView reload. Health and capability negotiation remain available while the
engine is busy. The dedicated cancellation command removes queued work from the
native slot and forwards cancellation for submitted requests to the engine. A
superseded résumé revision cancels pending print measurement, and the engine
checks cancellation between attempts.

**Editor and Studio boundary.** The Editor owns content and intrinsic
structure; Publishing Studio owns presentation. Keep each control on its side of that line:

- Editor: text, Markdown, sections and entries, their order and visibility,
  Sheet pages, the logical grid (rows, columns, track weights, spans) and cell
  placement, structural validation, undo and redo.
- Studio: templates, page size and orientation, margins, type, colours, cell
  styling, images and photo, watermark, headers and footers, numbering,
  density, page fit, print measurement, continuation and pagination.

A document type adds no toolbar row of its own: the Sheet and Résumé views
render their tools into the workspace toolbar row (`#sheet-tools`,
`#resume-tools`) in place of Markdown formatting, end them with undo and redo,
and show icons only when the row is narrow. The Studio is reached through
**Export**, as for every document.

The Editor follows the application theme and type. Publication styles, paper
proportions and print scale do not reach it, and nothing in it prints, measures
or rasterises while the author types; a Sheet tile is drawn again only after its
writer closes. The Sheet canvas gives every track a comfortable minimum, so a
cell that is small in print is still easy to read and to write in. Section,
entry and outline actions open as non-modal panels anchored to their control
(`js/ui/anchored-popover.mjs`), not as centred modals.

Studio presentation controls (`js/features/export/document-design.mjs`) edit
the same JSON source through the open document's history, save it, and refresh
the preview. An edit made in the Studio is therefore undone from the Editor. A
source that is not open is read and written directly.

Sheet keeps one active Markdown cell editor and reuses the Article adapter for
visual tables, math and flowcharts. Résumé actions target the selected section
or entry in the native JSON. View changes and temporary controls act on the
same document history. Studio verifies the saved revision at publication
settings.

The Studio uses document persistence for both open tabs and files selected in
the Studio. It queues design writes per source. Its preview, validation and
publication wait for the source's pending write. A failed write keeps the
design available for recovery. Opening the
Studio with an untitled draft offers an explicit Save and preview action.
Changing the source, profile, format or settings invalidates older work. On
return, the engine verifies the source and resources before the Studio reuses
decoded pages for the same PDF identifier. A single printed preview is held
until it is replaced or released on idle.

Sheet print fit is measured and continued in the Studio. Continuing a page's
overflowing cells keeps each piece's placement; related pieces can share
following pages, and the whole continuation is one undoable edit.

The Windows Trial uses the installed executable directory as its data root.
It keeps the existing `.local-data` WebView2 profile, Library and temporary
files. An explicit `WEBVIEW2_USER_DATA_FOLDER`, `MARDAS_FOLIO_LIBRARY_DIR`
or `TMP` override must already point to a directory inside that installation.
The Stable identifier continues to use the usual platform storage.

Only a shell built with the Trial identifier keeps its data there; one built from
the plain `tauri.conf.json` is a Stable build and would share Stable's storage.
Build the Trial shell with an override passed as
`cargo tauri build --no-bundle --config trial.conf.json` (from Linux, add
`--runner cargo-xwin --target x86_64-pc-windows-msvc`):

```json
{
  "identifier": "io.github.mragetsars.mardas-folio.trial",
  "productName": "Mardas Folio Trial",
  "bundle": { "active": false, "createUpdaterArtifacts": false, "fileAssociations": [] },
  "plugins": { "updater": { "pubkey": "", "endpoints": [] } }
}
```

Its sidecar is `scripts/build_standalone_runtime.py` run on Windows; the frozen
runtime needs no browser, so nothing outside the permitted folders is read.

Activate the project virtual environment first. Pyright receives that interpreter
explicitly so the type check uses the same dependencies as the tests.

```bash
source .venv/bin/activate
bash scripts/check.sh -q
npm --prefix apps/desktop run lint
npm --prefix apps/desktop run format:check
npm --prefix apps/desktop test
npm --prefix apps/desktop run check:editor
bash scripts/check_critical_coverage.sh

# Browser tests opt in explicitly; failure to launch is an error when enabled.
MARDAS_BROWSER_TESTS=1 PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python -m pytest -q tests/browser

python scripts/build_desktop_frontend.py
python scripts/verify_desktop_frontend.py apps/desktop/dist
python scripts/audit_export_layout.py
python scripts/audit_desktop_documents.py
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked
```

To use the desktop interface against the real engine without building the native
shell, run `python scripts/dev_desktop_bridge.py --documents DIR`. It serves the
frontend sources on `127.0.0.1` and routes commands to one
`mardas_folio.sidecar` process the way `sidecar.rs` does. Engine calls need its
per-run token, and only files below `--documents` are served. Native pickers read
`globalThis.__bridgePick` (a path or a list of paths) and otherwise prompt, so
Playwright can drive whole workflows. Restart it to load engine changes; reload
the page for frontend changes. It is a development aid, not a substitute for the
packaged Trial checks.

The default Python suite skips browser and optional rendering cases; a green
default run does not replace them. CI explicitly enables the component browser
suite after installing Chromium. Critical coverage includes extracted services;
moving a function must not remove it from type or coverage checks. Do not raise
coverage by excluding error paths or counting only easy functions.

## References and how they apply

- [pytest fixtures](https://docs.pytest.org/en/stable/how-to/fixtures.html): explicit
  dependencies, appropriately scoped setup and reliable cleanup.
- [Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html):
  balance fast behavioral tests with targeted integration and UI evidence.
- [Python filesystem APIs](https://docs.python.org/3/library/os.html#os.replace):
  replacement, file-descriptor and platform semantics underpin the shared writer.
- [WAI-ARIA radio groups](https://www.w3.org/WAI/ARIA/apg/patterns/radio/) and
  [modal dialogs](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): test real
  keyboard and focus behavior alongside semantic attributes.
- [W3C form labels](https://www.w3.org/WAI/WCAG22/Techniques/html/H44): explicit
  `label for` associations are valid names and must be recognized by static audits.
- [Playwright isolation](https://playwright.dev/python/docs/browser-contexts): isolate
  browser state for each test rather than repairing it between scenarios.
- [Geist foundations](https://vercel.com/geist/introduction): the reference used by
  the current interface; local semantic tokens remain this product's source of truth.

Formatting-only changes belong in their own commit. Run targeted suites after
structural changes and the broader engine/desktop/browser/rendering checks at the
integration milestone. Packaging checks must inspect the wheel's modules/resources,
not rely solely on editable imports. Known baseline failures must remain visible.

Build outputs and caches are not source. Reuse the existing environments and build
caches. Keep QA artifacts under `build/`, remove disposable outputs from your own
runs after recording results, and never include installed applications, user
settings, documents or recovery profiles in repository cleanup.

Tool configuration references: [Ruff](https://docs.astral.sh/ruff/formatter/),
[Prettier options](https://prettier.io/docs/options), and
[ESLint configuration](https://eslint.org/docs/latest/use/configure/configuration-files).
