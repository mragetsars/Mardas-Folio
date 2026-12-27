"""Document activation when a picker or open request outlives its originating tab."""

import re

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.browser


@pytest.mark.parametrize(("locale", "year"), [("en", "2023"), ("fa", "۱۴۰۲")])
def test_recovery_timestamp_uses_the_interface_calendar(
    component_browser, frontend_url, locale, year
):
    with component_browser.new_context(locale="en-US", timezone_id="UTC") as context:
        page = context.new_page()
        page.add_init_script(
            f"""(() => {{
              const path = '/fixtures/recovery.md';
              localStorage.setItem('mardas.desktop.locale', '{locale}');
              localStorage.setItem('mardas.desktop.authoring-recovery.v1', JSON.stringify([{{
                key: 'path:' + path, path, title: 'Recovery',
                content: '# Local recovery', updatedAt: 1700012580000
              }}]));
              globalThis.__TAURI__ = {{
                core: {{invoke: async (command, args={{}}) => {{
                  if (command === 'take_launch_files') return [path];
                  if (args.method === 'document.read')
                    return {{path, kind: 'markdown', revision: 'v1', content: '# Saved'}};
                  if (args.method === 'library.read') return {{items: [], revision: 0}};
                  return {{}};
                }}}},
                event: {{listen: async () => () => {{}}}}
              }};
            }})();"""
        )
        page.goto(frontend_url)
        expect(page.locator("#recovery-modal")).to_be_visible()
        expect(page.locator("#recovery-message")).to_contain_text(year)
        expect(page.locator("#restore-recovery")).to_be_focused()
        page.locator("#restore-recovery").click()
        expect(page.locator("#markdown-editor")).to_have_value("# Local recovery")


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
            globalThis.assetLists = [];
            function documentResult(path) {
                const name = path.split('/').at(-1).replace('.md', '');
                return {path, kind: 'markdown', content: '# ' + name, revision: name};
            }
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'take_launch_files') return [first, second];
                if (command === 'pick_project_directory') return '/fixtures/alpha';
                if (command === 'pick_markdown_output') return '/fixtures/renamed.md';
                if (command === 'allow_document_images' && args.sources.includes('project.png')) {
                  await new Promise(resolve => { window.releaseProjectImage = resolve; });
                  return {};
                }
                if (args.method === 'project.open') {
                  return {project: {path: '/fixtures/alpha', name: 'Alpha project',
                      files: [{path: 'first.md', kind: 'markdown'}]}};
                }
                if (args.method === 'project.read') {
                  return {absolute_path: first, path: 'first.md', kind: 'markdown',
                      revision: 'external', sha256: 'external', read_only: false,
                      content: '# On disk\\n\\n![Project](project.png)'};
                }
                if (command === 'pick_markdown_files')
                  return new Promise((resolve) => { window.finishPicker = resolve; });
                if (command === 'pick_library_files')
                  return new Promise(resolve => { window.finishLibraryPicker = resolve; });
                if (command === 'pick_document_asset')
                  return new Promise(resolve => { window.finishAssetPicker = resolve; });
                if (args.method === 'document.resolve_markdown_link') {
                  await new Promise(resolve => { window.finishLink = resolve; });
                  return {path: '/fixtures/alpha/chapter.md'};
                }
                if (args.method === 'document.list_assets') {
                  const {path} = args.params;
                  assetLists.push(path);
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
                  if (path.endsWith('/unreadable.md')) {
                    await new Promise((resolve, reject) => {
                      window.failRead = () => reject(new Error('Read failed for selected file'));
                    });
                  }
                  if (path.endsWith('/windows.md'))
                    return {...documentResult(path), content: '---\\r\\ntitle: Windows\\r\\n---\\r\\n\\r\\n# Body\\r\\n'};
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


@pytest.mark.parametrize("revision", ["old", None], ids=["external-change", "missing-base"])
def test_recovery_preserves_the_draft_without_overwriting_the_current_file(
    authoring_page, revision
):
    page = authoring_page
    page.evaluate(
        """revision => {
            const path = '/fixtures/recovered.md';
            localStorage.setItem('mardas.desktop.authoring-recovery.v1', JSON.stringify([{
              key: 'path:' + path, path, revision, content: '# Draft', updatedAt: 1000
            }]));
            const invoke = window.__TAURI__.core.invoke;
            window.__TAURI__.core.invoke = async (command, args={}) => {
              if (args.method === 'document.save' && args.params.path === path) {
                saves.push(args.params);
                throw new Error(JSON.stringify({application_code: 'MARDAS-DOCUMENT-CONFLICT'}));
              }
              return invoke(command, args);
            };
            return openFromDesktop({payload: [path]});
        }""",
        revision,
    )
    expect(page.locator("#recovery-message")).to_contain_text("An unsaved draft")
    page.locator("#restore-recovery").click()
    expect(page.locator("#markdown-editor")).to_have_value("# Draft")
    save = page.locator("#workspace-save")
    save.click()
    if revision:
        expect(page.locator("#confirm-modal")).to_be_visible()
        page.locator("#confirm-cancel").click()
        writes = page.evaluate("saves")
        assert len(writes) == 1 and writes[0]["expected_revision"] == revision
        assert not writes[0]["force"]
    else:
        expect(page.locator("#toast-region")).to_contain_text("Use Save As")
        assert page.evaluate("saves") == []
    expect(page.locator("#markdown-editor")).to_have_value("# Draft")
    page.locator("#document-actions-menu > summary").click()
    page.locator("#workspace-save-as").click()
    page.wait_for_function("() => typeof window.releaseDocumentSave === 'function'")
    copy = page.evaluate("saves.at(-1)")
    assert copy["path"] == "/fixtures/renamed.md"
    assert copy["content"] == "# Draft" and copy["expected_revision"] is None
    page.evaluate("releaseDocumentSave()")
    expect(save).to_have_attribute("data-state", "saved")


def test_switching_document_tabs_updates_writing_controls(authoring_page):
    page = authoring_page
    workspace = page.locator("#workspace-view")
    font = page.locator("#writing-font")
    density = page.locator("#writing-density")
    expect(workspace).to_have_attribute("data-view-mode", "write")

    page.get_by_role("tab", name="first", exact=False).click()
    page.locator('button[data-view-mode="source"]').click()
    expect(workspace).to_have_attribute("data-view-mode", "source")
    expect(font).to_be_disabled()
    expect(density).to_be_disabled()

    page.get_by_role("tab", name="second", exact=False).click()
    expect(workspace).to_have_attribute("data-view-mode", "write")
    expect(font).to_be_enabled()
    expect(density).to_be_enabled()

    page.get_by_role("tab", name="first", exact=False).click()
    expect(workspace).to_have_attribute("data-view-mode", "source")
    expect(font).to_be_disabled()
    expect(density).to_be_disabled()


def test_crlf_document_starts_at_its_body_and_undo_restores_the_saved_state(authoring_page):
    page = authoring_page
    page.evaluate("() => openFromDesktop({payload:['/fixtures/windows.md']})")
    editor = page.locator(".cm-content")
    mirror = page.locator("#markdown-editor")
    expect(mirror).to_have_value("---\ntitle: Windows\n---\n\n# Body\n")
    expect(page.locator("#cursor-status")).to_have_text("Ln 5, Col 1")
    page.locator('button[data-view-mode="source"]').click()
    expect(page.locator("#cursor-status")).to_have_text("Ln 5, Col 1")
    expect(editor).to_be_focused()
    page.keyboard.insert_text("start ")
    expect(mirror).to_have_value("---\ntitle: Windows\n---\n\nstart # Body\n")
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")

    page.keyboard.press("Control+z")
    expect(mirror).to_have_value("---\ntitle: Windows\n---\n\n# Body\n")
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
    page.get_by_role("tab", name="first", exact=False).click()
    page.get_by_role("tab", name="windows", exact=False).click()
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
    page.keyboard.press("Control+y")
    expect(mirror).to_have_value("---\ntitle: Windows\n---\n\nstart # Body\n")
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")


def test_persian_ime_commit_is_one_undo_across_view_and_tab_changes(authoring_page):
    page = authoring_page
    editor = page.locator(".cm-content")
    source = page.locator("#markdown-editor")
    page.locator('button[data-view-mode="source"]').click()
    editor.press("Control+End")
    cdp = page.context.new_cdp_session(page)
    try:
        for draft in [" س", " سل", " سلام"]:
            cdp.send(
                "Input.imeSetComposition",
                {"text": draft, "selectionStart": len(draft), "selectionEnd": len(draft)},
            )
        cdp.send("Input.insertText", {"text": " سلام"})
    finally:
        cdp.detach()
    expect(source).to_have_value("# second سلام")

    page.get_by_role("tab", name="first", exact=False).click()
    expect(source).to_have_value("# first")
    page.get_by_role("tab", name="second", exact=False).click()
    page.locator('button[data-view-mode="write"]').click()
    expect(source).to_have_value("# second سلام")

    page.keyboard.press("Control+z")
    expect(source).to_have_value("# second")
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
    page.keyboard.press("Control+y")
    expect(source).to_have_value("# second سلام")
    expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")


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


@pytest.mark.parametrize("return_to_workspace", [False, True])
def test_tab_activation_waiting_for_images_respects_area_navigation(
    authoring_page, return_to_workspace
):
    page = authoring_page
    page.evaluate(
        """() => {
            const invoke = window.__TAURI__.core.invoke;
            window.__TAURI__.core.invoke = async (command, args={}) => {
                if (command === 'allow_document_images' && args.path.endsWith('/first.md')) {
                    await new Promise(resolve => { window.releaseTabImages = resolve; });
                }
                return invoke(command, args);
            };
        }"""
    )
    first = page.get_by_role("tab", name="first", exact=False)
    first.click()
    page.wait_for_function("() => typeof window.releaseTabImages === 'function'")
    areas = page.locator(".area-nav")
    areas.locator('[data-area="library"]').click()
    area = "library"
    if return_to_workspace:
        areas.locator('[data-area="workspace"]').click()
        area = "workspace"
    page.evaluate(
        """async () => {
            releaseTabImages();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    expect(page.locator("body")).to_have_attribute("data-view", area)
    expect(page.locator("#markdown-editor")).to_have_value("# second")

    if not return_to_workspace:
        areas.locator('[data-area="workspace"]').click()
    page.evaluate("() => { delete window.releaseTabImages; }")
    first.click()
    page.wait_for_function("() => typeof window.releaseTabImages === 'function'")
    page.evaluate("() => releaseTabImages()")
    expect(first).to_have_attribute("aria-selected", "true")
    expect(page.locator("#markdown-editor")).to_have_value("# first")


def test_tab_actions_use_the_menu_keyboard_contract(authoring_page):
    page = authoring_page
    first = page.get_by_role("tab", name="first", exact=False)
    first.press("Shift+F10")
    menu = page.locator("#tab-actions-popup")
    items = menu.get_by_role("menuitem")
    expect(items.first).to_be_focused()
    items.first.press("Control+End")
    expect(items.first).to_be_focused()
    items.first.press("c")
    expect(items.nth(1)).to_be_focused()
    page.keyboard.press("End")
    expect(items.last).to_be_focused()
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(first).to_be_focused()

    trigger = page.locator("#tab-actions-button")
    trigger.click()
    expect(items.first).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(items.last).to_be_focused()
    page.keyboard.press("Escape")
    expect(trigger).to_be_focused()


def test_new_tab_intent_cancels_the_previous_picker_even_when_already_empty(authoring_page):
    page = authoring_page
    page.keyboard.press("Control+t")
    placeholder = page.locator("#document-tab-new")
    expect(placeholder).to_have_attribute("aria-selected", "true")
    page.locator("#new-tab-open-file").click()
    page.wait_for_function("() => typeof window.finishPicker === 'function'")
    page.keyboard.press("Control+t")
    page.evaluate(
        """async () => {
            finishPicker(['/fixtures/late.md']);
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    assert "/fixtures/late.md" not in page.evaluate("reads")
    expect(placeholder).to_have_attribute("aria-selected", "true")
    page.keyboard.press("Control+w")
    expect(page.locator("#markdown-editor")).to_have_value("# second")


def test_repeated_close_of_new_tab_keeps_its_original_return_target(authoring_page):
    page = authoring_page
    first = page.locator("#document-tabs").get_by_role("tab", name="first", exact=False)
    first.click()
    expect(first).to_have_attribute("aria-selected", "true")
    page.keyboard.press("Control+t")
    expect(page.locator("#document-tab-new")).to_have_attribute("aria-selected", "true")
    page.evaluate(
        """() => {
            const invoke = window.__TAURI__.core.invoke;
            window.returnGrants = [];
            window.__TAURI__.core.invoke = async (command, args={}) => {
                if (command === 'allow_document_images' && args.path.endsWith('/first.md')) {
                    await new Promise(resolve => window.returnGrants.push(resolve));
                }
                return invoke(command, args);
            };
        }"""
    )
    page.keyboard.press("Control+w")
    page.wait_for_function("() => window.returnGrants.length === 1")
    page.keyboard.press("Control+w")
    page.wait_for_function("() => window.returnGrants.length === 2")
    page.evaluate("() => window.returnGrants.forEach(release => release())")
    expect(first).to_have_attribute("aria-selected", "true")
    expect(page.locator("#markdown-editor")).to_have_value("# first")


def test_library_picker_drops_a_result_after_leaving_the_shelf(authoring_page):
    page = authoring_page
    page.locator('.area-nav [data-area="library"]').click()
    page.locator("#shelf-import").click()
    page.wait_for_function("() => typeof window.finishLibraryPicker === 'function'")
    page.locator('.area-nav [data-area="workspace"]').click()
    page.evaluate(
        """async () => {
            finishLibraryPicker(['/fixtures/late-library.md']);
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    assert "/fixtures/late-library.md" not in page.evaluate("reads")
    expect(page.locator("#markdown-editor")).to_have_value("# second")

    page.locator('.area-nav [data-area="library"]').click()
    page.evaluate("window.finishLibraryPicker = null")
    page.locator("#shelf-import").click()
    page.wait_for_function("() => typeof window.finishLibraryPicker === 'function'")
    page.evaluate("window.finishLibraryPicker(['/fixtures/current-library.md'])")
    expect(page.locator("#markdown-editor")).to_have_value("# current-library")


def test_only_the_current_open_request_can_report_a_read_failure(authoring_page):
    page = authoring_page
    page.evaluate(
        """() => {
            window.failedOpen = openFromDesktop({payload:['/fixtures/unreadable.md']});
        }"""
    )
    page.wait_for_function("() => typeof window.failRead === 'function'")
    page.get_by_role("tab", name="first", exact=False).click()
    expect(page.locator("#markdown-editor")).to_have_value("# first")
    page.evaluate("async () => { failRead(); await failedOpen; }")
    toast = page.locator("#toast-region").get_by_text("Read failed for selected file")
    expect(toast).to_have_count(0)

    page.evaluate(
        """() => {
            window.failRead = null;
            window.failedOpen = openFromDesktop({payload:['/fixtures/unreadable.md']});
        }"""
    )
    page.wait_for_function("() => typeof window.failRead === 'function'")
    page.evaluate("async () => { failRead(); await failedOpen; }")
    expect(toast).to_be_visible()


def test_returning_to_the_same_tab_does_not_revive_a_pending_link(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    first = page.get_by_role("tab", name="first", exact=False)
    first.click()
    page.locator(".cm-content").press("Control+End")
    page.keyboard.insert_text("\n\n[Open chapter](chapter.md)")
    link = page.locator(".cm-line", has_text="Open chapter")
    point = link.evaluate(
        """node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rect = [...range.getClientRects()].find(r => r.width > 30 && r.width < node.offsetWidth);
            return {x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2};
        }"""
    )
    page.mouse.click(point["x"], point["y"], button="right")
    page.locator('[data-context-action="followLink"]').click()
    page.wait_for_function("() => typeof window.finishLink === 'function'")
    page.get_by_role("tab", name="second", exact=False).click()
    expect(editor).to_have_value("# second")
    first.click()
    expect(editor).to_have_value("# first\n\n[Open chapter](chapter.md)")
    page.evaluate(
        """async () => {
            finishLink();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    assert "/fixtures/alpha/chapter.md" not in page.evaluate("reads")
    expect(editor).to_have_value("# first\n\n[Open chapter](chapter.md)")

    page.evaluate("window.finishLink = null")
    page.mouse.click(point["x"], point["y"], button="right")
    page.locator('[data-context-action="followLink"]').click()
    page.wait_for_function("() => typeof window.finishLink === 'function'")
    page.evaluate("window.finishLink()")
    expect(editor).to_have_value("# chapter")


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


def test_open_from_library_keeps_the_last_area_and_active_tab_during_a_read(authoring_page):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    areas = page.locator(".area-nav")
    areas.locator('[data-area="library"]').click()
    page.evaluate(
        """() => {
            window.finished = openFromDesktop({payload: ['/fixtures/shared.md']});
        }"""
    )
    page.wait_for_function("() => typeof window.releaseSharedRead === 'function'")

    areas.locator('[data-area="workspace"]').click()
    expect(editor).to_have_value("# second")
    page.evaluate("async () => { releaseSharedRead(); await finished; }")

    expect(page.locator("body")).to_have_attribute("data-view", "workspace")
    expect(editor).to_have_value("# second")
    expect(page.locator(".cm-content")).to_be_focused()
    shared = page.get_by_role("tab", name="shared", exact=False)
    shared.click()
    expect(editor).to_have_value("# shared")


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


@pytest.mark.parametrize("save_finishes_first", [True, False], ids=["saved", "saving"])
def test_project_reload_cannot_overwrite_a_document_moved_by_save_as(
    authoring_page, save_finishes_first
):
    page = authoring_page
    editor = page.locator("#markdown-editor")
    paths = page.locator("#editor-path")
    first = page.get_by_role("tab", name="first", exact=False)
    first.click()
    expect(editor).to_have_value("# first")

    open_project = page.locator("#navigator-open-project")
    if not open_project.is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-files").click()
    open_project.click()
    page.locator('#project-file-tree [data-project-path="first.md"]').click()
    page.wait_for_function("() => typeof window.releaseProjectImage === 'function'")

    page.locator("#document-actions-menu > summary").click()
    page.locator("#workspace-save-as").click()
    page.wait_for_function("() => saves.length === 1")
    if save_finishes_first:
        page.evaluate("window.releaseDocumentSave()")
        expect(paths).to_have_attribute("title", "/fixtures/renamed.md")

    page.evaluate(
        """async () => {
            releaseProjectImage();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    if not save_finishes_first:
        expect(paths).to_have_attribute("title", "/fixtures/alpha/first.md")
        expect(editor).to_have_value("# first")
        page.evaluate("window.releaseDocumentSave()")
    expect(paths).to_have_attribute("title", "/fixtures/renamed.md")
    expect(editor).to_have_value("# first")


@pytest.mark.parametrize("new_draft", [True, False], ids=["new-selection", "saved-selection"])
def test_slow_session_project_restore_respects_the_current_selection(
    component_browser, frontend_url, new_draft
):
    with component_browser.new_page(viewport={"width": 1280, "height": 860}) as page:
        page.add_init_script(
            """
            localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete: true, autoPreview: false}));
            const path = '/fixtures/restored/old.md';
            const other = '/fixtures/restored/other.md';
            localStorage.setItem('mardas.desktop.authoring-session.v1',
              JSON.stringify({paths: [path, other], activePath: path, projectPath: '/fixtures/restored'}));
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args={}) => {
                if (command === 'take_launch_files') return [];
                if (args.method === 'system.capabilities') return {methods: []};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'project.open') {
                  await new Promise(resolve => { window.finishProjectRestore = resolve; });
                  return {project: {path: '/fixtures/restored', name: 'Previous project', files: []}};
                }
                if (args.method === 'document.read') {
                  return {path: args.params.path, kind: 'markdown', revision: 'v1',
                    content: args.params.path === path ? '# Previous session' : '# Other restored tab'};
                }
                return {};
              }},
              event: {listen: async () => () => {}}
            };
            """
        )
        page.goto(frontend_url)
        page.wait_for_function("() => typeof window.finishProjectRestore === 'function'")
        page.locator('.area-nav [data-area="workspace"]').click()
        if new_draft:
            page.keyboard.press("Control+n")
            page.locator(".cm-content").press("Control+End")
            page.keyboard.insert_text("تازه")
            expect(page.locator("#markdown-editor")).to_have_value("تازه")

        page.evaluate("window.finishProjectRestore()")
        expect(page.get_by_role("tab", name="other", exact=False)).to_be_visible()
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        expect(page.locator("#markdown-editor")).to_have_value(
            "تازه" if new_draft else "# Previous session"
        )
        page.get_by_role("tab", name="old", exact=False).click()
        expect(page.locator("#markdown-editor")).to_have_value("# Previous session")


def test_outline_and_status_follow_the_active_document_and_language(authoring_page):
    page = authoring_page
    status = page.locator("#editor-section-status")
    expect(status).to_have_text("second")
    status.click()
    tree = page.locator("#outline-list")
    expect(tree.get_by_role("treeitem", name="second")).to_have_attribute(
        "aria-current", "location"
    )

    page.get_by_role("tab", name="first", exact=False).click()
    expect(status).to_have_text("first")
    expect(tree.get_by_role("treeitem", name="first")).to_have_attribute("aria-current", "location")
    expect(tree.get_by_role("treeitem", name="second")).to_have_count(0)

    outline_filter = page.locator("#outline-filter")
    outline_filter.fill("no matching title")
    expect(tree.get_by_role("status")).to_be_visible()
    page.locator("#settings-button").click()
    page.locator('[aria-controls="settings-language"]').click()
    page.locator("#setting-locale").select_option("fa")
    page.locator("#settings-form button[type=submit]").click()
    expect(page.locator("html")).to_have_attribute("dir", "rtl")
    expect(outline_filter).to_have_value("no matching title")
    expect(tree).to_have_accessible_name("ساختار سند")
    expect(tree.get_by_role("status")).not_to_contain_text("No matching headings.")

    outline_filter.fill("")
    heading = tree.get_by_role("treeitem", name="first")
    heading.press("Enter")
    expect(page.locator(".cm-content")).to_be_focused()
    expect(heading).to_have_attribute("aria-current", "location")
    expect(status).to_have_text("first")


def show_assets(page):
    if not page.locator("#sidebar-tab-assets").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator("#sidebar-tab-assets").click()


def test_asset_inventory_waits_until_its_panel_is_shown(authoring_page):
    page = authoring_page
    assert page.evaluate("assetLists") == []

    show_assets(page)
    rows = page.locator("#asset-list")
    expect(rows.get_by_role("button", name="png second.png")).to_be_visible()
    assert page.evaluate("assetLists") == ["/fixtures/beta/second.md"]

    page.locator("#inspector-close").click()
    page.get_by_role("tab", name="first", exact=False).click()
    expect(page.locator("#markdown-editor")).to_have_value("# first")
    assert page.evaluate("assetLists") == ["/fixtures/beta/second.md"]

    page.evaluate("window.heldAssetPath = '/fixtures/alpha/first.md'")
    page.locator("#workspace-layout-button").click()
    page.locator("#workspace-toggle-sidebar").click()
    page.wait_for_function("() => typeof window.releaseAssets === 'function'")
    page.locator("#inspector-close").click()
    page.evaluate(
        """async () => {
            window.heldAssetPath = null;
            releaseAssets();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        }"""
    )
    expect(rows.locator("button")).to_have_count(0)

    page.locator("#workspace-layout-button").click()
    page.locator("#workspace-toggle-sidebar").click()
    expect(rows.get_by_role("button", name="png first.png")).to_be_visible()
    assert page.evaluate("assetLists") == [
        "/fixtures/beta/second.md",
        "/fixtures/alpha/first.md",
        "/fixtures/alpha/first.md",
    ]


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
