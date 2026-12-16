"""Document activation when a picker or open request outlives its originating tab."""

import re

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
            const first = '/fixtures/alpha/first.md';
            const second = '/fixtures/beta/second.md';
            globalThis.reads = [];
            globalThis.saves = [];
            globalThis.assetImports = [];
            function documentResult(path) {
                const name = path.split('/').at(-1).replace('.md', '');
                return {path, kind: 'markdown', content: '# ' + name, revision: name};
            }
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'take_launch_files') return [first, second];
                if (command === 'pick_markdown_files')
                  return new Promise((resolve) => { window.finishPicker = resolve; });
                if (command === 'pick_document_asset')
                  return new Promise(resolve => { window.finishAssetPicker = resolve; });
                if (args.method === 'document.list_assets') {
                  const {path} = args.params;
                  if (path === window.heldAssetPath) {
                    await new Promise(resolve => { window.releaseAssets = resolve; });
                  }
                  const name = path.split('/').at(-1).replace('.md', '.png');
                  return {assets: [{extension: '.png', name, relative_path: name}]};
                }
                if (args.method === 'document.import_asset') {
                  assetImports.push(args.params);
                  return {name: 'added.png', relative_path: 'added.png', extension: '.png'};
                }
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
                if (args.method === 'validate.document_text') {
                  await new Promise(resolve => { window.releaseValidation = resolve; });
                  return {
                    ok: false,
                    diagnostics: [{
                      code: 'TEST', severity: 'error', line: 1,
                      path: args.params.input_path, message: 'A delayed diagnostic',
                    }],
                  };
                }
                if (args.method === 'document.save') {
                  const call = args.params;
                  saves.push(call);
                  await new Promise(resolve => { window.releaseDocumentSave = resolve; });
                  return {path: call.path, revision: 'r' + saves.length, read_only: false};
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


def test_delayed_save_keeps_newer_content_and_the_other_tab_clean(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    tabs = page.locator("#document-tabs .document-tab[data-document-id]")
    first = tabs.filter(has_text="first")
    second = tabs.filter(has_text="second")
    first.locator(".tab-activate").click()
    expect(editor).to_have_value("# first")
    source = page.locator(".cm-content")
    source.press("Control+End")
    page.keyboard.insert_text(" A")
    save = page.locator("#workspace-save")
    save.click()
    page.wait_for_function(
        "() => saves.length === 1 && typeof window.releaseDocumentSave === 'function'"
    )
    source.press("Control+End")
    page.keyboard.insert_text(" B")
    expect(editor).to_have_value("# first A B")
    second.locator(".tab-activate").click()
    expect(editor).to_have_value("# second")
    page.evaluate("window.releaseDocumentSave()")
    expect(first).to_have_class(re.compile(r"\bdirty\b"))
    expect(second).not_to_have_class(re.compile(r"\bdirty\b"))
    expect(save).to_have_attribute("data-state", "saved")
    expect(editor).to_have_value("# second")

    first.locator(".tab-activate").click()
    expect(editor).to_have_value("# first A B")
    expect(save).to_have_attribute("data-state", "dirty")
    save.click()
    page.wait_for_function("() => saves.length === 2")
    page.evaluate("window.releaseDocumentSave()")
    expect(save).to_have_attribute("data-state", "saved")
    writes = page.evaluate("window.saves")
    assert [item["content"] for item in writes] == ["# first A", "# first A B"]
    assert [item["expected_revision"] for item in writes] == ["first", "r1"]
    assert all(item["path"] == "/fixtures/alpha/first.md" for item in writes)


def show_assets(page):
    if not page.locator("#sidebar-tab-assets").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator("#sidebar-tab-assets").click()


def test_asset_rows_are_bound_to_the_active_document(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    show_assets(page)
    first = page.get_by_role("tab", name="first", exact=False)
    second = page.get_by_role("tab", name="second", exact=False)
    rows = page.locator("#asset-list")
    old = rows.get_by_role("button", name="png second.png")
    expect(old).to_be_visible()
    old.evaluate("button => { window.oldAssetButton = button; }")

    page.evaluate("window.heldAssetPath = '/fixtures/alpha/first.md'")
    first.click()
    expect(editor).to_have_value("# first")
    page.wait_for_function("() => typeof window.releaseAssets === 'function'")
    expect(old).to_have_count(0, timeout=1000)
    page.evaluate("window.oldAssetButton.click()")
    expect(editor).to_have_value("# first")

    page.evaluate("window.releaseAssets()")
    rows.get_by_role("button", name="png first.png").click()
    expect(editor).to_have_value(re.compile(r"!\[first.png\]\(first.png\)"))
    second.click()
    expect(editor).to_have_value("# second")


def test_late_asset_picker_cannot_edit_a_document_after_leaving_its_view(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    show_assets(page)
    page.locator("#import-asset").click()
    page.wait_for_function("() => typeof window.finishAssetPicker === 'function'")
    page.locator('.area-nav [data-area="export"]').click()
    page.evaluate(
        """async () => {
            finishAssetPicker('/fixtures/added.png');
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    assert page.evaluate("assetImports") == []
    page.locator('.area-nav [data-area="workspace"]').click()
    expect(editor).to_have_value("# second")


def test_delayed_validation_does_not_change_the_inspector_after_leaving_workspace(authoring_page):
    page = authoring_page
    page.locator("#document-actions-menu > summary").click()
    page.locator("#workspace-validate").click()
    page.wait_for_function("() => typeof window.releaseValidation === 'function'")
    page.locator('.area-nav [data-area="export"]').click()
    page.evaluate(
        """async () => {
            releaseValidation();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    expect(page.locator("#problem-list")).not_to_contain_text("A delayed diagnostic")
