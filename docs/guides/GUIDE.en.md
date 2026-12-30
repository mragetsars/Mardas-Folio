---
title: "Mardas Folio Guide"
subtitle: "Complete user manual and feature reference"
authors:
  - name: "Mardas Folio Team"
    role: "Documentation"
date: "2026-05-20"
summary: |
  A complete guide for installing, configuring, and using Mardas Folio.
  This document also acts as a live rendering sample for cover pages, tables of contents, mixed RTL/LTR text, formulas, code, Mermaid flowcharts, images, tables, footnotes, page breaks, and safe HTML.
institution: "Mardas Lab"
course: "Markdown Publishing"
version: "1.0.0-beta.16"
status: "Prerelease"
keywords:
  - Markdown
  - PDF
  - Persian/English
  - RTL/LTR
  - MathJax
cover_label: "Complete Guide"
lang: en
dir: ltr
appearance:
  style: modern
  palette: neutral
  mode: light
branding:
  mode: full
references:
  enabled: true
  numbering_scope: global
  list_of_figures: true
  list_of_tables: true
  list_of_equations: true
  list_of_listings: true
bibliography: GUIDE.references.bib
citations:
  enabled: true
  style: author-date
  include_uncited: false
---

# Introduction

> [!NOTE]
> This guide is the complete user manual and feature reference for Mardas Folio. It teaches each supported feature with runnable Markdown and keeps those same examples in the official PDF output.

Mardas Folio is a local authoring and publishing workspace for Persian, English, and mixed-language documents. The Library offers five document types. Use Article for Markdown reports, research papers, and technical guides, Note for literal plain text, Sheet for page-based Markdown grids, Résumé for structured career information, and Book for a multi-chapter project.

Open a Markdown file as an Article or start with a blank Article. Front matter, a cover and a table of contents are optional.

A new Sheet fills the entire page with a grid, including empty cells. Page titles help you navigate in the editor. They take up no space in the grid, and the published page has no running header or footer. Existing margins, gaps and border choices are preserved.

Each cell in a Sheet displays live Markdown. Click any line and start typing. Moving to another cell leaves the text in place. Enter relative row and column weights separated by spaces. For example, column weights `1 2` make the second column wider than the first. Merging adjacent cells joins their Markdown in reading order with a blank line. Splitting a cell keeps its Markdown at the top left. **Source** opens the versioned `.sheet.json` file for direct editing. **Save As** uses the compound extension.

Assign each cell to a page in the editor. If a cell cannot fit the PDF grid after any configured size reduction, Folio reports its page and cell and keeps the previous PDF. Make more room, shorten the content, or move a cell to another page. XeLaTeX checks the grid during compilation. When a grid does not fit, the compiler reports the affected page and lays out its cells in reading order.

For a complete Sheet to explore, open `docs/guides/GUIDE.en.sheet.json` from the repository. Its six pages show the Sheet model, Markdown in cells, diagrams and images on a landscape page, layout and alignment, a quick reference on an A5 page, and fitting and continuation. `docs/guides/GUIDE.en.resume.json` does the same for résumés.

```text
Markdown -> Structured HTML -> Folio typesetter -> PDF
```

Folio sets every page itself. It converts Markdown into structured HTML, then shapes each line with HarfBuzz, orders mixed Persian and English text with the Unicode bidirectional algorithm, breaks paragraphs with the Knuth–Plass algorithm, sets formulas from the OpenType MATH table of Libertinus Math, draws Mermaid diagrams and SVG images as vectors, and writes a PDF with embedded, subset fonts. No browser takes part in publishing.

> [!NOTE]
> This guide is both documentation and a rendering sample. Run `./scripts/build_examples.sh` from the repository root to build all six PDFs under `examples/` (Markdown, Sheet and Résumé in English and Persian).

> [!TIP]
> Mardas Folio now keeps user-facing feature documentation in this guide instead of maintaining parallel feature-reference pages. Release, maintenance, security, and changelog files remain under `docs/` for project operations.

## Rendering sample checklist

The guide intentionally contains compact test cases for the renderer. When you review the generated PDF, check that these samples appear correctly:

Captioned images, tables, code listings, and Mermaid diagrams are now normalized as semantic print blocks so captions remain attached to their associated content in the generated PDF.

| Sample area | What to verify in the PDF |
| :--- | :--- |
| Cover and metadata | Title, subtitle, authors, summary, version, status, keywords, and language-specific labels. |
| TOC and outline | Nested heading numbers, internal links, and PDF viewer bookmarks generated from Markdown headings. |
| Mixed direction text | Persian/English text, inline code, and identifiers remain readable in the same paragraph. |
| MathJax | Inline math aligns with text and display equations are centered and scaled. |
| Code blocks | Fenced, indented, and language-less code blocks render without corrupting content. |
| Mermaid | A `flowchart` code fence becomes an SVG diagram instead of a plain code block. |
| Images and HTML | Local Markdown images and safe HTML image tags appear in the PDF. |
| Footnotes and page flow | Numeric footnote references, repeated-reference back-links, multiline footnotes, manual page breaks, margins, and footer numbering remain stable. |
| Persian/RTL audit | Persian punctuation, Latin/Persian numerals, RTL tables, mixed-script TOC headings, captions, and footnote backlinks remain readable. |

## Main capabilities

Mardas Folio focuses on the features that matter most for polished technical PDFs:

| Capability | Description |
| :--- | :--- |
| Persian and English documents | `lang: fa`, `lang: en`, RTL/LTR shell direction, and mixed inline text. |
| Cover pages | Title, subtitle, authors, summary, logo, date, version, status, keywords, and academic metadata. |
| Table of contents and outline | Hierarchical TOC plus PDF viewer bookmarks generated from Markdown headings. |
| Math | Inline and display formulas typeset natively; HTML export carries MathJax. |
| Code blocks | Pygments syntax highlighting for fenced and indented code blocks. |
| Mermaid flowcharts | Offline SVG rendering for practical `flowchart` / `graph` diagrams. |
| Local images | Markdown and safe HTML images can be embedded as data URIs. |
| Safe HTML | Raw HTML is sanitized by default. |
| Footnotes | Multiline Markdown footnotes are supported. |
| Appearance | One template per document type with shared palette, font and size controls. |
| Automation | CLI workflow suitable for local scripts and CI jobs. |
| GUI | Local browser-based editor, preview, option selector, and exporter. |

# Installation

## Requirements

Before using the project, make sure you have:

- Python 3.10 or newer;
- a working virtual environment;
- Git, if you plan to clone the repository.

The typesetter and its fonts, Vazirmatn among them, ship with the package; no browser or system font is needed.

## Install from source

```bash
git clone https://github.com/mragetsars/Mardas-Folio.git
cd Mardas-Folio
python -m venv .venv
source .venv/bin/activate
pip install -e .
```

On Windows PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -e .
```

## Development installation

For development, install the optional test dependencies:

```bash
pip install -e .[dev]
pytest
```

The package exposes three process interfaces:

| Command | Purpose |
| :--- | :--- |
| `folio` | Convert Markdown files to PDF from the command line. |
| `folio-gui` | Launch the current local browser-based graphical interface. |
| `folio-sidecar` | Start the versioned stdio JSON-RPC engine for native desktop clients. |

## Standalone runtime for desktop packaging

Release engineering can build a portable sidecar runtime that includes Python, the Mardas engine, and its fonts. The target computer does not need Python, pip, Node.js, Git, or a browser. Version 1.0.0-beta.16 can embed this verified runtime in the native Mardas Folio packages produced by target-platform release jobs.

```bash
python -m pip install -e '.[desktop]'
python scripts/build_standalone_runtime.py --clean
```

Verify the runtime manifest, protocol lifecycle, and a real Unicode-path PDF render:

```bash
python scripts/verify_standalone_runtime.py \
  build/standalone-runtime/Mardas-Folio-1.0.0-beta.16-runtime-windows-x86_64 \
  --render
```

Runtime manifest schema v2 records regular files and explicitly declared relative symbolic links. Build, staging, archive, and provenance checks preserve safe links while rejecting absolute or escaping targets, dangling links, cycles, paths traversing links, and inventory mismatches. Legacy schema-v1 regular-file manifests remain verifiable.

The sidecar opens no localhost port. It reads one JSON-RPC request per line from `stdin`, writes protocol messages only to `stdout`, and sends logs to `stderr`. The encoded request envelope is limited to 64 MiB and each standalone document operation to 8 MiB of decoded UTF-8 text; project files retain their stricter 4 MiB workspace limit. Desktop clients must call `system.health` and `system.capabilities` before rendering.

## Installable desktop packages and support diagnostics

Release engineering treats Mardas Folio as an installable desktop application rather than requiring end users to prepare a development environment. Credentialed target-platform jobs are configured to produce Windows Setup and portable packages, architecture-specific macOS DMGs, and Linux AppImage/Debian packages. The supported native targets are Windows 11 x86-64 (or Windows Server 2019+), macOS 14+ on Apple Silicon or Intel, and x86-64 Linux packages tested on Ubuntu 22.04. Other compatible glibc-based Linux distributions may run the AppImage but are outside the published acceptance matrix. A source checkout or portable test run does not prove that those native builds or installer smoke tests completed. The normal application bundles the Mardas sidecar with its typesetter and fonts; users do not need Python, Node.js, Rust, Git, or a browser.

From **Help → Save Support Bundle**, users can create a troubleshooting ZIP that records the Mardas/runtime versions and renderer availability. The bundle deliberately excludes document contents, document paths, environment variables, and the home-directory path.

Signed stable builds can expose **Settings → Software Updates** when the maintainer public key is embedded. Update checks are user-initiated, run through the native Rust boundary, use an HTTPS metadata endpoint, and install only Tauri-signed payloads. Development/source builds without that key show updates as unavailable rather than contacting the network. A version tag can stage a GitHub Draft Release only after the required Windows, macOS, Linux, checksum, SBOM, updater-metadata, and attestation jobs succeed; it never publishes automatically. Windows code signing and macOS Developer ID signing/notarization are not guaranteed by repository tests and require evidence from the actual credentialed release run. The updater private key must never be stored in a document, project, support bundle, or repository. Mardas Folio Trial is updated separately from the released version. Software Updates reports that status in Trial. Prerelease builds also disable update checks and installation from the stable feed, even when signed.

## Native Mardas Folio authoring preview

Mardas Folio opens in a native Tauri window instead of a browser tab. Its Start Center provides native file selection, recent documents, Quick Export, and a project-directory picker. Version 1.0.0-beta.16 includes an intelligent project sidebar that restores the last project, lists supported files below the `mardas.toml` root, searches Unicode content with bounded literal or restricted-regex queries, and opens each result at its exact line.

The bibliography panel indexes the project's configured local BibTeX and CSL JSON sources, supports title/author/year/key search, marks cited entries, reports malformed sources, and inserts a selected citation at the editor cursor. Preview headings now contain trusted source-line metadata produced by the Python Markdown engine, so duplicate headings navigate reliably between preview, outline, and editor.

Document saving remains conflict-aware. The engine uses `document.read`/`document.save` for Markdown and `document.read_text`/`document.save_text` for supported `.bib`, `.json`, `.toml`, `.txt`, `.yaml`, and `.yml` UTF-8 files. Reads and saves report `kind`, `revision`, and `read_only`; project reads/saves carry the same metadata plus their SHA-256 conflict token. Changes are written atomically and stop instead of silently overwriting a file changed by another program. Browser storage keeps bounded per-document recovery snapshots for dirty buffers, but recovery never saves to the source file without an explicit user action. Imported assets remain restricted to supported local file types below the document's `assets/` directory. If another program makes a project file read-only, reopen it from the project tree to refresh editing access. A save refused after a permission change leaves your edits in the editor.

The former textarea editor has been replaced by CodeMirror 6 behind the tested editor adapter. Its deterministic bundle and notices ship inside the application, so the complete editing surface works offline without a CDN or runtime dependency download; recovery, save-conflict, project, and preview state remain outside the widget. PDF export remains authoritative for math, Mermaid, pagination, fonts, and print layout. Native packages include the frozen engine and its fonts, so a normal user does not install Python, Rust, a browser, or a local server.

### Editor header and tabs

Search Folio in the middle of the title bar from the Library, Editor or Publishing Studio. Type a command, setting or file name. Select a setting to jump to its control. In Publishing Studio the results also include options for the current output. Use **Ctrl+Shift+P** for commands, **Ctrl+P** for files and **Ctrl+Shift+O** for Markdown headings. Choose with the arrow keys and **Enter**, or press **Esc** to return.

With a document open, choose **Workspace layout** beside the bookmark to show or hide files, the inspector and formatting tools. The same menu opens the outline for Markdown documents and résumés, switches to focus mode and resets the layout. With an inspector tab focused, use the arrow keys to move between available tabs or press **Home** or **End** to jump to the first or last one.

**+** (**Ctrl+T**) opens a new tab: open a recent or another document, start a document of any type, or go to the Library. What you open or start takes the new tab's place, and closing the new tab returns to the tab you left. Use **Open tabs** to search open document names and full paths. Tabs with the same file name show the folders that distinguish them. Hover a tab for its full name and path. Drag a tab along the strip to move it, or press **Ctrl+Shift+Left/Right** on a focused tab. **Tab actions** closes the selected tab or a group of tabs. Press **Shift+F10** on a focused tab to open its menu. Use the arrow keys or type the first letter of an action to move to it. Press **Esc** to return to the tab. **Ctrl+Tab** and **Ctrl+Shift+Tab** follow the strip order. **Ctrl+W** closes the current tab. Each open document keeps its **Document** or **Source** view. Use **Ctrl+F** to find text and **Ctrl+H** to show replacement. In a résumé, search finds fields. In a sheet, it searches cell text across pages. Press **Esc** to edit the match. Use **Source** for replacement in JSON. Switch to **Source** to replace syntax, code or equations.

On an empty Markdown line, click **+** to open **Insert** at the caret or type `/` to search common blocks. Press **Esc** from the Insert menu to return to the text after opening it at the caret, or to the toolbar after opening it there. Read and edit formatted Markdown in **Document**. Use **Source** to see the Markdown syntax. The top row is for tabs. The second row keeps shared actions such as Undo, Find, Save and Export in the same places across documents.

In a note or plain text document, hover beside a line to reveal its grip. Drag it or focus the grip and press **Up** or **Down**. Wrapped text moves as one line. In a JSON document, edit values in place and use **Ctrl+F** to find keys or values. Use **Source** to change the structure or type of a field. If a field has invalid text, saving opens its section and focuses the field. Correct the value or press **Esc** to restore the last valid value.

**Customize toolbar**. Right-click the second row or open **More tools and toolbar settings**. Check a tool to put it first in its group. Drag the handle, use the arrow buttons or press **Alt+Up/Down** to reorder tools, including **Insert**. Save to keep the layout. Unchecked tools and tools that do not fit are still available in the menu. Markdown articles, book chapters and text in sheet cells share your choices. To undo a customization, choose **Restore defaults** and save.

In a sheet, drag the six-dot grip to move a cell. Drag any edge or corner to resize it into free grid space. The opposite edge stays in place. Press **Esc** during a drag to cancel. A long cell extends its whole row, so you scroll the sheet to read it. Click inside to write or select text. **Esc** returns keyboard focus to the grid, where the arrow keys navigate between cells. Press **Enter** to return to the text. If the grid is full, **Add cell** offers more rows or columns, or a new page. If **Apply grid** finds an invalid count or weight, focus moves to that field. Correct the draft before applying it to the sheet. **Workspace layout** contains Files, formatting visibility, and focus mode. At narrow widths, side panels open as drawers to leave room for writing.

In the top bar, **Text appearance** changes the width and size of the text while you read or edit. Choose **Fit text** to adapt the column to the window and font, or move the slider to set a percentage. These preferences only affect the editor. In **Document** view, the same panel adjusts the writing font and text spacing. In **Settings → Appearance**, enter a whole number from 60 to 200 for **Document text size**. If the field is empty or outside that range, Settings keeps the previous size until you correct the value and save. **Export as PDF** opens the publishing workspace. Review the exact PDF, HTML, or LaTeX output there. **Document metadata** keeps pending entries when you switch panels. Use **Apply metadata** to put them in the document or **Cancel** to discard them. **Save** records the document on disk. A recovery snapshot has a separate status. Undoing all edits back to the last saved text restores the saved status. A Windows document keeps its CRLF line endings when you save.

Select a phrase and choose **Highlight** to mark it. Markdown stores it as `==phrase==`. Document view and the published PDF show the highlight. Ctrl-click an in-document Markdown link to follow it while reading. In Find and Replace, use **Open Markdown source** when matches inside code or equations are protected.



### Create and publish a Book Project

Choose **New Book Project** in the Start Center, select a parent directory, and enter the book title. Mardas Folio creates a self-contained project with `mardas.toml`, a first Markdown chapter, shared asset and bibliography directories, and a `dist` output directory.

The **Book** panel provides the normal publishing workflow:

1. Add or duplicate chapters.
2. Open each chapter in the multi-tab editor.
3. Reorder chapters with the arrow controls or drag-and-drop.
4. Remove a chapter from the configured book without deleting its source file.
5. Validate all configured chapters and project references.
6. Preview the assembled book.
7. Export one PDF with the native output picker.

Chapter changes use the current project-configuration revision. If `mardas.toml` changes outside Mardas Folio, the operation stops instead of silently overwriting the newer file. Full-book preview and export are cancellable sidecar jobs and use the same Book Mode engine as the command line.

## Guided desktop experience and accessibility

Open **Settings → Language and help → Run tour again** for a short introduction to offline work, recovery and keyboard shortcuts. After choosing a document or Book Project, press **Enter** to continue to the next step. At the end, focus moves to the editor for a document or to the title field for a Book Project. You can skip the tour at any step.

Start with a blank document. Use the publishing controls to adjust its appearance.

Keyboard accessibility is part of the desktop contract: a skip link reaches the main content, icon-only controls have accessible names, dialogs trap focus while open and restore the previous focus when closed, safe dialogs respond to `Escape`, toast feedback uses an ARIA live region, and visible focus remains available for keyboard users. CI performs a structural accessibility audit on every desktop contract build and runs a browser-backed UX smoke for onboarding, templates, preferences, command navigation, and RTL locale behavior.

# First PDF

Create a simple PDF:

```bash
folio input.md -o output.pdf
```

To include a table of contents and green accents, run the following command.

```bash
folio input.md -o output.pdf --toc --style modern --palette emerald --mode light
```

Create a long report with book-like page flow:

```bash
folio input.md -o output.pdf \
  --toc \
  --toc-depth 4 \
  --toc-page-break \
  --h1-page-break \
  --style modern \
  --palette slate \
  --mode light
```

Save the intermediate HTML for debugging:

```bash
folio input.md -o output.pdf --debug-html output.html
```

Show the progress bar explicitly in terminal sessions:

```bash
folio input.md -o output.pdf --progress on
```

By default, `--progress auto` shows the progress bar only when the command is running in an interactive terminal. Use `--progress off` for quiet scripts.

# Recommended Workflow

A clean PDF workflow usually looks like this:

1. Write the content in Markdown.
2. Add YAML front matter for title, authors, language, direction, and cover metadata.
3. Render a first PDF with `--toc` and the desired appearance.
4. Review the cover, table of contents, math pages, code pages, image pages, and footer numbering.
5. If layout debugging is needed, export `--debug-html` and inspect the generated HTML in a browser.
6. Finalize the Markdown and render again.

For important documents, always review the final PDF visually. Automated tests can catch many problems, but typography, spacing, and page breaks still need human review.

PDF print-flow rules keep headings with following content, protect paragraphs from orphan/widow lines, and allow long code blocks or large tables to continue on the next page when keeping them together would waste space.

# Front Matter

Front matter is optional YAML placed at the beginning of the Markdown file. It controls the cover page, PDF metadata, document language, document direction, and several report-specific fields.

```yaml
---
title: "My Technical Report"
subtitle: "A Markdown-powered PDF document"
authors:
  - name: "Mardas"
    email: "author@example.com"
    affiliation: "Mardas Lab"
    role: "Author"
summary: |
  This text appears on the cover.
  Multiline summaries are supported.
institution: "University or Organization"
department: "Department name"
course: "Course or project title"
supervisor: "Supervisor name"
date: "2026-05-20"
version: "1.0.0-beta.16"
status: "Draft"
keywords: [Markdown, PDF, RTL, MathJax]
cover_label: "Technical Report"
branding:
  mode: full
brand:
  name: "Acme Research Lab"
  logo: "assets/acme-logo.svg"
  footer: "Internal Technical Report"
lang: en
dir: ltr
---
```

## Common fields

| Field | Purpose |
| :--- | :--- |
| `title` | Cover title and PDF metadata title. |
| `subtitle` | Optional text under the main title. |
| `author` | Simple single-author value. |
| `authors` | List of author objects with optional `name`, `email`, `affiliation`, and `role`. |
| `summary` / `description` | Cover summary and PDF metadata subject. |
| `institution`, `department`, `course` | Academic or organizational context. |
| `supervisor`, `group`, `student_id` | Optional report metadata fields. |
| `date`, `version`, `status` | Cover cards used for document state. |
| `keywords` / `tags` | Cover keywords and PDF metadata keywords. |
| `cover_label` | Small label above the cover title. |
| `branding.mode` | Cover branding mode: `off`, `subtle`, or `full`. Default is `off`. |
| `brand.name`, `brand.logo`, `brand.footer` | Optional organization branding shown when branding is enabled. |
| `cover_logo` / `logo` | Legacy/custom logo path relative to the Markdown file. The file must be a supported regular image inside the document root. Prefer `brand.logo` for new documents. |
| `lang` | Built-in UI language, usually `en` or `fa`. |
| `dir` | Document shell direction: `auto`, `ltr`, or `rtl`. |

## Cover behavior

The cover is rendered separately from the main document. This gives the output cleaner page numbering and better watermark behavior:

- the cover is not counted as a content page;
- footer page numbering starts after the cover;
- watermarks are applied to content pages only;
- the cover may use full-page style backgrounds;
- the cover can be disabled when a plain document is needed.

Disable the cover:

```bash
folio input.md -o output.pdf --no-cover
```

The default cover is unbranded. Enable full project or organization branding only when needed:

```bash
folio input.md -o output.pdf --branding full --brand-name "Acme Research Lab"
```

Use a custom brand logo:

```bash
folio input.md -o output.pdf --branding full --brand-logo ./assets/logo.png
```

Keep the cover but hide the logo:

```bash
folio input.md -o output.pdf --no-cover-logo
```

Use `branding.mode: subtle` for a small generated-with note, and keep `branding.mode: full` for documents that intentionally show a product or organization brand. The guides in `examples/` use full branding because they document Mardas Folio itself.

# Language and Direction

Direction is one of the most important parts of Persian/English PDF generation. Mardas Folio separates language selection from direction control.

`lang: en` creates an English/LTR document shell, English cover labels, English callout titles, and a `Table of Contents` heading.

`lang: fa` creates a Persian/RTL document shell, Persian cover labels, Persian callout titles, and a `فهرست مطالب` heading.

## Direction priority

The document direction is resolved in this order:

1. CLI `--dir rtl|ltr|auto`
2. front matter fields such as `dir`, `direction`, `text_direction`, or `document_direction`
3. language-derived default from `lang`
4. automatic detection from the Markdown body

## Mixed text examples

English writing can include Persian terms such as راست به چپ, فونت فارسی, and گزارش فنی without breaking the surrounding sentence.

Persian writing can include English identifiers such as `Playwright`, `MathJax`, `GitHub Actions`, `PDF`, and `RTL/LTR` inside the same paragraph.

Inline code remains stable: `folio input.md -o output.pdf --toc`.

## Persian/RTL visual smoke sample

This compact sample is intentionally part of the guide because the guide is both user documentation and a live renderer test case.[^rtl-smoke] It keeps Persian punctuation, Latin package names, Persian digits, semantic table captions, and mixed-direction cells in the official PDF examples.

آیا خروجی PDF برای `version 1.0.0-beta.16` و شماره ۱۴۰۵ پایدار است؟ پاسخ: بله؛ جدول زیر باید RTL، mixed-script، و mixed-number hooks را فعال کند.

| بخش نمونه | مقدار | انتظار در PDF |
| :--- | :--- | :--- |
| شماره فارسی | ۱۴۰۵ | عدد فارسی با متن RTL پایدار بماند. |
| نسخه فنی | version 1.0.0-beta.16 و ۱.۹.۹ | Latin/Persian numerals در یک سلول خوانا بمانند. |
| شناسه انگلیسی | `PDF`, `TOC`, `MathJax` | identifierهای English داخل جدول فارسی جابه‌جا نشوند. |

جدول ۱۲. نمونه جدول فارسی/RTL با عددهای ترکیبی.

Use this section as the Persian/RTL checklist for mixed identifiers, numeric styles, RTL tables, captions, and footnote back-links. The Persian guide repeats the same concepts in an RTL document shell.

# Table of Contents

Enable the table of contents:

```bash
folio input.md -o output.pdf --toc
```

Control the depth:

```bash
folio input.md -o output.pdf --toc --toc-depth 3
```

Start the body on a new page after the TOC:

```bash
folio input.md -o output.pdf --toc --toc-page-break
```

Start each top-level heading on a new page:

```bash
folio input.md -o output.pdf --h1-page-break
```

The TOC is generated from Markdown headings and preserves readable inline math in headings such as $E = mc^2$ and $\epsilon$.

Visible TOC links and PDF viewer bookmarks use the same preserved heading destinations, so clicking either navigation layer jumps to the actual content heading rather than to a matching row inside the table of contents.

# Markdown Feature Reference

## Paragraphs and emphasis

Markdown paragraphs, **bold text**, *italic text*, `inline code`, links, ordered lists, unordered lists, task lists, and blockquotes are supported.

## Lists

- Write content in Markdown.
- Add front matter for metadata.
- Render with the desired appearance.
- Review the final PDF.

1. Install the package.
2. Write the Markdown source.
3. Run the CLI.
4. Inspect the output.

## Task lists

- [x] Markdown input
- [x] Persian/English typography
- [x] MathJax rendering
- [x] Code highlighting
- [ ] Final human review

## Tables

| Feature | Status | Notes |
| :--- | :---: | :--- |
| Mixed RTL/LTR text | Yes | Paragraphs, headings, lists, and table cells receive direction-aware styling. |
| Local images | Yes | Markdown and safe HTML images are embedded when possible. |
| MathJax | Yes | Inline and display math use separate sizing rules. |
| Code highlighting | Yes | Pygments is used for fenced and indented code blocks. |
| Mermaid diagrams | Yes | Practical `flowchart` and `graph` fences are rendered as inline SVG diagrams. |
| Footnotes | Yes | Multiline Markdown footnotes are supported. |
| Raw HTML sanitizer | Yes | Unsafe tags and event handlers are removed by default. |

## Blockquotes

> Good PDF publishing is more than text conversion. Typography, line height, contrast, page flow, images, formulas, and predictable rendering all matter.

## Callouts

Callouts use GitHub-style markers and are translated according to the document language.

> [!NOTE]
> Use callouts for explanatory notes that should stand out visually.

> [!TIP]
> Use `--debug-html output.html` when you need to inspect the structured HTML the typesetter lays out. Choose separate paths for the PDF, debug HTML, and quality report so the bibliography and other publication inputs stay intact.

> [!WARNING]
> Use `--unsafe-html` only for trusted local Markdown because it disables the built-in sanitizer.

# GitHub-style Markdown Compatibility

GitHub-style alerts work in the standard Article template. The palette controls their accent colors.

```bash
folio README.md -o README.pdf --style modern --palette blue --mode light --toc
```

## Alerts

GitHub-style alerts are written as blockquotes and become highlighted PDF callouts:

> [!NOTE]
> Notes are useful for neutral explanations.

> [!IMPORTANT]
> Important blocks should contain information the reader should not miss.

> [!CAUTION]
> Caution blocks are intended for destructive or risky actions.

## Autolinks

Bare URLs and email addresses are linked automatically outside code spans:

- Project page: www.example.com/mardas-folio
- Maintainer contact: docs@example.com
- Literal code remains unchanged: `www.example.com`

## Details and summary

HTML disclosure blocks are opened and styled for PDF output because a printed document cannot be interactive:

<details>
<summary>Advanced conversion notes</summary>
<p>This content is visible in the PDF and receives a printable disclosure-block style.</p>
</details>

## Heading anchors

Every heading receives a stable ID and a small permalink anchor. This improves internal links in the generated HTML and makes the PDF more navigable when links are preserved by the viewer.

## Manual page breaks

For reports that need controlled pagination, use any of these forms:

```md
<!-- pagebreak -->
```

```md
:::pagebreak
::: 
```

```md
---page---
```

The renderer normalizes them into the same PDF page-break element.

# MathJax

In the visual writing view, open an equation to edit it in mathematical notation. Click an exponent, fraction slot, limit, or matrix cell and type where it appears. Use Tab or the arrow keys to move between slots. The compact toolbar inserts common structures and **Find symbols and structures** opens the template catalog. Browse by category or search by name, symbol, or TeX command. Equation zoom changes the editing view. Selecting a structure reveals its options, such as matrix dimensions or a root index. Undo and Redo act on the draft until **Apply**. In **Reusable expressions**, name and save a replacement to insert more than once in this equation. In **Import or view TeX**, copy the current source or paste new source into **TeX to import**. **Compare MathJax output** shows the publishing render. TeX outside the visual grammar is preserved. Closing a changed draft asks you to keep editing or discard it.

Inline math should match the surrounding line height: $E = mc^2$, $T = 500$, and $\Sigma = I \cdot \epsilon$ should sit naturally inside a paragraph.

Display math receives more visual space:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

A matrix example:

$$
A = \begin{bmatrix}
1 & 2 \\
3 & 4
\end{bmatrix}, \qquad \det(A) = -2
$$

An aligned equation block:

$$
\begin{aligned}
\text{precision} &= \frac{TP}{TP + FP} \\
\text{recall} &= \frac{TP}{TP + FN}
\end{aligned}
$$

## Math troubleshooting

If math appears as raw TeX:

- make sure `--no-mathjax` was not used;
- check the terminal for math warnings: a formula the typesetter cannot set is named there and printed as its TeX source;
- render a smaller test file to isolate the problematic formula.

# Code Blocks

Fenced code blocks support syntax highlighting and language labels.

```python
from dataclasses import dataclass

@dataclass
class Document:
    title: str
    lang: str = "en"


def render_message(doc: Document) -> str:
    return f"Rendering {doc.title} as PDF"

print(render_message(Document("Mardas Guide")))
```

```javascript
const items = ["Markdown", "Persian", "English", "MathJax", "PDF"];
const message = items.map((item, index) => `${index + 1}. ${item}`).join("\n");
console.log(message);
```

Code fences without a language are also valid:

```
This block has no explicit language.
It should still render safely.
```

Indented code blocks are supported:

    SELECT title, lang, version
    FROM documents
    WHERE renderer = 'mardas-folio';

Inline code is protected from math and footnote processing. For example, `$x$` and `[^note]` remain literal when they are inside backticks.

## Enhanced code fences

Code fences can carry a filename/title, line numbers, and highlighted lines. This is useful when the PDF should act as a teaching or review artifact.

````md
```python title="renderer.py" {2,5-6} linenos
def convert(markdown: str) -> bytes:
    html = render_markdown(markdown)
    pdf = render_pdf(html)
    metadata = inspect_pdf(pdf)
    log_export(metadata)
    return pdf
```
````

The `{2,5-6}` part means: highlight line 2 and the inclusive line range 5 through 6. Highlight numbers refer to rows inside the shown snippet, unless `linenostart` is used for source-file numbering.

The example above renders as a code block with a custom caption, line-number table, and highlighted lines:

```python title="renderer.py" {2,5-6} linenos
def convert(markdown: str) -> bytes:
    html = render_markdown(markdown)
    pdf = render_pdf(html)
    metadata = inspect_pdf(pdf)
    log_export(metadata)
    return pdf
```

### Added and removed code lines

In Document, open **Code block settings** to toggle **Show line numbers** or choose **Highlighted lines**, **Added lines**, or **Removed lines**. Click or drag across the code rows, or type line numbers in the selection bar. Choose **Apply** to save or press **Esc** to cancel. In Source, use `added` and `removed` on a fenced block. Each option accepts individual line numbers and ranges. In this example, the numbers match the displayed lines starting at 10. The Document editor, preview, and PDF all preserve Python syntax highlighting and mark the changes.

```python title="greeting.py" linenos linenostart=10 removed="11" added="12-13" hl_lines="14"
def greet(name):
    message = "Hello"
    message = f"Hello, {name}"
    print(message)
    return message
```

# Mermaid Flowcharts

In the visual writing view, choose **Mermaid diagram** from the insert tools to start with a blank flowchart, connected nodes, or a decision and branches. **Edit diagram** opens a dedicated workspace. Select an element on the canvas to see its properties, or double-click a node or an editable connection to change its label on the canvas. Use **Add connected node** in the selected node’s properties to add the next step. Use **Connect nodes** and select the starting node and the destination. Press Esc to leave connection mode. Search finds nodes and connections by label. **Fit**, **1:1**, **Pan**, and Ctrl + mouse wheel change the view while the saved layout follows the flow direction and connections. In **Mermaid source**, copy the current draft or paste a replacement flowchart into **Mermaid to import**. Undo and Redo work on the draft, and **Apply** writes one change to the document. Unsupported fences retain their source.

Mermaid-style flowchart fences are rendered as SVG diagrams during HTML post-processing. The renderer currently focuses on the common project-documentation subset: `flowchart` / `graph`, `TD`, `TB`, `BT`, `LR`, `RL`, rectangle nodes, rounded nodes, circles, diamonds, solid edges, dotted edges, thick edges, and labelled arrows.

The important point for the final PDF is that the following block should appear as a diagram, not as source code:

```mermaid
flowchart TD
    CSV[CSV datasets] --> App[UTMSApplication]
    State[Optional state file] --> App
    App --> Core[Instruction_Handler]
    Core --> Domain[Domain Models]
    Domain --> User[User / Student / Professor]
    Domain --> Course[Course Definition]
    Domain --> Offering[Class Offering]
    Domain --> Social[Post / Notification / Connection]
    CLI[Terminal CLI Adapter] --> App
    Browser[Browser] --> Server[APHTTP-style Server]
    Server --> Web[HTML Web Handlers]
    Server --> API[JSON API Handlers]
    Web --> Core
    API --> Core
    Core --> State
```

A smaller labelled-edge sample is useful when checking edge labels and node shapes:

```mermaid
flowchart LR
    Start((Start)) -->|valid input| Check{Ready?}
    Check -- yes --> Done[PDF exported]
    Check -. no .-> Fix(Retry options)
```

If a Mermaid block uses advanced syntax outside the supported subset, keep a small fallback screenshot or image in the Markdown until that syntax is added to the renderer. For ordinary architecture and data-flow diagrams, the built-in renderer is enough and does not need internet access.

# Images and Safe HTML

Markdown images are embedded when they point to local files. A common caption pattern is also promoted to a real PDF figure:

```md
![Architecture diagram](images/architecture.png)

*Figure 1. Architecture overview.*
```

When the caption starts with `Figure`, `Fig.`, `شکل`, or `تصویر`, the renderer wraps the image and caption in a semantic figure block. Safe HTML image attributes such as `width` and `height` are preserved:

```html
<img src="images/architecture.png" width="760" alt="Architecture diagram with explicit width">
```


Images are resolved relative to the Markdown file. Local images are embedded into the generated HTML/PDF when they are small enough to embed safely.

![Architecture diagram](images/architecture.png)

*Figure 1. Architecture overview.*

Safe raw HTML images can also be used when explicit sizing is needed. The guide deliberately reuses the same banner/architecture asset here so the HTML example exercises width handling without switching to an unrelated raw logo:

<img src="images/architecture.png" width="760" alt="Architecture diagram rendered from safe HTML with explicit width">

## Image rules

- Prefer local images for stable PDF output.
- Keep images reasonably sized before embedding them.
- PDF export embeds PNG, JPEG, and SVG images. A GIF, WebP, BMP, or AVIF image is named in a warning and left out; convert it to PNG first.
- Use paths relative to the Markdown file.
- Keep image paths inside the Markdown document directory. Absolute paths, `file:` URLs, parent-directory escapes such as `../secret.png`, and current-working-directory fallbacks are blocked by default.
- If an image cannot be embedded safely, it is replaced with a visible blocked placeholder instead of being read at typesetting time.
- Remote `http(s)` images are blocked by default for privacy and reproducibility. Use `--allow-remote-assets` only for trusted documents that intentionally fetch network images. Folio then downloads each image itself (`http(s)` only, at most 16 MiB, with redirects to other schemes refused) and embeds it; an image that cannot be fetched is named in the quality log.
- In the GUI, attach local image files or image folders before exporting.
- Very large images are blocked and a warning is printed to avoid excessive memory usage.

## Safe HTML

Raw HTML is sanitized by default. The sanitizer keeps document-oriented elements such as `<div>`, `<span>`, `<table>`, `<figure>`, and `<img>`, while removing active or unsafe content such as scripts, event handlers, iframes, forms, remote stylesheets, `file:` URLs, unsafe URL schemes, and non-raster `data:` image URLs.

Safe `data:` images are limited to common raster formats such as PNG, JPEG, GIF, WebP, BMP, and AVIF. Inline SVG data URLs are blocked in safe HTML; use a local SVG/PNG file you trust or a Mermaid block for diagrams.

Use unsafe HTML only for trusted local files:

```bash
folio input.md -o output.pdf --unsafe-html
```

<div class="md2pdf-page-break"></div>


# Security and Trusted Inputs

Mardas Folio is a local publishing tool. Treat Markdown, GUI attachments, cover logos, watermarks, and raw HTML as trusted author content unless you run the converter inside an isolated environment.

Default rendering keeps a conservative file boundary: local images are resolved relative to the Markdown file, embedded as `data:` URLs when safe, and blocked with a visible placeholder when they point outside the document directory or cannot be embedded. Remote `http(s)` images are also blocked by default and require `--allow-remote-assets`. Raw HTML is sanitized unless `--unsafe-html` is used.

No browser or other external program takes part in publishing: the typesetter reads the document, never runs its scripts, and writes the PDF itself. The former `--chromium-path`, `--chromium-sandbox`, and `--timeout-ms` options, and the `[browser]` table of `mardas.toml`, are still accepted so that older scripts and projects keep working; they have no effect.

For untrusted documents, render in a container or disposable environment and keep `--unsafe-html` off. See `../SECURITY.md` for the full policy.

## PDF navigation and metadata

Rendered PDFs include standard document metadata from front matter and a viewer outline generated from Markdown headings. The printed table of contents remains visible in the document body, while the PDF outline gives readers a sidebar-friendly way to jump between sections in compatible PDF viewers.

Use `--toc` when you also want a printed table of contents. The PDF outline is generated from the same heading collection so both navigation surfaces stay in sync.

## Input and output integrity

Malformed, recursive, excessively deep, or oversized YAML front matter is rejected with a controlled diagnostic. UTF-8 files with a BOM are accepted. The CLI also refuses to use the same underlying file for Markdown input, PDF output, or debug HTML, and commits successful PDF/debug output atomically so an interrupted write preserves the previous artifact.

Relative links to local filesystem targets remain readable in the document but are not exported as machine-specific `file:` links. Manual and generated heading identifiers are deduplicated so TOC and PDF destinations remain unambiguous.

# Page Flow and Layout

## Manual page breaks

A manual page break can be inserted with safe HTML:

```html
<div class="md2pdf-page-break"></div>
```

## Page size

Use a named page size:

```bash
folio input.md -o output.pdf --page-size A4
```

Use landscape orientation:

```bash
folio input.md -o output.pdf --page-size "A4 landscape"
```

Use explicit dimensions:

```bash
folio input.md -o output.pdf --page-size "210mm 297mm"
```

Named A0-A6, B0-B6, Letter, Legal, Tabloid, and Ledger sizes are converted to explicit dimensions so no named format silently falls back to A4. Custom dimensions must remain between 10 mm and 5000 mm per side. Unknown or out-of-range values fail early, and Studio uses the same validation with a structured `invalid_page_size` error.

## Margins

```bash
folio input.md -o output.pdf \
  --margin-top 18mm \
  --margin-bottom 18mm \
  --margin-x 16mm
```

# Watermarks

Text watermark:

```bash
folio input.md -o output.pdf --watermark "DRAFT"
```

Image watermark:

```bash
folio input.md -o output.pdf \
  --watermark-image ./src/mardas_folio/assets/mardas-folio-logo.png \
  --watermark-opacity 0.05 \
  --watermark-width 95mm
```

Watermarks are applied to content pages only, not to the cover page.

# Cover Branding

Generated PDFs are unbranded by default. This avoids turning ordinary reports into product advertisements and keeps the cover focused on the document owner.

```yaml
branding:
  mode: off
```

Available modes:

| Mode | Use case |
| :--- | :--- |
| `off` | Default for ordinary reports and handouts. |
| `subtle` | Small generated-with note for informal shared drafts. |
| `full` | Intentional project or organization branding. |

Custom organization branding:

```yaml
branding:
  mode: full
brand:
  name: "Acme Research Lab"
  logo: "assets/acme.png"
  footer: "Internal Technical Report"
```

CLI equivalent:

```bash
folio input.md -o output.pdf \
  --branding full \
  --brand-name "Acme Research Lab" \
  --brand-logo assets/acme.png \
  --brand-footer "Internal Technical Report"
```

The English and Persian guides explicitly use `branding.mode: full` because they are project examples.


# Appearance

Each document type has one template. Publishing Studio shows its name under the output format. The **Neutral** palette keeps text and paper black and white. Callouts keep their colours so you can tell notes, tips and warnings apart. Set the body font and size alongside the palette. Drag **Font scale** or use its arrow keys for fine adjustments. The size field and slider stay in sync. At 100%, the body size is 11 pt. For a plain Note, a coloured palette tints the text itself.

On a Sheet, the scale also adjusts sizes saved in the grid. For example, 150% turns a 10 pt cell into a 15 pt cell. A cell set to shrink may still reduce the size to fit. Changes made here leave the saved grid intact.

Margins accept a number in millimetres or a length such as `1.5cm`. In **Watermark**, choose text or an image, then adjust opacity. At 0% the exported file contains no watermark text or image. Image width accepts a length or a percentage of the page width.

**PDF** uses pure white paper in Light mode and pure black paper in Dark mode. Use the settings below the font controls for page size, margins and the options available for your document.

| Palette | Accent feel |
| :--- | :--- |
| `blue` | Blue. |
| `emerald` | Calm green. |
| `violet` | Creative purple. |
| `amber` | Warm teaching/review accent. |
| `rose` | Editorial red-pink accent. |
| `slate` | Cool understated neutral. |
| `neutral` | Black and white with gray details (default). |

Choose appearance from the CLI:

```bash
folio input.md -o output.pdf --palette neutral --mode light
folio input.md -o output.pdf --palette emerald --mode dark
```

Or store it in front matter:

```yaml
appearance:
  style: modern
  palette: emerald
  mode: light
```

Discover choices with `--list-styles`, `--list-palettes`, and `--list-modes`.

**HTML** opens in light mode. If an Article has a cover, it fills the first screen. Scroll past it to reach the reading bar. Switch the theme and select Narrow, Standard or Wide. The bar stays in view while you read. These choices affect only the open page.

# Publication Quality Profiles

Normal interactive work uses the `standard` profile. It preserves the historical behavior: quality problems are recorded and emitted as warnings so exploratory exports can continue. For a thesis, journal submission, public report, or release artifact, use `strict-publication` so the build fails when the renderer cannot prove that formulas, required fonts, and internal PDF navigation survived the complete pipeline.

```bash
folio report.md -o report.pdf \
  --quality-profile strict-publication \
  --require-font Vazirmatn \
  --require-font "JetBrains Mono" \
  --quality-report build/report-quality.json
```

The report is bounded JSON suitable for CI. It records the selected profile, pass/warning/error counts, formulas that could not be typeset, required-font availability, typesetting timings, hashes of trusted font files supplied through `--font-dir`, named destinations copied or reconstructed, internal link rewrites, and the final artifact status. It does not embed font files or document contents.

Each category can be overridden independently:

```bash
folio report.md -o report.pdf \
  --quality-profile strict-publication \
  --math-error-policy error \
  --font-error-policy warn \
  --navigation-error-policy error
```

`error` stops the build, `warn` records the problem and continues, and `ignore` records that the condition was deliberately ignored. When a category option is omitted, it inherits the profile: `warn` for `standard` and `error` for `strict-publication`. Strict publication defaults to requiring `Vazirmatn` when no family is specified. Mardas Folio does not redistribute font binaries; install trusted fonts on the machine or use `--font-dir`.

The same settings are available in `mardas.toml`:

```toml
[quality]
profile = "strict-publication"
# Omit category policies to inherit strict `error` behavior.
required_fonts = ["Vazirmatn", "JetBrains Mono"]
report = "build/report-quality.json"
```

Studio exposes these controls under **Publication Quality**. A queued export returns a bounded quality summary after completion, and strict failures use the same stable backend error path as other render failures. PDF-like preview remains non-authoritative; the final export and its quality report are the release evidence.

# Project Configuration and Diagnostics

Use a versioned `mardas.toml` when a document or repository needs repeatable settings without a long command line. Create the initial file in the current directory:

```bash
folio init
```

The generated configuration is deliberately conservative: safe HTML, blocked remote assets, an ordinary A4 page, explicit appearance settings, and schema version `1`. Relative paths in the configuration are resolved from the directory containing `mardas.toml`, not from the shell working directory.

A compact project configuration can look like this:

```toml
schema_version = 1

[project]
title = "Numerical Methods Report"
author = "Research Team"
direction = "auto"

[output]
page_size = "A4"
toc = true
toc_depth = 3
toc_page_break = true
cover = true
header_footer = true
mathjax = true
margin_top = "18mm"
margin_bottom = "20mm"
margin_x = "16mm"

[appearance]
style = "modern"
palette = "emerald"
mode = "light"

[branding]
mode = "off"
# logo = "assets/lab-logo.png"

[security]
unsafe_html = false
allow_remote_assets = false

[quality]
profile = "standard"
# math_errors = "warn"
# font_errors = "warn"
# navigation_errors = "warn"
# required_fonts = ["Vazirmatn"]
# report = "build/render-quality.json"
```

The CLI discovers the nearest `mardas.toml` by starting beside the Markdown file and walking toward the filesystem root. Use `--config path/to/mardas.toml` for an explicit file or `--no-config` to disable discovery. Precedence is deterministic:

```text
explicit CLI option > mardas.toml > equivalent front matter > built-in default
```

Negative overrides such as `--no-toc`, `--cover`, `--header-footer`, `--mathjax`, `--safe-html`, and `--block-remote-assets` make it possible to override enabled or disabled project settings from automation scripts.

Validate configuration and Markdown without typesetting:

```bash
folio validate report.md
folio validate report.md --format json
```

Validation reports malformed TOML or YAML, unsupported schema versions, unknown keys, invalid values, missing configured assets, blocked images, heading-level jumps, and risky security settings. Diagnostics use stable identifiers such as `MARDAS-E103`, `MARDAS-E109`, `MARDAS-W203`, and `MARDAS-W301`; automation should rely on the code rather than matching the English message.

Inspect the effective values and their sources:

```bash
folio explain-config report.md
folio explain-config report.md --format json
```

Check the local runtime, packaged MathJax, required dependencies such as HarfBuzz, configuration, and optionally the document itself:

```bash
folio doctor
folio doctor report.md --format json
```

Warnings do not make `validate` or `doctor` fail, while error diagnostics return a non-zero exit status. A configuration that enables `unsafe_html` or remote assets is accepted only as an explicit project decision and is surfaced as a warning because it expands the trust boundary and can reduce build reproducibility.

# Multi-file Book Mode

Book Mode builds one PDF from an explicit, deterministic list of Markdown chapters. It is intended for books, theses, long reports, course notes, and documentation sets whose source should remain split into manageable files.

Create a starter project:

```bash
folio init my-book --book
```

The generated project contains `mardas.toml` and two starter chapter files:

```text
my-book/
├── mardas.toml
└── chapters/
    ├── 01-introduction.md
    └── 02-content.md
```

A Book Mode manifest uses an ordered `[book].chapters` array. The array order, not directory sorting, controls the PDF order:

```toml
schema_version = 1

[project]
title = "Numerical Methods Handbook"
author = "Research Group"
direction = "ltr"

[output]
toc = true
toc_depth = 4
cover = true
header_footer = true
mathjax = true

[book]
chapters = [
  "chapters/01-introduction.md",
  { path = "chapters/02-methods.md", title = "Methods and Experiments" },
  "chapters/03-results.md",
]
output = "dist/handbook.pdf"
chapter_page_break = true
```

The optional chapter `title` replaces the visible level-one heading and global TOC title for that chapter without modifying the Markdown source. If a chapter has no level-one heading, Book Mode generates one from the chapter title and reports `MARDAS-W501`.

Validate and inspect the complete project without typesetting:

```bash
folio validate-book my-book
folio validate-book my-book --format json
folio explain-book my-book --format json
```

Build the PDF and optionally keep the combined renderer HTML:

```bash
folio build-book my-book
folio build-book my-book -o releases/handbook.pdf
folio build-book my-book --debug-html build/handbook.html --progress on
```

Book Mode applies these rules:

1. Every chapter path must be relative to `mardas.toml`, remain inside the project root after symlink resolution, use a supported Markdown extension, and appear only once.
2. Project settings provide the shared cover, output, appearance, security, font, watermark, and PDF configuration. Chapter front matter still controls chapter-local language and content metadata where applicable.
3. Images may be stored beside a chapter or in a shared directory inside the project root, such as `assets/`. Files outside the project root remain blocked.
4. Heading, anchor, and footnote IDs are namespaced per chapter before assembly, so repeated headings such as `# Introduction` remain unambiguous.
5. Relative Markdown links to another listed chapter are converted to internal PDF links. A fragment such as `02-methods.md#model` resolves to the namespaced heading in that chapter. Other local file links remain inert for portable PDF output.
6. A page break is inserted between chapters when `chapter_page_break = true`.
7. The final PDF contains one cover, one global TOC, one nested PDF outline, one metadata set, stable named destinations, and one output artifact.

Book Mode shares the same reference symbol table across all listed chapters. With `numbering_scope = "chapter"`, an object in chapter 2 receives a number such as `2.1`; with `global`, numbering remains continuous across the complete book. Bibliography processing remains a separate phase.

# Cross-references and Numbering

Cross-references are opt-in. Enable them in `mardas.toml` or front matter:

```toml
[references]
enabled = true
numbering_scope = "global"
list_of_figures = true
list_of_tables = true
list_of_equations = true
list_of_listings = true
```

The same fields may be written under a front-matter `references:` mapping. Command-line automation can override them with `--references`, `--no-references`, `--numbering-scope global|chapter`, and paired `--list-of-*` / `--no-list-of-*` options.

Supported semantic object kinds are:

| Prefix | Object | Label placement |
| :--- | :--- | :--- |
| `fig` | Markdown images and Mermaid figures | In the caption or as a standalone marker immediately after the object. |
| `tbl` | Markdown tables | At the end of the `Table:` caption. |
| `eq` | Display MathJax equations | As a standalone marker immediately after the equation. |
| `lst` | Fenced code listings | In the opening fence metadata. |

Table: Supported semantic reference objects {#tbl:guide-reference-kinds}

Use a semantic label and refer to it with the matching `@kind:name` token:

````markdown
See @fig:processing-flow, @tbl:metrics, @eq:energy, and @lst:training-loop.

![Architecture](assets/architecture.svg)

*Figure. Processing architecture.* {#fig:processing-flow}

| Metric | Value |
| :--- | ---: |
| Accuracy | 0.98 |

Table: Evaluation metrics {#tbl:metrics}

$$
E = mc^2
$$

{#eq:energy}

```python title="Training loop" {#lst:training-loop}
print("train")
```
````

The next examples are live renderer checks in this guide. The references @fig:guide-reference-flow, @tbl:guide-reference-kinds, @eq:guide-reference-energy, and @lst:guide-reference-code must become internal PDF links with stable localized numbers.

```mermaid title="Reference processing flow" {#fig:guide-reference-flow}
flowchart LR
  A[Label objects] --> B[Assign numbers]
  B --> C[Resolve references]
  C --> D[Create PDF destinations]
```

$$
E = mc^2
$$

{#eq:guide-reference-energy}

```python title="Reference validation" {#lst:guide-reference-code}
labels = {"fig:flow", "tbl:metrics"}
assert len(labels) == 2
```

Labels must be unique across the complete output. Book Mode resolves references only after all chapters are assembled, so a reference in one chapter can target a labeled object in another. Duplicate labels, unresolved references, kind mismatches, malformed labels, and unattached label markers produce stable `MARDAS-E60x` / `MARDAS-W603` diagnostics before typesetting starts. References inside code, existing links, scripts, styles, and other literal contexts remain untouched.

Generated reference lists are placed after the table of contents and before the document body. Only explicitly labeled objects are included. This guide enables all four lists as a live release sample.

# Bibliography and Citations

The citation engine is offline-first and opt-in. It reads local BibTeX (`.bib`) or CSL JSON (`.json`) files and never performs DOI lookup or network metadata retrieval during a build.

Enable it in `mardas.toml`:

```toml
[bibliography]
enabled = true
sources = ["references.bib"]
style = "author-date"
include_uncited = false
# title = "References"
```

The same source may be declared in front matter:

```yaml
bibliography: references.bib
citations:
  enabled: true
  style: author-date
  include_uncited: false
```

Supported citation forms are deliberately small and deterministic:

```markdown
Prior work supports this result [@doe2024].
Several studies agree [@doe2024, p. 12; @smith2023].
Narrative citation: @doe2024 describes the method.
```

Use `style = "numeric"` for first-use numbering such as `[1]`; `author-date` generates localized author/year citations and deterministic `a`, `b`, ... suffixes when the same author has multiple works in one year. Bibliography entries are linked to their first citation and citation links target stable `#bib-*` destinations. Book Mode loads project bibliography sources once and resolves all chapter citations only after chapter assembly, so one bibliography is generated for the complete book.

The next sentence is a live renderer check. It must produce two disambiguated grouped citations [@mardas2026a, p. 14; @mardas2026b] and one narrative citation to @ahmadi1404, followed by one generated bibliography at the end of this guide.

Validation rejects missing sources, invalid BibTeX/CSL JSON, duplicate keys, undefined citation keys, malformed citation groups, repeated source files, oversized sources, and excessive entry counts with stable `MARDAS-E70x` diagnostics before typesetting starts. Citation-like text inside code, existing links, scripts, styles, and other literal contexts remains unchanged.

# Performance and Large Documents

Repeated Studio exports use a bounded queue of render workers. Every export is typeset from scratch, so nothing from one document reaches the next; only read-only resources such as parsed fonts are shared. The Studio footer displays the real render stage and percentage instead of an estimated timer. Use **Cancel** to cancel a queued job immediately or request cooperative cancellation of a running job.

Tune the local queue from the GUI command line:

```bash
folio-gui \
  --render-workers 2 \
  --export-queue-size 6 \
  --render-idle-timeout 60
```

`--render-workers` controls simultaneous typesetting workers, `--export-queue-size` bounds waiting jobs, and `--render-idle-timeout` retires an idle worker. More workers can increase throughput but also increase peak memory; keep the default unless measurements justify a change.

For reproducible before/after measurements, run:

```bash
python scripts/benchmark_large_documents.py \
  --profiles small,pages50,pages250,pages500,editor-loop \
  --mode both \
  --repeats 3 \
  --output-dir build/performance
```

The `cold` mode starts a fresh process for each conversion, so it includes start-up and font loading. The `session` mode repeats the conversion in one process. Compare the JSON report's wall-clock distribution, page count, PDF size, process count, and peak RSS in the same environment. A single fast run is not sufficient evidence of a performance improvement.

Completed Studio PDFs remain in private bounded temporary storage only until download or expiry and are streamed to the browser. Cancellation is cooperative: it takes effect at the next checkpoint, such as before typesetting or between layout and writing the PDF.

# Accessibility and Archival Readiness

Declare the document language explicitly so HTML, PDF metadata, assistive tools, and localized labels receive a stable language signal:

```toml
[project]
language = "en-US"
direction = "ltr"
```

The same setting can be supplied in front matter with `lang: en-US` or for one conversion with `--lang en-US`.

Run the source audit before typesetting:

```bash
folio audit-accessibility report.md
folio audit-accessibility report.md --format json --fail-on warning
folio audit-book-accessibility path/to/book
```

The source audit checks heading hierarchy, alternative text, link names, table headers and captions, declared language, and the selected appearance contrast. It reports stable `MARDAS-A...` diagnostic codes with file and line information where available.

Use descriptive text and semantic table structure:

```markdown
![Pipeline from Markdown input to PDF output](images/architecture.png)

*Figure. Publishing pipeline overview.*

| Stage | Accessible output |
| :--- | :--- |
| Source audit | Structured diagnostics |
| PDF audit | Metadata and font readiness report |

Table: Accessibility verification stages

Read the [security and accessibility guidance](../SECURITY.md).
```

Rendered image figures are associated with their captions. Table captions receive deterministic identifiers, column/row headers receive `scope`, and tables reference their captions. These HTML improvements support browser semantics, but they do not by themselves create a verified tagged PDF.

Inspect the final artifact separately:

```bash
folio audit-pdf output.pdf --profile accessibility
folio audit-pdf output.pdf --profile archival
folio audit-pdf output.pdf --profile all --format json --fail-on never
```

Generated PDFs include catalog `/Lang`, viewer title preferences, document information metadata, and XMP metadata. The PDF audit reports font embedding, ToUnicode maps, tagging signals, output intents, JavaScript, attachments, and PDF/A identifiers. Current output is not claimed to be PDF/UA compliant, and the project does not add a false structure tree or PDF/A identifier. Formal conformance requires an independent validator and manual accessibility review.

# GUI Workflow

Launch the GUI for a standalone document:

```bash
folio-gui
```

Open a live project workspace rooted at `mardas.toml`:

```bash
folio-gui --project path/to/project
```

Project Workspace mode shows the ordered Book Mode chapters and supported project text files in a Project Explorer. The Problems panel uses the same `MARDAS-*` diagnostics as `validate` and `validate-book`; selecting a problem opens the responsible file and moves the editor to its line and column when available. The active Markdown file uses renderer-backed project configuration, bibliography, cross-references, and project-root asset rules. **Preview Book** and **Export Book** operate on the saved complete project, so save the active file before running either action.

Project files are edited in place only after an explicit `--project` launch. Studio accepts supported UTF-8 text files inside the project root, rejects hidden/generated paths and symbolic links, limits each editable file to 4 MiB, and uses the previously opened SHA-256 value to reject an external-change conflict. Successful saves use atomic replacement and preserve the existing file mode. The legacy **Open Bundle** and **Save Bundle** controls remain available for portable `.mardas.json` snapshots; a bundle is not the same as a live project workspace.

The GUI is useful for users who prefer a visual workflow:

1. Paste or type Markdown.
2. Fill the **Document** section for title, author, output filename, page size, and direction.
3. Choose **Appearance** cards for style, palette, and light/dark mode.
4. Choose **Branding** only when the PDF should show a product, organization, or lab mark.
5. Use **Layout** for TOC, cover, and page-flow choices.
6. Open **Advanced** only when you need watermarks, hidden page numbers, or attached local assets.
7. Use the default PDF-like preview for renderer-backed HTML with page size, margins, and auto-fit scaling; switch to Fast preview only when you need instant browser-local feedback and can accept approximate Markdown parsing. Fast Preview does not fetch remote/local image paths and disables unsafe or filesystem link schemes.
8. Use **Ctrl/Cmd+S** to save Markdown or the active Project Workspace file, **Ctrl/Cmd+Shift+S** to save a portable `.mardas.json` bundle, and **Ctrl/Cmd+Enter** to export quickly.

Studio stores the current draft, layout, interface mode, direction toggle, editor width, and export settings in browser local storage. This makes accidental refreshes less disruptive during long editing sessions. Use **Reset State** when you want to clear the saved local draft and return to a clean workspace. This section is the Studio workflow reference for users.

If an export fails, Studio shows the HTTP status and stable backend error code, such as `invalid_json`, `invalid_page_size`, `invalid_toc_depth`, `invalid_watermark_opacity`, `markdown_too_large`, or `render_failed`. If you bind Studio to a non-local host, the backend prints a warning because other users on the reachable network can submit Markdown and attached assets.

> [!IMPORTANT]
> Studio defaults to an auto-scaling PDF-like renderer preview with page size and margins. Fast Preview remains useful for instant editing, but it is an approximate browser-local parser with a deliberately restricted URL policy; final fidelity, page breaks, attached assets, MathJax, Mermaid, and security validation are determined by the typesetter during PDF export.

# Document Types and Output Formats

Article, Note, Sheet, Résumé and Book all publish to PDF, HTML and LaTeX. PDF is the print-ready result. HTML is one self-contained file: it makes no network request and its only script is pinned by a hash in the page's content security policy. LaTeX is an editable XeLaTeX source with its figures beside it. Compile it twice so contents and links settle:

```bash
xelatex -no-shell-escape document.tex
xelatex -no-shell-escape document.tex
```

## Publishing an Article

In Publishing Studio, select PDF, HTML or XeLaTeX. The Article uses the `modern` template. Set the cover and table of contents independently. Reset a setting to use the value from the document or project again. If you switch views while the editor is saving the document for Studio, the save finishes and your selected view stays open.

## Résumé design and page fit

Open the native résumé guide to work through a fictional CV. The résumé is written like a Markdown document, in a text column on the editor surface with no paper around it; **View** sets its width, font, spacing and text size. Click the text to edit it. Press **Enter** in a single-line block to move to the next one. Use **Up** at the start or **Down** at the end of a block to move between blocks. Untitled sections take their default titles in the résumé's own language, whatever the interface language. A new résumé starts with two lines for your full name and professional title. Choose **Add contact** to insert an email, phone, location, website, named link or other detail, then type on the page.

- **Add section** places the cursor in the first entry. Click the heading to rename it. The pencil next to the grip changes the section type, structure and layout.
- Move the pointer level with a heading or entry, even in the page margin, to reveal its tools. Drag the six-dot grip to move a section or an entry within its section. Click the grip for actions or focus it and use **Up/Down** to move the block. The plus beside a section adds another entry. The plus beside an entry adds a description, link, highlight or other detail.
- Click a date or **Add dates**. Select a calendar, choose the start and end dates, then **Apply**. Use **Use year** or **Use month** for partial dates. **Ongoing** clears the end date on apply. **Esc** discards the calendar draft. Switching calendars lets you choose replacement dates without converting the old values.

Choose **Export**. The résumé uses the `minimal` template. Choose a palette, font and scale as you would for an Article. **Document design** saves the publication language, photo and watermark with the résumé. When you select a Sheet or résumé directly in Publishing Studio, the Studio saves pending design changes before validating or exporting the file. If it cannot save the changes, it stops the export. In HTML, readers adjust the theme and width on the page.

The same choices are kept in the native source:

```json
{
  "kind": "mardas-resume",
  "version": 1,
  "lang": "en",
  "basics": { "name": "Ava Pro", "label": "Software Engineer" },
  "sections": [],
  "publication": { "template": "minimal", "fit": "one-page", "pageNumbers": "auto" }
}
```


Use the section's layout to show education or work as a timeline and arrange skills in columns or as tags. Editable LaTeX supports timelines and columns and shows skill tags as lists. Compile the exported XeLaTeX twice to place the timeline connectors. Short strokes mark a continuation across a page break. Manual order follows the source. Date order compares Gregorian and Solar Hijri dates at the precision you supplied. Overlapping year or month ranges keep source order where chronology is uncertain. Undated entries and Solar Hijri dates outside 1178–1501 keep their positions. Use `ats` for a single column with full link destinations.

- **`fit`** is `none` (the default) or `one-page`. The latter tries to fit the PDF onto one page by shrinking type and spacing together. The smallest printed text stays at 8 pt or above. When content needs more room at that size, it flows onto additional pages and the quality log reports their count in a `resume-fit` warning. HTML uses the template’s normal size. LaTeX reports its one-page measurement in the compilation log.
- **`pageNumbers`** accepts `auto` (default), `always` or `never`. With `auto` the PDF shows a footer only when it has multiple pages.
- **Direction.** Name, role, contacts, section titles, dates and keyword lists follow the résumé's language, set by `publication.lang`, `lang` or by the script of the name, so a Persian résumé lines up on one edge while an e-mail address keeps its own order. Summaries and bullets decide their own direction.
- **Hidden sections.** `publication.hiddenSections` keeps a section in the file and leaves it out of every output.
- **Text extraction.** PDF text extracted from Persian pages contains shaped letters; normalize it with Unicode NFKC to recover the base letters. The reading order is logical.

Open `docs/guides/GUIDE.en.resume.json` to try the editor with a fictional résumé. It includes a custom section, a hidden section and a hidden entry.

# CLI Reference

| Option | Description |
| :--- | :--- |
| `input` | Input Markdown file. |
| `-o`, `--output` | Output PDF path. |
| `--title`, `--author`, `--description` | Override metadata from front matter. |
| `--toc`, `--toc-depth` | Enable and configure the table of contents. |
| `--references`, `--no-references` | Enable or disable semantic object numbering and cross-references. |
| `--numbering-scope` | Use continuous `global` numbering or `chapter` numbering in Book Mode. |
| `--list-of-figures`, `--list-of-tables`, `--list-of-equations`, `--list-of-listings` | Generate selected reference lists; each option also has a paired `--no-list-of-*` override. |
| `--citations`, `--no-citations` | Enable or disable citation resolution and generated bibliography output. |
| `--bibliography PATH` | Add a local `.bib` or CSL `.json` source; repeat for multiple sources. |
| `--citation-style` | Select the built-in `author-date` or `numeric` style. |
| `--bibliography-title`, `--include-uncited`, `--cited-only` | Customize the bibliography heading and whether uncited entries are included. |
| `--toc-page-break`, `--h1-page-break` | Control printed page flow. |
| `--style` | The Article template is `modern`. You can omit this flag. |
| `--palette` | Choose `blue`, `emerald`, `violet`, `amber`, `rose`, `slate`, or `neutral`. |
| `--mode` | Choose `light` or `dark`. |
| `--list-styles`, `--list-palettes`, `--list-modes` | Print available appearance choices and exit. |
| `--page-size` | Use `A4`, `Letter`, `Legal`, `A4 landscape`, or dimensions such as `210mm 297mm`. |
| `--dir` | Force `auto`, `ltr`, or `rtl`. |
| `--margin-top`, `--margin-bottom`, `--margin-x` | Control page margins. |
| `--font-dir` | Folder of extra `.ttf`/`.otf` fonts added to the bundled families. |
| `--debug-html` | Save the intermediate HTML. |
| `--no-cover`, `--branding`, `--brand-name`, `--brand-logo`, `--brand-footer`, `--no-cover-logo` | Configure the cover and explicit branding. |
| `--watermark`, `--watermark-image` | Add mode-aware text or image watermarks over content pages. |
| `--allow-remote-assets` | Download remote `http(s)` images into the publication, for trusted Markdown. Disabled by default. |
| `--no-header-footer` | Disable printed footer. |
| `--no-mathjax` | Print formulas as their TeX source instead of typesetting them; HTML export leaves MathJax out. |
| `--unsafe-html` | Disable raw HTML sanitization for trusted files. |
| `--progress` | Terminal progress bar mode: `auto`, `on`, or `off`. Default: `auto`. |

Run the full help command when needed:

```bash
folio --help
```

# Automation and CI

A typical automation command can be as simple as:

```bash
folio docs/report.md -o build/report.pdf --toc --style modern --palette emerald --mode light
```

The repository includes a GitHub Actions CI workflow that runs Ruff, pytest, and a render smoke test on supported Python versions. For CI workflows, prefer explicit options:

```bash
folio docs/report.md -o build/report.pdf \
  --toc \
  --toc-depth 4 \
  --style modern \
  --palette emerald \
  --mode light \
  --page-size A4 \
  --dir auto \
  --timeout-ms 60000 \
  --progress off
```

For debugging CI failures, save the intermediate HTML as an artifact:

```bash
folio docs/report.md -o build/report.pdf --debug-html build/report.html
```

## Verifying Release Artifacts

The [six current PDF samples](https://mragetsars.github.io/Mardas-Folio/) are published separately on GitHub Pages. Official release artifacts include a deterministic wheel, source distribution, an SPDX 2.3 runtime SBOM, `RELEASE-MANIFEST.json`, and `CHECKSUMS.sha256`. Platform-specific offline Python bundles are built separately on Linux, Windows, and macOS.

Verify checksums before installation:

```bash
sha256sum -c CHECKSUMS.sha256
```

Verify the release inventory and SBOM structure from a repository checkout:

```bash
python scripts/finalize_release_artifacts.py \
  --artifact-dir path/to/release \
  --version X.Y.Z \
  --require-sbom \
  --verify-only
```

A GitHub-hosted artifact can also be checked against signed build provenance:

```bash
gh attestation verify artifact-name \
  --repo mragetsars/Mardas-Folio
```

After extracting an offline Python bundle, run:

```bash
python install.py --target mardas-folio-venv
```

The bundle installs Python wheels without contacting a package index. It does not include a standalone Python runtime. Nothing else needs installing: the typesetter and its fonts are part of the package.

# Troubleshooting

## Persian text looks wrong

Folio bundles Vazirmatn and Noto Naskh Arabic for Persian text. To use another family, pass a font directory:

```bash
folio input.md -o output.pdf --font-dir ./fonts
```

If the directory is missing or holds no font that may be embedded, the typesetter warns and keeps to the bundled families.

## Images do not appear

Check that image paths are relative to the Markdown file and stay inside the Markdown document directory. Absolute paths, `file:` URLs, parent-directory escapes, missing files, remote images, and very large files are replaced with a visible blocked placeholder instead of being read at typesetting time. If you use the GUI, attach the local images or folders before export and check renderer warnings.

## Math appears as raw TeX

Make sure math was not turned off with `--no-mathjax` or `mathjax = false` in `mardas.toml`. A formula that uses a construct the typesetter does not support is printed as its TeX source and named in the warnings and the quality report:

```bash
folio input.md -o output.pdf --quality-report build/quality.json
```

## Layout needs inspection

Export debug HTML:

```bash
folio input.md -o output.pdf --debug-html output.html
```

Open `output.html` in a browser and inspect the generated structure and CSS.

# PDF Preflight Checks

For important public PDFs, run a quick preflight after building the examples. This check rasterizes representative pages, lists embedded fonts, and records PDF syntax warnings before a document is released:

```bash
python scripts/check_pdf_preflight.py \
  examples/GUIDE.{en,fa}{,.sheet,.resume}.pdf \
  --pages 1,2,3 \
  --output build/pdf-preflight.json
```

A clean visual result still matters more than a raw tool warning, but preflight output gives maintainers a repeatable place to catch font, rasterization, and PDF parser regressions.

# Footnotes

Footnotes are useful for references, technical notes, and extra explanations.[^footnote-demo]

[^rtl-smoke]: This live sample intentionally exercises Persian punctuation, mixed Latin identifiers, Persian digits, semantic table captions, and page-local footnote rendering in the official English guide.

[^footnote-demo]: Mardas Folio sets every paragraph itself instead of handing layout to a browser.
    Its typesetter shapes text with HarfBuzz, breaks lines with the Knuth–Plass algorithm, and draws formulas, tables, images, and highlighted code straight into the PDF.

    - Page-local footnote blocks are inserted near the reference instead of being collected as document-end endnotes.
    - Multiline footnotes are supported.
    - Markdown inside footnotes is preserved.
    - Inline code like `@page`, `$x$`, and `[^id]` remains readable when it is written inside backticks.

# Final Publishing Checklist

Before publishing an important PDF, check the following items:

- [x] Cover title, subtitle, author, date, and metadata.
- [x] Language and document direction.
- [x] Table of contents depth and labels.
- [x] Pages containing formulas.
- [x] Pages containing code blocks and inline code.
- [x] Pages containing local images.
- [x] Tables that span wide content.
- [x] Footnotes and links.
- [x] Footer numbering after the cover.
- [ ] Final visual review in a PDF viewer.
- [ ] Release checklist completed when publishing a tagged version: `docs/RELEASE.md`.

## The desktop library

Click the Mardas Folio mark to return to the library while keeping your editor tabs. Hover over **New document** or focus the plus and press the down arrow. Once the shelf is scrolled past **New document**, a round plus waits in the corner and opens the same choices on a quarter circle. Choose a book, document, note, résumé or article. A book opens the project creation form. Reports and articles start in Markdown, notes use plain text, and a résumé uses JSON. Type the name and professional title on the résumé itself. Choose **Add contact** to insert an optional detail. Save writes the changes to the file.

**Open files** opens existing documents in the editor without putting them on the shelf; documents you start in Folio join it on their own. To keep an opened document in the library, use the bookmark button at the top of the editor or **Document actions → Add to library…**, choose its type and appearance, and confirm. The bookmark fills in while the document is on the shelf. The same button changes its appearance or removes it from the library, and the **Document actions** menu also offers **Remove from library**. On the shelf, **Remove from Library only** keeps the original and offers Undo. **Delete source file** permanently deletes the file after a second confirmation. For books, this deletes the project folder, including its chapters and assets. A Markdown file with `document_type: article` appears as an article. A résumé needs a JSON `basics` object with a recognized text field. Use **Edit appearance** on an item to choose its cover, attachment or paper. Scroll to **On the shelf** for the library title and visibility. On a note, choose tape for kraft paper, a paper color for sticky notes, or a pin color for cotton paper. Use the arrow keys to compare options in each group. Reset appearance restores the default model, including the bound booklet for an article. Undo restores items removed together. Click the preview object to inspect its other pose. Save applies these choices to the library. Edit the source to change the document title itself. Manual order supports the drag handle, arrow keys and one-position buttons for saved items. Remove from library and Undo operate on the shelf. If a source has moved, use **Locate source** after opening its shelf item. Choose Persian in Settings to switch the interface to RTL.
