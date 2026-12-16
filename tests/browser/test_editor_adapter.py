"""Shared behavior of the rich editor and the native textarea fallback."""

import pytest

pytestmark = pytest.mark.browser

MARKUP = """<!doctype html><meta charset="utf-8">
<style>
  textarea, .cm-editor { width: 220px; height: 85px; }
  textarea { white-space: pre; }
  .cm-scroller { overflow: auto; }
</style>
<textarea id="source"></textarea>
<div id="viewport"><div id="tile"></div></div>
"""


@pytest.mark.parametrize("kind", ["textarea", "codemirror"])
def test_editor_adapter_retains_document_selection_and_controls_edits(
    component_browser, frontend_url, kind
):
    with component_browser.new_page() as page:
        page.route(
            "**/__adapter.html", lambda route: route.fulfill(body=MARKUP, content_type="text/html")
        )
        page.goto(f"{frontend_url}/__adapter.html")
        result = page.evaluate(
            """async (kind) => {
                const { createEditorAdapter } = await import('/js/features/documents/editor-adapter.mjs');
                const { createCodeMirrorEditorAdapter } = await import('/js/vendor/codemirror-editor.bundle.mjs');
                const create = kind === 'codemirror' ? createCodeMirrorEditorAdapter : createEditorAdapter;
                let changes = 0;
                const editor = create(document.querySelector('#source'), { onChange: () => { changes++; } });
                editor.retainDocuments(['a', 'b']);
                editor.setDocument('a', 'Alpha فارسی', { initialSelection: 2 });
                const initialOffset = editor.selectionStart;
                editor.setSelectionRange(2, 6, 'backward');
                editor.setDocument('b', 'Beta');
                editor.setDocument('a', 'Alpha فارسی');
                const selection = [editor.selectionStart, editor.selectionEnd, editor.selectionDirection];
                editor.focus();
                const focused = document.activeElement === editor.element;
                editor.setReadOnly(true);
                const rejected = editor.replaceRange(0, 5, 'blocked');
                editor.setReadOnly(false);
                const accepted = editor.replaceRange(0, 5, 'Gamma');
                const text = editor.value;
                editor.destroy();
                document.querySelector('#source').dispatchEvent(new Event('input'));
                return { initialOffset, selection, focused, rejected, accepted, text, changes };
            }""",
            kind,
        )
        assert result == {
            "initialOffset": 2,
            "selection": [2, 6, "backward"],
            "focused": True,
            "rejected": False,
            "accepted": True,
            "text": "Gamma فارسی",
            "changes": 1,
        }


@pytest.mark.parametrize("kind", ["textarea", "codemirror"])
def test_sheet_editor_remount_restores_the_backward_selection_and_scroll(
    component_browser, frontend_url, kind
):
    with component_browser.new_page() as page:
        page.route(
            "**/__adapter.html", lambda route: route.fulfill(body=MARKUP, content_type="text/html")
        )
        page.goto(f"{frontend_url}/__adapter.html")
        result = page.evaluate(
            r"""async (kind) => {
                const { createSheetEditors } = await import('/js/features/documents/sheet-cell-editors.mjs');
                const { createCodeMirrorEditorAdapter } = await import('/js/vendor/codemirror-editor.bundle.mjs');
                const frame = () => new Promise(requestAnimationFrame);
                const tile = document.querySelector('#tile');
                const caretMap = new Map();
                const item = { id: 'a', markdown: ('line ' + 'x'.repeat(200) + '\n').repeat(30) };
                function surface() {
                    const cells = createSheetEditors({
                        viewport: document.querySelector('#viewport'),
                        cellEditor(textarea, opts) {
                            if (kind === 'textarea') return null;
                            const editor = createCodeMirrorEditorAdapter(textarea, opts);
                            editor.setTextPresentation({ wrap: false, prompt: opts.placeholder });
                            return editor;
                        },
                        writable: true,
                        t: (key) => key,
                        locale: 'en',
                        carets: caretMap,
                        update: () => true,
                        activate: () => true,
                    });
                    cells.register(item, tile, 'Cell A');
                    const record = cells.get(tile);
                    return [cells, record.adapter || record.markdown, record.adapter?.element || record.markdown];
                }

                const [first, editor] = surface();
                editor.setSelectionRange(2, 6, 'backward');
                await frame();
                await frame();
                editor.scrollTop = 45;
                editor.scrollLeft = 64;
                first.destroy();
                const stored = caretMap.get('a');
                const [second, restored, focusable] = surface();
                await frame();
                await frame();
                const selection = [restored.selectionStart, restored.selectionEnd, restored.selectionDirection];
                const tabIndex = focusable.tabIndex;
                const scroll = [restored.scrollTop, restored.scrollLeft];
                second.destroy();
                return { stored, selection, scroll, tabIndex };
            }""",
            kind,
        )
        assert result["stored"]["direction"] == "backward"
        assert result["stored"]["scroll"] > 0
        assert result["stored"]["left"] > 0
        assert result["selection"] == [2, 6, "backward"]
        assert result["scroll"] == [result["stored"]["scroll"], result["stored"]["left"]]
        assert result["tabIndex"] == -1
