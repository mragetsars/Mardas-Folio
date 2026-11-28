# Visual editor capability matrix

## Engine baseline and decisions

- MathJax 3.2.1 is bundled as `tex-svg-full.js`. Desktop preview explicitly enables base, AMS, newcommand, noerrors, noundefined, boldsymbol, braket, cancel, color, mathtools, textmacros and verb. The PDF component uses its full-component defaults plus AMS, noerrors and noundefined. The desktop excludes runtime package loading and active HTML commands. [MathJax input components](https://docs.mathjax.org/en/v3.2/web/components/input.html) · [MathJax package index](https://docs.mathjax.org/en/v3.2/input/tex/extensions/index.html)
- Mermaid fences are handled by the repository's Python renderer in `src/mardas_folio/mermaid.py`. There is no Mermaid.js package. It parses one diagram family, flowchart/graph, and emits deterministic SVG for both desktop and PDF. The official syntax reference identifies syntax to keep intact when it falls outside that subset. [Mermaid flowcharts](https://mermaid.js.org/syntax/flowchart.html)
- MathLive demonstrates focused insertion slots and discoverable symbol groups. The app can use its existing MathJax preview with a bounded TeX model and avoid shipping another renderer or normalizing unknown TeX through a second engine. Reuse the existing CodeMirror transaction and Geist dialog, form, spacing and focus roles. [MathLive virtual keyboard](https://mathlive.io/mathlive/guides/virtual-keyboard/) · [Geist input](https://vercel.com/geist/input)

## Baseline

| Family | Baseline create / edit | Import / export at baseline | Constraint |
|---|---|---|---|
| MathJax · fractions, square roots, scripts, sum, integral | Partial / Missing | Partial / Verified | Six snippets inserted into a TeX field. Nested arguments required typing TeX. |
| MathJax · symbols, Greek, operators, functions | Partial / Missing | Partial / Verified | Seven character buttons. |
| MathJax · matrices, arrays, cases, alignment, multiline | Missing / Missing | Partial / Verified | Source only. |
| MathJax · accents, arrows, delimiters, sets, logic, statistics | Partial / Missing | Partial / Verified | Source plus a few character buttons. |
| MathJax · text, font, color, spacing, semantic labels | Missing / Missing | Partial / Verified | Source only. |
| MathJax · macros, package-specific commands, environments | Missing / Missing | Partial / Verified | Source only where the configured renderer supports them. |
| Mermaid · directions, nodes and shapes, connectors and labels | Partial / Partial | Partial / Partial | One insertion example, visual panel for a strict subset, no separate import or copy. |
| Mermaid · comments, semicolons, chained links | Missing / Partial | Partial / Partial | Reader rejected comments/semicolons and expanded chains. |
| Mermaid · groups, custom styles, URLs, diagram metadata | N/A | N/A | Existing SVG engine ignores these controls. |
| Mermaid · other diagram families | N/A | N/A | Existing renderer only renders flowcharts; Markdown retains source fences. |

`Verified` requires executable evidence. `Partial` means a restricted workflow or an incomplete verification scope. `Missing` means there is no applicable workflow. `Blocked` requires a concrete dependency. `N/A` means outside the configured renderer or outside document authoring. Preserving unsupported source does not count as a visual workflow.

## Implementation sequence

1. Establish the baseline and inventory renderer boundaries.
2. Share bounded draft history between the editors where undo behavior is identical. Keep rendering and draft validation local to each editor.
3. Build recursive formula slots and a capability catalog, with exact source preservation where a safe structural import is unavailable.
4. Extend the flowchart model and retain the existing canvas selection and native renderer. Add draft history and source interchange.
5. Exercise both editor entry points, verify both guides and PDF, then build and test the existing Trial installation.

## Verified scope and remaining coverage

The table covers applicable authoring families, including features that the current editor still leaves in source. Each row counts once. A verified workflow has a model or interaction test and a compatible renderer. A partial workflow conservatively preserves out-of-grammar content. Unsupported Mermaid renderer features and engine-only switches are outside the applicable count.

| Feature and configured renderer | Create | Edit | Import | Export | Evidence and remaining work |
|---|---|---|---|---|---|
| MathJax base and AMS · nested fractions, indexed roots, powers and subscripts | Verified | Verified | Verified | Verified | Structural round trips, browser insertion and nested slots. |
| MathJax base and AMS · calculus operators, function names, lower and upper slots | Partial | Partial | Partial | Verified | Integral, sum, product and limit placement render. Complete the less common commands and semantic function templates. |
| MathJax base and AMS · Greek, relations, sets, logic and statistics | Partial | Partial | Partial | Verified | Searchable symbol catalog renders. Complete the AMS symbol repertoire and dedicated statistics structures. |
| MathJax AMS · matrix variants, determinants and cell properties | Verified | Verified | Verified | Verified | Matrix import and row edit in both locales; tests cover matrix models. Plain arrays with free column specifications remain a separate row. |
| MathJax AMS and mathtools · cases, aligned, gathered, split and stacked limits | Partial | Partial | Partial | Verified | Grid round trips and renderer check. Add starred cases, alignedat and opt-in row spacing. |
| MathJax base/AMS · array preambles, alignment specifications and equation tags | Missing | Missing | Partial | Partial | Source retained. Column specs and document-level numbering/references need contextual models. |
| MathJax base, AMS and braket · paired delimiters, arrows, accents and bra-ket | Partial | Partial | Partial | Verified | Structured fences, arrows, accents and bra-ket examples render. Independent and middle delimiters and the full arrow repertoire remain. |
| MathJax boldsymbol, color, textmacros, mathtools and cancel · formatting, spacing, textual labels and cancellation | Partial | Partial | Partial | Verified | Standard fonts, text, named color, spacing, overlays and cancellation tested. Nested text macros, arbitrary lengths and color models need additional fields. |
| MathJax newcommand · same-equation zero-argument reusable expressions | Verified | Verified | Verified | Verified | Prefixed definitions, rename and reference preservation, expansion bounds, SVG/PDF configuration probe. |
| MathJax newcommand · arguments, defaults, redefinitions, document-scope definitions and custom environments | Missing | Missing | Partial | Partial | Original syntax remains in the document. MathJax 3.2.1 retains definitions across texReset, so unknown definitions are excluded from live draft processing. A separate renderer scope and richer model are required. |
| MathJax verb, less common base commands and special equation environments | Missing | Missing | Partial | Partial | Source remains available. Verbatim and additional environments need token rules for literal content and package-specific fields. |
| PDF-only MathJax packages and preview parity | Missing | Missing | Partial | Partial | PDF enables extra authoring packages, including amscd, bussproofs, mhchem, empheq, enclose, colortbl and extpfeil. They need separately scoped desktop rendering and semantic controls. |
| Mermaid flowchart · orientation and starting templates | Verified | Verified | Verified | Verified | Four layout directions including the TB alias; three starters; round trips in both locales. |
| Mermaid flowchart · nodes, stable IDs, labels, shapes and duplication | Verified | Verified | Verified | Verified | Shape serialization and browser tests. The two legacy parallelogram delimiters share an SVG shape in the renderer. |
| Mermaid flowchart · links, branching, labels and endpoints | Verified | Verified | Verified | Verified | Branches, connector styles and labels; canvas selection and keyboard properties. |
| Mermaid flowchart · basic chains, semicolons and comments | Partial | Partial | Partial | Verified | Canonical form retains comment text. Source is exact until a visual edit. Complex labelled or compact chains stay in source due to parser differences. |
| Mermaid flowchart · groups, CSS/style/class, themes, links and accessibility metadata | N/A | N/A | Partial | Partial | The offline SVG renderer skips these controls. The original fence remains available in Markdown and the source disclosure. |
| Other Mermaid families | N/A | N/A | Partial | Partial | Sequence, gantt, state, class, ER, journey, pie, gitgraph, mindmap, timeline, requirement, C4, quadrant, sankey, XY, block, packet, kanban, architecture, radar and newer official types have no configured renderer. Markdown preserves the fence. |
| Engine-level extension loading and active UI or HTML settings | N/A | N/A | Partial | Partial | The desktop preview has an explicit offline allowlist. No controls expose package loading or active markup. |

The applicable inventory has 16 groups. Visual creation and editing are verified for 6, partial for 6, and missing for 4. The Mermaid portion has 3 verified and 1 partial group. The MathJax portion has 3 verified, 5 partial and 4 missing groups. Source preservation and diagram templates do not upgrade an unsupported feature to verified.

### Runtime configuration and evidence

- The runtime package probe confirmed MathJax 3.2.1 on both paths. The additional PDF packages are require, action, amscd, bbox, bussproofs, cases, centernot, colortbl, empheq, enclose, extpfeil, gensymb, html, mhchem, upgreek, unicode, configmacros, tagformat and textcomp. Packages such as noerrors and noundefined handle rendering state and are not user tools.
- The 277 representative palette, limit-placement and macro cases rendered with both configured package sets using the bundled asset in Chromium. The editor expands its modelled macros for preview so cancelled drafts cannot write definitions into the shared renderer. [MathJax 3.2 reset behavior](https://docs.mathjax.org/en/v3.2/web/typeset.html#resetting-automatic-equation-numbering)
- The desktop Node suite passed all 403 tests. The editor browser scenario passed in English and Persian, including invalid imports, retained previews, document undo, nested fraction/roots, matrix editing, flowchart import and duplication, and an 860 × 660 dark-theme check with keyboard focus restoration.
- The focused Python run had 117 passes and 1 skip. Three desktop contract checks also failed against the initial revision 4c91f0e. They assert older source shapes for CodeMirror language setup, preview dispatch, and callout definitions.
- Both guides were updated and rendered through the real CLI PDF path. The English output has 60 pages and the Persian output has 57. Visual checks covered the equations and both Mermaid samples on PDF pages 23 and 27 in English and 21 and 25 in Persian.

### Build and Trial installation

- The native x86-64 Windows release build used the existing Trial Tauri override and locally staged SDK. The final frontend verifier and deterministic CodeMirror bundle check passed. The bundle SHA-256 is dbcba4d48dbd45034a9422b383523cb24ad8787233d92308c5cfb7eb6d32d078.
- The in-place shell update at \`%USERPROFILE%\\Programs\\Mardas Folio Trial\\mardas-folio.exe\` retained the identifier \`io.github.mragetsars.mardas-folio.trial\` and the existing \`.local-data\` profile. The installed shell SHA-256 is e85b760836c8b209707f15b7e879e8d07f8382617cb66f1d02a5840d0febb6bb. Sidecar, Stable and both shortcut hashes matched before and after.
- Actual WebView2 smoke on the installed executable verified nested MathJax edit and Apply, invalid Mermaid import recovery, duplication, draft undo/redo, and insertion of a second decision flowchart while preserving the first fence. The installed sidecar produced a three-page PDF and the extracted text contains both updated graphs.
- In-place build staging already contained the user's pre-existing preview and export work. The Trial update retained that source pairing with its installed engine. Commit staging was restricted to this mission's files.
- Logs for Linux validation and build are in the source tree under \`build/local-containment/editor-qa\`. Native logs, screenshots, diagnostic PDF and the rollback executable are in the Trial installation under \`local-qa/visual-editors\`. The smoke run used the Trial's local temporary directory, WebView2 profile and library. Its identifier-specific AppData folders were absent after the run.

### Commands used

- \`node apps/desktop/scripts/build-editor.mjs --check\` and \`node scripts/test.mjs\` from \`apps/desktop\` verified the frontend bundle and ran the Node contracts.
- \`MARDAS_BROWSER_TESTS=1 .venv/bin/python -m pytest -q tests/browser/test_geist_document.py\` exercised the real frontend in Chromium.
- \`.venv/bin/python -m pytest -q tests/desktop/test_desktop_app.py tests/engine/test_markdown_feature_completeness.py tests/engine/test_renderer_options.py tests/tooling/test_documentation_integrity.py\` checked the surrounding contracts.
- \`python -m mardas_folio.cli\` rendered both guides with the modern style, amber palette and light mode. \`pdftoppm\` and \`pdftotext\` were used on PDF output.
- \`cargo tauri build --target x86_64-pc-windows-msvc --no-bundle --config <Trial override> -- --locked\` built the Windows shell. \`scripts/verify_desktop_frontend.py\` verified its staged assets.
