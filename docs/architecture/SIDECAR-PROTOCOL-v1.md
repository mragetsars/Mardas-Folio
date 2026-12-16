# Mardas sidecar protocol v1

The sidecar implements JSON-RPC 2.0, reads one UTF-8 request per line from `stdin`, and writes one JSON message per line to `stdout`. Clients must continue reading notifications until they receive a response with the matching request `id`. A complete encoded request line is limited to 64 MiB. Decoded document text is independently limited to 8 MiB of UTF-8; the larger envelope allows worst-case JSON escaping without weakening the document boundary.

## Lifecycle

```json
{"jsonrpc":"2.0","method":"system.ready","params":{"protocol":"mardas-sidecar","protocol_version":1,"engine_version":"1.0.0-beta.15","pid":1234}}
```

Recommended startup sequence:

1. Start `mardas-sidecar` with piped standard streams.
2. Require a `system.ready` frame matching the protocol name and version before submitting application requests.
3. Use `system.health` for runtime diagnostics. The engine API version describes available features.
4. Query `system.capabilities` before using optional methods. Baseline requests may run as soon as the wire handshake succeeds.
5. Submit one heavy application operation at a time. Health, capabilities, cancellation and shutdown remain available as control methods.
6. Call `system.shutdown` before terminating the process.

## Document authoring lifecycle

The native authoring workspace uses revision-aware document operations. `document.read` and `document.save` are restricted to `.md` and `.markdown`. Engine API 1.5.0 adds `document.read_text` and `document.save_text` for supported `.bib`, `.json`, `.toml`, `.txt`, `.yaml`, and `.yml` UTF-8 files. Every successful read reports normalized `kind`, `revision`, and `read_only` metadata. Saves write atomically, return refreshed metadata, and reject a stale `expected_revision` with `MARDAS-DOCUMENT-CONFLICT` unless the user explicitly requests a forced overwrite. An existing file that becomes read-only rejects changes with `MARDAS-DOCUMENT-READ-ONLY`. Forcing a revision conflict still requires write access.

```json
{"jsonrpc":"2.0","id":"read-1","method":"document.read","params":{"path":"C:/work/doc.md"}}
```

```json
{"jsonrpc":"2.0","id":"save-1","method":"document.save","params":{"path":"C:/work/doc.md","content":"# Edited\n","expected_revision":"<revision>","force":false}}
```

Example Markdown read result:

```json
{"jsonrpc":"2.0","id":"read-1","result":{"path":"C:/work/doc.md","kind":"markdown","content":"# Draft\n","size_bytes":8,"revision":"<revision>","read_only":false}}
```

Supported non-Markdown text uses the parallel methods:

```json
{"jsonrpc":"2.0","id":"text-read-1","method":"document.read_text","params":{"path":"C:/work/references.bib"}}
```

```json
{"jsonrpc":"2.0","id":"text-save-1","method":"document.save_text","params":{"path":"C:/work/references.bib","content":"@book{...}\n","expected_revision":"<revision>","force":false}}
```

Dirty buffers are validated or previewed without first changing the source file:

```json
{"jsonrpc":"2.0","id":"preview-1","method":"preview.document_text","params":{"input_path":"C:/work/doc.md","content":"# Unsaved edit\n","discover_config":true,"options":{}}}
```

Local authoring assets are enumerated with `document.list_assets` and imported through `document.import_asset`. Imports are size- and extension-bounded, reject symbolic-link sources/directories, and use atomic writes below the document's `assets/` directory.


## Project workspace lifecycle

The native project workspace opens only a directory containing a valid `mardas.toml`. Project operations remain bounded to that root, reject hidden/generated or symbolic-link paths, and return structured application errors.

```json
{"jsonrpc":"2.0","id":"project-1","method":"project.open","params":{"path":"C:/work/book"}}
```

```json
{"jsonrpc":"2.0","id":"search-1","method":"project.search","params":{"project_path":"C:/work/book","query":"method","regex":false,"case_sensitive":false,"max_results":200}}
```

Project files retain the workspace's stricter 4 MiB per-file limit. They are read with a root-relative path and saved with the SHA-256 token returned by the read. Both operations return normalized `path`, `absolute_path`, `kind`, `content`, `sha256`, `size`, `mtime_ns`, `revision`, and `read_only` metadata. A stale `expected_sha256` returns `MARDAS-PROJECT-FILE-CHANGED`. A project file that has been deleted returns `MARDAS-PROJECT-FILE-NOT-FOUND` if it is already absent when saving begins. A read-only file rejects changes with `MARDAS-PROJECT-FILE-READ-ONLY`.

```json
{"jsonrpc":"2.0","id":"project-read-1","method":"project.read","params":{"project_path":"C:/work/book","relative_path":"bibliography/references.bib"}}
```

```json
{"jsonrpc":"2.0","id":"project-save-1","method":"project.save","params":{"project_path":"C:/work/book","relative_path":"bibliography/references.bib","content":"@book{...}\n","expected_sha256":"<sha256>"}}
```

Configured local bibliography sources are exposed through one read-only index shared by the desktop search panel and citation insertion:

```json
{"jsonrpc":"2.0","id":"bib-1","method":"bibliography.index","params":{"project_path":"C:/work/book","query":"smith","cited_keys":["smith2025"],"max_results":500}}
```

Omit the optional `query` field for an unfiltered bibliography index. When supplied, it must contain a non-whitespace character.

`preview.document_page` answers the different question the export screen asks: what the finished PDF will look like. It returns the composed cover, contents, body, bibliography and watermark alongside every stylesheet the exporter uses, the running-footer template, and the page geometry (`width_mm`, `height_mm`, the three margins and the resulting content box) so a caller can lay out real sheets. Fonts come back embedded as data URIs because a webview content-security policy will not load `file://`; MathJax does not, and the payload reports the number of expressions the exporter will typeset instead.

```json
{"jsonrpc":"2.0","id":"page-1","method":"preview.document_page","params":{"input_path":"C:/work/doc.md","content":"# Unsaved edit\n","discover_config":true,"options":{}}}
```

`preview.document_text` includes a `source_map` array for Markdown headings. Each item contains the rendered heading `id`, one-based source `line`, heading `level`, and plain `title`, allowing preview navigation without matching duplicate heading text.

## Native book-project lifecycle

The native desktop workflow creates and manages multi-file books without asking the user to edit `mardas.toml` manually. Chapter-order changes carry the latest `config_sha256`; stale changes are rejected rather than silently overwriting an externally edited project configuration.

```json
{"jsonrpc":"2.0","id":"book-create-1","method":"book.create","params":{"parent_path":"C:/Books","folder_name":"my-book","title":"My Book","language":"en-US","direction":"ltr"}}
```

```json
{"jsonrpc":"2.0","id":"book-add-1","method":"book.add_chapter","params":{"project_path":"C:/Books/my-book","title":"Methods","expected_config_sha256":"<sha256>"}}
```

The chapter lifecycle is deliberately non-destructive. `book.remove_chapter` removes a source from the ordered book manifest but keeps its Markdown file in the project. `book.reorder_chapters` requires every configured chapter exactly once. `book.duplicate_chapter` creates a new project-local source and updates the manifest atomically.

`book.validate`, `book.preview`, and `book.export` provide the graphical full-book workflow. `book.export` accepts PDF, HTML and LaTeX destinations and the same mutually exclusive write flags as `render.document`. Preview and export operations remain cancellable through `job.cancel`.

## Privacy-safe support bundle

The desktop Help surface can request a local troubleshooting archive without exposing document content or user paths:

```json
{"jsonrpc":"2.0","id":"support-1","method":"system.support_bundle","params":{"output_path":"C:/Users/user/Desktop/Mardas-Folio-Support.zip"}}
```

The archive contains bounded product/runtime metadata and explicitly excludes document content, document paths, environment variables, and the home-directory path. It is intended for support diagnostics rather than project backup.

## Document rendering

```json
{"jsonrpc":"2.0","id":"render-1","method":"render.document","params":{"input_path":"C:/work/doc.md","output_path":"C:/work/doc.pdf","discover_config":true,"options":{"toc":true,"quality_profile":"strict-publication"}}}
```

`publication.inspect_output` reports whether a selected PDF, HTML or LaTeX destination exists. The desktop uses `create_only: true` for a new output. After the user confirms replacement, it sends `replace_existing: true` with the explicit destination. Both modes commit the completed publication at the selected path and disallow PDF debug and quality report side outputs on the same request.

LaTeX output may reference files in an adjacent companion directory. The engine stages new files before committing the source and rolls back those files on cancellation or write failure. References from earlier successful exports remain available. When distributing the current revision, include the companion paths referenced by its `\includegraphics` commands.

Desktop runtimes with PDFium advertise `preview.pdf`, `preview.pdf_page` and `preview.pdf_release`. The first method prints the saved source with the supplied export options into a private temporary PDF and returns its `pdf_id`, `page_count`, and geometry. The second returns `png_base64`, with its `width_px` and `height_px`, for a one-based `page_number` and the matching `pdf_id`; an optional integer `width_px` (64–4000, at most four pixels per PDF point) asks for the width the viewer displays, and without it the page is drawn 2100 px on its long side. The release method accepts a `pdf_id` and removes the cache only when it matches the most recent preview. The engine retains at most one successful preview per session. Preview requests write only in the temporary directory.

Engine API 1.9.0 adds two Sheet methods that lay a Sheet out with the typesetter exactly as the PDF does, without writing a file. Both take `input_path`, `content`, `discover_config` and `options` like `preview.document_text`. `sheet.measure` returns `cells` (one entry per cell with `page`, `cell`, `page_id`, `base_pt`, `fitted_pt`, `fill` and `fits`), `pages`, `overflowing` and `shrunk`. `sheet.continue_cell` also takes `page_id` and `cell_id` and returns `pieces`, the cell's Markdown cut at block boundaries so that each piece fits the cell's area at its own size, and `oversized`, the indices of pieces that are one block too large to fit. The pieces always join to the original text. Neither method changes the source; the desktop applies the pieces as one undoable edit.

`resume.measure` takes the same parameters for a résumé and sets it with the typesetter as the PDF export does, without writing a file. It returns `fit` (`none` or `one-page`), `pages`, `scale` (the factor applied to type and spacing; 1 unless one-page fitting shrank it), `base_pt`, `font_pt`, `smallest_text_pt`, `minimum_text_pt` (the readable floor the fitting stops at) and `fits`. With one-page fitting the search is the export's own, so a result that fits is the page the PDF will print.

`preview.publication` takes the same parameters plus `format` (`html` or `latex`) and returns what that export would write, built by the export's own composition and without writing a file. For `html` it returns `title`, `lang`, `direction`, `css` (`fonts`, `pygments`, `style`, `palette`, `layout`), `body_classes`, `watermark_html`, `content_html` (cover and body, as in the exported article) and `math`. MathJax is the one part left out, because the export carries it as an inline script; the desktop typesets the same expressions with its bundled copy. For `latex` it returns `source`, `lines`, `size_bytes`, `compiler` (`xelatex`), `packages`, `fonts` (the families the source looks for, each optional), `assets` (the companion files the export would stage) and `warnings`. Both results include `diagnostics`.

The publication option registry is `RENDER_OPTION_SPECS` in [config.py](../../src/mardas_folio/config.py).
It defines accepted names, value validators and fields that accept `null`. [PdfOptions](../../src/mardas_folio/render_contracts.py)
provides the defaults. An import-time check keeps the set of fields aligned with the registry. The
Studio only sends explicit options relevant to the document and output, using the same option cases
as the [contract fixture](../../tests/fixtures/render_options.json).

Omit a field to inherit its project value or the applicable built-in default. A nullable field can
receive `null` to clear the project value and defer to the downstream policy for that field. Boolean
`false`, numeric zero and an explicitly supplied value equal to the built-in default remain choices.
Empty strings are valid only for the fields whose validators permit them. Empty arrays clear inherited
bibliography sources or required fonts.

| Option family | Resolution |
| --- | --- |
| Appearance | A palette selected in the request replaces an inherited custom accent. When the request supplies a custom accent alongside its palette, both choices reach the publication theme. UI colors and Library card colors are stored independently. |
| Sheet type and geometry | Sheet, page and cell styles form the source hierarchy. Project or request alignment and leading take precedence over the stored cell values. Body size scales the source font hierarchy proportionally. The page size and grid come from the Sheet and page layout. |
| Résumé margins | The résumé template supplies margins unless the project or request sets them. An explicit margin equal to the built-in Article default still overrides the template. The résumé's one-page mode and visible sections are publication rules in the source. |
| Quality | The quality profile supplies the MathJax, font and navigation policies. Individual policy settings override their profile policy. Each preview, measurement and export gets its own execution report. |
| Resources | Project paths resolve from the project directory. Standalone Sidecar request paths resolve from the source directory, and explicit CLI paths follow the CLI's current directory. Each publication carries its own remote asset permission. |

Progress notification:

```json
{"jsonrpc":"2.0","method":"job.progress","params":{"request_id":"render-1","sequence":1,"message":"Reading Markdown","fraction":0.03}}
```

Successful response:

```json
{"jsonrpc":"2.0","id":"render-1","result":{"output_path":"C:/work/doc.pdf","size_bytes":42000,"quality":{"ok":true}}}
```

## Cancellation

```json
{"jsonrpc":"2.0","id":"cancel-1","method":"job.cancel","params":{"request_id":"render-1"}}
```

Cancellation is cooperative. The engine checks the cancellation flag between renderer stages. For PDF, HTML and LaTeX export, it flushes the temporary publication and checks its destination and any staged LaTeX assets before claiming the right to commit. A cancellation accepted before that boundary stops publication with error code `-32011`. Once the job claims commit, `job.cancel` returns `cancel_requested: false`; the original request reports the outcome of the atomic file operation. Closing the request stream requests the same cancellation and waits for worker cleanup. Forced process termination can leave temporarily staged files on disk.

## Supported application methods

- `document.read`
- `document.read_text`
- `document.save`
- `document.save_text`
- `document.list_assets`
- `document.import_asset`
- `project.open`
- `project.refresh`
- `project.read`
- `project.save`
- `project.search`
- `bibliography.index`
- `book.create`
- `book.add_chapter`
- `book.duplicate_chapter`
- `book.reorder_chapters`
- `book.remove_chapter`
- `book.validate`
- `book.preview`
- `book.export`
- `render.document`
- `render.book`
- `preview.document`
- `preview.document_text`
- `preview.document_page`
- `validate.document`
- `validate.document_text`
- `validate.book`
- `job.cancel`
- `system.health`
- `system.support_bundle`
- `library.read`
- `library.write`
- `system.capabilities`
- `system.shutdown`

Unknown render options and unknown method parameters are rejected rather than ignored.

## Desktop library index

Clients discover `library.read` and `library.write` through `system.capabilities`. Both use the ordinary sidecar queue. Read returns `{"revision":0,"items":[]}` for a new profile. Write takes the last observed integer `expected_revision` and the complete ordered list of entries. Its result contains the new revision. A stale writer receives `MARDAS-LIBRARY-CONFLICT`. The desktop reloads the current snapshot, reapplies the operation by entry ID and retries once.

Each entry has a stable ID, a source path, a type (`book`, `document`, `note`, `resume`, or `article`), a title and an appearance object. Optional author and excerpt are bounded to 110 characters. Appearance supports local JPEG thumbnails, up to 98,304 encoded characters per image. Limits are 1,500 entries and 4 MiB of UTF-8 JSON. A book points to its project directory. Windows drive and UNC paths compare case-insensitively. Changes to the index are transactional. Removing an entry updates the index only.

The index is `library.sqlite3` under the current user's `Mardas Folio` application data directory. For an isolated shelf set `MARDAS_FOLIO_LIBRARY_DIR` before launching the process. WebView session, recovery and language preferences use their existing storage. Hiding an item's details controls its thumbnail and library search. The original path, custom appearance and user files remain accessible on the local machine.
