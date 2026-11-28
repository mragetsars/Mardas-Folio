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
