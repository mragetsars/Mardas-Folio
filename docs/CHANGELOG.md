# Changelog

All notable changes to Mardas Folio are tracked here.

Pre-1.0 headings identify development milestones. Dates mark their first contributing commits.

## 1.0.0-beta.16 - 2026-12-27

### Changed

- Adopted the turquoise Folio mark across the desktop, Studio and published documents.
- Separated the application icon from the brand mark and revised publication artwork.

### Fixed

- Preserved HTML cover proportions and kept branding clear of the cover curves.
- Rejected a Sheet filename when saving a Résumé and protected library documents when interrupted removal records are malformed.
- Preserved the original revision of recovered drafts so that saving detects external edits. A draft without a known revision can be saved as a separate copy.
- Checked native PDF cross-references and bibliography destinations using their actual names.

### Security

- Disabled stable-channel update checks and installation in prerelease builds.

### Added

- Added version synchronization and consistency checks across Python, Rust, Tauri, npm and the documentation.
- Added a cleanup preview with explicit categories and checks for ownership, changed files and symbolic links.

## 1.0.0-beta.15 - 2026-12-15

### Changed

- Integrated platform title bars and Windows Snap Layouts.
- Combined title bar search with workspace layout controls.
- Removed unused desktop preview modules.

### Fixed

- Discarded results from superseded file pickers.
- Disabled release updates in Trial.
- Kept keyboard focus inside the active dialog.
- Shared keyboard navigation between layout menus.
- Preserved disclosure state when structured views redraw.
- Synchronized writing controls with the current document view.

## 1.0.0-beta.14 - 2026-12-15

### Changed

- Unified publication templates, export controls and HTML reading styles.

## 1.0.0-beta.13 - 2026-12-09

### Added

- Folio typesets every PDF itself. Its engine shapes text with HarfBuzz (uharfbuzz), orders mixed Persian and English with the Unicode bidirectional algorithm, breaks paragraphs with Knuth–Plass, sets formulas from the OpenType MATH table of Libertinus Math, draws Mermaid diagrams and SVG images as vectors, paginates with keep rules and page-local footnotes, and writes subset CID fonts; pypdf then adds metadata, the outline and page labels as before. Markdown, Note, Book, Résumé and Sheet all go through it, and the LaTeX export draws its diagram companions with the same SVG renderer. The fonts ship with the package under the SIL Open Font License: IBM Plex Sans and Mono, Libertinus Serif and Math, Caladea, Vazirmatn and Noto Naskh Arabic.
- One canonical template each for Markdown (shared by Note and Book), Résumé and Sheet, designed through semantic settings that all reach the page: accent colour (inheriting the palette until one is picked), body and heading font, type scale and mode. The former styles are kept as starting points for these settings, and the Studio offers presets.
- A document's font folder (`--font-dir`, or `directory` under `[fonts]` in `mardas.toml`) joins the typesetter's library: its families can be chosen and also draw characters the template's fonts lack. A font whose licence forbids embedding is left out, and a folder that adds nothing is reported by name in the warnings and the quality report.
- `--allow-remote-assets` downloads remote images in the engine itself, over `http(s)` only, with redirects to other schemes refused, a 15 s timeout and a 16 MiB limit per image; hosts that fail are named in the quality log.
- `sheet.measure` lays a Sheet out with the typesetter as the PDF does and reports each cell's fill, shrink and fit; the Studio's **Document design** panel runs it on request and lists the cells that do not fit. `sheet.continue_cell` splits an overflowing cell's Markdown at block boundaries onto following pages in one undoable step, never losing or cropping text. Engine API 1.9.0.

### Changed

- Packaged the typesetter and its licensed fonts without a browser runtime.
- Preserved dragged dimensions and expanded Sheet rows during editing.
- PDF export no longer uses Chromium or Playwright, and the sidecar runtime ships no browser: the Windows engine runtime is 46.2 MiB in 129 files instead of 347 MiB in 722. Playwright is now a development dependency for the interface tests only. `--chromium-path`, `--chromium-sandbox`, `--timeout-ms` and the `[browser]` table are still accepted, have no effect, and are no longer offered by `folio --help`, new project files or the Studio.
- `--no-mathjax` prints each formula as the TeX its author wrote, in the code face, instead of typesetting it; the HTML export leaves MathJax out as before.

### Fixed

- A damaged or incomplete image no longer fails the whole export: it is left out with a warning that says why. A PNG must now reach its end chunk, and a remote image whose connection closes before its declared length counts as not downloaded. Previously a dropped download could stop a PDF export with an internal error.
- Remote images download whole through a local proxy. Requests no longer ask the server to close the connection, a close on which some proxies dropped the last kilobytes of the picture.
- The Studio's "Allow remote assets" option applies to LaTeX exports too. It was dropped from LaTeX requests, so their remote images printed as blocked although the engine downloads them into the companion folder.
- English prose that quotes a Persian phrase keeps its order: the words, inline formula and footnote mark after the phrase print after it. Latin runs were isolated in every block holding both scripts, which hid their direction from an English paragraph; they are now isolated only in right-to-left prose, in the PDF and the HTML alike.

## 1.0.0-beta.12 - 2026-12-07

### Changed

- Connected Markdown, Note and Book exports to the native typesetter.

## 1.0.0-beta.11 - 2026-12-06

### Added

- Implemented text shaping, bidirectional ordering, line breaking and PDF output in the typesetting core.

## 1.0.0-beta.10 - 2026-12-06

### Added

- The Sheet editor is an authoring canvas in the application's theme: the logical grid with its spans and pages, each track kept at a comfortable minimum however small it prints, and each tile drawn from the engine's rendering once its writer closes, math included. A cell is written in place, in a writer at least as large as the cell and expandable; tiles are framed in the selection blue with corner handles and take Ctrl+C/X/V/D and Delete.
- The Résumé is edited directly on its page. An outline lists personal details, sections and their entries as a hierarchy; entries can be duplicated or hidden from every output with `"hidden": true`, and sections duplicated. Template, page fit, photo and the rest of the presentation are chosen in the Studio, whose template picker sketches each template.

### Changed

- Separated document editing from publication design.
- The Editor and Publishing Studio are separated by responsibility. The Editor holds content and intrinsic structure and follows the application theme; it no longer prints, measures or rasterises while the author types, shows no paper or zoom, and opens section, entry and outline actions as panels beside their control instead of centred modals. Sheet paper size, cell styling, print fit and continuation, and the Résumé's template, fit and photo, moved to **Document design** in the Studio, which edits the same source through the document's history, saves it and refreshes the preview. A dark-theme Sheet cell editor no longer shows dark text on a forced white surface.
- Sheet and Résumé tools sit in the workspace toolbar row under the tabs, where Markdown's formatting does, instead of a second row of their own, with undo and redo at their end and icons only when the row is narrow. Their **Design and publish** buttons are gone: **Export** opens the Studio for these documents as for every other.
- Document tabs always show their close button (an unsaved tab shows its dot there until pointed at). When tabs overflow, the strip itself fades on each side that hides tabs, so the selected tab, dividers and tab corners pass under the same fade instead of the selected tab being cut off and edge tabs losing their divider; a selected tab is revealed clear of the fade. The new-tab button sits on the tab labels' line and follows the last tab at a divider's distance.
- Tabs are reordered by dragging them: the tab follows the pointer, its neighbours slide aside to open its landing place, the strip scrolls when the tab is held at either end, and Escape cancels. This works in the desktop app, where the shell's file drop kept HTML drag and drop from ever reaching the tabs. **Ctrl+Shift+Left/Right** moves a focused tab one place; the tab menu's **Move tab earlier/later** items are gone.
- **+** next to the tabs (and **Ctrl+T**) opens a **New tab** instead of sending you to the Library: it lists recent documents (each can be removed from the list) with **Open document…**, offers the Library's document types to start one, and links to the Library with its item count. What you open or start takes the new tab's place; closing it (or **Ctrl+W**) returns to the tab it was opened from. The workspace with no documents open is this page too, under a lone **New tab**, instead of a bare Open/New prompt.
- Opening a file no longer puts it in the Library. Documents started in Folio still join the shelf; an opened one is added with the editor header's bookmark button or **Document actions → Add to library…**, which opens the shelf's appearance editor (type, cover, title, live proof) before adding it. The bookmark is filled while the document is on the shelf and then edits its entry or removes it, as does **Remove from library** in the menu; removing never touches the file. A draft taken off the shelf stays off it after a restart. The Library is no longer seeded from the recent-files list.
- The Résumé editor is a writing surface like Markdown's: no paper, border or desk around it, the editor's own background, and a text column that follows **View** (writing width, font, spacing and text size, including Ctrl + wheel). The field being written is marked with a muted hairline instead of a heavy accent box.
- The **Document actions** menu is grouped into **File** (Save As), **Library** and **Document** (Résumé details, Check document). Its New and Open items are gone; they live on the New tab page, in the file navigator and under Ctrl+N and Ctrl+O.
- When the Library is scrolled past its **New document** deck, a small round plus appears in the shelf's corner (scaling in, and out again when the deck returns). Pointing at it or pressing the down arrow fans the same five types out on a quarter circle toward the shelf; the plus turns into a close mark while they are out.

### Fixed

- An untitled résumé section shows its default title in the résumé's language (`lang`), not the interface language: an English résumé no longer reads "خلاصه حرفه‌ای" in the Persian interface. Custom sections added from a preset are titled in the document's language too.
- In the Persian (RTL) interface, notifications no longer slide under the activity rail, which stays on the left in both directions.

## 1.0.0-beta.9 - 2026-12-02

### Added

- Introduced Sheet and Résumé source documents and text publication formats.
- Added measurement and continuation controls for Sheet cells.
- LaTeX one-page résumé fitting: `\FolioFitOnePage` lets XeLaTeX search the largest scale that fits, down to an 8 pt `\small`. Across English and Persian résumés of four lengths the compiled page count matches the PDF export's.
- The Publishing Studio previews HTML as a web page at a wide, tablet or phone width, and LaTeX as the source the export writes, with its compiler, packages, fonts, companion files and warnings and a copy button (`preview.publication`). Exported HTML gains screen-only rules (reading measure, padding, wide content scrolling inside the article) and prints as before.
- Native guides `docs/guides/GUIDE.{en,fa}.sheet.json` and `GUIDE.{en,fa}.resume.json`, with clearly fictional data. Tests hold them to their policy: they parse and round-trip, cover every résumé section kind, use only reserved domains and undiallable numbers, and every Sheet cell fits at its base size except the one that shows shrinking.

### Changed

- Markdown composition runs every pass over one parsed tree instead of serializing and re-parsing the whole document between passes (and each heading once more). On the bundled guides, composing the body takes 0.39 s instead of 1.02 s (English) and 0.43 s instead of 1.17 s (Persian), median of five in WSL; a 41-file corpus under four option sets renders byte-identical output in 10.6 s instead of 23.8 s. Previews and every export share this step.
- The Publishing Studio asks the engine for each printed page at the width it shows (in steps, times the display's pixel ratio) instead of 2100 px, and fetches a sharper image once zooming in settles. A cover with soft masks took 3.3 s to draw at the old size and 0.4 s at 700 px; the first page now appears in 3.05 s instead of 5.6 s from a cold engine, and in 0.42 s instead of 2.05 s when returning to an unchanged document (WSL, headless, 1440×900).
- A changed setting no longer blanks the printed preview: the previous pages stay until the new revision's visible pages are decoded, then swap in one frame (new pages fade in where the paper was empty, unless motion is reduced). In the measured run the new pages were in place after 2.38 s instead of 4.62 s, and no visible sheet was ever empty, where previously 52 of 137 samples were.
- Added a shared motion layer (`design/motion.css`): duration and easing tokens, state-change transitions for controls, and enter animations for menus, dialogs and toasts. Component-specific transitions keep precedence and everything collapses under `prefers-reduced-motion`.
- Reused the engine's printed preview when the source, resolved settings, neighbouring files and external assets are unchanged, so returning to the Publishing Studio no longer re-renders. The Studio keeps that one preview for five idle minutes, then releases it. Sources that reference paths outside their own tree never reuse.
- The Publishing rail button opens the saved document being edited instead of an empty source picker.
- The rebuilt Windows Trial (shell cross-compiled with the Trial identifier, sidecar frozen on Windows) was driven over WebView2's DevTools endpoint. On a second launch the engine was ready in 1.9 s and the guide's first printed page appeared in 4.7 s; the first launch after installing new binaries took 13.4 s. Pages were 480 px wide for 410 px shown, and 1000 px at 992 px when zoomed. Chromium used 0.00–0.05 CPU seconds per idle 20 s, and the app's own processes held about 295 MiB with the Studio open (WebView2 not counted). Closing the window left no engine scratch. With the frozen sidecar, two live engines kept each other's scratch, and a force-killed engine's scratch was reclaimed by the next start.
- The four native guides and both Markdown guides were published to PDF, HTML and LaTeX (12 combinations); every LaTeX file compiled with XeLaTeX without missing characters, and every résumé template compiled at full size and with one-page fitting without an overfull line. The Trial, rebuilt with these changes, opened, published, saved and reopened the four native guides with no console error; the Studio's first page took 1.0–2.2 s.

### Fixed

- Temporary files of an engine that was killed or crashed are reclaimed when the next engine starts. Each engine works in its own locked scratch directory inside the app's temp root and removes it on exit; a directory whose lock is free belongs to no running engine. Previously browser profiles and intermediate PDFs from interrupted runs stayed behind (634 MB in one Trial profile).
- Article cards in the Library show the first line of real prose instead of raw Markdown such as callout markers, images, table rows or fences.
- Sheet tiles caption a cell by its content: the first line of code, the formula, or the first table row ("Name · Value") instead of "```python", "$$" or pipes.
- In a sheet, résumé or JSON form the status bar counts the words a reader sees (17 instead of the JSON source's 68 in the sample sheet) and hides the line/column position, which has no meaning there. The Markdown Format button is hidden for these and plain-text files again; a later toolbar rule had made it visible but disabled.
- Document tabs keep their whole name whenever it fits (a name cut once used to stay cut). A saved document gets the wide tab when its name, measured in the tab's font, does not fit the standard one, rather than when it has more than 21 characters: "ava.resume.json" no longer shows as "av…esume.json". Tabs show each type with the Library's symbol.
- Inline math reaches MathJax as typed (`\{x\}`, `\,`, `\_`, stars and `|` no longer become Markdown), a line holding only `$$…$$` is a display equation, and the print page typesets only the engine's math, so escaped prices no longer become a formula in the PDF.
- Restored code placeholders nested inside an inline span, read task-list markers before direction detection (a checked Persian item kept its checkbox on the wrong side), and let a punctuated Latin phrase wrap inside Persian prose.
- A Sheet page with a margin under 9.5 mm leaves page numbers out (MARDAS-W620) instead of printing the footer across its bottom row; a cell's headings take the cell's alignment; English fit messages say "1 cell".
- A Persian résumé reads numeric date ranges right to left, and a section that ends in a detail line may break after it instead of pushing the following short sections to the next page. A Persian title that opens a page no longer leaves its dots and marks at the foot of the page before, where they also reached the PDF's text as stray letters.
- LaTeX output matches the preview in more places: Sheet code listings are left to right in a Persian Sheet, a Persian Sheet's grid is no longer mirrored, numbers in Persian text stay whole (3.14 and ۳.۱۴ were printed as 14.3 and ۱۴.۳, and Persian digits now stay in the Persian face), Persian words inside a left-to-right isolate keep their letters, long web addresses and résumé titles break instead of overrunning the margin (by up to 167 pt), and a Persian sentence that opens with a Latin name is set right to left as the stylesheet shows it (21 paragraphs of the Persian guide).
- Saves and exports go ahead of the Sheet and Résumé print checks, which queue as speculative work. Publishing follows the document selected for editing; it used to keep the first one it was given.

## 1.0.0-beta.8 - 2026-11-25

### Added

- Added visual editing for formulas and flowcharts.
- Added bounded undo history to the visual editors.

## 1.0.0-beta.7 - 2026-11-21

### Added

- Added a document library to Mardas Folio.
- Added table alignment controls for individual cells and groups of cells.

### Changed

- Enabled in-place editing of Markdown table cells.

## 1.0.0-beta.6 - 2026-11-09

### Changed

- Unified desktop appearance and navigation with the Geist design system.
- Consolidated the working application before separating its modules.
- Separated project navigation from session management.
- Separated Write, Source and Read activities from the optional side-preview layout. Reading and side preview now share content rendering and typography, preserve position across view changes, and show paused or stale content explicitly.
- Moved the complete project file tree into the file navigator, added a primary New Document action, and clarified document metadata, project defaults and PDF-only settings. Plain text resources have their own language and command boundary.
- Made whole-book review a separate saved-chapter scope. Review, checks and export save changed project inputs first or stop on cancellation/conflict; content review preserves chapter order and references without publication cover or watermark decoration.
- Rebuilt the desktop interface around a shared indigo, pearl and graphite visual system: a new writing-studio start screen, clearer workflow and template cards, consistent workspace controls, sidebars, dialogs, menus, settings and export surfaces, with light/dark and Persian/English layouts.
- Aligned the browser Studio with the desktop visual system and added accessible Editor, Settings and Preview panel selection at narrow widths, preserving saved interface themes and bilingual document direction.
- Bounded asset and project discovery while walking instead of materializing the whole tree, pruned generated directories, and made discovery cancellable. Chapter read, save and search use structural project loading; full-book validation and rendering run only when requested.
- Require pypdf 6.21.2 and Soup Sieve 2.9.0, with matching PDF compatibility coverage. Build tooling pins setuptools 84.1.0; reviewed development dependencies include updated certifi/filelock. Optional artwork tooling requires CairoSVG 2.9.1 and Pillow 13.0.0 (Python 3.11+).
- Updated native TLS/Tokio and the official updater to 2.14 with its compatible Tauri dependencies. Removed unused legacy ZIP extraction while retaining raw NSIS/AppImage and macOS tar.gz update payloads; upstream maintenance/glib warnings remain documented.
- Added deterministic regression scenarios for Host validation, save races, bounded discovery, release signature tampering, stale artifacts and native image scope.
- Added browser-backed checks for per-document history, caret/scroll restoration, tab keyboard focus and metadata preservation in both languages and themes. These run in desktop CI alongside the existing UI checks.
- Exercised delayed native grants while typing, opening multiple files, closing tabs and returning Home. Visual QA now configures language and theme before onboarding, edits through the actual editor, and uses valid TeX in its PDF feature fixture.
- Extended the core type gate to Studio, workspace discovery and export workers. Browser Studio has 84 responsive/theme/project cases; desktop has 40 responsive combinations and 32 visual snapshots.

### Fixed

- Rejected DNS hostnames that merely begin with `127.` and checked the Studio HTML Host before exposing the workspace token. Invalid, deeply nested and non-finite JSON and incorrect Markdown/asset types now produce structured input errors.
- Derived document revisions from the same bytes returned to the editor, serialized in-process saves and checked external changes again before atomic replacement. Project save responses describe the written buffer even when another process immediately replaces the file.
- Kept each open document's undo history, caret and scroll position separate. Metadata edits replace complete YAML entries, preserve untouched structured values and line endings, and leave unsupported values available for source editing.
- Preserved keyboard focus when rebuilding document tabs and export option navigation, localized citation status, and refreshed metadata and diagnostics from the current editor buffer.
- Granted contained local image files individually, including images imported into `assets/`, with bounded discovery and rejection of symlink escapes and non-image siblings. Image permissions are ready before the editor renders the opened document.
- Kept the visible document's identity during pending reads and native permission grants, including multi-file opens. New tab, Home and close intents supersede earlier activation requests; closing an inactive tab preserves the current selection.
- Recovered render worker startup/restart failures, completed cancellation atomically, bounded shutdown time, and deferred temporary-file deletion until non-cooperative workers have finished.
- Rejected malformed UTF-8 project save content before cancellable discovery, and capped scanned entries and directory depth even when a workspace contains no supported text files.
- Verified updater payload signatures with the official minisign tool under the release public key, rejected unchanged stale build artifacts, and accepted omitted optional release notes.
- Updated the native updater's Rustls/WebPKI lockfile entries to Rustls 0.23.45 and WebPKI 0.103.15, resolving the TLS handshake encryption-boundary advisory.
- Kept support bundle creation usable with malformed runtime manifests and rejected existing or dangling output symlinks before resolving destinations.
- Preserved original-text direction in mixed prose after Latin isolation, and kept comma-separated Persian phrase lists in English source order. Both fixes are covered by actual browser geometry and PDF inspection.
- Kept all export settings reachable above sticky actions, allowed pointer access through non-interactive toasts, and named filtered settings as their own translated accessibility region.

## 1.0.0-beta.5 - 2026-10-09

### Changed

- Made the browser Studio panes accessible on small screens.

## 1.0.0-beta.4 - 2026-08-18

### Changed

- Integrated Persian search normalization and larger pointer targets.
- Aligned Studio with the desktop brand and separated unrelated design tokens.

### Fixed

- Granted access to individual local images inside bounded asset directories.
- Recovered from renderer worker failures and bounded export shutdown.
- Made the settings search and the command palette read a Persian word the way document search learned to in the earlier editor update. Both compared raw code points, so a writer whose keyboard produces the Arabic forms of ی and ک — an Arabic layout, an older Windows install, or almost any text pasted from the web — was told a setting did not exist while looking straight at it. Measured before the fix: `بازنشانی` matched one settings section and its Arabic-yeh spelling matched none; `تنظیمات` and `کتاب` found their commands and their Arabic spellings found nothing. The zero-width non-joiner had the same effect without a keyboard to blame — 165 interface strings carry one, and a reader cannot see whether to type it, a space, or nothing.
- Raised every interface target that sat under the 24px minimum. The switches were the widest case, because a switch is clicked by its label and never by the input it hides: the automatic-preview toggle, the expert-options toggle, and every toggle in Settings share a class that was 22px. The view-mode buttons were 22px, the palette swatches 22px, and the dot that returns an export option to its inherited value was 18px. Where a control has to stay visually small, it now hides a larger target behind the same paint rather than growing.
- Made the pane dividers catchable. They were 7px of grabbable width, so missing one clicked whichever pane lay behind it; the grab area is now 17px while the seam is painted exactly as thin as before and no pane moved.

## 1.0.0-beta.3 - 2026-08-16

### Changed

- Integrated fixes for bidirectional selection and editor navigation.

### Fixed

- Finished the text-selection repair begun in the previous editor update. Each line was by then measured in its own direction, so the highlight was drawn over the right text, but not over all of it: on a line whose direction changes exactly once — a Persian sentence closing with an English term, or an English one closing with a Persian term — one of the two runs was painted as a rectangle of zero width. Selecting `- [x] یک کار انجام‌شده` highlighted 34px of the 135px it had selected. What was selected was always correct; only the painting of it was wrong.
- Put the caret at the end of the line when End is pressed on a line that changes direction. The same lookup decides where Home and End land, so End stopped at the boundary between the two runs instead of the line's end: on `متن فارسی with English inside it` it landed on offset 10 of 32. Unlike the selection, this one moved the caret for real, so the next thing typed went into the middle of the line. It was also inconsistent with itself — the same line with wrapping switched off landed correctly, and the writing view always wraps.

## 1.0.0-beta.2 - 2026-08-15

### Changed

- Updated desktop packaging and recorded corrections to preview rendering and selection.
- The same document now renders to the same bytes every time. Class attributes were assembled from set iteration order, which Python randomises per process, so five renders of the same file produced five different PDFs and no output could be checksummed or reproduced.
- Downloads are about 80 MB smaller. Chromium's translated interface — never shown, since the engine hands it HTML and takes back a PDF — and its GPU backends are no longer shipped, and neither is Pillow, which is not a dependency of this engine.
- The engine composes a document in one HTML tree instead of twelve. Preview of a 52,000-word Persian document falls from 14.0s to 8.9s, with every one of 96 test renders byte-identical.
- No document is too long for live preview. The block scan gave up past 200,000 characters, so a 281,000-character Persian document opened with no tables, images, front matter or checkboxes and nothing said why. Inline widgets moved to the viewport-scoped layer, leaving the document-wide scan only blocks to find: a keystroke costs 12ms at 100,000 characters and 29ms at 400,000, against 33ms and "renders nothing" before.
- Engine API 1.6.0 adds `page.background` to `preview.document_page`, the colour of the printed sheet itself. The addition is backward compatible.

### Fixed

- Stopped a console window opening beside the application on Windows. The release binary was linked against the console subsystem, so a terminal appeared next to the window on every launch and closing it — the obvious thing to do with a window nobody asked for — terminated the application.
- Gave the Windows installer the application's own icon. With none set, NSIS shipped the setup executable wearing its stock graphic.
- Stopped the "Academic paper" preset refusing to render an ordinary document. The preset turns citations on, and an empty bibliography was treated as an error before anything looked at the document, so a file that cites nothing could not be previewed or exported. An empty bibliography now only matters to a document that actually cites something, and the error names the key, the place and the fix instead of saying "Document validation failed."
- Made the export preview show why it failed. A validation error carries the engine's diagnostics; the panel displayed the summary alone and dropped them.
- Fixed text selection in the writing view. CodeMirror assumed one direction for the whole editor while each line lays itself out, so on any line running the other way the highlight was drawn against text that was not where the model thought it was: a selected Persian sentence containing one Latin word was painted 231px wide over text occupying 307px.
- Stopped code blocks hiding the ends of their own lines. Every line of a fence is a separate element, so "the block scrolls inside itself" gave each long line its own scrollbar and cut off the rest of it.
- Stopped autolinks and bare URLs disappearing as they were typed. The link target is hidden only for the forms that show text in its place.
- Gave a quotation one accent bar. Drawn per line against each line's own direction, a Persian callout put its bar down the left edge of its first line and the right edge of the rest.
- Made lists read as lists: only the marker carries the accent, wrapped items hang under their text, and consecutive items are separated.
- Replaced the browser's broken-image glyph with a placeholder naming the image that could not be loaded.
- Printed the preview sheet in the colour the paper actually is. Each dark style prints on its own near-black, and the preview drew one slate for all of them, framing every page in a border that was not there.
- Stopped previews competing for an engine that takes one job. Composing a preview cannot be interrupted, so on a long document anything sent during it was refused — and the refusal appeared as a document error. Changing a second export option, typing during a render, and pressing "Create PDF" all failed this way.
- Repaired the authoring preview's Refresh button, which was registered so that the click event arrived where a sequence number was expected and returned before rendering anything.
- Made the engine report the browser it can actually launch. Discovery is lazy, and health read the cache directly, so a frozen build reported `chromium_available: false` while carrying a working Chromium.
- Stopped Chromium writing a `debug.log` of GPU failures into the installation directory. Printing to PDF uses no GPU, so the GPU process is no longer started.
- Made search find a Persian word however its letters were typed. ی and ک come from a Persian keyboard; ي and ك come from an Arabic layout, older Windows keyboards, and most text pasted off the web. They are the same letters and are indistinguishable on screen, so a document mixing them looks uniform — and searching it for the other spelling returned nothing, in the editor's find and in project search alike. Letters that merely resemble each other are still kept apart: آ and ا are different letters, and Persian and Latin digits mean different things.
- Corrected the column project search reports for a line containing a character whose case-folded form is longer than itself, such as ß. Every match after one was reported past where it is.
- Kept a code block left-aligned when one of its lines is only a Persian comment. Each line resolves its own direction, so such a line right-aligned itself in the middle of left-aligned code and took its indentation with it. The exporter already prints `pre` and `code` left-to-right; the editor now matches, while bidirectional text inside a line still lays out as it prints.

## 1.0.0-beta.1 - 2026-08-10

### Added

- Added live editing with a source view.
- Exposed render settings alongside a live output preview.
- Made the export preview show the PDF itself. The engine now composes the whole published page — cover, contents, body, bibliography, watermark, running footer, every stylesheet and the sheet geometry — and the export screen lays it out as real paper: correct page size, real margins, one sheet per page, a page count, zoom and margin guides. Page breaks follow the document's own break rules and land between lines, not through them, so "contents on its own page" and "every H1 starts a page" are visible before a file is written.
- Rebuilt the export settings as a browsable library: a category rail with per-category change counts, a search that covers option names and plain language, a one-sentence explanation of what every one of the 53 options decides, palette swatches in the colours the renderer prints, and inline validation of lengths and numbers before a render is started.
- Gave every boolean option a third state. A checkbox can only say on or off, so an unchecked box and an option the user never touched looked identical, and sending "off" for an option `mardas.toml` had turned on was a silent override.
- Gave the editor one command vocabulary. The toolbar, the keyboard, the command palette and the context menu now run the same commands, which toggle rather than only insert: pressing bold on bold text removes it, and applying a list to a list turns it back into paragraphs.
- Added the full editing keymap — headings 1–6 and back to paragraph, strikethrough, inline code, code block, the three list kinds, quote, table, rule, task toggle and paste-as-plain-text — bound inside the editor so they share its undo history.
- Added a heading menu that shows each level at its own weight, and a desktop-density right-click menu with copy, copy as HTML, copy as plain text, paste as plain text, insert image, validate, export and reveal.
- Added typewriter scrolling and a distraction-free focus mode, both opt-in, in Settings and the command palette.
- Rendered callouts, YAML front matter and fenced-code languages as what the engine publishes: `> [!WARNING]` becomes a coloured admonition card, front matter collapses to a metadata summary until the caret enters it, and a fence shows its language as a chip instead of its backticks.
- Completed the rename to **Mardas Folio**, identifiers included. The product is called that everywhere it is named — the interface and window title, the cover and brand block of every generated PDF, the `/Creator` and `/Producer` metadata written into the file, the browser GUI, the packaged stylesheets, the documentation and the guides — and so is every identifier other systems resolve the project by: the `mardas_folio` import package and `mardas-folio` distribution, whose commands are now `folio`, `folio-gui` and `folio-sidecar`; the `Mardas-Folio-*` release artifacts that the update endpoint and the attestation address; and the `io.github.mragetsars.mardas-folio` bundle identifier the updater and the per-user config directory are keyed by. All three moved while no published artifact and no installed client addressed the old ones, which is the only moment they are free: to an installed client a new bundle identifier is a different application, so after a release that one would have been a data migration rather than a rename. The packaged brand assets are named for the product too. A test fails if any spelling of the old name reappears anywhere but this changelog.
- Added a live preview editing mode: Markdown syntax marks are hidden and the formatting is rendered in place, while the line holding the caret shows its raw source so it stays editable. Tables, thematic rules, task checkboxes and local images render as real elements.
- Added a Write / Source / Split view control that replaces the separate "show source" and "show preview" toggles, and moved the formatting tools out of the window toolbar onto the document they act on.
- Exposed all 53 publishing-engine options in an Advanced settings panel grouped by concern, alongside a live preview of the document as the chosen options will publish it. Previously the interface sent nine and the rest needed a hand-edited `mardas.toml`.
- Added YAML front matter parsing to the editor, matching the engine's own rules, so document metadata is highlighted as metadata.

### Changed

- Renamed the integrated desktop product to Mardas Folio.
- Wrote down the updater key generation the release guide had only referred to. `docs/UPDATES.md` said to "run the Tauri key-generation command" without giving it, named neither file it writes, and did not say that the key blocks a `draft` release exactly as it blocks a `public` one — so an unsigned first release looked possible with no secrets at all, and would have stopped at the tag workflow's first job.
- Told users how to open a release that is not code-signed yet. The README described the packages without mentioning that Windows and macOS refuse to open them on a double-click, which is the point at which a first-time user gives up: SmartScreen needs **More info → Run anyway**, and Gatekeeper needs right-click **Open** rather than a double-click.
- Renamed the repository to `Mardas-Folio` so the project, the product and the repository share one name. Three systems address it by that slug and were moved together: the update endpoint compiled into desktop binaries, the provenance and attestation repository, and the release artifact names. No release had been published, so no installed client was holding the previous endpoint.
- Rebuilt the interface around a strictly neutral grey scale with an orange accent, at desktop control density: no marketing hero, no drop shadows on static panels, ~30px controls and small radii.
- Replaced CodeMirror's `defaultHighlightStyle` with a purpose-built syntax theme driven by `--cm-*` custom properties, so light and dark are one code path.
- Made the editor parse GitHub-flavoured Markdown. `markdown()` defaults to CommonMark, so tables, task lists and strikethrough were never in the syntax tree even though the engine renders all three.
- Fixed dark-mode editor contrast: link and code-fence tokens sat at 1.35:1 and Markdown punctuation at 1.84:1 against the editing surface. Every interface text node now meets WCAG AA in both themes.
- Stopped the visually hidden switch inputs inheriting `input { width: 100% }`. Absolutely positioned with no positioned ancestor, that resolved against the viewport and produced a 1440px-wide invisible control that pushed the export view into horizontal scroll and swallowed clicks across a full-width strip.
- Stopped the document outline treating a `#` comment inside YAML front matter as a heading, which also misaligned preview-to-editor navigation.
- Pointed the support panel and export status surfaces at theme tokens instead of undefined custom properties, which had left them light-on-light in dark mode.

### Fixed

- Serialized competing preview requests to the engine.
- Built the `app` target on macOS when updater artifacts are requested. The macOS updater payload is a `.app.tar.gz`, and only that target produces one: asked for `dmg` alone, Tauri warned that no updater-enabled target was built, deleted the `.app` after building the disk image, and left nothing to collect. It is a build input rather than a release artifact, so the published set is still the DMG, the tarball and its signature.
- Stopped an unconfigured Apple credential being read as a request to sign. The release workflow forwards `APPLE_SIGNING_IDENTITY` whether or not it is set, and Tauri treats a *defined* variable as an instruction to codesign — so an unsigned draft ran `codesign --sign ""` and failed with "The specified item could not be found in the keychain". Both macOS jobs failed that way while the equivalent CI jobs, which never define the variable, built cleanly. Blank signing credentials are now dropped from the build environment, so absent means absent.
- Gave the bundler the updater public key it validates. The committed `tauri.conf.json` keeps `plugins.updater.pubkey` empty so ordinary source builds stay offline, and the Rust side reads the real key from a compile-time variable — but `tauri-plugin-updater` validates the *configured* key as well, and an empty one fails the build with "Missing comment in public key". Every native desktop job failed on it the first time a release ran with an updater key configured, on all four targets. The release build configuration now carries the key and the endpoint, and a test holds it there.
- Installed `packaging` in the two release jobs that need it. `build_offline_bundle.py` and `finalize_release_artifacts.py` both reach `release_provenance`, which imports `packaging`, but neither job installs the project — so the import resolved only on runners that happened to ship it. The Linux and macOS offline bundles failed on it, and `publish-draft`, the last job in the pipeline, would have failed the same way after every build had completed. A test now derives each release script's transitive third-party imports and holds the job that runs it to installing them.
- Installed the PDF rasterizer the release gate depends on. The gate runs the visual QA matrix with `--render-png`, which shells out to `pdftoppm`, but the release workflow never installed `poppler-utils` — so every one of the 22 chunks failed at rasterization and no release could be built. The CI visual QA job had always installed it; the release job never did.
- Made a failing visual audit say so. Both audit scripts wrote their failures to a `failures.txt` inside an output directory that a failed release gate never uploads, and printed nothing, so the gate failed with 22 silent chunks and a bare exit code. They now print each failure to stderr, the matrix runner echoes a failing chunk's captured output, and the gate uploads its evidence even when it fails.
- Removed `bundleVCRuntime` from the Windows bundle configuration. It is a Tauri v1 key that survived the v2 migration, and `tauri-build` rejects an unknown field outright, so the Windows installer job could not compile the shell. It had never had any effect: it was a WiX-only option and this bundle is NSIS. Because `tauri-build` only parses the platform file matching the host, no other job read it. A test now holds the Windows bundle keys to the ones the pinned schema accepts.
- Built the desktop frontend before the native jobs compile the shell. `cargo test` compiles the Tauri binary, and `generate_context!` resolves `frontendDist` at compile time, so `apps/desktop/dist` has to exist before the tests run — but `beforeBuildCommand` only builds it for `tauri build`, which happens two steps later. The four native desktop jobs therefore could not compile on a fresh checkout.
- Restored the tracked placeholder that keeps `apps/desktop/src-tauri/resources/sidecar/` present in a checkout, and stopped staging from deleting it. `tauri.conf.json` declares that directory as a bundle resource and the Tauri build script rejects a resource path that does not exist, so on a fresh checkout `cargo test --locked` failed before running a test and took all four native desktop jobs with it. `stage_desktop_runtime.py` replaces the whole directory, so a local build deleted the placeholder and the deletion was committed; staging now carries it into the replacement, and a test holds it there.
- Stopped source distribution normalization failing on Windows. `normalize_sdist.py` renamed the rebuilt archive over the original while the original was still open for reading: POSIX allows that, Windows answers with a sharing violation and the whole normalization fails. The replacement now happens after the source is closed.
- Stopped desktop runtime staging failing on a runtime built for another platform. `_copy_tree` asked the platform to follow each symlink in order to learn whether its target was a directory, but Windows stores a relative target verbatim and refuses to resolve one written with POSIX separators. It now asks about the path the link names, which `validate_local_symlink` has already proven resolves inside the runtime root — and which is the only thing the answer depends on.
- Stopped the sdist permission test asserting one platform's mode. It hardcoded `0o644`, but Windows maps `chmod` onto a single read-only flag and reports `0o666` for every writable file, so the assertion measured the filesystem rather than the archive. It now checks the mode is handed back unchanged, which is the contract the test is named for.
- Stopped the runtime symlink test asserting one platform's spelling. It compared a raw `os.readlink` against `../libshared.so.1`, which no Windows filesystem can return; the manifest and the archive both record the portable spelling, so the staged link is now checked the same way.
- Brought `Cargo.lock` up to the application version. It still recorded the crate at `1.31.0`, so `cargo test --locked` — the first step of both native desktop jobs — refused to run at all. The failure was invisible because those jobs only start once the core matrix passes, and the core matrix was failing. The version bump checklist named six files and the lock was not one of them; it now names seven, and a test holds the locked entry against `__version__`.
- Pointed the desktop icon generator at the icon the desktop packages actually ship. The Folio application icon was added and rasterized into `apps/desktop/src-tauri/icons/`, but `generate_desktop_icons.py` and the packaged `PRODUCT_APP_ICON_SVG` still named the previous product's icon, so the next regeneration would have silently reverted the application icon to the old teal mark. The superseded icon is gone and a test holds the generator to the canonical one.
- Stopped the core test matrix failing on every operating system and Python version. `test_node_frontend_contracts` shells out to the desktop interface suite, several of whose tests import `@codemirror` and `@lezer` to drive the real parser — but that job never installs `node_modules`, so the imports could not resolve. It now skips when the dependencies are absent, and the `Native desktop contracts` job, which does install them, runs the suite for real.
- Pointed the pypdf compatibility matrix at the supported floor. It still pinned `4.0.0`, a version `pypdf>=6.15.0` refuses to install and which predates the `root_object` API the PDF audit uses, so the job only measured how far the matrix had drifted from the dependency floor raised for the pypdf advisories.
- Routed `preview.document_page` in the sidecar. Methods are declared in three places — what the engine advertises, what it implements, and what the JSON-RPC layer agrees to route — and the third was missed, so the desktop app was offered a method that then answered "Unknown method". A test now holds the routing table against the advertised list.
- Started the export preview when a source file is chosen. It previously waited for some unrelated option to be touched, so the panel sat on "choose a source file" after one had been chosen.
- Made the export preview stand down gracefully on an engine older than the interface: it asks what the engine supports, falls back to the body preview on assumed page geometry, and says so, instead of printing a protocol error into the panel.
- Repaired find-and-replace navigation in the professional editor. `currentEditor()` returns an adapter object, not an element, and passing it to `getComputedStyle` threw on every jump to a match.
- Restored arrowheads on Mermaid diagrams in the authoring preview. Preview ids are prefixed to avoid colliding with the application's own, but `marker-end="url(#…)"` was left pointing at the unprefixed id.
- Translated the export preview, the view switcher and the formatting tools into Persian. Those strings had only ever been added to the English table, so the primary interface language fell back to English for all of them.
- Stopped the preview losing the engine's palette, dark mode, fonts and page-break rules. The stylesheets declare their type scale on `:root` and key appearance and breaks off `body.md2pdf-…`, and neither selector can match inside a shadow root.
- Made the editor wrap long lines. A prose editor that scrolls sideways forces the reader to pan for every line; only fenced code keeps its own horizontal overflow.
- Removed the duplicated export controls. Page size, appearance, language and contents existed both in a "basic settings" strip and in the settings panel, so one value had two widgets that could disagree and precedence depended on merge order.
- Stopped the export preview competing with the export itself. The engine runs one job at a time and answers a second with SERVER_BUSY, so pressing Create PDF while a preview was rendering failed until retried; speculative preview work now yields.
- Moved the interface language into Settings, where it already existed, and removed the duplicate toggle from the title bar.
- Placed the caret on the line that was clicked. Heading lines carried their vertical spacing as margin and then as padding; CodeMirror maps a click through its own height map, and both put the box out of step with it, so every line below a heading was offset. The spacing now comes from line-height, which that map is built from.
- Made the export preview show the real published appearance by painting it with the engine's own style sheet, palette and body classes inside a shadow root, instead of generic Markdown.

### Security

- Local images render through Tauri's asset protocol with an empty static scope, widened at runtime to the open document's own directory only, non-recursively. Remote sources and parent-directory escapes are refused in the interface as well.

## 1.0.0-alpha.7 - 2026-08-08

### Added

- Added offline editing with a locally bundled editor.
- Replaced the former desktop textarea with a deterministic, locally bundled CodeMirror 6 editor, including Markdown language support, commands, completion, diagnostics, native line numbers, offline third-party notices, and no CDN/runtime download.
- Extended the desktop engine API to 1.5.0 with `document.read_text` and `document.save_text` for bounded UTF-8 `.bib`, `.json`, `.toml`, `.txt`, `.yaml`, and `.yml` authoring files.
- Added runtime manifest schema v2 with explicit regular-file/symbolic-link entries and safe preservation of platform runtime links through build, staging, ZIP, verification, and release provenance.

### Changed

- Reworked navigation and controls in the desktop workspace.
- Increased the bounded sidecar JSON-RPC request envelope to 64 MiB while retaining an independent 8 MiB UTF-8 limit for each editable document.
- Standardized document and project read/save responses around `kind`, `revision`, and `read_only` metadata; project responses also retain their SHA-256 conflict token and normalized paths.
- Made recovery scheduling and snapshots document-specific, serialized saves per document, and guarded preview, validation, asset, bibliography, project, and open-file results against stale asynchronous completion.
- Made non-Markdown project files use a focused plain-text authoring mode while keeping Markdown-only preview, formatting, front matter, citation, asset, and PDF actions unavailable where they do not apply.
- Added explicit draft/public release modes, strict external credential validation, ephemeral Windows PFX and macOS keychain imports, explicit accepted-only DMG submission/stapling, native Authenticode/Developer ID/Gatekeeper/notarization verification, and artifact-bound evidence for one Windows, two macOS, and one Linux target.
- Committed the resolved Rust dependency graph, pinned native builds to Rust 1.97.1, required every Tauri runner to use `Cargo.lock` with `--locked`, and added locked Rust tests to the Windows/macOS/Linux CI matrix.
- Kept publication draft-only and credential-dependent. Source-level and portable tests do not claim that Windows Authenticode signing, macOS Developer ID signing/notarization, target-platform installer smoke, or public release publication completed; that evidence must come from the actual native release run.
- Added backend and frontend contracts for supported text documents, project metadata and conflict saves, per-document recovery, save serialization, stale async guards, path identity, CodeMirror bundle integrity, Unicode find/replace, fence parsing, Quick Export values, sidecar lifecycle hardening, symlink-safe runtime manifests, renderer-option validation, and platform-signing evidence.
- Kept native packaging, signing, notarization, and clean-machine acceptance as target-runner/credential checks rather than representing them as completed by portable repository tests.

### Fixed

- Routed project-backed saves through conflict-aware `project.save`, preserved edits made while an earlier save was in flight, and prevented a successful stale response from incorrectly marking newer content as saved.
- Prevented duplicate open requests and path aliases from creating multiple document models, and kept recovery/conflict state attached to the correct document across tab and project switches.
- Made literal find/replace Unicode-safe, corrected fenced-block parsing to match the opening fence character and length, and aligned Quick Export style, palette, and preset values with the engine contract.
- Rejected duplicate desktop JSON-RPC request IDs without replacing the original waiter; invalidated crashed/EOF sidecars with process-identity guards, disconnected pending requests promptly, restarted lazily, and reduced the desktop request timeout from one hour to ten minutes.
- Hardened keyboard tab navigation, command-palette active-descendant state, read-only editor behavior, and stale diagnostics/preview updates in the native workspace.
- Prevented duplicate Book actions from orphaning an active sidecar job, blocked Save As collisions with another open tab, retained diagnostics for the current path, and isolated full-book preview styles from the application shell.
- Rejected invalid UTF-8 surrogates in render options and returned stable document-read errors for missing directories, non-regular files, and operating-system read failures.
- Excluded the local desktop dependency tree from source distributions while retaining the locked editor source, deterministic bundle, package manifest, and third-party notices.
- Rejected invalid UTF-8 project-save content with a stable application error, required real Chromium inventory evidence in standalone runtimes, aligned nested runtime manifests and the 20,000-entry boundary, and moved release symlink checks ahead of path resolution.

### Security

- Validated every runtime path component before link dereference and rejected absolute or escaping symlink targets, dangling links, cycles, excessive chains, traversal through links, and manifest/filesystem type mismatches. Legacy schema-v1 manifests remain restricted to regular files.
- Hardened sidecar parsing and serialization for oversized requests, non-finite numbers, excessive integer digits, invalid response values, and supported-method/parameter boundaries.
- Validated all 53 renderer overrides against centralized type, range, enum, path, tuple, finite-number, nullability, and bounded-text contracts before normalization.
- Made dependency auditing inspect the exact non-editable installed closure without dependency resolution, fail on unexpected editable or direct-URL installs, and publish its report only after a successful strict audit.
- Pinned the Python build backend to security-fixed `setuptools` 83.0.0 and `wheel` 0.47.0 so isolated and pre-provisioned distribution builds use the same reviewed toolchain.

## 1.0.0-alpha.6 - 2026-08-08

### Added

- Implemented signed desktop updates.
- Added a native in-app update surface in Settings and the command palette. Update checking is manual, uses a bounded HTTPS endpoint, and remains disabled in builds that do not embed the maintainer-controlled updater public key.
- Added signed updater payload collection for Windows NSIS, Linux AppImage, and architecture-specific macOS updater archives, plus verified assembly of the multi-platform `latest.json` feed.
- Added release preflight checks that distinguish updater-signing requirements from production Windows/macOS code-signing and notarization readiness.
- Added version-scoped release-note extraction and a tag workflow stage that creates or refreshes a GitHub **Draft Release** from the fully verified release directory.

### Changed

- Pinned the Tauri updater Rust plugin to the verified `2.10.1` release because the desktop source tree does not currently commit a Cargo lockfile.
- Extended release provenance to classify updater signatures, macOS updater bundles, and `latest.json`, and optionally require exactly one verified update manifest.
- Hardened the tag workflow so signed updater metadata is assembled only after all required Windows, macOS, and Linux native jobs finish.
- Kept GitHub publication draft-only: the workflow refuses to overwrite an already-published release and never auto-publishes a tag.
- Expanded release, distribution, and updater operations with signing-secret setup, draft-release review, and explicit public-release gates.
- Added signed-update assembly, release preflight, release-note extraction, updater IPC, workflow, and native-updater artifact contracts.

### Fixed

- Corrected the frontend-to-Rust updater installation argument to use Tauri's default camelCase command payload convention, preventing an available update from failing at the install invocation boundary.

### Security

- Kept `TAURI_SIGNING_PRIVATE_KEY` and its password outside source control; only the updater public key and HTTPS feed URL are embedded into signed release builds.
- Added validation that rejects updater endpoints using HTTP, embedded credentials, or URL fragments.
- Kept updater installation disabled by default in ordinary development builds and required a matching signed release version before installation.
- Kept production release publication blocked on real Windows code-signing and macOS Developer ID/notarization readiness; updater signatures do not substitute for operating-system trust.

## 1.0.0-alpha.5 - 2026-08-08

### Added

- Added verification for native desktop packages across platforms.
- Added a privacy-safe Support Bundle workflow to the native Help surface and command palette; the generated ZIP contains bounded product/runtime diagnostics while excluding document content, document paths, environment variables, and the user home path.
- Added normalized native artifact builders and verifiers for Windows Setup/portable ZIP, macOS DMG, Linux AppImage, and Linux Debian packages.
- Added signed static updater-manifest generation and verification tooling for future Tauri updater activation without committing updater private keys.
- Added platform-specific Tauri bundle configuration for Windows, macOS, and Linux, including a Windows WebView2 offline-installer strategy.

### Changed

- Extended the desktop engine API to 1.4.0 with the support-bundle operation.
- Hardened the release manifest so a complete native release can require Windows, macOS, and Linux coverage instead of accepting a Windows-only desktop artifact.
- Expanded CI and tag-release workflows to build and verify native desktop artifacts on Windows, Ubuntu 22.04, macOS ARM64, and macOS Intel runners.
- Added canonical macOS `.icns` and high-resolution PNG application icons generated from the existing project mark.
- Added native desktop distribution and updater-readiness operations guides.
- Added support-bundle privacy, native artifact signature/inventory, multi-platform release-manifest, updater metadata, desktop UI, and workflow contract coverage.

### Security

- Kept support diagnostics deliberately free of document contents, document paths, environment variables, and home-directory disclosure.
- Kept updater signing private keys outside source control and made signed HTTPS metadata a prerequisite for future automatic-update activation.

## 1.0.0-alpha.4 - 2026-08-06

### Added

- Extended conflict detection to the book project lifecycle.
- Added a first-run desktop onboarding flow with document/book guidance, recovery and offline-safety explanations, restartable help, and local template-based document creation.
- Added local document templates, searchable Settings and Help surfaces, and a keyboard command palette without introducing runtime CDN dependencies.
- Added local interface preferences for system/light/dark appearance, content scale, reduced-motion behavior, automatic preview, and Persian/English UI language.
- Added a native Book Project creation flow that generates a self-contained Unicode-safe project with `mardas.toml`, an initial chapter, shared assets and bibliography directories, and a deterministic PDF output path.
- Added chapter creation, duplication, ordering, drag-and-drop, and non-destructive removal from the configured book.
- Added whole-book validation, cancellable assembled-book preview, and native-path PDF export through the desktop Sidecar.
- Added a dedicated Book panel and Start Center entry points so ordinary users can complete the workflow without editing TOML or using the CLI.

### Changed

- Connected book projects to the native publishing workflow.
- Made primary desktop actions discoverable from the top bar and command palette while keeping advanced publishing controls progressively disclosed.
- Localized editor status, runtime state, tooltips, icon-only control names, and new UX surfaces in both Persian and English.
- Improved responsive desktop layouts for the expanded authoring sidebar, templates, help, settings, and modal surfaces.
- Added a skip-to-content link, visible keyboard focus treatment, accessible names for interactive controls, modal focus trapping and restoration, safe Escape handling, and ARIA live feedback.
- Added reduced-motion and enlarged-content preferences without changing document or PDF content.
- Added deterministic preference, template, command-palette, modal-focus, desktop UX, and accessibility contracts.
- Added a structural accessibility audit to desktop CI and release gates, plus a browser-backed Chromium UX smoke in CI for onboarding, templates, settings, command navigation, and RTL behavior.
- Extended the desktop engine API to 1.3.0 and the versioned Sidecar method contract with the complete Book Project lifecycle.
- Made the request JSON Schema an exact tested mirror of the engine capability list.
- Preserved the existing Python Book Mode as the single implementation used by desktop validation, preview, and export.
- Added project creation, Unicode path, unsafe folder, symbolic-link, stale-config conflict, add, duplicate, reorder, remove, Sidecar contract, validation, preview, export, frontend API, drag-and-drop, and native UI coverage.

### Security

- Guarded every chapter-list mutation with the SHA-256 revision of `mardas.toml` to prevent silent overwrite after an external project change.
- Bounded project titles, folder names, chapter count, chapter content, paths, and file allocation; rejected hidden, reserved, symbolic-link, traversal, and pre-existing project targets.
- Made chapter removal non-destructive: the file remains in the project and only its Book Mode entry is removed.

## 1.0.0-alpha.3 - 2026-07-29

### Added

- Added document operations that detect conflicting edits.
- Introduced the native authoring workspace.
- Added a native project-directory workflow with a bounded file tree, restored project sessions, Unicode-aware literal search, deliberately restricted regular-expression search, exact source-line result navigation, and cooperative cancellation.
- Added a searchable desktop bibliography index for configured local BibTeX and CSL JSON sources, cited/uncited status, parse diagnostics, and one-click citation insertion.
- Added trusted Markdown heading source maps to preview payloads and duplicate-safe bidirectional navigation between editor, outline, and preview.
- Added a stable editor adapter that decouples document, recovery, conflict, project, and preview state from the current editing widget.
- Added a native multi-document authoring workspace with tabs, saved-session restore, bounded crash recovery, outline navigation, literal find/replace, formatting commands, top-level front-matter controls, assets, citations, diagnostics, and source-linked preview headings.
- Added versioned sidecar document operations for UTF-8 read, conflict-aware atomic save, asset discovery/import, and validation or preview of unsaved editor buffers.
- Added native multi-file open, Markdown Save As, and local asset pickers to the Tauri shell.

### Changed

- Extended the desktop engine API to 1.2.0 with project open, refresh, read, conflict-aware save, search, and bibliography-index operations.
- Restored the active project with the document session and pruned hidden, generated, dependency, patch, and symlink directories before project enumeration.
- Replaced order-based preview heading linkage with backend-provided source-line metadata.
- Added Markdown source-map, project traversal/search/cancellation, bibliography-index, sidecar allowlist, editor-adapter, project API, session restore, native-shell, and frontend workflow coverage.
- Extended the desktop engine API to 1.1.0 and moved recent-document opening into the authoring workspace while retaining the focused Quick Export workflow.
- Made the desktop preview explicitly recovery-safe: local recovery snapshots do not overwrite the source document, and external file changes require an explicit overwrite decision.
- Added application-service conflict, asset-boundary, sidecar authoring, frontend document/session/recovery, Markdown analysis, editor command, find/replace, and desktop contract coverage.

### Fixed

- Registered every new project and bibliography operation in the sidecar job allowlist so native UI requests no longer fail at the process boundary.
- Made the project-search action switch to an explicit cancel state while a search is running and exposed bounded-result truncation instead of silently hiding it.
- Prevented repeated bibliography refreshes from duplicating diagnostics in the Problems panel.

### Security

- Added project-root, supported-file, size, and symbolic-link boundaries to the new desktop project operations.
- Bounded project search query length, result count, line length, and file scope; rejected lookarounds, backreferences, quantified groups, and excessive repeats in interactive regular expressions.
- Preserved DOM sanitization and rejected out-of-project bibliography sources.
- Bounded document and asset sizes, rejected symbolic-link asset sources/directories, retained safe-HTML processing, and added defense-in-depth DOM sanitization for dirty-buffer previews.

## 1.0.0-alpha.2 - 2026-07-29

### Added

- Added a native Tauri desktop shell.
- Added the first native Tauri 2 Mardas Folio shell with no external-browser launch or localhost server, native Markdown/PDF file dialogs, single-instance file forwarding, persisted window state, and `.md`/`.markdown` associations.
- Added a user-centered Start Center, recent documents, Quick Export presets, basic publication settings, validation, structured progress, cooperative cancellation, and open/reveal-output actions in Persian and English.
- Added deterministic frontend manifests, verified runtime staging, generated native icons, NSIS installer construction and verification, and a Windows desktop CI/release artifact.

### Changed

- Extended release manifests, checksums, attestations, and minimum release requirements with the versioned `Mardas-Folio-*-setup.exe` artifact.
- Kept the browser-based Studio available for advanced editing while establishing the native desktop application as the end-user distribution path.
- Added frontend unit contracts, atomic-build cleanup regression coverage, native-shell source/configuration contracts, runtime-staging tamper tests, installer PE/integrity validation, and Windows installer workflow assertions.

### Security

- The native shell communicates with the frozen rendering engine only through bounded JSON-RPC standard streams, uses fixed native commands for opening local paths, and verifies the complete staged runtime before installer construction.

## 1.0.0-alpha.1 - 2026-07-29

### Added

- Exposed the publishing engine to desktop clients through a versioned sidecar API.
- Added the versioned `mrs-md2pdf-sidecar` JSON-RPC 2.0 process interface over standard input/output with health, capability discovery, document/book render and validation operations, HTML preview, progress notifications, cooperative cancellation, busy-state protection, and controlled shutdown.
- Added a common application-service layer for desktop requests, strict option/parameter validation, project-configuration merging, structured engine errors, and bundled-runtime browser resolution.
- Added protocol v1 JSON schemas and accepted architecture decisions for product boundaries, stdio IPC, and the frozen runtime.
- Added PyInstaller `onedir` packaging, runtime SHA-256 manifests, portable ZIP generation, frozen-runtime verification, and a Windows CI/release job that renders a Unicode-path PDF without a system Python or Chrome dependency.

### Changed

- Extended release manifests and attestations with a separately classified, integrity-verified standalone runtime artifact.
- Added a `desktop` optional dependency group and the `mrs-md2pdf-sidecar` console entry point while preserving the existing CLI and browser-based Studio interfaces.
- Added protocol parsing, configuration merge, runtime discovery, sidecar lifecycle, progress, cancellation, release-workflow, and standalone-runtime archive tamper tests.

### Security

- Replaced the future desktop localhost boundary with a bounded line-oriented stdio contract, rejects unknown request fields, keeps logs off the protocol stream, limits request size, and verifies every file in a standalone runtime archive.

## 0.18.0 - 2026-07-11

### Added

- Introduced audits for accessibility and archival readiness.
- Added strict publication quality gates.
- Added `standard` and `strict-publication` quality profiles with independent `error`, `warn`, or `ignore` policies for MathJax completeness, required publication fonts, and PDF navigation preservation.
- Added bounded JSON render-quality reports containing MathJax detection/render counts, browser font evidence and local font-directory hashes, PDF destination/link reconstruction evidence, and final render status.
- Added Publication Quality controls to Studio, CLI-command export of those settings, and quality summaries on completed queued exports.
- Added semantic Visual QA contracts for appearance, feature-heavy PDF, and Studio manifests without committing machine-specific raster baselines.
- Added scoped Pyright, critical branch-coverage, dependency-audit, and minimum/latest `pypdf` compatibility gates.
- Added cross-platform Linux, Windows, and macOS CI matrices with clean-wheel Unicode-path PDF rendering on every supported runner family.
- Added deterministic SPDX 2.3 runtime SBOM generation from a clean installed-wheel environment, including exact runtime dependency versions and release-artifact SHA-256 digests.
- Added validated `RELEASE-MANIFEST.json` and `CHECKSUMS.sha256` inventories plus platform-specific offline Python wheel bundles with self-verifying installers.
- Added scheduled CodeQL analysis and weekly Dependabot maintenance for Python and GitHub Actions dependencies.
- Added `audit-accessibility`, `audit-book-accessibility`, and `audit-pdf` commands with human-readable and JSON output plus configurable `--fail-on error|warning|never` release behavior.
- Added bounded source diagnostics for document language, heading hierarchy, image alternative text, link purpose, table headers/captions, and built-in theme contrast.
- Added PDF readiness inspection for catalog language, XMP metadata, font embedding, ToUnicode maps, tagging signals, JavaScript, attachments, output intents, encryption, and PDF/A identifiers.
- Added project-level `language` configuration and a `--lang` conversion override using validated BCP 47-style language tags.

### Changed

- Extracted PDF destination, link-annotation, outline, and page-label post-processing into `pdf_navigation.py` and replaced direct use of `PdfWriter._pages` and `PdfWriter._root_object` with public writer APIs.
- Changed generated project configuration so category policies inherit the selected quality profile unless explicitly overridden.
- Extended Studio visual auditing and release verification to require Publication Quality controls and semantic visual-contract reports.
- Made offline/pre-provisioned distribution builds fall back to the installed `setuptools.build_meta` backend when the PyPA `build` frontend is unavailable.
- Added policy, JSON-report, strict-font, unresolved-MathJax, navigation-failure, Studio quality-control, queued quality-summary, visual-contract, source-archive permission, and release-workflow regression coverage.
- Added Chromium PDF regression coverage for XMP stream dictionaries and POSIX regression coverage for atomic-output permissions.
- Added release-integrity coverage that prevents Visual QA fixtures from drifting away from the package version.
- Updated maintained GitHub Actions to their current Node 24-compatible major releases and separated core verification, platform wheel smoke, offline-bundle construction, and final attestation jobs.
- Extended the release gate to generate and verify the SBOM, release manifest, and checksums after clean-wheel installation.
- Defined offline distribution as a verified Python wheelhouse bundle rather than an unverified standalone executable; Chromium and a Python runtime remain explicit external prerequisites.
- Added complete pytest coverage on Linux Python 3.10-3.13 and Windows/macOS Python 3.12-3.13, plus wheel-built Chromium rendering on all three operating systems.
- Added artifact retention, release-file aggregation, provenance attestation, and SBOM attestation to the tag/manual release workflow while retaining explicit maintainer control of GitHub Release publication.
- Added release-provenance, deterministic SPDX, manifest/checksum, offline-bundle, archive-boundary, workflow-contract, and cross-platform smoke regression coverage.
- GitHub attestations are created only by the hosted release workflow; local builds can generate and verify matching manifests, checksums, SBOM structure, and offline bundles but cannot reproduce GitHub's OIDC identity locally.
- Offline bundles include Python wheels only. A compatible Python interpreter and Chromium installation are still required for PDF rendering.
- Added catalog `/Lang`, viewer `DisplayDocTitle`, document information metadata, and XMP metadata to generated PDFs without adding unverified tagging or PDF/A conformance flags.
- Added deterministic figure/caption and table/caption relationships plus table-header `scope` attributes to rendered HTML where they can be derived safely.
- Improved the light emerald and amber palette accent colors to meet the built-in 4.5:1 normal-text contrast threshold.
- Extended the clean-wheel release gate to run source, Book Mode, and PDF readiness audits from the installed distribution.
- Added source-audit, Book Mode audit, PDF-structure audit, language/XMP metadata, font-classification, semantic-HTML, palette-contrast, installed-wheel, and release-gate regression coverage.
- Formal PDF/UA or PDF/A conformance still requires an independent validator and manual review; current Chromium output remains explicitly reported as unverified/untagged where applicable.

### Fixed

- Prevented MathJax failures and unresolved formula nodes from being silently accepted when strict publication output is requested.
- Recorded malformed, unmapped, out-of-range, or unresolvable PDF destinations and link annotations instead of silently discarding navigation failures.
- Made strict font requirements deterministic and explicit while preserving warning-based behavior for existing standard-profile users.
- Preserved source-distribution archive permissions while normalizing reproducible tar metadata, preventing normalized release archives from becoming owner-only files.
- Declared generated XMP streams with the required PDF `/Type /Metadata` and `/Subtype /XML` entries so external PDF tools no longer report an unknown metadata-stream type.
- Made atomic PDF and debug-HTML output creation honor the process umask for new artifacts while preserving the mode of an existing destination during replacement.
- Synchronized Visual QA fixture cover versions with the installed package version instead of retaining historical hard-coded release numbers.
- Made the large-document benchmark importable on Windows and normalized macOS peak-RSS reporting to KiB.
- Canonicalized Studio export roots so resolved artifacts remain consistently related to their temporary root on macOS and other symlinked temporary directories.
- Made cross-platform path assertions and Windows absolute-path security fixtures portable without weakening the underlying boundary checks.
- Classified Type 3 PDF fonts as embedded when their glyph programs are present in `/CharProcs`, avoiding false unembedded-font warnings in readiness reports.
- Kept exact code-listing and Mermaid markup stable while limiting new ARIA figure associations to image figures with explicit captions.
- Ignored literal inline-code examples and syntax-highlighting layout tables during source audits so accessibility diagnostics reflect real document semantics.

### Security

- Added an installed-environment `pip-audit` gate and retained bounded, path-safe quality-report handling in Studio temporary export storage.
- Added OIDC/Sigstore-backed SLSA build-provenance and SPDX SBOM attestations for GitHub-hosted release artifacts without storing long-lived signing keys in the repository.
- Rejected release and bundle path traversal, symlink members, duplicate inventory entries, unlisted or missing files, unexpected versions, oversized artifacts, malformed SPDX data, and checksum mismatches.
- Kept offline installation index-free with checksum verification before virtual-environment creation and package installation.
- Kept all accessibility and PDF audits local and bounded by the existing document, project, and file-size trust boundaries; no document content is sent to a network service.
- Kept compliance claims explicit and conservative: built-in audits do not claim WCAG, PDF/UA, or PDF/A conformance and never fabricate structure trees, output intents, or PDF/A identifiers.

## 0.17.0 - 2026-07-10

### Added

- Added project navigation and a Problems panel to Studio.
- Added a thread-affine `RenderSession` that reuses one Chromium process across repeated exports while creating a fresh browser context for every document.
- Added a bounded Studio export queue with real stage progress, queue-wait/render timings, cooperative cancellation, retained disk-backed results, and explicit `429 export_queue_full` handling.
- Added `scripts/benchmark_large_documents.py` with deterministic small, 50-page, 250-page, 500-page, and editor-loop profiles for cold and persistent-session measurements.
- Added configurable Studio renderer controls: `--render-workers`, `--export-queue-size`, and `--render-idle-timeout`.
- Added `mrs-md2pdf-gui --project PATH` for opening a live `mardas.toml` Project Workspace with a project file tree, Book Mode chapter badges, active-file navigation, and saved full-book preview/export.
- Added a Problems Panel backed by the existing structured project, Book Mode, cross-reference, and citation diagnostics, including navigation to project-relative files and line/column locations.
- Added authenticated project GET/save/validate/preview/export API routes and renderer-backed preview for unsaved Markdown content using the actual project configuration, bibliography, references, and project-root assets.

### Changed

- Reused Chromium across a bounded queue of export jobs.
- Studio PDF downloads are streamed from bounded temporary result files instead of loading complete large PDFs into server memory.
- Cached immutable packaged CSS, vendored MathJax, and bounded small local-image data URIs, and skipped full debug-HTML assembly when `--debug-html` is not requested.
- Preserved the legacy synchronous Studio render routes while routing them through the same bounded render pool used by the asynchronous job API.
- Extended the release gate and Chromium Studio audit to verify persistent-browser reuse, queued-export controls, packaged performance modules, and clean-wheel rendering.
- Added render-session isolation/reuse, bounded-queue, cancellation, progress/timing, artifact-boundary, streamed-download, benchmark-contract, installed-wheel, Chromium-reuse, and Studio UI regression coverage.
- Renamed the legacy `.mardas.json` toolbar actions to **Open Bundle** and **Save Bundle** so portable snapshots are clearly distinguished from a live on-disk Project Workspace.
- Extended the release gate and Chromium Studio audit to verify Project Workspace loading, project controls, installed-wheel workspace APIs, hash-guarded saving, and project-relative diagnostics.
- Preserved chapter source locations when Book Mode cross-reference or citation diagnostics are returned to Studio.
- Added HTTP, path-boundary, symlink, external-change, file-size, invalid-encoding, atomic-save, Book preview, relative-diagnostic, DOM contract, installed-wheel, and Chromium visual regression coverage for Studio Project Workspace.

### Security

- Kept each reused Chromium export isolated in a fresh browser context and restarted the browser after renderer failures or disconnection.
- Restricted completed export artifacts to regular files inside their assigned job directory, bounded result size and retention, and kept queue/job errors free of host paths and internal exceptions.
- Kept cancellation cooperative at documented renderer checkpoints rather than terminating shared worker processes unsafely.
- Restricted editable workspace files to bounded UTF-8 text files inside the resolved project root, rejected hidden/generated paths and all symbolic-link traversal, and kept diagnostics free of absolute host paths.
- Added optimistic SHA-256 concurrency checks plus atomic, permission-preserving project-file replacement so external edits are never silently overwritten.
- Kept Project Workspace disabled unless Studio is explicitly launched with `--project`; all project APIs retain the per-run token and Host/Origin request boundary.

### Performance

- Reduced measured mean wall time in the documented Linux benchmark environment by approximately 40% for the small profile, 21% for the 50-page profile, 37% for the editor-loop profile, 9% for the 250-page profile, and 11% for the 500-page profile when using a persistent render session; warm repeats improved by approximately 18-56% depending on profile.

## 0.16.0 - 2026-07-10

### Added

- Added offline citations and bibliographies.
- Added an offline-first bibliography and citation engine for local BibTeX and CSL JSON sources in single-file and multi-file Book Mode output.
- Added parenthetical and narrative citation syntax, built-in `author-date` and `numeric` styles, localized Persian/English punctuation and digits, stable PDF bibliography destinations, citation back-links, and optional uncited entries.
- Added `[bibliography]` project configuration, equivalent front-matter fields, and CLI overrides for sources, style, title, enablement, and uncited-entry behavior.

### Changed

- Resolved Book Mode citations only after all chapters are assembled so one first-use order and one bibliography are shared across the complete book.
- Extended clean-wheel release verification to render citations from an installed package and verify bibliography destinations in the generated PDF.
- Added deterministic same-author/same-year disambiguation with `a`, `b`, ... suffixes in both citations and bibliography entries.
- Added BibTeX, CSL JSON, Unicode/LaTeX normalization, macro, author-date, numeric, localization, cross-chapter, path-boundary, size-limit, entry-limit, diagnostics, clean-wheel, and PDF destination regression coverage.

### Security

- Kept bibliography processing local and offline, constrained configured sources to the document or project root, bounded source count, source size, and entry count, and protected source files from PDF/debug-output collisions.
- Rejected malformed sources, repeated source paths, duplicate bibliography keys, undefined citation keys, and malformed citation groups before Chromium starts.

## 0.15.0 - 2026-07-10

### Added

- Added document numbering and cross-references.
- Added an opt-in semantic cross-reference engine for labeled figures, tables, display equations, and code listings in both single-file and multi-file Book Mode output.
- Added continuous global numbering and chapter-scoped numbering, localized English/Persian captions and references, stable PDF destinations, and generated lists of figures, tables, equations, and listings.
- Added `--references`, `--numbering-scope`, and paired list-generation CLI overrides plus matching versioned `[references]` project configuration and front-matter fields.

### Changed

- Resolved Book Mode labels only after all chapters are assembled so references can target objects in another listed chapter while retaining deterministic manifest order and chapter namespaces.
- Extended the clean-wheel release gate to build a labeled multi-chapter book and verify all four numbered object kinds and their PDF named destinations.
- Added single-file and Book Mode regression coverage for all object kinds, localized numbering, punctuation boundaries, cross-chapter resolution, duplicate/unresolved diagnostics, raw HTML handling, generated lists, CLI/config precedence, and clean-wheel PDF destinations.

### Fixed

- Recalculated caption direction/profile classes after semantic label markers are removed, preserving Persian and mixed-script caption typography.
- Kept reference tokens inside code, links, scripts, styles, and literal contexts unchanged and avoided bidi isolation before semantic reference resolution.

### Security

- Kept reference labels document-internal and independent of local-file or URL resolution; labels cannot expand filesystem access, enable scripts, or bypass safe-HTML and asset policies.
- Failed before Chromium on duplicate labels, unresolved references, kind mismatches, malformed labels, and ambiguous markers.

## 0.14.0 - 2026-07-10

### Added

- Added deterministic composition of books from multiple Markdown files.
- Added deterministic multi-file Book Mode driven by the ordered `[book].chapters` manifest in `mardas.toml`, with `init --book`, `validate-book`, `explain-book`, and `build-book` workflows.
- Added one-pass book assembly with project-level cover/output settings, per-chapter Markdown/front matter, global TOC and PDF outline generation, chapter title overrides, optional inter-chapter page breaks, and atomic debug-HTML/PDF output.
- Added safe shared project-root asset resolution and internal links between listed chapters, including optional heading fragments.

### Changed

- Namespaced chapter heading, anchor, and footnote IDs before assembly so repeated titles and local identifiers remain unambiguous across the complete book.
- Extended the clean-wheel release gate to create, validate, explain, and render a starter two-chapter book from the installed console entry point.
- Refactored the PDF pipeline to accept an already parsed `MarkdownRenderResult`, allowing single-file and Book Mode output to share the same cover, Chromium, metadata, outline, page-label, and atomic-write implementation.
- Added Book Mode regression coverage for manifest ordering, chapter containment, duplicate sources, ID namespacing, title overrides, shared assets, cross-chapter links, page breaks, output collisions, JSON diagnostics, starter-project generation, and clean-wheel release execution.

### Security

- Restricted chapter sources and shared assets to the project root after symlink resolution, rejected absolute or duplicate chapter paths and source/output collisions, and kept unrelated local filesystem links inert.
- Limited Book Mode manifests to 512 ordered chapters and supported Markdown extensions before rendering begins.

## 0.13.0 - 2026-07-10

### Added

- Added project configuration and diagnostics.
- Added versioned `mardas.toml` project configuration with nearest-ancestor discovery, explicit `--config` selection, `--no-config` opt-out, schema validation, safe relative-path resolution, and deterministic CLI override precedence.
- Added `mrs-md2pdf init`, `validate`, `doctor`, and `explain-config` workflows with stable text/JSON diagnostics for automation and local environment inspection.
- Added diagnostic coverage for malformed TOML/YAML, unknown or invalid configuration values, missing configured assets, blocked local/remote images, heading hierarchy jumps, risky security settings, missing dependencies, Chromium discovery, and packaged MathJax integrity.

### Changed

- Added paired CLI overrides such as `--no-toc`, `--cover`, `--header-footer`, `--mathjax`, `--safe-html`, and `--block-remote-assets` so command-line automation can override either side of a project boolean.
- Extended the clean-wheel release gate to initialize, validate, inspect, and diagnose a real project using only installed console entry points.
- Added the Python 3.10 `tomli` compatibility dependency while using the standard-library `tomllib` on Python 3.11 and newer.
- Added project-configuration, precedence, path-resolution, structured-diagnostic, project-command, clean-release, and front-matter appearance regression coverage.

### Fixed

- Resolved appearance consistently as `CLI > mardas.toml > front matter > built-in defaults`, including syntax highlighting, document CSS, footer styling, and Chromium PDF output.
- Corrected clean-wheel release verification to check the stylesheet and branding asset names that are actually shipped in the package.
- Restored front-matter appearance behavior when no CLI or project override is supplied instead of silently forcing CLI parser defaults.

### Security

- Warned explicitly when project configuration enables unsanitized HTML or remote network assets and documented command-line safety overrides.
- Rejected oversized project files, unknown schema sections/keys, unsupported schema versions, invalid values, and invalid configured paths before Chromium starts.

## 0.12.0 - 2026-07-10

### Changed

- Enforced request size limits in Studio.
- Converted A0-A6, B0-B6, Letter, Legal, Tabloid, and Ledger formats to explicit Chromium dimensions and bounded custom page dimensions to 10-5000 mm per side.
- Made Python wheel and source-distribution builds deterministic and connected the tagged-release workflow to the consolidated release gate.
- Added IPv6 loopback Studio support and kept duplicate asset basenames in separate directories without ambiguous root-level fallback aliases.
- Added regression coverage for local-file disclosure, output-path aliases, atomic-write failures, Fast Preview URL policy, bounded YAML, Studio concurrency/tab isolation, page dimensions, deterministic distributions, IPv6, BOM input, code-literal preservation, and controlled CLI diagnostics.
- Added HTTP-level regression coverage for negative request lengths, unsupported transfer encodings, controlled renderer failures, conflicting asset paths, reserved paths, and partial-write prevention.

### Fixed

- Prevented PDF output or debug HTML from overwriting the Markdown source through direct, relative, symlink, hardlink, or case-normalized path aliases.
- Wrote final PDF and debug HTML artifacts atomically so a failed post-processing/write step preserves the previous valid output.
- Rejected malformed or recursive front matter with actionable diagnostics, accepted UTF-8 BOM input, and preserved math/footnote-like text inside indented code and multiline code spans.
- Deduplicated manual and generated heading IDs, blocked machine-local `file:` PDF annotations, and converted common CLI failures to concise messages without default tracebacks.
- Rejected normalized, case-insensitive, ancestor/descendant, and basename-fallback collisions between attached Studio assets before writing any temporary files.
- Protected Studio working files such as `document.md` and the requested PDF output path from attached-asset overwrite collisions.

### Security

- Restricted Markdown, safe-HTML, and front-matter branding assets to supported regular images inside the document root, including symlink containment, MIME validation, and size limits.
- Made Studio Fast Preview block remote/local image fetches and unsafe or filesystem link schemes while keeping PDF-like Preview as the authoritative renderer-backed path.
- Added bounded YAML depth, node-count, scalar-size, and cycle validation; bounded Studio export concurrency; and isolated stale-preview coordination per browser tab.
- Enforced required, non-negative, bounded `Content-Length` values, rejected unsupported `Transfer-Encoding`, and added deadlines plus exact-length checks for Studio request-body reads.
- Prevented Studio renderer exceptions, temporary paths, and operating-system details from being returned to API clients while retaining full local error logs.

## 0.11.0 - 2026-06-21

### Changed

- Polished Studio UI/UX for final-workflow maturity with clearer Preview status pills, less-clipped header controls, and non-blocking toast feedback for high-signal actions.
- Improved command palette keyboard navigation with active-item tracking, Arrow/Home/End movement, and `aria-selected` state.
- Limited Studio editor-to-preview scroll synchronization to Fast preview only, because PDF-like preview includes renderer-only cover, TOC, and page geometry that cannot stay ratio-synchronized with the Markdown source pane.
- Tuned PDF-like preview scrollbars so dark PDF previews inside the dark Studio interface no longer show a bright native scrollbar.
- Added regression coverage for Fast-only scroll synchronization, hardened long-document line-number gutter behavior, PDF-like preview scrollbar styling, and updated Studio browser audit checks.
- Kept Studio PDF-like preview responsive on very large drafts by pausing automatic renderer-backed refreshes above the large-document threshold and exposing an explicit manual refresh action.
- Made local auto-save messaging more explicit when a draft is too large to persist in browser storage.
- Added regression coverage for empty draft previews, query-string GET routing, filename/path length bounds, UTF-8-safe attachment headers, and large-document Studio preview safeguards.
- Improved developer and release workflow reliability by letting `python -m pytest` find the `src/` package directly from a checkout and by documenting the full-source distribution intent.
- Made the full visual QA matrix more resumable and observable by skipping already completed child chunks, writing active-chunk heartbeat data, and preserving elapsed-time metadata in the matrix summary.
- Clarified Studio Fast preview as an approximate, browser-local editing preview while keeping PDF-like preview as the renderer-backed fidelity path.
- Added regression coverage for checkout-local pytest configuration, source-distribution manifest policy, visual-QA resumability/heartbeat controls, Fast-preview wording, and Studio project-bundle asset validation.
- Clarified Studio Mermaid wording so the fast browser preview is described as an approximate flowchart preview while exported PDFs continue to use the offline Mermaid flowchart renderer subset.
- Added regression coverage for Studio direction/export synchronization, CLI command quoting, and latest-only backend preview request handling.
- Added regression coverage for Studio API Host, Origin, Fetch Metadata, media-type, and token rejection paths, including an HTTP-level cross-origin POST check.
- Removed the experimental automatic page-boundary guides from Studio PDF-like preview because screen-side DOM height simulation could not reliably match Chromium's print/PDF pagination across covers, TOCs, tables, images, code blocks, and font loading.
- Kept the lighter PDF-like preview as a renderer-backed page-sized sheet with margins, auto-fit scaling, and explicit Markdown page-break indicators only.
- Updated Studio GUI regression and browser visual-audit checks to verify the PDF-like preview CSS is injected while deprecated page-guide overlays are absent.
- Reworked Studio PDF-like page indicators from intrusive center-page boundary overlays to non-intrusive page guides that stay in the page margins and no longer cover document content.
- Reduced Studio editing overhead by caching Markdown line counts, virtualizing gutter updates through animation frames, throttling editor-to-preview scroll synchronization, and replacing split-based word/line counting with allocation-light counters.
- Added cancellation and request-key caching for renderer-backed PDF-like preview refreshes so stale preview requests do not update the UI and repeated unchanged renders are skipped.
- Updated Studio GUI regression and browser visual-audit checks for the margin-based PDF-like page guides and long-document editor behavior.
- Removed the Studio Exact PDF preview mode because the renderer-backed PDF-like preview provides the useful workflow with far less latency and fewer browser-viewer failure modes.
- Added visible page-boundary markers to the Studio PDF-like preview so users can see where one simulated PDF page ends and the next page starts while editing.
- Virtualized Markdown editor line numbers so long documents continue numbering correctly beyond several thousand lines without rendering a huge line-number text node.
- Synchronized editor scroll with the renderer-backed preview iframe when PDF-like preview is active.
- Expanded Studio visual audit checks to verify PDF-like page markers and long-editor line numbering through a browser session.
- Updated GUI regression tests for the two-mode preview model and the paged PDF-like preview CSS/JavaScript.
- Made Studio default to a renderer-backed PDF-like preview that injects screen-only page sizing, margins, auto-fit scaling, paper shadow, and visible page-break markers so the preview is closer to exported PDF geometry.
- Added an optional Exact PDF preview mode that renders the current document through the existing PDF endpoint and displays the result in the browser PDF viewer for highest-fidelity manual checks.
- Refreshed Studio preview automatically when export options or attached assets change, instead of waiting for the next Markdown edit.
- Added regression coverage for Studio preview page dimensions, injected preview CSS and scaling script, exact-PDF preview wiring, option/asset-triggered preview refreshes, and the live Studio visual-audit preview path.
- Added regression coverage for numbered-code gutter CSS so print wrapping rules cannot reapply to line-number cells.
- Verified the final visual QA matrix across all 56 style/palette/mode combinations for both appearance and feature-heavy samples, plus the Studio browser screenshot audit.
- Added regression coverage for direct remote-image blocking, direct remote-image opt-in, and Studio attached assets with whitespace/Unicode path segments.
- Added regression coverage for page-local footnote sections, repeated-reference local clones, localized Persian footnote markers, and footnote print CSS.

### Fixed

- Placed footnotes on the pages that reference them.
- Prevented the Preview status badge from visually clipping short status labels in narrow preview panes.
- Replaced the confusing first-run restore failure message with a neutral local-state reset status.
- Reworked Markdown editor line numbers into explicit virtualized rows with physical-line wrapping disabled, padding-aware scroll calculations, and resize-aware gutter refreshes for long documents.
- Allowed empty Studio drafts to render as a blank PDF-like preview instead of surfacing a backend error while keeping PDF export validation strict.
- Made Studio static GET routing ignore query strings so cache-busted `/index.html?...` and asset requests resolve correctly.
- Bounded generated Studio filenames and asset path segments with hash suffixes while preserving file extensions.
- Emitted UTF-8-safe `Content-Disposition` filenames for Studio PDF downloads so non-ASCII filenames do not break HTTP headers.
- Added a large debug-HTML export confirmation and retained delayed object-URL cleanup for browser download stability.
- Hardened Studio project-bundle loading so oversized, duplicate, malformed, or unsafe embedded assets are skipped before they enter browser state, with a clear skipped-asset warning.
- Delayed browser object-URL revocation for Studio downloads to avoid download races in stricter browsers.
- Warned when Markdown is too large for local auto-save instead of implying that the full draft was saved locally.
- Made the Studio direction toggle update the real document direction option and rerender PDF-like preview, so the visible renderer-backed preview matches the exported RTL/LTR setting instead of only flipping the legacy fast-preview container.
- Rebuilt the Studio “Copy CLI command” workflow around POSIX shell quoting so filenames, metadata, brand labels, watermarks, spaces, quotes, and Persian text produce a safer command line.
- Added latest-only request coordination for renderer-backed Studio previews so stale PDF-like preview requests return `stale_preview` instead of updating the UI after newer edits.
- Hardened Studio render endpoints so `/api/render` and `/api/render-html` require same-origin requests, trusted local Host headers, `Content-Type: application/json`, and a per-session Studio API token.
- Added `X-Content-Type-Options: nosniff` to Studio text, JSON, asset, and PDF responses to reduce browser content-type ambiguity.
- Prevented multi-digit numbered-code gutters from wrapping one digit per visual row in print/PDF output, especially for `linenostart` values above 9 in dark academic/textbook visual QA cases.
- Blocked remote Markdown images in the direct `render_markdown` API by default, matching the file-based renderer and CLI privacy boundary while still honoring `allow_remote_images=True`.
- Preserved Studio attached asset paths with spaces and Unicode characters so Markdown image references and custom brand logos resolve to the uploaded browser asset names instead of dash-renamed sanitized paths.
- Changed Markdown footnote rendering from a single document-end endnote section to page-local print footnote blocks inserted near the reference, avoiding guide footnote calls that jump to the final page of the PDF.
- Updated the official English and Persian guide footnote samples so the Persian/RTL smoke sample and the dedicated Footnotes section use distinct footnote IDs and demonstrate local footnote placement.

## 0.10.0 - 2026-06-19

### Added

- Added project workspace files to Studio.
- Added accurate previews and HTML export to Studio.
- Added `scripts/check_pdf_preflight.py` for repeatable PDF font, rasterization, and parser-warning checks.
- Added `scripts/run_visual_qa_matrix.py` as a chunked full-matrix Visual QA runner for appearance and feature-heavy PDF audits.
- Added `scripts/release_gate.sh` to consolidate pytest, smoke rendering, guide rebuilds, PDF preflight, bounded Visual QA, and distribution builds into one release command.
- Added resumable and bounded Visual QA options: `--resume`, `--fail-fast`, `--max-cases`, and `--raster-timeout`.
- Added `--all-appearances` for feature-heavy PDF smoke audits so table, code, Mermaid, MathJax, callout, footnote, caption, and mixed-script coverage can be rendered across the full appearance matrix.
- Added `MARDAS_BUILD_NO_ISOLATION=1` support to `scripts/build_dist.sh` for offline or already-prepared release environments.
- Added Studio project files (`.mardas.json`) that preserve Markdown, export options, and attached asset data for repeatable local workspaces.
- Added a browser-side asset manager with append-only attachment handling, duplicate/limit checks, drag-and-drop support, per-asset removal, and one-click brand-logo assignment.
- Added accurate Studio preview mode and debug HTML export using the Python renderer HTML endpoint without starting Chromium.
- Added a command palette with professional workflow shortcuts for export, debug HTML, project save/open, asset actions, preview mode switching, and sidebar control.

### Changed

- Removed the standalone feature/reference docs for appearance, branding, Markdown fidelity, PDF navigation, PDF typography, Persian/RTL, Studio, and visual QA because their user-facing content now belongs in the English and Persian guides.
- Polished the guide-first documentation wording in the README, docs index, documentation policy, and both guides so the guides are explicitly the complete feature manual and live renderer sample.
- Updated documentation integrity tests to reject stale feature-reference links and confirm the guides cover the retired feature areas.
- Reorganized the documentation architecture around a guide-first model: the English and Persian guides are now explicitly the canonical user manuals and live renderer samples, while focused docs are maintainer contracts instead of parallel tutorials.
- Rewrote the feature-reference docs for appearance, branding, Markdown fidelity, PDF navigation, PDF typography, Persian/RTL quality, Studio, and Visual QA to reduce guide/reference duplication and clarify ownership.
- Updated the docs index, documentation policy, README documentation map, and guide notes to make the new ownership model visible.
- Added documentation-integrity coverage for the guide-first model and the maintainer-contract classification of focused docs.
- Corrected the official advanced-code-fence samples so `{2,5-6}` visibly highlights three existing code rows instead of demonstrating an out-of-range range on a four-line snippet.
- Updated the Studio code insertion template and Markdown fidelity guide to use the same six-line sample, making line-highlight ranges easier to verify visually.
- Added regression coverage for visible multi-line highlight ranges and for documentation/Studio samples that keep `{2,5-6}` within the actual code block length.
- Added regression coverage that highlighted numbered code strips preserve leading spaces, do not reintroduce the old padding offset, and keep the line break outside the `.hll` wrapper.
- Added regression coverage that verifies the line after a highlighted numbered-code row keeps its leading indentation in the generated HTML.
- Added regression assertions that numbered-code gutter spans stay inline and highlighted rows use full-width inline-block styling.
- Added regression coverage that every bundled style emits the shared code metric tokens and that numbered-code CSS uses those tokens for gutter/code alignment.
- Added regression coverage for Mermaid chip text centering, pipe-labelled dotted Mermaid edges, and clean numbered-code gutter CSS overrides.
- Added regression coverage for code highlight contrast CSS and Persian mixed-script table direction voting.
- Added coverage for dark-mode palette contrast tokens, RTL-script code-block CSS, and process-tree-safe guide example builds.
- Added release-script regression coverage for the process-tree-safe render-smoke wrapper.
- Clarified the guide media asset contract in `docs/BRANDING.md` and `docs/PDF-TYPOGRAPHY.md` so sample media stays lightweight and build-friendly.
- Updated guide media integrity tests to reject the removed nested-base64 `architecture.svg` path and enforce the optimized PNG contract.
- Switched the Studio topbar brand mark from the raster logo to a dedicated monochrome SVG mask so the GUI uses a true vector logo.
- Made the Studio brand mark inherit the exact same color as the `Mardas MD2PDF Studio` wordmark in both dark and light interface modes.
- Documented the new Studio-specific vector brand-mask asset in `docs/BRANDING.md`.
- Extended GUI, packaged-asset, and documentation-integrity tests to enforce the vector-branding contract for Studio.
- Replaced the guide-local architecture banner artwork with the supplied structured print pipeline illustration so the English and Persian manuals use the cleaner approved visual.
- Replaced the repository `README.png` hero artwork with the supplied dark banner so the public landing image matches the intended product presentation.
- Removed the obsolete `docs/guides/images/logo.svg` file from the guide media contract; the guide directory now keeps only the local `architecture.svg` sample and the approved `logo.png` copy.
- Documented the asset-layout policy for runtime packaged assets, guide-local documentation media, and the repository-level README artwork in `docs/BRANDING.md`.
- Updated documentation/media integrity tests so malformed guide-local `logo.svg` artwork cannot silently return and the replacement architecture banner contract stays explicit.
- Adopted the supplied Mardas MD2PDF application logo as canonical packaged full-color and white transparent PNG assets for Studio, cover branding, README artwork, and guide-local documentation assets.
- Centralized built-in product logo resolution and Studio brand-asset routing in `brand_assets.py` so renderer and GUI paths use the same asset contract.
- Refreshed the README hero image to use the dedicated application logo instead of the older generic mark artwork.
- Added regression coverage for canonical app-logo packaging, transparent PNG dimensions, Studio routing, renderer fallback order, and documentation references.
- Added regression coverage for chunked Visual QA command capture and child-failure reporting.
- Updated guide media integrity coverage so contradictory `images/logo.svg` expectations cannot make the baseline test suite fail.
- Added a dedicated white vector cover-label mark for built-in Mardas MD2PDF branding while keeping the full-color mark for Studio and document-local examples.
- Refined guide cover-brand mark sizing across packaged print styles so the logo remains centered in the compact label chip.
- Reworked the official guide architecture/banner SVG for cleaner spacing, alignment, and emerald visual consistency.
- Updated the English and Persian guide safe-HTML image sizing samples to reuse the architecture/banner asset instead of switching to the raw logo.
- Strengthened documentation integrity tests for the white cover-mark asset and the guide image-sample contract.
- Added regression coverage for Persian checked task lists and the official guide logo sample sizing.
- Adopted the dedicated Mardas MD2PDF project logo as packaged SVG assets for the built-in cover brand label and Studio UI.
- Kept the legacy raster compatibility fallback while preferring `mardas-md2pdf-mark.svg` for new built-in product branding.
- Documented the official mark, app icon, guide-local logo copy, and custom-brand usage boundaries in the branding reference.
- Added regression coverage for the packaged SVG logo asset contract and updated Studio logo checks for the new colored project mark.
- Added regression coverage that rejects hard-coded blue product-brand styling and requires the modern emerald guide label to stay palette-aware and shadowless.
- Clarified that official guides intentionally pin the local brand mark to preserve the established guide cover identity.
- Restored regression coverage that requires the official guide front matter to keep `brand.logo: images/brand-mark.svg`.
- Restored the official guide cover branding to use the packaged Mardas product logo instead of the temporary guide-local M-style placeholder mark.
- Refined the cover branding badge frame so product branding keeps the compact professional label while custom organization brands remain neutral and user-owned.
- Reworked the guide SVG brand samples and architecture diagram so they use a Mardas-like organic product mark rather than a literal `M` icon.
- Updated regression coverage for guide branding metadata, packaged product logo usage, and the product/custom cover badge class contract.
- Strengthened the official guide visual identity so the English and Persian examples use a visibly emerald Mardas cover, callout, table, heading, and footer accent contract instead of only storing `palette: emerald` in front matter.
- Added a compact emerald guide brand mark and wired the official guides to use it for cover branding.
- Updated guide quickstart and automation examples to prefer the same `modern + emerald + light` appearance used by the official examples.
- Added regression coverage for the official guide brand mark, guide metadata, and modern-emerald callout/cover CSS contract.
- Reworked printed footer layout so the running metadata line stays truly centered while titles and page numbers align cleanly on the outer edges in both LTR and RTL guides.
- Standardized both official guides on the `modern + emerald + light` appearance so the documentation, Studio palette, and embedded brand artwork follow one consistent Mardas visual language.
- Refreshed the official guide SVG brand samples with a cleaner Mardas-style logo plate and a matching emerald architecture diagram.
- Added regression coverage for footer slot alignment and the shared guide appearance contract.
- Documented guide-level PDF preflight checks, chunked Visual QA runs, and the consolidated release gate.
- Added regression coverage for PDF preflight parsing, explicit appearance triples, chunking contracts, dark footer contrast, guide preflight documentation, and release-gate script wiring.
- Added regression coverage for process-tree timeout handling, bounded all-appearance feature audits, reliable Visual QA CLI controls, Studio first-run status messaging, and the no-isolation build mode.
- Kept release metadata checks compatible with the supported Python 3.10 CI target by avoiding Python 3.11-only `tomllib` in the test suite.
- Added regression coverage for Persian callouts in guides and mixed-script prose so future visual audits fail before raw callout markers reach generated PDFs.
- Expanded Studio workflow documentation and refreshed public version metadata.
- Added regression coverage for Studio project bundles, asset manager actions, accurate preview/debug HTML hooks, command palette wiring, and keyboard shortcuts.

### Fixed

- Removed the final highlighted-code indentation drift by eliminating the highlighted-line padding that shifted highlighted content one character to the right of the following indented code rows.
- Normalized highlighted-line CSS to inherit the code row's font size and line height so advanced numbered code blocks use the same vertical rhythm as ordinary code blocks.
- Fixed the remaining advanced highlighted-code indentation defect by normalizing Pygments highlighted-line HTML so the newline is emitted outside the `.hll` wrapper. This keeps full-row highlight strips without letting the highlighted inline box consume the next line's leading spaces.
- Corrected numbered-code gutter alignment for highlighted advanced code blocks by keeping Pygments line-number spans inline. The previous block display override doubled the effective gutter line spacing and made numbers drift away from code rows.
- Changed highlighted code rows from block boxes to full-width inline-block highlights so highlighted lines remain visually continuous without adding extra line breaks inside `<pre>` layout.
- Aligned advanced numbered-code gutters with the actual code rows by moving numbered-code sizing and padding to shared per-style code metric tokens, then reusing those same metrics for both the code cell and the line-number gutter.
- Removed another source of numbered-code drift: the gutter no longer depends on hardcoded textbook/academic padding overrides inside the renderer, so future style tuning stays synchronized automatically.
- Centered Mermaid edge-label text inside its rounded label chips more reliably for Chromium PDF output by switching chip text to an explicit `tspan` vertical offset instead of relying on SVG baseline heuristics alone.
- Removed the stray dark badge backgrounds that Pygments emits around numbered-code gutter spans so advanced code blocks render clean line numbers without per-line boxes.
- Added support for common pipe-labelled dotted Mermaid edges such as `-.->|no| Retry`, so practical guide diagrams keep the expected label and retry node in offline rendering.
- Reworked highlighted code-line backgrounds so advanced fenced-code samples with line numbers stay readable on dark code surfaces in light styles and in dark-mode textbook/academic output, instead of resolving to pale callout-style or light-surface fills.
- Made mixed Persian/Latin table cells in Persian documents resolve to an explicit RTL base direction while keeping Latin identifiers isolated, fixing tables whose Persian descriptions were visually laid out as LTR.
- Improved dark-mode palette tokens so low-saturation palettes such as `slate` and `neutral` keep readable TOC links, headings, and accents on dark textbook/academic surfaces.
- Marked code blocks containing Persian/Arabic script with stable CSS hooks and used Persian-capable font fallback inside those blocks so Persian YAML/string samples render joined and readable.
- Hardened `scripts/build_examples.sh` to render guide PDFs through the shared process-tree-safe command runner and force `--progress off` for non-interactive release builds.
- Made the `MARDAS_RENDER_SMOKE=1` path in `scripts/check.sh` run the guide render through the process-tree-safe Visual QA command helper so CI/release smoke checks do not hang when Chromium descendants inherit captured output handles.
- Added `MARDAS_RENDER_SMOKE_TIMEOUT` for a bounded outer smoke-render timeout independent of the Chromium `MARDAS_TIMEOUT_MS` page timeout.
- Disabled third-party pytest plugin autoload inside `scripts/check.sh` by default, with `MARDAS_ALLOW_PYTEST_PLUGINS=1` as an explicit opt-in, so local release checks stay deterministic after Playwright smoke renders.
- Replaced the heavyweight guide architecture SVG wrapper with an optimized document-local PNG so guide builds no longer embed a large base64 raster image inside SVG and then inside HTML.
- Updated English/Persian guide image and safe-HTML samples to use `images/architecture.png` while preserving the approved banner artwork.
- Removed the legacy raster logo fallback from runtime branding and Studio asset routes so built-in branding no longer depends on the old Mardas logo file.
- Replaced the chunked Visual QA runner's pipe-captured subprocess execution with the shared process-tree-safe command helper so batch audits report failed child chunks instead of hanging when Chromium or Poppler descendants inherit output handles.
- Aligned the guide media regression contract with the current architecture-banner samples: guide Markdown must use the document-local `images/architecture.svg` sample, keep the packaged `images/logo.svg` asset available, and avoid reintroducing direct logo embeds in the manuals.
- Fixed Persian checked task-list items so `[x]` markers still become disabled PDF checkboxes after mixed-script isolation wraps the Latin `x`.
- Rebalanced the official guide image samples so the standalone project mark remains compact and no longer forces a nearly blank Persian guide page.
- Updated the guide architecture diagram to use the official Mardas MD2PDF mark instead of the temporary literal `M` placeholder.
- Restored the product cover brand label to use the active appearance palette instead of a hard-coded blue product mark, so the official emerald guides keep the old compact label geometry while matching the current cover theme.
- Kept the guide cover brand label shadowless and compact, with the built-in Mardas product logo tinted through the surrounding palette-aware mark frame.
- Restored the classic guide cover branding label: a compact rounded pill, circular optical logo frame, and the guide-local `images/brand-mark.svg` artwork used by the earlier official examples.
- Removed the product/custom cover-brand class split introduced in the previous branding polish so guide covers do not regress to a squared or overbuilt badge.
- Fixed the Persian guide pipeline code sample so the mixed RTL/LTR text no longer reorders visually inside the code block.
- Fixed remaining guide drift where the cover and semantic callouts still looked blue/violet/yellow despite the guide metadata declaring the emerald palette.
- Fixed asymmetric Persian footer placement where page numbers and document titles no longer sat flush on the expected outer edges.
- Fixed English/Persian guide sample drift caused by using different styles and palettes across the official example PDFs.
- Reduced PDF preflight font warnings in modern/GitHub output by avoiding environment-specific Inter font embedding in print styles and guide SVG samples.
- Improved footer contrast in dark-mode PDF output so page labels and running metadata stay readable across styles.
- Stabilized Visual QA subprocess handling so batch renders terminate full process groups on timeout instead of allowing orphaned Chromium or Poppler helpers to hang the matrix.
- Added explicit pdftoppm raster timeouts and clearer failure messages for PDF cases that create a file but do not exit cleanly.
- Polished Studio first-run state messaging so a missing local draft is treated as a clean ready state instead of an error.
- Normalized GitHub/Obsidian callout markers before Persian mixed-script isolation so raw markers such as `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, and `[!WARNING]` never leak into rendered Persian PDFs.
- Preserved Persian-localized callout titles while still isolating Latin technical runs in the callout body.

## 0.9.0 - 2026-06-19

### Added

- Added a Visual QA system for appearance matrix artifacts, feature-heavy PDF smoke artifacts, dependency-free PNG snapshot comparison, and Studio screenshots.
- Added CI artifact publishing for reduced visual QA outputs under `build/visual-qa/` so reviewers can inspect PDFs, PNG renders, manifests, galleries, and Studio screenshots without committing generated artifacts.

### Changed

- Improved direction handling and typography for Persian documents.
- Added `docs/VISUAL-QA.md` and linked it from the README and documentation index.
- Added regression coverage for visual QA helper scripts, PNG statistics/diff behavior, filtered appearance audits, snapshot comparison summaries, Visual QA documentation links, and CI artifact wiring.
- Closed the Persian/RTL quality reference with a release-facing contract for mixed-script prose, generated labels, TOC layout, footnotes, captions, table audit hooks, and guide sample policy.
- Linked the Persian/RTL reference from the long-form documentation index.
- Added regression coverage for medium code/table flow hints and the corresponding print-density CSS contracts.
- Added regression coverage to ensure every dark style/palette combination emits the full Mermaid contrast variable set and that renderer CSS consumes those variables.
- Added regression coverage for Persian mixed-script punctuation isolation and verified that inline code remains semantically unchanged.
- Updated regression coverage so Persian TOC CSS must use compact inline rows and must not reintroduce the wide number/title grid split.
- Expanded `docs/PERSIAN-RTL.md` with Persian table and TOC visual-audit guidance.
- Added regression coverage for profiled Persian TOC items, table-level audit metadata, captioned Persian tables, and the related print CSS selectors.
- Expanded `docs/PERSIAN-RTL.md` with Persian footnote, caption, and footer visual-audit guidance.
- Added regression coverage for Persian footnote body profiles, caption audit metadata, and localized footer templates.
- Expanded `docs/PERSIAN-RTL.md` with punctuation review rules, numeral classes, and caption-specific RTL hooks.
- Added regression coverage for Persian/Latin numeral classification, RTL punctuation markers, Persian caption hooks, and table-cell punctuation/numeral profiling.

### Fixed

- Improved print-flow density for medium and long technical blocks so moderately large tables, code listings, and Mermaid diagrams consume less vertical space without clipping content.
- Added medium-size print-flow classes for code blocks and tables, allowing semi-large tables to split at row boundaries instead of moving as one sparse page block.
- Tuned Mermaid diagram contrast in dark mode so diagram panels, SVG backgrounds, node fills, labels, borders, and caption accents use a complete dark-surface variable contract instead of inheriting only generic panel colors.
- Brightened Mermaid strokes and label chips in dark appearance combinations, including low-accent palettes such as neutral and slate, without changing Mermaid parsing or supported syntax.
- Isolated Latin technical runs inside Persian mixed-script prose so trailing ASCII punctuation such as `renderer.`, `GitHub Actions.`, and `PDF navigation?` stays attached to the Latin token during PDF rendering.
- Added print CSS for inline LTR isolation spans and external links inside RTL article content without rewriting author text or inline code.
- Restored the Persian printed table of contents to the compact English-like tree layout, keeping section numbers adjacent to titles instead of spreading them across the page.
- Mirrored nested TOC indentation inward from the RTL edge with start-side tree rules, while preserving heading IDs, visible TOC links, and PDF outline destinations.
- Added table-level visual-audit metadata for Persian/RTL tables, including direction profile, number profile, cell direction counts, and numeric-cell counts.
- Added stable TOC item profile hooks so Persian, Latin, mixed-script, and numbered heading titles can be checked in generated HTML/PDF without changing heading anchors.
- Strengthened captioned table handling for Persian captions so RTL table captions, mixed numerals, and table wrappers expose deterministic audit classes.
- Polished Persian footnote body profiling so RTL, LTR, mixed-script, and mixed-number footnote content receive stable visual-audit hooks.
- Added explicit caption direction and number-profile metadata for Persian, Latin, and mixed captions without rewriting author text.
- Improved Persian printed footer wording from slash-separated page totals to a more readable localized `صفحه N از M` phrase.
- Polished Persian numeral and punctuation profiling by distinguishing Persian-only digits, Latin-only digits, mixed numerals, Persian punctuation, and ASCII punctuation inside RTL-dominant text.
- Added caption-specific RTL hooks for Persian, numbered, and mixed Persian/English captions so figure, table, code, and Mermaid captions remain reviewable in generated HTML/PDF.
- Removed generated Python bytecode from the Phase 12 patch history and documented ignore rules in the apply helper.

## 0.8.0 - 2026-06-13

### Added

- Improved Markdown feature fidelity for advanced fenced-code metadata, including titles, line numbers, line highlights, aliases, and custom starting line numbers.
- Expanded GitHub/Obsidian-style callout support with additional aliases such as `INFO`, `SUCCESS`, `QUESTION`, `DANGER`, `BUG`, `EXAMPLE`, `QUOTE`, and `ABSTRACT`.
- Added `docs/MARKDOWN-FIDELITY.md` as the dedicated feature reference for supported Markdown syntax and renderer expectations.

### Changed

- Expanded support for code fences, callouts and diagram rendering.
- Added `docs/DOCUMENTATION.md` to define the documentation map, guide-as-sample policy, changelog rules, and release documentation workflow.
- Added documentation integrity checks for guide front matter, duplicate TOC notes, and changelog ordering.
- Added regression coverage for repeated footnote references, unresolved footnote references, and footnote print CSS.
- Expanded `docs/PDF-TYPOGRAPHY.md` with caption and semantic print-block guidance for English and Persian documents.
- Added regression coverage for image captions, table captions, code listing captions, Mermaid diagram captions, and caption-specific print CSS.
- Added `docs/PDF-TYPOGRAPHY.md` to document print-flow rules, long-code behavior, long-table behavior, and the visual audit checklist for generated PDFs.
- Added regression coverage for long code/table print-flow classes and the injected print typography CSS.
- Added regression coverage that verifies copied visible TOC link annotations are converted from named destinations to explicit PDF destination arrays.
- Added `docs/PDF-NAVIGATION.md` and refreshed guide metadata for the PDF navigation fix.

### Fixed

- Restored the official English and Persian guide front matter so cover pages again use the intended project title, subtitle, authors, branding, metadata, and full guide-cover layout.
- Removed stray TOC-navigation prose from the YAML front matter of both guides and collapsed duplicated TOC navigation paragraphs in the body.
- Reorganized the changelog into a strictly descending, version-by-version history with complete Phase 11 entries.
- Completed the Phase 11 visual audit pass for Mermaid label extraction, guide media consistency, and RTL/LTR code isolation.
- Replaced stroked Mermaid edge-label halos with background label chips so PDF text extraction no longer duplicates edge-label glyphs.
- Ensured the public guide Markdown points to document-local SVG assets instead of blocked `README.png` placeholders.
- Polished the official guide PDF media audit by synchronizing the documented image snippets with the SVG assets rendered in the live samples.
- Fixed the architecture SVG heading so its leading text is not clipped in generated guide PDFs.
- Collapsed duplicated visible-TOC navigation notes in the English and Persian guides.
- Replaced blocked guide image placeholders with document-local SVG assets so the official English and Persian PDF examples demonstrate the successful local-image path.
- Cleaned guide media examples so semantic figure captions and safe HTML images are visible in generated guide PDFs without relying on parent-directory or root-level assets.
- Polished PDF footnote references so repeated references use stable numeric markers and unresolved references remain visible instead of becoming broken links.
- Improved printed footnote layout with explicit markers, body content, back-reference links, and page-flow rules that reduce awkward footnote splitting.
- Polished Chromium PDF running footers with bidi-safe document titles, compact running metadata, localized page labels, and style-aware footer rules.
- Added PDF page labels so viewer page numbering restarts cleanly after a cover page while preserving cover pages as separate front matter.
- Promoted common image and table caption patterns into semantic print blocks so captions stay attached to their figure or table in generated PDFs.
- Added consistent caption classes for figures, tables, code listings, and Mermaid diagrams, with print CSS that prevents captions from orphaning away from their associated content.
- Improved PDF print-flow rules so headings stay with following content, paragraphs use orphan/widow protection, and figures, callouts, math displays, Mermaid diagrams, and image placeholders avoid awkward page splits.
- Marked long code blocks and long/wide tables with print-flow hints so compact blocks stay together while large technical blocks can split cleanly instead of leaving large blank pages.
- Rewrote visible PDF table-of-contents link annotations to explicit heading destinations so printed TOC entries keep working after pypdf metadata writes and cover/content merges.
- Kept PDF viewer outline/bookmarks and visible TOC links bound to the same real heading coordinates instead of relying on viewer-specific named-destination resolution.
- Preserved Chromium named destinations when pypdf writes metadata or merges cover/content PDFs, restoring clickable table-of-contents links in final PDFs.
- Rebuilt PDF viewer outlines from the same heading IDs used by visible TOC links, so bookmarks jump to real content headings instead of matching TOC rows.
- Added regression coverage for duplicate headings, Persian heading anchors, named destinations, and generated PDF outlines.

## 0.7.0 - 2026-06-12

### Added

- Added `docs/STUDIO.md` to document the refined visual workflow and local-export behavior.
- Added a compact Markdown formatting toolbar, editor line numbers, preview render status, and proportional editor-to-preview scroll sync.

### Changed

- Reorganized the package and documentation around separate source and guide directories.
- Redesigned appearance controls in Studio.
- Redesigned the Studio sidebar into clear Document, Appearance, Branding, Layout, and Advanced sections.
- Replaced raw style, palette, mode, and branding dropdowns with visual choice cards while keeping the same backend render options.
- Improved Studio CLI-copy output so branding options are included when selected.
- Polished the Studio toolbar, settings sidebar, editor, preview status, and status bar for a clearer daily writing workflow.
- Replaced static Studio view-mode buttons with draggable/resizable panes and an auto-collapsing settings sidebar.
- Retuned the Studio interface to pure light/dark surfaces with thin custom scrollbars and higher-contrast export-button interaction states.
- Replaced emoji-based Studio controls with inline SVG icons, restored the project logo in the header, and refined micro-interactions for cards, accordions, toolbar buttons, and status counters.
- Tightened Studio sidebar scrolling, compacted palette selection into color swatches, improved logo fitting, and raised dark-mode helper-text contrast.

## 0.6.0 - 2026-06-10

### Added

- Introduced a registry for publication appearance settings.
- Added regression checks for palette-pure academic output, non-badge cover labels, and numbered code alignment CSS.
- Added an appearance matrix audit helper for rendering every `style × palette × mode` combination after visual-system changes.
- Added an appearance registry with built-in styles, palettes, mode validation, and list commands.
- Added `docs/APPEARANCE.md` to document the new visual model and front-matter format.

### Changed

- Made cover branding explicit with `branding.mode: off`, `subtle`, or `full`.
- Changed the default cover behavior to unbranded output, so ordinary user PDFs no longer show a large Mardas MD2PDF brand block.
- Added custom organization branding through `brand.name`, `brand.logo`, `brand.footer`, and matching CLI/Studio options.
- Added `docs/BRANDING.md` and refreshed the English/Persian guides for the new cover branding workflow.
- Replaced the older visual controls with one appearance model built from `--style`, `--palette`, and `--mode`.
- Removed the parallel `--theme` and `--profile` CLI options so the public interface stays small and predictable.
- Updated Studio to expose style, palette, and mode controls directly and to copy the new CLI syntax.
- Refreshed README, English guide, Persian guide, helper scripts, CI smoke commands, and generated guide PDFs for the new appearance workflow.

### Fixed

- Removed badge-like cover label backgrounds so `cover_label` text no longer looks like an accidental highlight in Persian or English covers.
- Kept academic appearance accents palette-driven instead of forcing the older warm brown/orange palette across all palette choices.
- Aligned numbered code line gutters with code rows and switched highlighted code rows to the active palette accent surface.
- Tuned dark appearance surfaces per style so `modern`, `github`, `textbook`, and `academic` keep distinct dark backgrounds instead of sharing one generic navy surface.
- Aligned dark cover pages with their content surfaces, including the nearly black `textbook` dark output.
- Tinted light cover decorations with the selected palette so palette changes are visible on the cover as well as content pages.

## 0.5.0 - 2026-06-10

### Added

- Added PDF viewer outline bookmarks generated from Markdown headings.
- Added an optional Chromium PDF smoke test that verifies rendered PDF metadata and outline entries.

### Changed

- Documented the post-audit hardening fixes, remote asset boundary, deterministic guide builds, and Studio validation errors.
- Documented the polished Studio workflow in the README and user guides.
- Documented PDF outline navigation in the README and user guides.

### Fixed

- Added PDF outline bookmarks for navigating headings.
- Validated CLI and Studio page-size values so typos fail early instead of silently falling back to A4.
- Added structured Studio validation for TOC depth, watermark opacity, direction, and boolean render options.
- Blocked remote `http(s)` image assets by default, with an explicit `--allow-remote-assets` opt-in for trusted documents.
- Replaced blocked or missing images with visible placeholders in the generated PDF.
- Added print-fit handling for wide tables and improved theme-aware watermark layering.
- Honored `SOURCE_DATE_EPOCH` for deterministic PDF metadata and example guide builds.
- Improved Studio render error responses with stable JSON error codes and clearer client-side messages.
- Added a warning when the Studio server binds to a non-local host.
- Persisted Studio workspace settings and local drafts in browser local storage, with a reset control and keyboard shortcuts for common actions.

## 0.4.0 - 2026-05-23

### Added

- Added progress feedback during PDF export.
- Added reusable maintenance scripts for local checks, guide PDF generation, and Python distribution builds.
- Added a release artifact workflow for tagged builds that uploads Python distributions and regenerated guide PDFs.
- Added release metadata tests to keep version strings, guide metadata, changelog entries, and maintenance scripts in sync.
- Added GitHub Actions CI for linting, pytest, and a Chromium render smoke test.
- Added a release checklist for consistent version bumps, generated examples, tags, and release notes.

### Changed

- Rendered Mermaid flowcharts offline.
- Expanded support for GitHub-style Markdown.
- Documented the maintenance workflow and updated the release checklist to use the shared scripts.
- Added `SECURITY.md` and documented trusted input boundaries in the README and guides.
- Documented the local-image trust boundary and GUI asset limits.
- Documented the CI and release workflow used to keep patch sets and releases consistent.

### Fixed

- Hardened display math and page break handling.
- Removed the optional XML parser requirement.
- Corrected manual page breaks and bidirectional footers.
- Kept large Mermaid diagrams within the printable area.
- Restricted local image loading to the document boundary.
- Bounded Studio render payloads.
- Blocked unresolved local image sources with a transparent placeholder so Chromium cannot read parent-directory, absolute, missing, or oversized image paths through the document base URL.
- Restricted safe raw-HTML `data:` image URLs to common raster formats and rejected obfuscated URL control characters.
- Made Chromium sandbox mode configurable with `--chromium-sandbox auto|on|off`, keeping sandboxing on for normal users while preserving root/container compatibility.
- Hardened local Markdown image embedding so document-local images still work, while absolute paths, `file:` URLs, parent-directory escapes, and current-working-directory fallbacks are no longer embedded silently.
- Limited Mardas MD2PDF Studio render payloads, Markdown size, asset count, per-asset size, and total attached asset size.

## 0.3.0 - 2026-05-12

### Added

- Added a local Studio for configuring and previewing Markdown conversions.
- Extended front matter and updated the sample documents.

### Changed

- Separated the detailed guides from the README.

### Fixed

- Refined the Studio interface and its metadata.
- Corrected table of contents pagination and code fence handling.
- Embedded local Markdown images in the generated PDF.
- Preserved inline math inside right-to-left text and table of contents entries.
- Hardened rendering options and Markdown input handling.
- Improved footnote layout.
- Adjusted math scaling and text direction.
- Refined cover layout for different languages.
- Corrected inline code and page sizing.
- Reported renderer fallbacks.

## 0.2.0 - 2026-05-12

### Added

- Introduced the Mardas MD2PDF name and hierarchical tables of contents.
- Added cover pages, page flow controls and watermarks.
- Added dark and academic themes.

### Changed

- Refined cover bleed and simplified textbook styling.

### Fixed

- Corrected optical alignment of the circular cover mark.

## 0.1.0 - 2026-05-12

### Added

- Converted Markdown to structured HTML and printed it to PDF through Chromium with local styles and math support.

### Changed

- Removed block shadows and added a textbook theme.

### Fixed

- Normalized indented code blocks and their captions.
