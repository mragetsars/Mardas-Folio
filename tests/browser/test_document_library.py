"""Exercise the desktop entry point with a real engine and a deterministic file picker."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.sheet import parse_sheet

MATHJAX = Path(__file__).parents[2] / "src" / "mardas_folio" / "assets" / "mathjax"


def serve_mathjax(route) -> None:
    """The packaged app ships MathJax beside the frontend; the source tree keeps it in the engine."""
    route.fulfill(path=MATHJAX / "tex-svg-full.js", content_type="text/javascript")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_sheet_authoring_preserves_grid_and_markdown_across_save_and_reopen(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    engine_service: EngineService,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    report = tmp_path / "legacy.md"
    original = "# Existing report\n\nThe original appearance and content.\n"
    report.write_text(original, encoding="utf-8")
    destination = tmp_path / "Reference مرجع.sheet.json"
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "legacy",
                    "path": str(report),
                    "type": "document",
                    "title": "Existing report",
                    "appearance": {"fastener": "clip", "sheets": "6"},
                }
            ],
        },
    )

    def native(command, args):
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return []
        if command == "pick_text_output":
            assert args["suggested_path"].endswith(".sheet.json")
            return str(destination)
        return None

    with component_browser.new_context(viewport={"width": 1200, "height": 900}) as context:
        page = context.new_page()
        page.set_default_timeout(7000)
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
            onboardingComplete:true,autoPreview:false,viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator('#shelf-filter button[value="article"]').click()
        legacy = page.locator('.library-item[data-id="legacy"]')
        expect(legacy.locator(".folio-a4-leaf")).to_have_count(5)
        assert page.locator('#shelf-filter button[value="document"]').count() == 0
        legacy.locator(".library-open").click()
        source = page.locator("#markdown-editor")
        expect(source).to_have_value(original)
        page.locator(".cm-content").press("Control+End")
        page.keyboard.insert_text("مرور و انتشار\n")
        edited = original + "مرور و انتشار\n"
        expect(source).to_have_value(edited)
        save = page.locator("#workspace-save")
        expect(save).to_have_attribute("data-state", "dirty")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        assert report.read_text(encoding="utf-8") == edited
        page.locator("#document-tabs .document-tab.active .tab-close").click()
        expect(page.locator("#document-tabs .document-tab[data-document-id]")).to_have_count(0)
        expect(page.locator("#document-tabs .document-tab.new-tab.active")).to_have_count(1)
        page.locator("#open-library").click()
        expect(legacy.locator(".folio-a4-leaf")).to_have_count(5)
        legacy.locator(".library-open").click()
        expect(source).to_have_value(edited)
        record = engine_service.dispatch("library.read", {})["items"][0]
        assert record["id"] == "legacy"
        assert record["type"] == "document"
        assert record["appearance"]["fastener"] == "clip"
        assert record["appearance"]["sheets"] == "6"
        page.locator("#open-library").click()
        trigger = page.locator("#shelf-add")
        trigger.focus()
        trigger.press("ArrowDown")
        page.get_by_role("menuitem", name="Sheet" if locale == "en" else "برگه").click()
        card = page.locator('.library-item[data-type="sheet"]')
        expect(card.locator(".folio-a4-leaf")).to_have_count(3)
        expect(card.locator(".folio-sheet-rules")).to_have_count(4)
        expect(card.locator(".folio-sheet-title .folio-report-heading").first).not_to_be_empty()
        card.locator(".library-open").hover()
        card.locator(".library-tools button").first.click()
        thickness = page.locator('.library-appearance [data-field="sheets"] input[type="range"]')
        expect(thickness).to_have_value("4")
        thickness.press("End")
        expect(thickness).to_have_value("12")
        expect(page.locator(".library-proof .folio-sheet-rules")).to_have_count(12)
        thickness.press("ArrowLeft")
        expect(thickness).to_have_value("11")
        expect(page.locator(".library-proof .folio-a4-leaf")).to_have_count(10)
        page.keyboard.press("Escape")
        expect(card.locator(".folio-a4-leaf")).to_have_count(3)
        expect(card.locator(".folio-report-bars")).to_have_count(0)
        card.locator(".library-open").click()
        editor = page.locator("#sheet-document")
        expect(editor).to_be_visible()
        # The selected cell is edited in the document editor; its textarea mirrors the text.
        markdown = editor.locator(".sheet-cell-tile[aria-current=true] textarea.sheet-cell-source")
        content = editor.locator(
            ".sheet-cell-tile[aria-current=true] .sheet-cell-editor .cm-content"
        )

        def action(key: str):
            # The canvas, and the Sheet's tools in the workspace toolbar row.
            return page.locator(f':is(#sheet-document, #sheet-tools) [data-sheet-action="{key}"]')

        def write(text: str) -> None:
            content.focus()
            content.press("Control+a")
            page.keyboard.insert_text(text)
            expect(markdown).to_have_value(text)

        write("**فرمول** $x^2$")
        assert not errors, errors
        first_tile = editor.locator(".sheet-cell-tile").first
        mount = content.element_handle()
        content.press("Escape")
        assert mount.evaluate("el => el.isConnected")
        expect(first_tile.locator(".cm-line").first).to_contain_text("فرمول")
        expect(first_tile.locator(".cm-md-math-preview mjx-container")).to_have_count(1)
        action("sheetAddCell").click()
        assert not errors, errors
        expect(editor.locator(".sheet-cell-tile")).to_have_count(2)
        expect(content).to_be_focused()
        write("```python\nprint(42)\n```")
        action("sheetCellActions").click()
        action("sheetCellLayout").click()
        action("sheetMergeCell").click()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(1)
        expect(markdown).to_have_value("**فرمول** $x^2$\n\n```python\nprint(42)\n```")
        if not page.locator("#sheet-tools .sheet-cell-actions").evaluate("panel => panel.open"):
            action("sheetCellActions").click()
        action("sheetSplitCell").click()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(2)
        page.locator(".document-history [data-editor-command=undo]").click()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(1)
        page.locator(".document-history [data-editor-command=redo]").click()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(2)
        action("sheetPageSetup").click()
        action("sheetColumnCount").fill("1")
        expect(editor.locator(".sheet-grid-plan")).to_have_attribute("data-valid", "false")
        action("sheetApplyGrid").click()
        expect(editor.locator(".sheet-form-error")).to_be_visible()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(2)
        page.keyboard.press("Escape")
        expect(action("sheetPageSetup")).to_be_focused()
        page.locator("#workspace-save").click()
        expect(page.locator("#editor-title")).to_contain_text(destination.name)
        sheet = parse_sheet(destination.read_text(encoding="utf-8"))
        assert sheet.pages[0].cells[0].markdown == "**فرمول** $x^2$\n\n```python\nprint(42)\n```"
        assert sheet.pages[0].cells[1].markdown == ""
        assert report.read_text(encoding="utf-8") == edited
        page.reload()
        if page.locator("body").get_attribute("data-view") != "library":
            page.locator("#open-library").click()
        page.locator('.library-item[data-type="sheet"] .library-open').click()
        expect(editor.locator(".sheet-cell-tile")).to_have_count(2)
        content.focus()
        expect(markdown).to_have_value(sheet.pages[0].cells[0].markdown)

        action("sheetPageSetup").click()
        action("sheetRowCount").fill("2")
        action("sheetColumnCount").fill("3")
        expect(editor.locator(".sheet-grid-plan")).to_have_attribute("data-valid", "true")
        expect(editor.locator(".sheet-grid-plan span")).to_have_count(6)
        action("sheetApplyGrid").click()
        slot = editor.locator('button.sheet-slot[data-row="1"][data-column="2"]')
        slot.press("Enter")
        expect(content).to_be_focused()
        write("فارسی and English")
        page.locator("#format-bar [data-tool=table]").click()
        table = editor.locator(".sheet-table-builder")
        expect(table.locator("th input").first).to_be_focused()
        table.locator("select").first.select_option("1")
        table.locator("th input").first.fill("Revenue")
        table.locator("td input").first.fill("۹ | ۲")
        table.locator("button[type=submit]").click()
        header = "عنوان" if locale == "fa" else "Heading"
        expect(markdown).to_have_value(
            f"فارسی and English\n\n| Revenue | {header} |\n| --- | --- |\n| ۹ \\| ۲ |  |\n"
        )
        expect(content).to_be_focused()
        action("sheetEditTable").click()
        expect(table.locator("th input").first).to_have_value("Revenue")
        expect(table.locator("td input").first).to_have_value("۹ | ۲")
        table.locator("th input").first.fill("Revenue ۱۴۰۵")
        table.locator("button[type=submit]").click()
        expect(markdown).to_have_value(
            f"فارسی and English\n\n| Revenue ۱۴۰۵ | {header} |\n| --- | --- |\n| ۹ \\| ۲ |  |\n"
        )
        page.locator("#format-bar [data-tool=table]").click()
        table.locator("th input").first.press("Escape")
        expect(page.locator("#format-bar [data-tool=table]")).to_be_focused()
        expect(table).to_have_count(0)
        content.press("Escape")
        expect(editor.locator('.sheet-cell-tile[aria-current="true"]')).to_be_focused()
        page.keyboard.press("Enter")
        expect(content).to_be_focused()
        action("sheetPageSetup").click()
        action("sheetDuplicatePage").click()
        expect(markdown).to_have_value(
            f"فارسی and English\n\n| Revenue ۱۴۰۵ | {header} |\n| --- | --- |\n| ۹ \\| ۲ |  |\n"
        )
        page.locator("#workspace-save").click()
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
        persisted = parse_sheet(destination.read_text(encoding="utf-8"))
        first, copied = persisted.pages
        assert first.id != copied.id
        assert first.cells[-1].id != copied.cells[-1].id
        assert (first.cells[-1].row, first.cells[-1].column) == (1, 2)
        assert copied.cells[-1].markdown == first.cells[-1].markdown
        assert not errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_library_keyboard_create_save_reorder_and_reopen(
    component_browser, frontend_url, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, locale: str
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    names = ["first یادداشت.txt", "second یادداشت.txt"]
    draft_name = "moved draft یادداشت.txt"
    selections = iter([None, *(str(tmp_path / name) for name in [*names, draft_name])])
    errors: list[str] = []

    def native(command, args):
        if command == "sidecar_request":
            method = args["method"]
            if method == "system.health":
                return {"engine_version": "component", "runtime": {"platform": "test"}}
            if method == "system.capabilities":
                return engine.capabilities()
            return engine.dispatch(method, args.get("params", {}))
        if command == "take_launch_files":
            return []
        if command == "pick_text_output":
            assert args["suggested_path"].endswith(".txt")
            return next(selections)
        return None

    with component_browser.new_context(viewport={"width": 1000, "height": 800}) as context:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(7000)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
            onboardingComplete:true,autoPreview:false,viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        trigger = page.locator("#shelf-add")
        expect(trigger).to_have_attribute("aria-expanded", "false")
        trigger.focus()
        trigger.press("ArrowDown")
        expect(page.get_by_role("menuitem")).to_have_count(5)
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        expect(trigger).to_have_attribute("aria-expanded", "false")

        for i, name in enumerate(names):
            trigger.focus()
            trigger.press("ArrowDown")
            note = page.get_by_role("menuitem", name="Note" if locale == "en" else "یادداشت")
            note.click()
            expect(page.locator("body")).to_have_attribute("data-view", "library")
            new_card = page.locator(".library-item[data-type=note]").last
            expect(page.locator(".library-item[data-type=note]")).to_have_count(i + 1)
            new_card.locator(".library-open").click()
            expect(page.locator("body")).to_have_attribute("data-view", "workspace")
            if i == 0:
                page.locator("#workspace-save").click()
                assert not (tmp_path / name).exists()
            page.locator("#workspace-save").click()
            expect(page.locator("#editor-title")).to_contain_text(name)
            page.locator("#open-library").click()
            expect(page.locator(".library-item[data-type=note]")).to_have_count(i + 1)
        pair = page.locator(".library-slot").filter(
            has=page.locator(".library-item[data-type=note]")
        )
        expect(pair).to_have_count(1)
        first = page.locator(".library-item").first
        first.locator(".library-open").focus()
        first.locator(".library-open").press("Alt+ArrowDown")
        expect(first.locator(".library-open")).to_have_attribute("title", names[1])

        trigger.press("ArrowDown")
        page.get_by_role("menuitem", name="Note" if locale == "en" else "یادداشت").click()
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        cards = page.locator(".library-item")
        expect(cards).to_have_count(3)
        draft = cards.last
        draft_id = draft.get_attribute("data-id")
        draft.locator(".library-open").focus()
        assert draft_id
        draft.locator(".library-open").press("Alt+Home")
        expect(cards.first).to_have_attribute("data-id", draft_id)
        page.reload()
        expect(cards.first).to_have_attribute("data-id", draft_id)
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        cards.first.locator(".library-open").click()
        page.locator("#workspace-save").click()
        expect(page.locator("#editor-title")).to_contain_text(draft_name)
        page.locator("#open-library").click()
        expect(cards.first.locator(".library-open")).to_have_attribute("title", draft_name)
        page.reload()
        expect(cards.first.locator(".library-open")).to_have_attribute("title", draft_name)
        expect(cards.nth(1).locator(".library-open")).to_have_attribute("title", names[1])
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        assert all((tmp_path / name).is_file() for name in [*names, draft_name])
        assert not errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_opened_documents_join_the_library_only_when_added(
    component_browser, frontend_url, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, locale: str
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    opened = tmp_path / "field notes یادداشت.md"
    opened.write_text("# Field notes\n\nA short paragraph.\n", encoding="utf-8")
    errors: list[str] = []

    def native(command, args):
        if command == "sidecar_request":
            method = args["method"]
            if method == "system.health":
                return {"engine_version": "component", "runtime": {"platform": "test"}}
            if method == "system.capabilities":
                return engine.capabilities()
            return engine.dispatch(method, args.get("params", {}))
        if command == "take_launch_files":
            return []
        if command == "pick_library_files":
            return [str(opened)]
        return None

    with component_browser.new_context(viewport={"width": 1200, "height": 800}) as context:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(7000)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
            onboardingComplete:true,autoPreview:false,viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        pending_bundle = []
        bundle_url = "**/js/vendor/codemirror-editor.bundle.mjs"
        page.route(bundle_url, lambda route: pending_bundle.append(route), times=1)
        with page.expect_request(bundle_url):
            page.goto(frontend_url)
        import_button = page.locator("#shelf-import")
        try:
            expect(import_button).to_be_disabled()
        finally:
            assert len(pending_bundle) == 1
            pending_bundle[0].continue_()
        expect(import_button).to_be_enabled()
        cards = page.locator(".library-item")
        editor_area = page.locator('.activity-button[data-area="workspace"]')
        membership = page.locator("#workspace-library")
        menu = page.locator("#document-actions-menu > summary")
        manage = page.locator("#workspace-library-manage")
        remove = page.locator("#workspace-library-remove")
        expect(cards).to_have_count(0)

        # Opening a file does not put it on the shelf.
        import_button.click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        expect(page.locator("#editor-title")).to_contain_text("field notes")
        expect(membership).to_have_attribute("data-member", "false")
        menu.click()
        expect(page.locator(".document-actions-popover .popover-label")).to_have_count(3)
        expect(manage).to_have_text("Add to library…" if locale == "en" else "افزودن به کتابخانه…")
        expect(remove).to_be_hidden()
        expect(page.locator("#workspace-new, #workspace-open")).to_have_count(0)
        page.keyboard.press("Escape")
        expect(menu).to_be_focused()
        page.locator("#open-library").click()
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        page.wait_for_timeout(300)
        expect(cards).to_have_count(0)

        # The author adds it, choosing how it appears there.
        editor_area.click()
        membership.click()
        dialog = page.locator("dialog.library-appearance")
        expect(dialog.locator("h2")).to_contain_text(
            "Add to library" if locale == "en" else "افزودن به کتابخانه"
        )
        expect(dialog.locator(".library-remove-entry")).to_have_count(0)
        dialog.locator("button[type=submit]").click()
        expect(dialog).to_have_count(0)
        expect(membership).to_be_focused()
        expect(membership).to_have_attribute("data-member", "true")
        page.locator("#open-library").click()
        expect(cards).to_have_count(1)
        expect(cards.first.locator(".library-open")).to_have_attribute("title", "Field notes")
        page.reload()
        expect(cards).to_have_count(1)

        # Once there, the same control edits its entry, and the menu takes it off again.
        cards.first.locator(".library-open").click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        expect(membership).to_have_attribute("data-member", "true")
        page.keyboard.press("Control+Shift+P")
        page.locator("#command-query").fill(membership.get_attribute("aria-label"))
        page.locator('[data-command-id="membership"]').click()
        expect(dialog.locator(".library-remove-entry")).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(membership).to_be_focused()
        menu.click()
        expect(manage).to_have_text(
            "Library appearance…" if locale == "en" else "ظاهر در کتابخانه…"
        )
        remove.click()
        expect(membership).to_have_attribute("data-member", "false")
        expect(menu).to_be_focused()
        page.locator("#open-library").click()
        expect(cards).to_have_count(0)
        page.reload()
        page.wait_for_timeout(300)
        expect(cards).to_have_count(0)
        assert opened.read_text(encoding="utf-8").startswith("# Field notes")
        assert not errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_library_relink_drops_a_file_chosen_during_an_earlier_visit(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    original = tmp_path / "missing.md"
    replacement = tmp_path / "جایگزین.md"
    content = "# Replacement\n"
    replacement.write_text(content, encoding="utf-8")
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "moved",
                    "path": str(original),
                    "type": "article",
                    "title": "Moved item",
                    "appearance": {},
                }
            ],
        },
    )

    def native(command, args):
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return []
        return None

    with component_browser.new_context() as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"""localStorage.setItem('mardas.desktop.locale', '{locale}');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({{onboardingComplete:true, autoPreview:false}}));
            window.relinkReads = [];
            globalThis.__TAURI__={{core:{{invoke:async (command, args={{}})=>{{
                if (command === 'pick_library_files')
                    return new Promise(resolve => {{ window.finishRelinkPicker = resolve; }});
                if (args.method === 'document.read') window.relinkReads.push(args.params.path);
                const result = await nativeInvoke(command, args);
                if (args.method === 'document.read' && args.params.path === window.holdRelinkRead) {{
                    await new Promise(resolve => {{ window.finishRelinkRead = resolve; }});
                }}
                return result;
            }}}}, event:{{listen:async()=>()=>{{}}}}}};"""
        )
        page.goto(frontend_url)
        library = page.locator('.area-nav [data-area="library"]')
        library.click()
        card = page.locator('.library-item[data-id="moved"]')
        card.locator(".library-open").click()
        notice = page.locator("#shelf-status")
        locate = notice.get_by_role(
            "button", name="یافتن فایل اصلی" if locale == "fa" else "Locate source"
        )
        locate.click()
        page.wait_for_function("() => typeof window.finishRelinkPicker === 'function'")
        page.locator('.area-nav [data-area="workspace"]').click()
        library.click()
        page.evaluate(
            """async path => {
                finishRelinkPicker([path]);
                delete window.finishRelinkPicker;
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            }""",
            str(replacement),
        )
        assert str(replacement) not in page.evaluate("window.relinkReads")
        assert engine_service.dispatch("library.read", {})["items"][0]["path"] == str(original)

        page.evaluate("path => { window.holdRelinkRead = path; }", str(replacement))
        locate.click()
        page.wait_for_function("() => typeof window.finishRelinkPicker === 'function'")
        page.evaluate(
            """path => {
                finishRelinkPicker([path]);
                delete window.finishRelinkPicker;
            }""",
            str(replacement),
        )
        page.wait_for_function("() => typeof window.finishRelinkRead === 'function'")
        page.locator('.area-nav [data-area="workspace"]').click()
        library.click()
        page.evaluate(
            """async () => {
                finishRelinkRead();
                delete window.holdRelinkRead;
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            }"""
        )
        assert engine_service.dispatch("library.read", {})["items"][0]["path"] == str(original)

        locate.click()
        page.wait_for_function("() => typeof window.finishRelinkPicker === 'function'")
        page.evaluate("path => finishRelinkPicker([path])", str(replacement))
        expect(notice).to_be_empty()
        assert engine_service.dispatch("library.read", {})["items"][0]["path"] == str(replacement)
        assert replacement.read_text(encoding="utf-8") == content


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_library_specimens_pointer_reorder_and_live_appearance(
    component_browser, frontend_url, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, locale: str
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    rows = [
        ("book", "Letters and White Space", {"variant": "full", "texture": "leather"}),
        (
            "document",
            "User Research Report",
            {"fastener": "clip", "sheets": "6", "chart": "۳۵، ۸۰"},
        ),
        ("note", "Field notes", {"material": "cotton"}),
        ("note", "One more idea", {"material": "sticky"}),
        ("resume", "Raha Nouri", {"avatar": "woman"}),
        ("article", "Reading the Landscape", {"binding": "wire", "pattern": "terrain"}),
    ]
    engine.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": str(i),
                    "path": str(tmp_path / f"sample-{i}"),
                    "type": kind,
                    "title": title,
                    "detail": "A short preview of the source file.",
                    "appearance": appearance,
                }
                for i, (kind, title, appearance) in enumerate(rows)
            ],
        },
    )

    def native(command, args):
        if command == "sidecar_request":
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return []
        return None

    with component_browser.new_context(viewport={"width": 1200, "height": 900}) as context:
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
            onboardingComplete:true,autoPreview:false}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        grid = page.locator("#shelf-grid")
        expect(grid.locator(".library-item")).to_have_count(6)
        expect(grid.locator(".library-slot")).to_have_count(6)
        expect(grid).to_have_css("--columns", "3")
        expect(grid.locator(".folio-a4-leaf")).to_have_count(5)
        expect(grid.locator(".folio-report-bars i")).to_have_count(2)
        expect(grid.locator(".folio-note-pin")).to_have_count(1)
        expect(grid.locator(".folio-wire-loop")).to_have_count(14)
        expect(grid.locator(".folio-dogear")).to_have_count(3)

        book = grid.locator('[data-id="0"] .library-open')
        target = grid.locator('[data-id="2"] .library-open')
        source_box = book.bounding_box()
        target_box = target.bounding_box()
        assert source_box and target_box
        assert source_box["width"] == pytest.approx(196)
        assert target_box["width"] == pytest.approx(112, abs=0.05)
        page.mouse.move(source_box["x"] + 70, source_box["y"] + 90)
        page.mouse.down()
        page.mouse.move(target_box["x"] + 50, target_box["y"] + 10, steps=10)
        expect(page.locator(".library-drag-image")).to_have_count(1)
        marker = page.locator(".library-insert-mark")
        expect(marker).to_be_visible()
        from_note = marker.bounding_box()
        report_box = grid.locator('[data-id="1"] .library-open').bounding_box()
        assert from_note and report_box
        rtl = locale == "fa"
        page.mouse.move(
            report_box["x"] + (10 if rtl else report_box["width"] - 10),
            report_box["y"] + report_box["height"] / 2,
            steps=5,
        )
        page.evaluate("new Promise(resolve => requestAnimationFrame(resolve))")
        assert marker.bounding_box() == from_note
        page.mouse.up()
        expect(page.locator(".library-drag-image")).to_have_count(0)
        expect(grid.locator(".library-item").first).to_have_attribute("data-id", "1")
        assert [row["id"] for row in engine.dispatch("library.read", {})["items"]] == [
            "1",
            "0",
            "2",
            "3",
            "4",
            "5",
        ]

        report = grid.locator('[data-id="1"]')
        report.locator(".library-open").hover()
        report.locator(".library-tools button").first.click()
        form = page.locator(".library-appearance")
        expect(form).to_be_visible()
        form.locator('button[value="binder"]').click()
        expect(form.locator(".library-proof .folio-binder-clip")).to_have_count(1)
        expect(grid.locator(".folio-paperclip")).to_have_count(1)
        expect(form.locator(".library-color-picker svg use")).to_have_attribute(
            "href", "#icon-eyedropper"
        )
        form.locator('button[type="submit"]').click()
        expect(form).to_have_count(0)
        expect(report.locator(".folio-binder-clip")).to_have_count(1)
        assert engine.dispatch("library.read", {})["items"][0]["appearance"]["fastener"] == "binder"

        # Returning focus after editing keeps the shelf actions out of the way.
        expect(report.locator(".library-open")).to_be_focused()
        expect(report.locator(".library-tools")).to_have_css("opacity", "0")
        report.locator(".library-open").press("Tab")
        expect(report.locator(".library-tools button").first).to_be_focused()
        # All groups share a scrolling pane. Cancelling leaves the saved specimen intact.
        report.locator(".library-tools button").first.press("Enter")
        expect(form.get_by_role("tab")).to_have_count(0)
        expect(form.locator(".library-control-panel h3")).to_have_count(3)
        form.locator('[data-field="label"] input').fill("Draft shelf label")
        expect(form.locator(".library-proof-caption")).to_have_text("Draft shelf label")
        form.locator('[data-field="privacy"] button[value="hidden"]').click()
        expect(form.locator(".library-proof-caption")).not_to_have_text("Draft shelf label")
        page.keyboard.press("Escape")
        expect(form).to_have_count(0)
        stored = engine.dispatch("library.read", {})["items"][0]["appearance"]
        assert stored["fastener"] == "binder"
        assert "label" not in stored and "privacy" not in stored

        page.locator('#shelf-filter button[value="note"]').click()
        expect(grid.locator(".library-item")).to_have_count(2)
        expect(grid.locator(".library-slot")).to_have_count(2)
        expect(grid).to_have_css("--columns", "2")
        cotton = grid.locator('[data-id="2"]')
        cotton.hover()
        expect(cotton).to_have_css("--motion", "1")
        cotton.locator(".library-tools button").first.click()
        form.locator('[data-field="pinColor"] button[value="#24564c"]').click()
        expect(form.locator(".library-proof .folio-note-pin")).to_have_css("--pin-color", "#24564c")
        form.locator('button[value="kraft"]').click()
        expect(form.locator('[data-field="color"], [data-field="pinColor"]')).to_have_count(0)
        form.locator('button[value="washi"]').click()
        expect(form.locator(".library-proof .folio-note-tape")).to_have_attribute(
            "data-tape", "washi"
        )
        tape = form.locator('[data-field="tape"] [value="washi"]')
        expect(tape.locator(".folio-note-tape")).to_have_attribute("data-tape", "washi")
        background = "node => getComputedStyle(node).backgroundImage"
        expect(tape.locator(".folio-note-tape")).to_have_css(
            "background-image", form.locator(".library-proof .folio-note-tape").evaluate(background)
        )
        tape.press("Home")
        expect(form.locator('[data-field="tape"] [value="auto"]')).to_be_focused()
        expect(form.locator('[data-field="tape"] button[tabindex="0"]')).to_have_count(1)
        form.locator('[data-field="ruling"] [value="grid"]').click()
        expect(form.locator(".library-proof .folio-note-scene")).to_have_attribute(
            "data-ruling", "grid"
        )
        expect(form.locator('[data-field="ruling"] [value="grid"] .folio-note-stock')).to_have_css(
            "background-image",
            form.locator(".library-proof .folio-note-stock").evaluate(background),
        )
        form.locator('button[value="sticky"]').click()
        expect(form.locator('[data-field="tape"], .library-proof .folio-note-tape')).to_have_count(
            0
        )
        form.locator('[data-field="color"] input').fill("#103249")
        expect(form.locator('[data-field="color"] button[tabindex="0"]')).to_have_count(1)
        form.locator('[data-field="color"] button[value="#aad4e8"]').click()
        expect(form.locator(".library-proof .folio-note-scene")).to_have_css("--paper", "#aad4e8")
        paper = form.locator('[data-field="color"] [role="radiogroup"]')
        tab_stop = paper.locator('[tabindex="0"]')
        before = tab_stop.get_attribute("value")
        tab_stop.press("ArrowLeft" if locale == "fa" else "ArrowRight")
        selected = paper.locator('[aria-checked="true"]')
        expect(selected).not_to_have_attribute("value", before)
        expect(selected).to_be_focused()
        expect(tab_stop).to_have_count(1)
        form.locator('button[value="cotton"]').click()
        expect(form.locator(".library-proof .folio-note-pin")).to_have_css("--pin-color", "#24564c")
        paper_color = form.locator('[data-field="color"] input[type="color"]')
        pin_color = form.locator('[data-field="pinColor"] input[type="color"]')
        pin_color.fill("#a22255")
        expect(form.locator('[data-field="pinColor"] output')).to_have_text("#A22255")
        expect(paper_color).to_have_count(0)
        form.locator('button[value="sticky"]').click()
        expect(pin_color).to_have_count(0)
        paper_color.fill("#bddafa")
        expect(form.locator('[data-field="color"] output')).to_have_text("#BDDAFA")
        form.locator('button[value="cotton"]').click()
        expect(pin_color).to_have_value("#a22255")
        form.locator('button[value="sticky"]').click()
        expect(paper_color).to_have_value("#bddafa")
        page.keyboard.press("Escape")
        page.set_viewport_size({"width": 280, "height": 760})
        expect(grid).to_have_css("--columns", "1")
        assert page.locator("#shelf-search").bounding_box()["width"] > 60
        page.locator("#shelf-add").press("ArrowDown")
        expect(page.locator("#shelf-add")).to_have_attribute("aria-expanded", "true")
        expect(page.locator("#shelf-type-list [role=menuitem]")).to_have_count(5)
        page.keyboard.press("Escape")
        expect(page.locator("#shelf-add")).to_be_focused()
        expect(page.locator("#shelf-add")).to_have_attribute("aria-expanded", "false")
        expect(page.locator("#shelf-add-top")).to_have_count(0)
        expect(page.locator("#shelf-import")).to_have_class("button primary")

        # Scrolled away from the deck, New document waits in the shelf's corner and
        # offers the same types in a vertical menu above the button.
        page.locator('#shelf-filter button[value=""]').click()
        page.set_viewport_size({"width": 520, "height": 360})
        shelf = page.locator("#library-view")
        corner = page.locator("#shelf-add-floating")
        deck = page.locator("#shelf-type-list")
        shelf.evaluate("view => { view.scrollTop = 0; }")
        expect(corner).to_be_visible()
        expect(deck).to_have_attribute("data-anchor", "corner")
        corner.click()
        expect(corner).to_have_attribute("aria-expanded", "true")
        page.evaluate("Promise.all(document.getAnimations().map(run => run.finished))")
        fab = corner.bounding_box()
        cards = [deck.locator(".library-choice").nth(i).bounding_box() for i in range(5)]
        for i, card in enumerate(cards):
            assert card["x"] == pytest.approx(cards[0]["x"], abs=1)
            assert card["x"] >= 0 and card["x"] + card["width"] <= 520 and card["y"] >= 0
            if i:
                assert card["y"] > cards[i - 1]["y"] + cards[i - 1]["height"]
        assert cards[-1]["y"] + cards[-1]["height"] < fab["y"]
        corner.press("Escape")
        expect(corner).to_be_focused()
        expect(corner).to_have_attribute("aria-expanded", "false")
        corner.press("ArrowUp")
        expect(deck.get_by_role("menuitem").last).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(deck.get_by_role("menuitem").first).to_be_focused()
        page.keyboard.press("Escape")
        expect(corner).to_be_focused()
        shelf.evaluate("view => { view.scrollTop = view.scrollHeight; }")
        expect(corner).to_be_hidden()
        expect(page.locator("#shelf-add")).to_be_focused()
        expect(deck).to_have_attribute("data-anchor", "deck")
        expect(page.locator("#shelf-add")).to_be_focused()
        page.set_viewport_size({"width": 280, "height": 760})
        page.locator('#shelf-filter button[value="note"]').click()

        rail = page.locator(".activity-rail")
        assert rail.bounding_box()["x"] == 0
        assert page.locator("#app-main").bounding_box()["x"] >= rail.bounding_box()["width"]
        rail.locator("#workspace-quick-open").click()
        expect(page.locator("#command-popup")).to_be_visible()
        page.keyboard.press("Escape")
        for button, modal in [
            ("#help-button", "#help-modal"),
            ("#command-button", "#command-popup"),
        ]:
            more = rail.locator("#app-utilities summary")
            more.click()
            rail.locator(button).click()
            expect(page.locator(modal)).to_be_visible()
            page.keyboard.press("Escape")
            expect(more).to_be_focused()
        rail.locator('[data-area="workspace"]').click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        expect(rail).to_be_visible()
        rail.locator('[data-area="library"]').click()

        page.set_viewport_size({"width": 1200, "height": 900})
        page.clock.install()
        paper = grid.locator('[data-id="2"]')
        paper.locator(".library-open").hover()
        expect(paper.locator(".library-tools button")).to_have_count(2)
        paper.locator(".library-remove").click()
        page.locator(".library-remove-dialog button.primary").click()
        countdown = page.locator(".library-undo-countdown")
        expect(countdown).to_be_visible()
        assert countdown.evaluate("node => !node.closest('[aria-live], [role=status]')")
        announce = page.locator("#shelf-announcement")
        expect(announce).to_have_attribute("role", "status")
        expect(announce).to_contain_text(
            "اثر از کتابخانه برداشته شد." if locale == "fa" else "Removed from the library."
        )
        expect(announce).to_contain_text("واگرد" if locale == "fa" else "Undo")
        announcement = announce.text_content()
        first_tick = countdown.text_content()
        page.clock.run_for(2000)
        assert countdown.text_content() != first_tick
        expect(announce).to_have_text(announcement)
        second = grid.locator('[data-id="3"]')
        second.locator(".library-open").hover()
        second.locator(".library-remove").click()
        page.locator(".library-remove-dialog button.primary").click()
        expect(second).to_have_count(0)
        expect(announce).to_contain_text(
            "۲ اثر از قفسه برداشته شد." if locale == "fa" else "2 items removed"
        )
        page.locator(".library-undo-notice button").press("Enter")
        expect(announce).to_be_empty()
        expect(second).to_have_count(1)
        expect(paper).to_have_count(1)
        expect(countdown).to_have_count(0)
        expect(paper.locator(".library-open")).to_be_focused()
        expect(paper.locator(".library-tools")).to_have_css("opacity", "0")
        paper.locator(".library-open").press("Tab")
        expect(paper.locator(".library-tools button").first).to_be_focused()
        expect(paper.locator(".library-tools")).to_have_css("opacity", "1")
        page.mouse.move(3, 5)
        expect(paper.locator(".library-tools")).to_have_css("opacity", "0")
        paper.locator(".library-open").hover()
        paper.locator(".library-remove").click()
        page.locator(".library-remove-dialog button.primary").click()
        expect(countdown).to_be_visible()
        page.clock.run_for(10500)
        expect(page.locator(".library-undo-notice")).to_have_count(0)
        expect(paper).to_have_count(0)
        assert not errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_sheet_cells_move_resize_and_style_by_keyboard_and_pointer(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    engine_service: EngineService,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    destination = tmp_path / "Grid شبکه.sheet.json"

    def native(command, args):
        if command == "sidecar_request":
            if args["method"] in {"preview.pdf", "preview.document_page"}:
                raise RuntimeError("This test draws no printed preview.")
            return engine_service.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return []
        if command == "pick_text_output":
            return str(destination)
        return None

    with component_browser.new_context(viewport={"width": 1280, "height": 1000}) as context:
        page = context.new_page()
        page.set_default_timeout(7000)
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
            onboardingComplete:true,autoPreview:false,viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        trigger = page.locator("#shelf-add")
        trigger.focus()
        trigger.press("ArrowDown")
        page.get_by_role("menuitem", name="Sheet" if locale == "en" else "برگه").click()
        page.locator('.library-item[data-type="sheet"] .library-open').click()
        editor = page.locator("#sheet-document")
        expect(editor).to_be_visible()

        def action(key: str):
            # The canvas, and the Sheet's tools in the workspace toolbar row.
            return page.locator(f':is(#sheet-document, #sheet-tools) [data-sheet-action="{key}"]')

        action("sheetPageSetup").click()
        action("sheetTrackSizes").click()
        digits = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹") if locale == "fa" else {}
        action("sheetRows").fill("1 1".translate(digits))
        action("sheetColumns").fill("1 1 1".translate(digits))
        action("sheetApplyGrid").click()
        action("sheetAddCell").click()
        tiles = editor.locator(".sheet-cell-tile")
        expect(tiles).to_have_count(2)
        # The canvas keeps the page's proportions and shows every grid slot.
        expect(editor.locator(".sheet-slot")).to_have_count(6)

        # Alt+Arrow moves the selected cell one slot; Alt+Shift+Arrow resizes it.
        action("sheetFocusGrid").click()
        tiles.first.click(position={"x": 5, "y": 5})
        action("sheetCellActions").click()
        action("sheetCellLayout").click()
        tiles.first.focus()
        page.keyboard.press("Alt+ArrowRight")  # slot (0, 1) is taken by the second cell
        expect(page.locator("#workspace-status #sheet-feedback")).to_be_visible()
        assert action("column").input_value() == "1"
        page.keyboard.press("Alt+ArrowDown")
        expect(action("row")).to_have_value("2")
        page.keyboard.press("Alt+Shift+ArrowRight")
        expect(action("column_span")).to_have_value("2")
        # Plain arrows move the selection to the neighbouring cell.
        page.keyboard.press("ArrowUp")
        expect(tiles.nth(1)).to_have_attribute("aria-current", "true")
        expect(tiles.nth(1)).to_be_focused()
        action("sheetCellActions").click()

        # Growing down would intersect the first tile, so the preview rejects the drop.
        tiles.nth(1).locator('.sheet-cell-edge[data-edge="s"]').hover()
        page.mouse.down()
        blocked = editor.locator('.sheet-slot[data-row="1"][data-column="1"]').bounding_box()
        page.mouse.move(
            blocked["x"] + blocked["width"] / 2, blocked["y"] + blocked["height"] / 2, steps=6
        )
        expect(editor.locator(".sheet-drop-preview[data-valid='false']")).to_be_visible()
        page.mouse.up()
        expect(action("row_span")).to_have_value("1")
        # A drag that leaves the canvas after finding free space must leave the cell in place.
        slot = editor.locator('.sheet-slot[data-row="0"][data-column="2"]').bounding_box()
        tile = tiles.nth(1).bounding_box()
        assert slot and tile
        tiles.nth(1).hover()
        tiles.nth(1).locator(".sheet-cell-grip").hover()
        page.mouse.down()
        page.mouse.move(slot["x"] + slot["width"] / 2, slot["y"] + slot["height"] / 2, steps=8)
        expect(editor.locator(".sheet-drop-preview[data-valid='true']")).to_be_visible()
        lifted = editor.locator(":scope > .cm-block-drag-ghost")
        expect(lifted).to_be_visible()
        for dimension in ("width", "height"):
            assert lifted.bounding_box()[dimension] == pytest.approx(tile[dimension], abs=1)
        page.mouse.move(5, 5, steps=5)
        page.mouse.up()
        expect(lifted).to_have_count(0)
        expect(action("column")).to_have_value("2")

        # Pointer: dragging the selected cell onto an empty slot moves it there.
        slot = editor.locator('.sheet-slot[data-row="0"][data-column="2"]').bounding_box()
        tile = tiles.nth(1).bounding_box()
        assert slot and tile
        tiles.nth(1).hover()
        tiles.nth(1).locator(".sheet-cell-grip").hover()
        page.mouse.down()
        page.mouse.move(slot["x"] + slot["width"] / 2, slot["y"] + slot["height"] / 2, steps=8)
        expect(editor.locator(".sheet-drop-preview[data-valid='true']")).to_have_count(1)
        page.mouse.up()
        expect(action("column")).to_have_value("3")

        # The visible move task works from the keyboard without requiring a drag or coordinate edits.
        action("sheetCellActions").click()
        action("sheetChoosePosition").click()
        expect(editor.locator("button[data-move-target]").first).to_be_focused()
        page.keyboard.press("Escape")
        expect(action("sheetChoosePosition")).to_be_focused()
        expect(action("column")).to_have_value("3")
        action("sheetChoosePosition").click()
        expect(
            editor.locator('button[data-move-target][data-row="1"][data-column="0"]')
        ).to_have_count(0)
        editor.locator('button[data-move-target][data-row="0"][data-column="1"]').press("Enter")
        expect(action("column")).to_have_value("2")
        action("sheetChoosePosition").click()
        editor.locator('button[data-move-target][data-row="0"][data-column="2"]').click()
        expect(action("column")).to_have_value("3")

        # Presentation is not edited on the canvas: it is designed in the Publishing Studio.
        for key in ["appearance-scope", "sheetPageSize", "sheetCheckFit", "sheet-zoom"]:
            expect(action(key)).to_have_count(0)
        page.locator("#workspace-save").click()
        expect(page.locator("#editor-title")).to_contain_text(destination.name)
        expect(action("designInStudio")).to_have_count(0)
        page.locator("#workspace-export").click()
        design = page.locator("#export-document-design")
        expect(design).to_be_visible()
        design.locator("summary").first.click()

        def studio(key: str):
            return design.locator(f'[data-design-action="{key}"]')

        def saved_json():
            return json.loads(destination.read_text(encoding="utf-8"))

        def settles(check):
            for _ in range(60):
                if check(saved_json()):
                    return True
                page.wait_for_timeout(100)
            return False

        # The page level overrides the Sheet, reset inherits again.
        studio("sheet-design-scope").select_option("page")
        studio("appearance_font_size_pt").fill("12")
        studio("appearance_font_size_pt").press("Tab")
        expect(studio("appearance_font_size_pt")).to_have_value("12")
        studio("appearance_font_size_pt").fill("8.5")
        studio("appearance_font_size_pt").press("Tab")
        studio("appearance_padding_mm").fill("1")
        studio("appearance_padding_mm").press("Tab")
        expect(studio("appearance_font_size_pt")).to_have_value("8.5")
        studio("appearance_fit").select_option("none")
        studio("sheet-design-page-size").select_option("A5")
        assert settles(lambda data: data["pages"][0].get("appearance", {}).get("fit") == "none")
        assert saved_json()["pages"][0]["layout"]["page_size"] == "A5"
        saved = parse_sheet(destination.read_text(encoding="utf-8"))
        appearance = saved.pages[0].appearance
        assert (appearance.font_size_pt, appearance.padding_mm, appearance.fit) == (8.5, 1, "none")
        cells = {cell.id: cell for cell in saved.pages[0].cells}
        placements = sorted((c.row, c.column, c.row_span, c.column_span) for c in cells.values())
        # The first cell went down a row and grew across two columns; the second was dragged right.
        assert placements == [(0, 2, 1, 1), (1, 0, 1, 2)]
        studio("sheetResetAppearance").click()
        expect(studio("appearance_font_size_pt")).to_have_value("")
        assert settles(lambda data: "appearance" not in data["pages"][0])

        # The Studio's changes are in the Editor's history: Undo there brings the design back.
        page.locator('.area-nav [data-area="workspace"]').click()
        page.locator(".document-history [data-editor-command=undo]").click()
        page.locator('.area-nav [data-area="export"]').click()
        expect(design).to_be_visible()
        studio("sheet-design-scope").select_option("page")
        expect(studio("appearance_font_size_pt")).to_have_value("8.5")
        assert not errors, errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_sheet_canvas_checks_print_fit_continues_and_copies_cells(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    engine_service: EngineService,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    destination = tmp_path / "Fit برازش.sheet.json"
    words = (
        "Fitting text on a printed sheet" if locale == "en" else "متن آزمایشی برای سنجش جای برگه"
    )
    long_text = "".join(f"## Part {n}\n\n{(words + ' ') * 24}\n\n" for n in range(1, 31))
    sheet_calls: list[str] = []
    # The print layout runs Chromium on a worker thread of its own, as the sidecar's job worker does.
    layout_engine = EngineService()
    worker = ThreadPoolExecutor(max_workers=1)

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return engine_service.capabilities()

            if method in {"preview.pdf", "preview.document_page"}:
                raise RuntimeError("This test draws no printed preview.")
            if method.startswith("sheet."):
                sheet_calls.append(method)
                return worker.submit(layout_engine.dispatch, method, params).result()
            return engine_service.dispatch(method, params)
        if command == "take_launch_files":
            return []
        if command == "pick_text_output":
            return str(destination)
        return None

    try:
        with component_browser.new_context(viewport={"width": 1280, "height": 1000}) as context:
            page = context.new_page()
            page.set_default_timeout(7000)
            errors: list[str] = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
            page.expose_function("nativeInvoke", native)
            page.add_init_script(
                "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
                """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
                onboardingComplete:true,autoPreview:false,viewMode:'source'}));
                globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
                event:{listen:async()=>()=>{}}};"""
            )
            page.goto(frontend_url)
            trigger = page.locator("#shelf-add")
            trigger.focus()
            trigger.press("ArrowDown")
            page.get_by_role("menuitem", name="Sheet" if locale == "en" else "برگه").click()
            page.locator('.library-item[data-type="sheet"] .library-open').click()
            editor = page.locator("#sheet-document")
            expect(editor).to_be_visible()
            tiles = editor.locator(".sheet-cell-tile")
            content = editor.locator(
                ".sheet-cell-tile[aria-current=true] .sheet-cell-editor .cm-content"
            )
            pages = page.locator('#sheet-tools [data-sheet-action="page-picker"] option')

            def action(key: str):
                return page.locator(
                    f':is(#sheet-document, #sheet-tools) [data-sheet-action="{key}"]'
                )

            # The canvas is an authoring surface: no paper proportions and no print estimate.
            expect(editor.locator(".sheet-paper")).to_have_count(0)
            expect(tiles).to_have_count(1)
            content.focus()
            content.press("Control+a")
            page.keyboard.insert_text(long_text)
            tile = tiles.first
            action("sheetFocusGrid").click()
            expect(tile).not_to_have_attribute("data-more", "true")
            assert tile.bounding_box()["height"] > page.viewport_size["height"]
            assert tile.locator(".cm-scroller").evaluate(
                "el => el.scrollHeight <= el.clientHeight+1"
            )
            assert editor.locator(".sheet-grid-viewport").evaluate(
                "el => el.scrollHeight > el.clientHeight"
            )
            expect(tile).not_to_have_attribute("data-fit", "overflow")
            assert not sheet_calls

            # The print fit is checked in the Studio, measured as the PDF lays the Sheet out.
            page.locator("#workspace-save").click()
            expect(page.locator("#editor-title")).to_contain_text(destination.name)
            page.locator("#workspace-export").click()
            design = page.locator("#export-document-design")
            expect(design).to_be_visible()
            design.locator("summary").first.click()

            def studio(key: str):
                return design.locator(f'[data-design-action="{key}"]')

            studio("sheetCheckFit").click()
            report = design.locator(".studio-design-fit")
            expect(report).to_have_attribute("data-state", "overflow", timeout=60_000)
            first_page = parse_sheet(destination.read_text(encoding="utf-8")).pages[0].id
            expect(report.locator(f'li[data-page="{first_page}"]')).to_have_count(1)

            # Continuing splits the text at block boundaries onto new pages: nothing is lost.
            studio("sheetContinuePage").click()
            design_pages = studio("sheet-design-page").locator("option")
            expect(design_pages).not_to_have_count(1, timeout=120_000)
            for _ in range(60):
                saved = parse_sheet(destination.read_text(encoding="utf-8"))
                if len(saved.pages) > 1:
                    break
                page.wait_for_timeout(100)
            assert len(saved.pages) == design_pages.count() > 1
            pieces = [cell.markdown for sheet_page in saved.pages for cell in sheet_page.cells]
            assert "".join(pieces) == long_text
            assert all(piece.startswith("## Part") for piece in pieces)
            # The first piece now fits its area in the print layout.
            studio("sheetCheckFit").click()
            expect(report.locator("p").first).not_to_have_text("", timeout=60_000)
            expect(report).not_to_have_attribute("data-state", "", timeout=60_000)
            expect(report.locator(f'li[data-page="{first_page}"]')).to_have_count(0)

            # Undo in the Editor brings the whole cell back in one step.
            page.locator('.area-nav [data-area="workspace"]').click()
            expect(pages).not_to_have_count(1)
            page.locator(".document-history [data-editor-command=undo]").click()
            expect(pages).to_have_count(1)
            content.focus()
            expect(
                editor.locator(".sheet-cell-tile[aria-current=true] textarea.sheet-cell-source")
            ).to_have_value(long_text)

            # Copy, paste, duplicate and delete work on the selected tile from the keyboard.
            content.focus()
            content.press("Control+a")
            page.keyboard.insert_text("**Copy** me")
            action("sheetPageSetup").click()
            action("sheetTrackSizes").click()
            action("sheetColumns").fill(
                "1 1".translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹") if locale == "fa" else {})
            )
            action("sheetApplyGrid").click()
            if action("sheetFocusGrid").count():
                action("sheetFocusGrid").click()
            tile.focus()
            page.keyboard.press("Control+c")
            page.keyboard.press("Control+v")
            expect(tiles).to_have_count(2)
            expect(tiles.nth(1)).to_have_attribute("aria-current", "true")
            expect(tiles.nth(1)).to_be_focused()
            expect(tiles.nth(1).locator(".cm-line").first).to_contain_text("Copy")
            # A cell with content asks before it is deleted.
            page.keyboard.press("Delete")
            expect(page.locator("#confirm-modal")).to_be_visible()
            page.locator("#confirm-accept").click()
            expect(tiles).to_have_count(1)
            tiles.first.focus()
            page.keyboard.press("Control+d")
            expect(tiles).to_have_count(2)
            expect(tiles.nth(1)).to_be_focused()
            assert not errors, errors
    finally:
        worker.submit(layout_engine.close).result()
        worker.shutdown()
