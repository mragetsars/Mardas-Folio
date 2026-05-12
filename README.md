# Mardas MD2PDF

> Markdown to PDF Converter - Persian/English Typography - RTL/LTR Documents - Professional PDF Publishing

![Language](https://img.shields.io/badge/Language-Python-blue.svg)
![Renderer](https://img.shields.io/badge/Renderer-Playwright%20%2B%20Chromium-green.svg)
![Math](https://img.shields.io/badge/Math-MathJax-purple.svg)
![Status](https://img.shields.io/badge/Status-Active-success.svg)

---

## 📌 Overview

**Mardas MD2PDF** is a professional Markdown-to-PDF converter designed for clean, readable, and visually polished technical documents.

The project is especially focused on documents that contain Persian text, English technical terms, mixed RTL/LTR sentences, tables, mathematical formulas, code blocks, images, links, notes, long academic reports, and software documentation.

The rendering pipeline is intentionally simple and powerful:

```text
Markdown → Typographic HTML → Chromium PDF
```

This pipeline gives the project strong control over typography, print CSS, page margins, syntax highlighting, MathJax formulas, table styling, cover pages, watermarks, and mixed-direction text rendering.

---

## 🎯 Project Objectives

- Convert Markdown files into polished PDF documents.
- Preserve readability for Persian, English, and mixed RTL/LTR paragraphs.
- Render code blocks with language-aware syntax highlighting.
- Support both fenced code blocks and four-space indented code blocks.
- Render tables, task lists, links, images, blockquotes, callouts, footnotes, and page breaks.
- Render inline and display math formulas using vendored MathJax.
- Generate a hierarchical Table of Contents based on Markdown heading levels.
- Generate a real cover page that is not counted in document page numbering.
- Support optional page-flow controls for TOC and top-level headings.
- Support optional text or image watermarks on content pages.
- Provide multiple visual themes for different document styles.
- Keep the command-line interface simple through `mrs-md2pdf`.

---

## ✨ Features

### 📝 Persian and Mixed-Direction Typography

Mardas MD2PDF is designed for documents such as:

```text
این گزارش درباره xv6, system call, kernel, user space و PDF generation است.
```

The document body is RTL by default, while paragraphs, headings, lists, table cells, and captions use direction-aware processing. Code blocks, inline code, paths, commands, formulas, and technical identifiers are kept LTR for readability.

### 📚 Hierarchical Table of Contents

When `--toc` is enabled, the converter reads the Markdown heading structure:

```markdown
# Section 1
## Section 1-1
## Section 1-2
### Section 1-2-1
# Section 2
```

and generates a nested, numbered table of contents such as:

```text
1       Section 1
1-1     Section 1-1
1-2     Section 1-2
1-2-1   Section 1-2-1
2       Section 2
```

The maximum heading depth can be controlled with `--toc-depth`.

### 💻 Code Block Rendering

The converter supports:

- fenced code blocks, such as ```` ```python ````;
- indented code blocks written with four leading spaces;
- automatic conservative language guessing for raw indented blocks;
- monospace fonts for code;
- Pygments-based syntax highlighting.

Supported examples include C, Python, JavaScript, Bash, GDB traces, HTML, and plain text.

### 🧮 Math Rendering

Math formulas can be written inline:

```markdown
Energy is $E = mc^2$.
```

or as display math:

```markdown
$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$
```

MathJax is vendored inside the project, so formulas can be rendered without relying on a CDN.

### 🖼️ Professional Cover Page

By default, Mardas MD2PDF generates a cover page using the bundled Mardas logo, document title, author, date, and summary/description.

The cover page is generated separately from the main document. Therefore:

- the cover has no footer;
- the cover is not counted in page numbering;
- watermarks are not applied to the cover.

Disable the cover:

```bash
mrs-md2pdf input.md -o output.pdf --no-cover
```

Use a custom cover logo:

```bash
mrs-md2pdf input.md -o output.pdf --cover-logo ./assets/logo.png
```

Hide only the logo while keeping the cover:

```bash
mrs-md2pdf input.md -o output.pdf --no-cover-logo
```

### 💧 Watermark Support

Mardas MD2PDF can add a watermark to every content page. The cover page is intentionally excluded.

Text watermark:

```bash
mrs-md2pdf input.md -o output.pdf --watermark "DRAFT"
```

Image watermark:

```bash
mrs-md2pdf input.md -o output.pdf --watermark-image ./Mardas.png
```

Control opacity and size:

```bash
mrs-md2pdf input.md -o output.pdf \
  --watermark-image ./Mardas.png \
  --watermark-opacity 0.05 \
  --watermark-width 95mm
```

---

## 🎨 Themes

Mardas MD2PDF currently ships with two print-oriented themes.

### 1. `modern`

A polished, clean, flat theme for general technical documentation.

```bash
mrs-md2pdf input.md -o output.pdf --toc --theme modern
```

Recommended for:

- software documentation;
- proposals;
- technical reports;
- Markdown documents with tables and code blocks.

### 2. `textbook`

A simple academic theme inspired by Persian course notes and university handouts. It uses a flatter layout, light code blocks, simple callouts, and a minimal footer.

```bash
mrs-md2pdf input.md -o output.pdf --toc --theme textbook
```

Recommended for:

- university reports;
- lecture notes;
- educational PDFs;
- long Persian documents similar to textbook-style outputs.

---

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/mragetsars/Mardas-MD2PDF.git
cd Mardas-MD2PDF
```

### 2. Create a Virtual Environment

```bash
python -m venv .venv
source .venv/bin/activate
```

On Windows PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 3. Install the Project

```bash
pip install -e .
```

For development tools:

```bash
pip install -e .[dev]
```

### 4. Install Chromium for Playwright

```bash
python -m playwright install chromium
```

If Chromium or Google Chrome is already installed on your system, Mardas MD2PDF can usually detect it automatically. You can also pass a custom executable path with `--chromium-path`.

---

## ⚙️ Basic Usage

Convert a Markdown file into a PDF:

```bash
mrs-md2pdf input.md -o output.pdf
```

Generate a hierarchical table of contents:

```bash
mrs-md2pdf input.md -o output.pdf --toc
```

Use the textbook theme:

```bash
mrs-md2pdf input.md -o output.pdf --toc --theme textbook
```

Start the main document after the TOC on a new page:

```bash
mrs-md2pdf input.md -o output.pdf --toc --toc-page-break
```

Start every `#` heading on a fresh page:

```bash
mrs-md2pdf input.md -o output.pdf --h1-page-break
```

A strong book/report-style command:

```bash
mrs-md2pdf input.md \
  -o output.pdf \
  --toc \
  --toc-depth 6 \
  --toc-page-break \
  --h1-page-break \
  --theme textbook
```

Export the intermediate HTML for debugging:

```bash
mrs-md2pdf input.md -o output.pdf --debug-html output.html
```

Use a local font directory:

```bash
mrs-md2pdf input.md -o output.pdf --font-dir ./fonts
```

---

## 🧩 Command-Line Options

| Option | Description | Default |
|:--|:--|:--|
| `input` | Input Markdown file. | Required |
| `-o`, `--output` | Output PDF path. | Input filename with `.pdf` extension |
| `--title` | Override the document title. | First `#` heading or front matter title |
| `--author` | Override author metadata. | Front matter author |
| `--description` | Override summary/description metadata. | Front matter description/summary |
| `--toc` | Generate a hierarchical table of contents. | Disabled |
| `--toc-depth 1..6` | Maximum heading level included in the TOC. | `6` |
| `--toc-page-break` | Force the document body to start on a new page after the TOC. | Disabled |
| `--h1-page-break` | Force each top-level Markdown heading (`#`) to start on a new page. | Disabled |
| `--theme modern\|textbook` | Select the visual PDF theme. | `modern` |
| `--no-cover` | Disable the automatic cover page. | Cover enabled |
| `--cover-logo PATH` | Use a custom logo image on the cover page. | Bundled Mardas logo |
| `--no-cover-logo` | Hide the logo on the cover page. | Logo visible |
| `--watermark TEXT` | Add a text watermark to content pages. | Disabled |
| `--watermark-image PATH` | Add an image watermark to content pages. | Disabled |
| `--watermark-opacity FLOAT` | Set watermark opacity from `0` to `1`. | `0.065` |
| `--watermark-width SIZE` | Set image watermark width, for example `90mm` or `45%`. | `105mm` |
| `--no-header-footer` | Disable PDF footer/page number template. | Footer enabled |
| `--no-mathjax` | Disable MathJax processing. | MathJax enabled |
| `--debug-html` | Write the intermediate HTML file. | Disabled |
| `--page-size` | PDF page size such as `A4` or `Letter`. | `A4` |
| `--margin-top` | Top page margin. | `18mm` |
| `--margin-bottom` | Bottom page margin. | `20mm` |
| `--margin-x` | Left and right page margins. | `16mm` |
| `--font-dir` | Directory containing Vazirmatn font files. | System fonts |
| `--chromium-path` | Custom Chromium/Chrome executable path. | Auto-detect |
| `--timeout-ms` | Browser timeout in milliseconds. | `120000` |
| `--version` | Print the installed version. | - |

---

## 🧾 Front Matter

A Markdown file can start with YAML front matter:

```yaml
---
title: "Operating Systems Lab Report"
author: "mragetsars"
date: "2026-05-12"
summary: "A clean PDF report generated from Markdown."
lang: fa
---
```

These values are used for the PDF title, cover page, and display fields.

---

## 🔤 Fonts

For best Persian typography, install **Vazirmatn** on your system or provide the font files through `--font-dir`.

Supported filenames inside `--font-dir`:

```text
Vazirmatn-Regular.woff2
Vazirmatn[wght].woff2
Vazirmatn-Regular.ttf
Vazirmatn.ttf
Vazirmatn-Bold.woff2
Vazirmatn-Bold.ttf
```

Code blocks use a monospace font stack such as JetBrains Mono, Fira Code, Cascadia Code, Menlo, Consolas, and Liberation Mono.

---

## 📄 Page Breaks

Use the following marker to force a new page:

```markdown
---page---
```

or use raw HTML:

```html
<div class="page-break"></div>
```

For automatic page flow:

```bash
# TOC ends, content starts on the next page
mrs-md2pdf input.md -o output.pdf --toc --toc-page-break

# Each main # heading starts on a new page
mrs-md2pdf input.md -o output.pdf --h1-page-break
```

---

## 📁 Repository Structure

```text
Mardas-MD2PDF/
├── examples/                         # Example Markdown, HTML and PDF outputs
│   ├── fa-en-math-code.md            # Persian/English sample document
│   ├── fa-en-math-code.pdf           # Sample PDF with modern theme
│   └── fa-en-math-code-textbook.pdf  # Sample PDF with textbook theme
├── scripts/                          # Helper scripts
│   └── install_playwright.sh         # Install Chromium for Playwright
├── src/                              # Python package source code
│   └── mardas_md2pdf/
│       ├── __init__.py               # Package version
│       ├── cli.py                    # Command-line interface
│       ├── markdown.py               # Markdown parsing and HTML post-processing
│       ├── renderer.py               # HTML-to-PDF rendering with Chromium
│       └── assets/
│           ├── Mardas.png            # Bundled cover/watermark logo
│           ├── theme.css             # Modern theme
│           ├── theme-textbook.css    # Textbook theme
│           └── mathjax/              # Vendored MathJax asset
├── tests/                            # Unit tests
│   └── test_markdown.py              # Markdown rendering tests
├── pyproject.toml                    # Build system and dependencies
├── LICENSE                           # Project license
└── README.md                         # Project documentation
```

---

## 🧪 Development & Testing

Run the test suite:

```bash
pytest -q
```

Generate a test PDF:

```bash
mrs-md2pdf examples/fa-en-math-code.md \
  -o examples/fa-en-math-code.pdf \
  --toc \
  --theme modern
```

Generate a textbook-style PDF with book-like page flow:

```bash
mrs-md2pdf examples/fa-en-math-code.md \
  -o examples/fa-en-math-code-textbook.pdf \
  --toc \
  --toc-page-break \
  --h1-page-break \
  --theme textbook
```

Generate a PDF with an image watermark:

```bash
mrs-md2pdf examples/fa-en-math-code.md \
  -o examples/fa-en-math-code-watermark.pdf \
  --toc \
  --watermark-image src/mardas_md2pdf/assets/Mardas.png
```

---

## 🛠️ Design Notes

- The body of the document is RTL by default.
- Textual blocks use `dir="auto"` to preserve mixed Persian/English readability.
- Code, inline code, shell commands, file paths, stack traces, and math formulas are forced to LTR.
- Tables are wrapped for stable borders, rounded corners, and clean page rendering.
- Shadows are intentionally disabled to avoid Chromium PDF edge artifacts.
- The Table of Contents is generated from actual Markdown heading levels, not from a flat heading list.
- The cover page is rendered separately, so it has no footer and does not affect content page numbering.
- Watermarks are rendered only on content pages, never on the cover.
- Invalid TeX should not stop the whole PDF generation process.

---

## 🔮 Future Improvements

- Add more themes such as `article`, `book`, and `minimal`.
- Add optional Mermaid diagram rendering.
- Add optional automatic heading numbering inside the document body.
- Add automatic figure and table captions.
- Add export targets for standalone HTML and EPUB.
- Add a visual regression test suite for generated PDFs.

---

## 👤 Author

This project is developed and maintained by:

- **mragetsars** (`@mragetsars`)

---

## 🙏 Acknowledgments

- Built with Python, Pygments, MathJax, Playwright, Chromium, and pypdf.
- Designed for professional Persian/English technical documents.
