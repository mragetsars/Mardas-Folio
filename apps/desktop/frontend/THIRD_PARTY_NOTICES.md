# Mardas Folio desktop third-party notices

The native desktop editor bundles CodeMirror 6 and its transitive Lezer modules for offline use.
CodeMirror, Lezer, and their bundled modules are Copyright (C) 2018-2026 by Marijn
Haverbeke and others, and are distributed under the MIT License.

Build tooling uses esbuild under the MIT License. esbuild is not required at runtime and is
not included in the installed application.

Exact direct and transitive versions are recorded in `apps/desktop/package-lock.json`.
The generated runtime bundle is `frontend/js/vendor/codemirror-editor.bundle.mjs`.

The desktop frontend bundles the unmodified Geist Sans and Geist Mono variable
WOFF2 files from Vercel's [Geist 1.9.2 package](https://www.npmjs.com/package/geist/v/1.9.2)
for offline display. They are distributed under the SIL Open Font License 1.1
with the original copyright notice in `assets/fonts/Geist/OFL.txt`.

The desktop build also copies the publisher's vendored MathJax 3 browser component
from `src/mardas_folio/assets/mathjax/tex-svg-full.js` for offline preview rendering.
MathJax is distributed under the Apache License 2.0; its project and notice are at
https://www.mathjax.org/ and `js/vendor/mathjax/NOTICE.md` in the built frontend.
The editable equation view also bundles the unmodified Main Regular and Math Italic
WOFF fonts from the [MathJax 3.2.1 package](https://www.npmjs.com/package/mathjax/v/3.2.1).
The included Apache License 2.0 is in `assets/fonts/MathJax/LICENSE`.

The desktop copy contains a guarded compatibility patch in
`scripts/prepare_preview_mathjax.py`: ten class prototype `toString` assignments
explicitly create their own writable property before assignment so MathJax runs
with Tauri's frozen `Object.prototype`. The publisher's original asset is unchanged.

CodeMirror includes build-time compatibility patches. `@codemirror/view` is patched as the bundle is
built, by `apps/desktop/scripts/codemirror-bidi-patch.mjs`, to correct selection geometry and
Home/End movement on mixed-direction lines, Unicode classification of printable General
Punctuation and neutral Spacing Modifier Letters (including IPA stress marks), and selection
continuation bounds inside the writing margins. The guarded patch
modifies four internal functions and is documented in full at that path.

The legacy C-like and SQL lexers build keyword maps with own properties so they work with
Tauri's frozen object prototype. The guarded patch is in the editor build script.

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
