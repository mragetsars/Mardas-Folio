# Changelog

All notable changes to Mardas MD2PDF are tracked here.

Pre-1.0 headings identify development milestones. Dates mark their first contributing commits.

## 0.4.0 - 2026-05-23

### Added

- Added progress feedback during PDF export.

### Changed

- Rendered Mermaid flowcharts offline.
- Expanded support for GitHub-style Markdown.

### Fixed

- Hardened display math and page break handling.
- Removed the optional XML parser requirement.
- Corrected manual page breaks and bidirectional footers.
- Kept large Mermaid diagrams within the printable area.
- Restricted local image loading to the document boundary.
- Bounded Studio render payloads.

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
