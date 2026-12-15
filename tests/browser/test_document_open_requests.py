"""Document activation when a picker or open request outlives its originating tab."""

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.browser


@pytest.fixture
def authoring_page(component_browser, frontend_url):
    with component_browser.new_page(viewport={"width": 1280, "height": 860}) as page:
        page.add_init_script(
            """
            localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true, autoPreview: false}));
            const first = '/fixtures/first.md';
            const second = '/fixtures/second.md';
            globalThis.reads = [];
            function documentResult(path) {
                const name = path.split('/').at(-1).replace('.md', '');
                return {path, kind: 'markdown', content: '# ' + name, revision: name};
            }
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'take_launch_files') return [first, second];
                if (command === 'pick_markdown_files')
                  return new Promise((resolve) => { window.finishPicker = resolve; });
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'system.capabilities') return {methods: []};
                if (args.method === 'document.read') {
                  const {path} = args.params;
                  reads.push(path);
                  if (path.endsWith('/shared.md')) {
                    await new Promise(resolve => { window.releaseSharedRead = resolve; });
                  }
                  return documentResult(path);
                }
                return {};
              }},
              event: {listen: async (event, callback) => {
                if (event === 'desktop-open-files') window.openFromDesktop = callback;
                return () => {};
              }}
            };
            """
        )
        page.goto(frontend_url)
        expect(page.locator("#markdown-editor")).to_have_value("# second")
        yield page


def test_a_late_file_picker_does_not_replace_a_newer_tab_activation(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    page.locator(".cm-content").press("Control+o")
    page.wait_for_function("() => Boolean(window.finishPicker)")
    tabs = page.locator("#document-tabs .document-tab[data-document-id]")
    tabs.get_by_role("tab", name="first", exact=False).click()
    expect(editor).to_have_value("# first")
    page.evaluate(
        """async () => {
            finishPicker(['/fixtures/late.md']);
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    assert "/fixtures/late.md" not in page.evaluate("reads")
    expect(tabs).to_have_count(2)
    expect(editor).to_have_value("# first")


def test_simultaneous_open_requests_share_a_read_and_create_one_tab(authoring_page):
    page = authoring_page
    page.evaluate(
        """() => {
            const event = {payload: ['/fixtures/shared.md']};
            window.finished = Promise.all([openFromDesktop(event), openFromDesktop(event)]);
        }"""
    )
    page.wait_for_function("() => Boolean(window.releaseSharedRead)")
    page.evaluate("async () => { releaseSharedRead(); await finished; }")
    tabs = page.locator("#document-tabs .document-tab[data-document-id]")
    expect(tabs).to_have_count(3)
    expect(page.locator("#markdown-editor")).to_have_value("# shared")
    assert page.evaluate("reads.filter(path => path.endsWith('/shared.md'))") == [
        "/fixtures/shared.md"
    ]
