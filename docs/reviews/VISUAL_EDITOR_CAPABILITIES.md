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
| MathJax AMS · matrix variants, determinants and cell properties | Verified | Verified | Verified | Verified | Matrix import, cell navigation and resizing in both locales, with tests for the named matrix models. |
| MathJax AMS and mathtools · cases, aligned, gathered, split and stacked limits | Partial | Partial | Partial | Verified | Grid round trips and renderer check. Add starred cases, alignedat and opt-in row spacing. |
| MathJax base/AMS · array alignment and vertical rules | Verified | Verified | Verified | Verified | Bounded left, center and right column specs and rules. Locale browser tests change alignment from the selected cell. Custom preambles stay in source. |
| MathJax base/AMS · custom array preambles and document equation tags | Missing | Missing | Partial | Partial | Source retained. Arbitrary preambles and document-level numbering and references need contextual models. |
| MathJax base, AMS and braket · paired delimiters, arrows, accents and bra-ket | Partial | Partial | Partial | Verified | Structured fences, arrows, accents and bra-ket examples render. Independent end delimiters now round-trip. Middle delimiters and the full arrow repertoire remain. |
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

The applicable inventory has 17 groups. Visual creation and editing are verified for 7, partial for 6, and missing for 4. The Mermaid portion has 3 verified and 1 partial group. The MathJax portion has 4 verified, 5 partial and 4 missing groups. Source preservation and diagram templates do not upgrade an unsupported feature to verified.

### Previous editor baseline and runtime configuration

- The runtime package probe confirmed MathJax 3.2.1 on both paths. The additional PDF packages are require, action, amscd, bbox, bussproofs, cases, centernot, colortbl, empheq, enclose, extpfeil, gensymb, html, mhchem, upgreek, unicode, configmacros, tagformat and textcomp. Packages such as noerrors and noundefined handle rendering state and are not user tools.
- The 277 representative palette, limit-placement and macro cases rendered with both configured package sets using the bundled asset in Chromium. The editor expands its modelled macros for preview so cancelled drafts cannot write definitions into the shared renderer. [MathJax 3.2 reset behavior](https://docs.mathjax.org/en/v3.2/web/typeset.html#resetting-automatic-equation-numbering)
- The desktop Node suite passed all 403 tests. The editor browser scenario passed in English and Persian, including invalid imports, retained previews, document undo, nested fraction/roots, matrix editing, flowchart import and duplication, and an 860 × 660 dark-theme check with keyboard focus restoration.
- The focused Python run had 117 passes and 1 skip. Three desktop contract checks also failed against the initial revision 4c91f0e. They assert older source shapes for CodeMirror language setup, preview dispatch, and callout definitions.
- Both guides were updated and rendered through the real CLI PDF path. The English output has 60 pages and the Persian output has 57. Visual checks covered the equations and both Mermaid samples on PDF pages 23 and 27 in English and 21 and 25 in Persian.

### Previous Trial installation

- The native x86-64 Windows release build used the existing Trial Tauri override and locally staged SDK. The final frontend verifier and deterministic CodeMirror bundle check passed. The bundle SHA-256 is dbcba4d48dbd45034a9422b383523cb24ad8787233d92308c5cfb7eb6d32d078.
- The in-place shell update at `%USERPROFILE%\\Programs\\Mardas Folio Trial\\mardas-folio.exe` retained the identifier `io.github.mragetsars.mardas-folio.trial` and the existing `.local-data` profile. The installed shell SHA-256 is e85b760836c8b209707f15b7e879e8d07f8382617cb66f1d02a5840d0febb6bb. Sidecar, Stable and both shortcut hashes matched before and after.
- Actual WebView2 smoke on the installed executable verified nested MathJax edit and Apply, invalid Mermaid import recovery, duplication, draft undo/redo, and insertion of a second decision flowchart while preserving the first fence. The installed sidecar produced a three-page PDF and the extracted text contains both updated graphs.
- In-place build staging already contained the user's pre-existing preview and export work. The Trial update retained that source pairing with its installed engine. Commit staging was restricted to this mission's files.
- Logs for Linux validation and build are in the source tree under `build/local-containment/editor-qa`. Native logs, screenshots, diagnostic PDF and the rollback executable are in the Trial installation under `local-qa/visual-editors`. The smoke run used the Trial's local temporary directory, WebView2 profile and library. Its identifier-specific AppData folders were absent after the run.

### Previous validation commands

- `node apps/desktop/scripts/build-editor.mjs --check` and `node scripts/test.mjs` from `apps/desktop` verified the frontend bundle and ran the Node contracts.
- `MARDAS_BROWSER_TESTS=1 .venv/bin/python -m pytest -q tests/browser/test_geist_document.py` exercised the real frontend in Chromium.
- `.venv/bin/python -m pytest -q tests/desktop/test_desktop_app.py tests/engine/test_markdown_feature_completeness.py tests/engine/test_renderer_options.py tests/tooling/test_documentation_integrity.py` checked the surrounding contracts.
- `python -m mardas_folio.cli` rendered both guides with the modern style, amber palette and light mode. `pdftoppm` and `pdftotext` were used on PDF output.
- `cargo tauri build --target x86_64-pc-windows-msvc --no-bundle --config <Trial override> -- --locked` built the Windows shell. `scripts/verify_desktop_frontend.py` verified its staged assets.

## Interaction redesign and release gate

- The installed baseline was reproduced against the English guide, including its integral and 14-node flowchart. A recurring problem was that editing a single component exposed the underlying equation tree. Diagram editing put a second scrolling form inside the document.
- The equation workspace projects the existing model into notation with editable operands, superscripts, subscripts, fractions, roots and matrices. Common tools sit next to Undo and Redo, with the full catalog behind a searchable disclosure. Selecting a rendered structure offers only its relevant settings. The prior exact-source logic and MathJax validation remain in the Apply path. MathJax comparison is optional. Clicking a matrix cell preserves its caret while the inspector updates.
- MathLive demonstrates in-place keyboard navigation and a math-specific selection model. Replacing the input engine would require proving serialization for this project's imported formulas, isolated macros, package settings and offline distribution. The local expression projection provides the main interactions with the existing model and no extra runtime dependency. Selection across arbitrary disjoint slots and fidelity for some specialist notation remain partial. [MathLive mathfield](https://mathlive.io/mathfield/)
- The document now shows the diagram and a compact Edit action. The dedicated workspace provides a scrollable, zoomable canvas with persistent actions, a selection-only inspector and searchable elements. Pan, Fit and 1:1 affect the view. Direction, nodes, endpoints, connector types and labels are serialized through the existing flowchart model. Unrecognized diagrams open their retained source. The layout uses the project's Geist tokens and native dialog focus. [Geist modal](https://vercel.com/geist/modal) · [draw.io editor](https://www.drawio.com/docs/manual/editor/)
- In both workspaces, Apply is one document transaction, while Undo and Redo before Apply affect the draft. Cancel, Close and Escape discard the draft and return focus to the document control. While the modal is open, its document tab is inert. The first Escape when connecting diagram nodes cancels connection mode.

### Acceptance evidence

| Workflow | Evidence |
|---|---|
| Formula creation and direct edit | Browser scenarios cover basic and nested fractions, power replacement, paired integral bounds through Tab, matrix navigation and 3 × 3 resizing, array alignment, import, exact document undo, and retained render after invalid TeX. |
| Flowchart creation and change | Browser scenarios cover the dedicated modal, document height preservation, creation from an empty template, node creation and shape change, node double-click, editable edge label, keyboard connection, source round-trip, duplicate, Undo and Cancel. |
| Large flowchart | The browser specimen has 50 nodes and 70 connections. Search finds the last node, zoom changes the view, drag pans the canvas, Fit returns to the whole diagram, and a render keeps editor focus. |
| Preservation | The published math and SVG engines are unchanged. Unmodeled source and unmodified imports retain their original text. Apply and Cancel are exercised against actual document contents. |
| Human usability and release | **Not verified** for independent novice users. **Not ready** for Stable because this gate and the remaining visual capability gaps are open. |

Linux checks use the project venv and the contained `build/local-containment/editor-ux` directory. Node contracts run with `node scripts/test.mjs` from `apps/desktop`. Browser acceptance runs with `MARDAS_BROWSER_TESTS=1 .venv/bin/python -m pytest -q tests/browser/test_geist_document.py`. The concurrent full PDF Chromium launcher returned SIGTRAP once; the same CLI succeeded with the shared headless-shell binary and the contained XDG directories.

### Final Trial verification

- The 404-test Node suite and both browser acceptance scenarios passed. Browser scenarios used English and Persian, light and dark surfaces, 75% document text scaling, and a 1.25 device-scale factor in the Persian scenario. The prior Python suite still reports 117 passes, 1 skip and the same 3 baseline-only desktop source contract failures.
- The installed Windows Trial was used with the full copies of both guides. The squared term in each guide integral was selected directly and changed to a cube. Both guide diagrams had 14 nodes and 15 connections. A double-click opened the selected node label, and the edited diagram retained focus after rendering. Rename to visible preview took 0.396 seconds in English and 0.406 seconds in Persian, including automation polling. These are observations on one workstation.
- A 50-node, 70-connection variant was used in the installed Trial at an 840 × 640 WebView viewport. The import-to-canvas interval was 0.192 seconds including automation polling. Search, 1:1, 125% canvas zoom, drag pan, Fit, visible footer and Cancel passed. Windows DPI switching was not exercised.
- Both modified copies were saved, closed and reopened in the installed application. Its sidecar exported 60 English and 58 Persian pages. The edited exponent was visually checked on PDF pages 23 and 21. The edited node labels were found on pages 28 and 26. The CLI also rendered the unedited samples in the updated guides into 61 English and 58 Persian pages with its selected preset.
- Before screenshots are kept in the Trial evidence directory under local-qa/editor-ux/baseline. After screenshots, guide copies and native logs are under local-qa/editor-ux/verified. The originals were checked against their pre-test hashes.
- The Windows shell was built and swapped atomically in the existing Trial installation, using its identifier and local profile. Its SHA-256 is ad9257f47674fb83be303e1816fef0c42456588d443b8319e980bc4c1e6a8530. The deterministic frontend bundle digest is a0e171ccd0645cae0c631aae1696fb2f93e5e407acbdf7f65280be3b8c88d44f. The installed engine, Stable and both shortcuts passed before/after hash checks. The known AppData folders for the Trial identifier were absent.

## Trial UX polish

The editable equation view uses the bundled MathJax TeX font faces for letters, operators and numerals. It keeps the shared HTML slot model and typesets reusable references with MathJax. Formula comparison remains available for specialist spacing and layout. The editing surface follows the content up to a scroll limit, and the independent equation zoom, toolbar and footer remain accessible when the catalog or auxiliary panels are open.

The diagram workspace keeps the flowchart model and selected-element properties. The additions include a contextual connected node, visual shape choices, label editing near the clicked node or connection, and a larger connection hit area. Wheel zoom anchors at the pointer. The selected element anchors button zoom, and source disclosure and ordinary edits preserve the viewport. The separate current-source and import fields distinguish the draft from pending input in both workspaces. The shared discard prompt covers Cancel, Close and Escape, with focus returning to the editor or its document control.

| Workflow | Verified coverage and boundaries |
|---|---|
| Formula construction and import | Nested fractions and radicals, powers, integral bounds, matrices and array alignment use visual slots. Browser tests cover Persian and English search, invalid TeX, matrix navigation, document undo and draft cancellation. The earlier matrix identifies specialist packages, environments and commands with limited visual coverage. |
| Reusable expressions | Bilingual display names round-trip through TeX and survive rename. The zero-argument library previews, inserts and edits expressions in the current equation. Empty definitions and deletion of a referenced definition are rejected. Parameters and document-wide scope remain outside the visual library. |
| Flowchart construction and import | Visual coverage includes the configured flowchart grammar, directions, node shapes, connectors, endpoint edits, labels and flat source interchange. The project renderer provides flowcharts and retains source for other Mermaid families. Style classes, groups and metadata have the boundaries listed above. |
| Focus and data integrity | Both editors use the shared confirmation and a single document change on Apply. Language and theme coverage includes LTR and RTL. Complex selection across unrelated formula slots remains partial. |

The minimum configured desktop window is 840 × 640 logical pixels. The installed WebView2 check exercised both editors at a viewport of 840 × 640 CSS pixels with device ratios of 1, 1.25 and 1.5. Actual Windows display scaling and an independent novice usability session remain unverified.

The Node suite passed 405 tests. Both Chromium interaction scenarios passed after waiting for CodeMirror initialization before the first library action. The Python regression selection returned 117 passed, one skipped and the three existing desktop source-shape failures. CLI rendering produced 59 English PDF pages and 56 Persian PDF pages with the default CLI preset.

The Windows x64 build passed the staged frontend manifest verification. The installed Trial shell digest is b32d7f9bd061de982d41c6fb94644804d5f9c6a1277dec590fe60c567e768833. The deterministic editor bundle digest is 7229064da1f047d78d1618c365faf9f56ddef9c8c81ac6e66088c0a5a4401671. The existing Trial engine, Stable binaries and both shortcuts passed SHA-256 comparison across the in-place update. Build and test logs are under build/local-containment/editor-polish. The install manifest and native captures are under local-qa/editor-polish in the Trial root. User screenshots 776–782 record the earlier equation surface and expanded tools. Screenshots 783–785 record the earlier flowchart and inspectors.

On the installed build, the English guide used the dark interface and the Persian guide used the light RTL interface. Both guide copies accepted the exponent and 14-node, 15-connection diagram changes, saved, reopened and exported. The exported files have 60 English pages and 58 Persian pages. The edited flowchart label was checked in both PDFs. The Windows run built nested inline fractions and radicals, display integrals and matrices, and reusable expressions. A three-row aligned formula kept its toolbar and Apply accessible with local horizontal scrolling and independent zoom. The run also exercised a three-node flowchart from scratch and a 50-node, 70-connection import. It verified wheel zoom at the pointer, pan, preserved zoom after rename, Fit, and cancel with an intact document. Native screenshots and the two PDFs are under local-qa/editor-polish/final.

**Stable release remains pending.** The verified authoring paths are suitable for further Trial feedback. Specialist MathJax features still have coverage gaps, and the independent usability and physical Windows display checks are open.
