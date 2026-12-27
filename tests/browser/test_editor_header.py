from __future__ import annotations

import re
from pathlib import Path
from shutil import copyfile

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService

SOURCE = "# Heading\n\nneedle needle کار‌بر كار‌بر\n\nFormula $q^2$.\n"


@pytest.mark.parametrize("implementation", ["textarea", "codemirror"])
def test_editor_adapters_share_the_document_and_selection_contract(
    component_browser, frontend_url, implementation
):
    with component_browser.new_page() as page:
        page.route(
            "**/__editor_contract__.html",
            lambda route: route.fulfill(
                body="<main><textarea></textarea></main>", content_type="text/html"
            ),
        )
        page.goto(f"{frontend_url}/__editor_contract__.html")
        result = page.evaluate(
            """async implementation => {
                const textarea = document.querySelector('textarea');
                const {createEditorAdapter} = await import('/js/features/documents/editor-adapter.mjs');
                const {createCodeMirrorEditorAdapter} = await import('/js/vendor/codemirror-editor.bundle.mjs');
                const create = implementation === 'codemirror'
                  ? createCodeMirrorEditorAdapter : createEditorAdapter;
                const changes = [];
                const editor = create(textarea, {
                  locale: 'fa', mode: 'source', onChange: () => changes.push(editor.value),
                });
                editor.retainDocuments(['article', 'other']);
                editor.setDocument('article', 'ABC متن XYZ');
                editor.setSelectionRange(4, 7, 'backward');
                editor.setDocument('other', 'Another draft', {initialSelection: 2});
                const other = [editor.value, editor.selectionStart, editor.selectionEnd];
                editor.setDocument('article', 'ABC متن XYZ');
                const savedSelection = [
                  editor.selectionStart, editor.selectionEnd, editor.selectionDirection,
                ];

                editor.focus();
                const hasFocus = document.activeElement === editor.element;
                editor.setReadOnly(true);
                const blocked = editor.replaceRange(4, 7, 'ویرایش');
                editor.setReadOnly(false);
                const applied = editor.replaceRange(4, 7, 'ویرایش');
                const buffer = editor.value;
                editor.retainDocuments(['other']);
                editor.setDocument('other', 'Another draft');
                editor.setDocument('article', buffer, {initialSelection: 1});
                const resetSelection = [editor.selectionStart, editor.selectionEnd];
                editor.destroy();
                textarea.dispatchEvent(new Event('input'));
                return {
                  applied, blocked, buffer, changes, hasFocus, other, resetSelection, savedSelection,
                  restoredTextarea: !textarea.hidden && !document.querySelector('.cm-editor'),
                };
            }""",
            implementation,
        )
        assert result == {
            "applied": True,
            "blocked": False,
            "buffer": "ABC ویرایش XYZ",
            "changes": ["ABC ویرایش XYZ"],
            "hasFocus": True,
            "other": ["Another draft", 2, 2],
            "resetSelection": [1, 1],
            "savedSelection": [4, 7, "backward"],
            "restoredTextarea": True,
        }


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_textarea_fallback_offers_only_supported_commands(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "پیش‌نویس.md"
    source.write_text("before متن after", encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_page(viewport={"width": 1440, "height": 900}) as page:
        page.route("**/js/vendor/codemirror-editor.bundle.mjs", lambda route: route.abort())
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete:true,autoPreview:false,viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
                                  event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator('.editor-surface[data-editor="textarea"]')).to_have_count(1)
        editor = page.locator("#markdown-editor")
        expect(editor).to_have_value("before متن after")
        expect(page.locator("#insert-menu [data-editor-command=mermaid]")).to_be_disabled()
        expect(page.locator("#heading-menu-button")).to_be_disabled()

        page.keyboard.press("Control+Shift+P")
        query = page.locator("#command-query")
        query.fill("mermaid")
        expect(page.locator('[data-command-id="insert-diagram"]')).to_have_count(0)
        query.press("Escape")

        editor.focus()
        editor.evaluate("(element) => element.setSelectionRange(7, 10)")
        editor.press("Control+b")
        expect(editor).to_have_value("before **متن** after")
        expect(editor).to_be_focused()
        selection = editor.evaluate("(element) => [element.selectionStart, element.selectionEnd]")
        assert selection == [9, 12]


@pytest.mark.parametrize(
    ("platform", "locale"), [("windows", "en"), ("windows", "fa"), ("macos", "fa")]
)
def test_title_bar_editor_actions(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, platform, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / ("عنوان طولانی " * 6 + "notes.md")
    source.write_text(SOURCE, encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            if args["method"] == "system.health":
                return engine_service.health()
            if args["method"] == "system.capabilities":
                return engine_service.capabilities()
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_page() as page:
        page.set_default_timeout(6000)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            f"globalThis.__FOLIO_CHROME__={{platform:'{platform}',height:36,buttonWidth:46,brand:'Mardas Folio Trial'}};"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
              onboardingComplete:true,autoPreview:false,theme:'dark'}));
            const noop = async () => {};
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)}, event:{listen:noop},
              window:{getCurrentWindow:()=>({listen:noop,setTitle:noop,setTheme:noop,isMaximized:async()=>false})}};"""
        )
        page.goto(frontend_url)
        actions = page.locator("#window-titlebar #editor-actions")
        expect(actions).to_be_visible()
        expect(actions.locator("button:visible")).to_have_count(2)
        expect(page.locator(".shell #editor-actions")).to_have_count(0)
        page.keyboard.press("F1")
        expect(page.locator("#help-modal")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator("#help-modal")).to_be_hidden()
        layout = actions.locator("#workspace-layout-button")
        for width in (1440, 480):
            page.set_viewport_size({"width": width, "height": 400})
            assert actions.evaluate("""group => {
                const controls = group.nextElementSibling;
                const end = controls.hidden ? innerWidth : controls.getBoundingClientRect().left;
                const caption = document.querySelector('.window-caption');
                return group.getBoundingClientRect().right <= end &&
                  caption.scrollWidth <= caption.clientWidth &&
                  !group.closest('[data-tauri-drag-region]') &&
                  [...group.children].every(button => {
                    const {x,y,width,height} = button.getBoundingClientRect();
                    return width >= 24 && height >= 24 &&
                      button.contains(document.elementFromPoint(x+width/2,y+height/2));
                  });
            }""")
            layout.press("Enter")
            menu = page.locator("#workspace-layout-menu")
            expect(menu).to_be_visible()
            rect = menu.bounding_box()
            assert rect["y"] >= 36 and rect["y"] + rect["height"] <= 400
            button = layout.bounding_box()
            assert rect["x"] >= 0 and rect["x"] + rect["width"] <= width
            assert rect["x"] + rect["width"] == pytest.approx(button["x"] + button["width"], abs=1)
            page.keyboard.press("Escape")
            expect(layout).to_be_focused()

            layout.press("ArrowUp")
            items = menu.locator("button:enabled:visible")
            expect(items.last).to_be_focused()
            page.keyboard.press("Home")
            expect(items.first).to_be_focused()
            page.keyboard.press("Tab")
            expect(items.nth(1)).to_be_focused()
            page.keyboard.press("End")
            expect(items.last).to_be_focused()
            page.keyboard.press("Tab")
            expect(menu).to_be_hidden()
            expect(layout).to_be_focused()

        query = page.locator("#command-query")
        popup = page.locator("#command-popup")
        expect(query).to_have_css("direction", "rtl" if locale == "fa" else "ltr")
        layout.focus()
        page.keyboard.press("Control+Shift+P")
        expect(query).to_be_focused()
        expect(popup).to_be_visible()
        assert (
            popup.bounding_box()["y"] >= query.bounding_box()["y"] + query.bounding_box()["height"]
        )
        assert not actions.evaluate("el => el.inert")
        page.keyboard.press("Escape")
        expect(layout).to_be_focused()
        expect(query).to_have_attribute("aria-expanded", "false")
        query.press("Control+p")
        expect(page.locator('[data-command-scope="files"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        query.fill("notes.md")
        result = page.locator("#command-list [data-kind=files]")
        expect(result).to_have_count(1)
        expect(result.locator("small")).to_contain_text(tmp_path.name)
        assert str(source) in result.get_attribute("title")
        query.fill("no-result-here-981")
        expect(page.locator("#command-empty")).to_be_visible()
        assert query.get_attribute("aria-activedescendant") is None
        query.press("Escape")
        page.keyboard.press("Control+Shift+o")
        expect(page.locator('[data-command-scope="headings"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        query.fill("Heading")
        expect(page.locator("#command-list [data-kind=headings]")).to_have_count(1)
        query.press("Escape")
        query.click()
        query.fill("زبان" if locale == "fa" else "language")
        expect(page.locator("#command-list [aria-selected=true]")).to_have_attribute(
            "data-command-id", "setting-locale"
        )
        query.press("Enter")
        expect(page.locator("#setting-locale")).to_be_focused()
        expect(popup).to_be_hidden()
        assert actions.evaluate("el => el.inert")
        assert not page.locator(".window-controls").evaluate("el => el.inert")
        page.keyboard.press("Escape")
        layout.click()
        page.locator("#workspace-focus").click()
        expect(actions).to_be_hidden()
        page.keyboard.press("Escape")
        expect(actions).to_be_visible()
        page.locator("#open-library").click()
        expect(actions).to_be_hidden()
        expect(query).to_be_visible()
        query.click()
        query.fill("theme")
        page.locator('[data-command-scope="settings"]').click()
        expect(query).to_have_value("theme")
        page.locator('[data-command-id="setting-theme"]').click()
        expect(page.locator("#setting-theme input:checked")).to_be_focused()
        page.keyboard.press("Escape")
        page.set_viewport_size({"width": 1280, "height": 720})
        field = page.locator(".command-field")
        hint = "جست‌وجو در فولیو" if locale == "fa" else "Search Folio"
        expect(query).to_have_attribute("placeholder", hint)
        expect(field).to_have_css("border-top-width", "0px")
        expect(field).to_have_css("outline-style", "none")
        expect(field.locator("kbd")).to_be_hidden()
        field.hover()
        expect(field.locator("kbd")).to_be_visible()
        field.click(position={"x": 6, "y": 14})
        expect(query).to_be_focused()
        expect(field).to_have_css("outline-style", "solid")
        expect(field.locator("kbd")).to_be_hidden()
        query.fill("new sheet")
        expect(page.locator('[data-command-id="new-sheet"]')).to_be_visible()
        page.locator(".window-caption").click()
        expect(popup).to_be_hidden()
        expect(query).to_have_attribute("placeholder", hint)
        expect(field).to_have_css("outline-style", "none")
        bounds = field.bounding_box()
        assert bounds["x"] + bounds["width"] / 2 == pytest.approx(640, abs=1)


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_document_header(component_browser, frontend_url, tmp_path: Path, monkeypatch, locale):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    first = tmp_path / "first" / "notes.md"
    second = tmp_path / "second" / "notes.md"
    for path, text in [(first, SOURCE), (second, "# Other\n\nsecond document\n")]:
        path.parent.mkdir()
        path.write_text(text, encoding="utf-8")
    engine = EngineService()
    output = tmp_path / "saved-report.md"
    fault = False

    def native(command, args):
        if command == "sidecar_request":
            if fault and args["method"] == "document.save":
                raise RuntimeError("test save failure")
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(first)]
        if command == "pick_markdown_files":
            return [str(first), str(second)]
        if command == "pick_markdown_output":
            return str(output)
        return None

    def tr(en, fa):
        return fa if locale == "fa" else en

    with component_browser.new_context(viewport={"width": 1280, "height": 800}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'write'}));
            globalThis.__TAURI__={core:{invoke:async(c,a={})=>{
              if ((c === 'sidecar_request' && a.method === 'document.save' && window.holdSave) ||
                  (c === 'pick_markdown_output' && window.holdExport)) {
                if (c === 'pick_markdown_output')
                  window.heldExportCount = (window.heldExportCount || 0) + 1;
                await new Promise(resolve => {window.releaseOperation = resolve;});
                delete window.releaseOperation;
              }
              const result = await nativeInvoke(c,a);
              if (c === 'sidecar_request' && a.method === 'document.save') window.saveFinished = true;
              return result;
            }}, event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        strip = page.locator("#document-tabs")
        tabs = strip.get_by_role("tab")
        expect(tabs).to_have_count(1)
        first_id = tabs.first.get_attribute("id")
        tab_a = page.locator("#" + first_id)
        mirror = page.locator("#markdown-editor")
        expect(mirror).to_have_value(SOURCE)
        expect(page.locator("#document-tab-panel")).to_have_attribute("aria-labelledby", first_id)

        page.keyboard.press("Control+o")
        expect(tabs).to_have_count(2)
        expect(tabs.last).to_have_attribute("aria-selected", "true")
        expect(tabs.first).to_have_attribute("aria-description", str(first))
        expect(tabs.last).to_have_attribute("aria-description", str(second))
        for width in (840, 1440):
            page.set_viewport_size({"width": width, "height": 640})
            assert page.evaluate("""() => {
                const [tabs, tools, surface] = ['.editor-header', '.document-toolbar', '.editor-surface']
                    .map(s => document.querySelector(s).getBoundingClientRect());
                return tabs.top === document.querySelector("#window-titlebar").offsetHeight && tabs.bottom === tools.top && tools.bottom === surface.top
                    && tools.height === 40 && document.querySelector('#workspace-save')
                        .getBoundingClientRect().top >= tools.top
                    && !document.querySelector('.editor-header button:not(.tab-bar button)');
            }""")
            insert = page.locator("#insert-menu-button")
            insert.press("ArrowDown")
            expect(page.locator("#insert-menu button").first).to_be_focused()
            assert page.locator("#insert-menu .insert-choice").evaluate_all("""items => items.every(item => {
                const label = item.querySelector("span");
                const hint = item.querySelector("kbd,code");
                const a = label.getBoundingClientRect(), b = hint.getBoundingClientRect();
                return label.scrollWidth <= label.clientWidth + 1 && a.width >= 90 &&
                    (!b.width || a.right <= b.left || b.right <= a.left);
            })""")
            page.keyboard.press("Escape")
            expect(insert).to_be_focused()
        page.set_viewport_size({"width": 1280, "height": 800})
        source_mode = page.locator('.view-mode[data-view-mode="source"]')
        source_mode.click()
        expect(source_mode).to_have_attribute("aria-checked", "true")
        page.keyboard.press("Control+Tab")
        expect(tab_a).to_have_attribute("aria-selected", "true")
        expect(source_mode).to_have_attribute("aria-checked", "false")

        surface = page.locator(".editor-surface")
        position = surface.bounding_box()
        assert position
        page.keyboard.press("Control+h")
        search = page.locator("#find-query")
        expect(search).to_be_focused()
        assert surface.bounding_box() == position
        search.fill("کار‌بر")
        expect(page.locator("#find-count")).to_have_text(tr("1 of 2", "۱ از ۲"))
        search.press("Enter")
        expect(page.locator("#find-count")).to_have_text(tr("2 of 2", "۲ از ۲"))
        search.fill("q^2")
        expect(page.locator("#replace-one")).to_be_disabled()
        original = mirror.input_value()
        page.locator("#replace-query").fill("different")
        expect(page.locator("#replace-all")).to_be_disabled()
        expect(page.locator("#find-open-source")).to_be_visible()
        expect(mirror).to_have_value(original)
        search.fill("needle")
        page.locator("#replace-query").fill("pin")
        page.locator("#replace-all").click()
        replaced = SOURCE.replace("needle", "pin")
        expect(mirror).to_have_value(replaced)
        page.keyboard.press("Escape")
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        source_mode.click()
        tabs.last.click()
        expect(tabs.last).to_have_attribute("aria-selected", "true")
        expect(mirror).not_to_have_value(replaced)
        tab_a.click()
        expect(source_mode).to_have_attribute("aria-checked", "true")
        page.locator("#document-tab-panel .cm-content:visible").press("Control+Shift+z")
        expect(mirror).to_have_value(replaced)
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        page.locator('.view-mode[data-view-mode="write"]').click()

        before = mirror.input_value()
        page.keyboard.press("Control+f")
        expect(search).to_be_focused()
        view = page.locator("#writing-appearance-button")
        view.click()
        expect(search).to_be_hidden()
        width = page.locator("#writing-width")
        width.fill("80")
        expect(page.locator("#document-width-label")).to_have_text("80%")
        page.locator("#document-zoom-in").click()
        assert page.locator("#writing-zoom").input_value() != "100"
        page.locator("#writing-appearance-reset").click()
        expect(width).to_have_value("75")
        expect(page.locator("#writing-readable")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#document-width-label")).to_have_text(tr("Auto", "خودکار"))
        expect(page.locator("#writing-zoom")).to_have_value("100")
        page.keyboard.press("Escape")
        expect(view).to_be_focused()
        expect(mirror).to_have_value(before)

        content = page.locator(".cm-content")
        content.press("Control+End")
        page.keyboard.insert_text("first snapshot")
        page.evaluate("window.holdSave = true")
        page.locator("#workspace-save").click()
        page.wait_for_function("window.releaseOperation !== undefined")
        expect(page.locator("#workspace-save")).to_have_attribute("aria-busy", "true")
        content.press("Control+End")
        page.keyboard.insert_text(" later edit")
        tabs.nth(1).click()
        expect(mirror).to_have_value("# Other\n\nsecond document\n")
        page.evaluate("window.holdSave = false; window.releaseOperation()")
        page.wait_for_function("window.saveFinished === true")
        assert first.read_text(encoding="utf-8") == SOURCE + "first snapshot"
        expect(mirror).to_have_value("# Other\n\nsecond document\n")
        tab_a.click()
        expect(mirror).to_have_value(SOURCE + "first snapshot later edit")
        page.keyboard.press("Control+s")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")

        formats = page.locator("#workspace-export-formats")
        export_menu = page.locator("#workspace-export-menu")
        formats.press("Control+ArrowDown")
        expect(export_menu).to_be_hidden()
        formats.press("ArrowDown")
        items = export_menu.locator("button:enabled:visible")
        expect(items.first).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(items.nth(1)).to_be_focused()
        page.keyboard.press("Home")
        expect(items.first).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(export_menu).to_be_hidden()
        expect(formats).to_be_focused()
        formats.press("ArrowUp")
        expect(items.last).to_be_focused()
        page.keyboard.press("Tab")
        expect(export_menu).to_be_hidden()
        expect(formats).to_be_focused()
        formats.press("ArrowDown")
        page.locator("#workspace-export").focus()
        expect(export_menu).to_be_hidden()
        expect(page.locator("#workspace-export")).to_be_focused()

        page.evaluate("window.holdExport = true")
        formats.click()
        page.locator('[data-export-format="markdown"]').click()
        page.wait_for_function("window.releaseOperation !== undefined")
        formats.click()
        page.locator('[data-export-format="markdown"]').click()
        assert page.evaluate("window.heldExportCount") == 1
        tabs.nth(1).click()
        expect(mirror).to_have_value("# Other\n\nsecond document\n")
        page.evaluate("window.holdExport = false; window.releaseOperation()")
        expect(page.locator("#toast-region")).to_contain_text(
            tr(
                "Export canceled because the active document changed.",
                "با تغییر سند فعال، خروجی متوقف شد.",
            )
        )
        assert not output.exists()

        new = page.locator("#tab-new-document")
        save = page.locator("#workspace-save")
        export = page.locator("#workspace-export")
        for count in [4, 10, 20, 50]:
            for _ in range(count - tabs.count()):
                page.keyboard.press("Control+n")
            expect(tabs).to_have_count(count)
            expect(new).to_be_visible()
            expect(save).to_be_visible()
            expect(export).to_be_visible()
        assert strip.evaluate("(el) => el.scrollWidth > el.clientWidth")
        # Move a selected tab partway across the scrolling edge before snapping.
        active = tabs.last.locator("..")
        strip.evaluate("""el => {
          el.style.scrollSnapType = 'none';
          const sign = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
          el.scrollLeft = sign * (el.scrollWidth - el.clientWidth - 70);
        }""")
        # The strip fades where tabs are scrolled out; the selected tab passes under the same
        # fade as the others instead of being cut or masked on its own.
        expect(strip).to_have_attribute(tr("data-fade-right", "data-fade-left"), "")
        assert strip.evaluate("el => getComputedStyle(el).maskImage") != "none"
        expect(active).to_have_css("opacity", "1")
        expect(active).to_have_css("mask-image", "none")
        strip.evaluate("el => el.style.removeProperty('scroll-snap-type')")
        names = [tab.get_attribute("aria-label") for tab in tabs.all()[2:]]
        assert len(names) == len(set(names))
        expect(tabs.last.locator(".tab-name-text")).to_have_text(
            tr("New article 48", "مقالهٔ تازه 48")
        )
        assert page.locator(".author-toolbar").evaluate(
            "(el) => el.scrollWidth <= el.clientWidth + 2"
        )
        page.locator("#open-tabs-button").click()
        finder = page.locator("#open-tabs-search")
        expect(finder).to_be_focused()
        finder.fill("first")
        expect(page.locator("#open-tabs-results button")).to_have_count(1)
        finder.press("Enter")
        expect(tab_a).to_be_focused()
        assert tab_a.evaluate("""el => {
            const strip = el.closest('#document-tabs').getBoundingClientRect();
            const tab = el.getBoundingClientRect();
            return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
        }""")
        # The far end of the selected tab stays interactive if only its leading edge is clipped.
        strip.evaluate("""el => {
          el.style.scrollSnapType = 'none';
          el.scrollLeft = getComputedStyle(el).direction === 'rtl' ? -40 : 40;
        }""")
        active_tab = tab_a.locator("..")
        expect(strip).to_have_attribute(tr("data-fade-left", "data-fade-right"), "")
        expect(active_tab.locator(".tab-close")).to_have_css("visibility", "visible")
        strip.evaluate("""el => {
          el.scrollLeft = 0;
          el.style.removeProperty('scroll-snap-type');
        }""")
        tab_a.press(tr("ArrowRight", "ArrowLeft"))
        expect(tabs.nth(1)).to_be_focused()
        expect(tab_a).to_have_attribute("aria-selected", "true")
        tabs.nth(1).press("Enter")
        expect(source_mode).to_have_attribute("aria-checked", "true")
        # Tabs move by dragging them or with Ctrl+Shift+Arrow; the tab menu has no move items.
        page.locator("#tab-actions-button").click()
        expect(page.locator("#tab-actions-popup [role=menuitem]")).to_have_count(4)
        page.keyboard.press("Escape")
        tabs.nth(1).focus()
        tabs.nth(1).press(tr("Control+Shift+ArrowLeft", "Control+Shift+ArrowRight"))
        expect(tabs.first).to_have_attribute("aria-selected", "true")
        expect(tabs.nth(1)).to_have_attribute("id", first_id)
        expect(tabs.first).to_be_focused()
        active_before_drag = tabs.first.get_attribute("id")

        def drag_tab(source, target):
            source_box = source.bounding_box()
            target_box = target.bounding_box()
            assert source_box and target_box
            y = source_box["y"] + source_box["height"] / 2
            start = source_box["x"] + source_box["width"] / 2
            end = target_box["x"] + target_box["width"] / 2
            page.mouse.move(start, y)
            page.mouse.down()
            page.mouse.move(end + (end - start) * 0.3, y, steps=8)
            page.mouse.up()

        drag_tab(tab_a.locator(".."), tabs.first.locator(".."))
        expect(tabs.first).to_have_attribute("id", first_id)
        expect(page.locator("#" + active_before_drag)).to_have_attribute("aria-selected", "true")
        expect(strip).not_to_have_attribute("data-reordering", "")
        tabs.nth(2).click(button="middle")
        expect(tabs).to_have_count(49)
        expect(page.locator("#" + active_before_drag)).to_have_attribute("aria-selected", "true")

        for width_px in [840, 1024, 1280, 1440, 1920]:
            page.set_viewport_size({"width": width_px, "height": 800})
            page.locator("#open-tabs-button").click()
            popup = page.locator("#open-tabs-popup")
            expect(popup).to_be_visible()
            rect = popup.bounding_box()
            assert rect and rect["x"] >= 0 and rect["x"] + rect["width"] <= width_px
            finder.press("Escape")
            expect(page.locator("#open-tabs-button")).to_be_focused()

        page.locator("#tab-actions-button").click()
        page.get_by_role("menuitem", name=tr("Close other tabs", "بستن سایر تب‌ها")).click()
        expect(tabs).to_have_count(1)

        page.keyboard.press("Control+n")
        page.locator(".cm-content").press_sequentially("unsaved alpha")
        page.keyboard.press("Control+n")
        page.locator(".cm-content").press_sequentially("unsaved beta")
        expect(tabs).to_have_count(3)
        page.locator("#tab-actions-button").click()
        page.get_by_role("menuitem", name=tr("Close all tabs", "بستن همهٔ تب‌ها")).click()
        confirm = page.locator("#confirm-modal")
        expect(confirm).to_be_visible()
        page.locator("#confirm-accept").click()
        expect(confirm).to_be_visible()
        page.locator("#confirm-cancel").click()
        expect(tabs).to_have_count(3)
        expect(mirror).to_have_value("unsaved beta")

        fault = True
        page.keyboard.press("Control+w")
        expect(confirm).to_be_visible()
        page.locator("#confirm-alternate").click()
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "error")
        expect(tabs).to_have_count(3)
        expect(mirror).to_have_value("unsaved beta")
        fault = False
        page.keyboard.press("Control+w")
        expect(confirm).to_be_visible()
        page.locator("#confirm-alternate").click()
        expect(tabs).to_have_count(2)
        assert output.read_text(encoding="utf-8") == "unsaved beta"
        page.keyboard.press("Control+w")
        expect(confirm).to_be_visible()
        page.locator("#confirm-accept").click()
        expect(tabs).to_have_count(1)
        page.keyboard.press("Control+w")
        # With every document closed, the workspace is a new tab: it starts a
        # document in its own place, and "+" opens another one after the tabs.
        new_tab = page.locator("#document-tab-new")
        expect(tabs).to_have_count(1)
        expect(new_tab).to_have_attribute("aria-selected", "true")
        page_panel = page.locator("#new-tab-page")
        expect(page_panel).to_be_visible()
        expect(page.locator("#workspace-save")).to_be_hidden()
        for expected_count in (1, 2):
            if expected_count == 2:
                page.locator("#tab-new-document").click()
                expect(tabs).to_have_count(2)
                expect(new_tab).to_have_attribute("aria-selected", "true")
            page_panel.locator('.new-tab-type[data-type="article"]').click()
            expect(new_tab).to_have_count(0)
            expect(tabs).to_have_count(expected_count)
            expect(tabs.last).to_have_attribute("aria-selected", "true")
        # Closing a new tab returns to the tab it was opened from.
        page.keyboard.press("Control+t")
        expect(new_tab).to_be_visible()
        page.keyboard.press("Control+w")
        expect(new_tab).to_have_count(0)
        expect(tabs.last).to_have_attribute("aria-selected", "true")
        first_new, second_new = [tab.get_attribute("aria-label") for tab in tabs.all()]
        assert first_new != second_new
        assert all(tr("New article", "مقالهٔ تازه") in name for name in [first_new, second_new])
        assert not errors


def test_header_formatting_and_insert(component_browser, frontend_url, tmp_path, monkeypatch):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "document.md"
    source.write_text("Alpha", encoding="utf-8")
    image_source = tmp_path / "incoming" / "folio.png"
    image_source.parent.mkdir()
    guides = Path(__file__).resolve().parents[2] / "docs" / "guides"
    copyfile(guides / "images" / "logo.png", image_source)
    engine = EngineService()
    image_result = None

    def native(command, args):
        if command == "sidecar_request":
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(source)]
        if command == "pick_document_asset":
            return image_result
        return None

    with component_browser.new_context(viewport={"width": 1440, "height": 800}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'write', theme:'dark'}));
            globalThis.__TAURI__={core:{invoke:async(c,a={})=>{
              const result = await nativeInvoke(c,a);
              if (c === 'pick_document_asset') window.assetPickerReturned = true;
              return result;
            }}, event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        mirror = page.locator("#markdown-editor")
        editor = page.locator(".cm-content")
        expect(mirror).to_have_value("Alpha")
        format_bar = page.locator(".document-toolbar")
        modes = format_bar.locator(".view-modes")
        write = modes.get_by_role("radio", name="Document")
        source_mode = modes.get_by_role("radio", name="Source")
        expect(page.locator(".editor-header")).to_have_css("background-color", "rgb(17, 17, 17)")
        expect(modes).to_have_css("border-inline-end-width", "1px")
        expect(modes).to_have_css("border-inline-start-width", "0px")
        expect(write).to_have_css("background-color", "rgb(41, 41, 41)")
        expect(source_mode).to_have_css("background-color", "rgba(0, 0, 0, 0)")
        write.press("ArrowRight")
        expect(source_mode).to_have_attribute("aria-checked", "true")
        expect(source_mode).to_be_focused()
        expect(source_mode).to_have_css("background-color", "rgb(41, 41, 41)")
        source_mode.press("Home")
        expect(write).to_have_attribute("aria-checked", "true")
        expect(mirror).to_have_value("Alpha")
        for command, expected in (
            ("bold", "**Alpha**"),
            ("highlight", "==Alpha=="),
            ("link", "[Alpha](https://)"),
            ("bullet-list", "- Alpha"),
        ):
            editor.press("Control+a")
            format_bar.locator(f'[data-editor-command="{command}"]:visible').click()
            expect(editor).to_be_focused()
            expect(mirror).to_have_value(expected)
            editor.press("Control+z")
            expect(mirror).to_have_value("Alpha")

        editor.press("Control+a")
        editor.press("Control+b")
        expect(mirror).to_have_value("**Alpha**")
        editor.press("Control+z")
        expect(mirror).to_have_value("Alpha")
        editor.press("Control+a")
        editor.press("Control+Shift+p")
        query = page.locator("#command-query")
        query.fill("bold")
        command = page.locator('#command-list [data-command-id="format-bold"]')
        expect(command).to_contain_text("Ctrl B")
        command.click()
        expect(mirror).to_have_value("**Alpha**")
        editor.press("Control+z")
        expect(mirror).to_have_value("Alpha")

        expect(format_bar.get_by_role("button", name="Highlight")).to_be_visible()
        expect(page.locator('#insert-menu [data-editor-command="highlight"]')).to_have_count(0)
        insert = page.locator("#insert-menu-button")
        insert.press("ArrowUp")
        menu = page.locator("#insert-menu")
        last = menu.locator('[data-editor-command="mermaid"]')
        first = menu.locator('[data-editor-command="table"]')
        expect(last).to_be_focused()
        last.press("Home")
        expect(first).to_be_focused()
        first.press("Escape")
        expect(insert).to_be_focused()
        expect(menu).to_be_hidden()
        editor.press("Control+a")
        insert.click()
        page.locator('#insert-menu [data-editor-command="link"]').click()
        expect(mirror).to_have_value("[Alpha](https://)")
        expect(editor).to_be_focused()
        editor.press("Control+z")
        expect(mirror).to_have_value("Alpha")
        for command, pattern in (("table", r"\|.+\|.+\|"), ("footnote", r"\[\^1\]:")):
            editor.press("Control+End")
            insert.click()
            page.locator(f'#insert-menu [data-editor-command="{command}"]').click()
            expect(mirror).to_have_value(re.compile(pattern))
            expect(editor).to_be_focused()
            editor.press("Control+z")
            expect(mirror).to_have_value("Alpha")

        editor.press("Control+End")
        page.keyboard.insert_text("\n\n")
        line_insert = page.locator(".cm-line-insert")
        line_insert.click()
        expect(page.locator("#insert-menu")).to_be_visible()
        page.keyboard.press("Escape")
        expect(editor).to_be_focused()
        expect(mirror).to_have_value("Alpha\n\n")
        line_insert.click()
        page.locator('#insert-menu [data-editor-command="table"]').click()
        expect(mirror).to_have_value(re.compile(r"Alpha\n\n\|.+\|"))
        editor.press("Control+z")
        expect(mirror).to_have_value("Alpha\n\n")
        editor.press("Control+z")
        expect(mirror).to_have_value("Alpha")
        expect(line_insert).to_be_hidden()
        insert.click()
        page.locator("#insert-image").click()
        page.wait_for_function("window.assetPickerReturned === true")
        expect(mirror).to_have_value("Alpha")
        image_result = str(image_source)
        insert.click()
        page.locator("#insert-image").click()
        expect(mirror).to_have_value(re.compile(r"!\[folio\.png\]\([^\n]*folio\.png\)"))
        assert source.read_text(encoding="utf-8") == "Alpha"


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_insert_menu_keeps_visibility_and_focus_with_its_actual_trigger(
    component_browser, frontend_url, engine_service, tmp_path, locale
):
    source = tmp_path / "insert.md"
    source.write_text("Alpha", encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 1440, "height": 800}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"""localStorage.setItem('mardas.desktop.locale', '{locale}');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({{
              onboardingComplete:true, autoPreview:false, viewMode:'write'}}));
            globalThis.__TAURI__={{core:{{invoke:(c,a={{}})=>nativeInvoke(c,a)}},
              event:{{listen:async()=>()=>{{}}}}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#markdown-editor")).to_have_value("Alpha")
        editor = page.locator(".cm-content")
        toolbar = page.locator("#insert-menu-button")
        line = page.locator(".cm-line-insert")
        menu = page.locator("#insert-menu")
        first = menu.locator('[data-editor-command="table"]')
        heading = page.locator("#heading-menu-button")
        editor.press("Control+End")
        page.keyboard.press("Enter")
        page.keyboard.press("Enter")

        line.click()
        expect(first).to_be_focused()
        expect(line).to_have_attribute("aria-expanded", "true")
        expect(toolbar).to_have_attribute("aria-expanded", "false")
        page.set_viewport_size({"width": 1360, "height": 760})
        expect(first).to_be_focused()
        first.press("Escape")
        expect(editor).to_be_focused()
        expect(line).to_have_attribute("aria-expanded", "false")

        line.click()
        heading.dispatch_event("click")
        expect(page.locator("#heading-menu")).to_be_visible()
        expect(menu).to_be_hidden()
        expect(line).to_have_attribute("aria-expanded", "false")
        page.keyboard.press("Escape")
        expect(heading).to_be_focused()

        toolbar.click()
        expect(first).to_be_focused()
        expect(toolbar).to_have_attribute("aria-expanded", "true")
        toolbar.click()
        expect(menu).to_be_hidden()
        expect(toolbar).to_have_attribute("aria-expanded", "false")
        toolbar.press("ArrowDown")
        expect(first).to_be_focused()
        first.press("Escape")
        expect(toolbar).to_be_focused()
        expect(page.locator("#markdown-editor")).to_have_value("Alpha\n\n")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_editor_retains_actions_when_panels_compete_for_space(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "notes.md"
    source.write_text(
        '---\ntitle: "Existing"\nauthors:\n  - name: Ada\n---\n\n# Heading\n\n==Highlight== `x == y`.\n\n[Read the section](#second-section)\n\n## Second section\n',
        encoding="utf-8",
    )

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 1920, "height": 820}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:true, viewMode:'write'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator(".cm-md-highlight")).to_have_text("Highlight")
        link_line = page.locator(".cm-line", has_text="Read the section")
        point = link_line.evaluate(
            """node => {
              const range = document.createRange();
              range.selectNodeContents(node);
              const rect = [...range.getClientRects()].find(r => r.width > 30 && r.width < node.offsetWidth);
              return {x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2};
            }"""
        )
        page.mouse.click(point["x"], point["y"], button="right")
        follow_link = page.locator('[data-context-action="followLink"]')
        expect(follow_link).to_be_visible()
        follow_link.click()
        expect(page.locator("#editor-section-status")).to_have_text("Second section")
        menu = page.locator("#workspace-layout-button")
        menu.click()
        page.locator("#workspace-toggle-files").click()
        page.keyboard.press("Escape")
        menu.click()
        page.locator("#workspace-toggle-sidebar").click()
        expect(page.locator("#preview-pane, #editor-preview-toggle")).to_have_count(0)
        expect(page.locator(".editor-header > :not(.tab-bar)")).to_have_count(0)
        for action in ("#workspace-save", "#workspace-export"):
            expect(page.locator(f".document-toolbar {action}")).to_be_visible()
        for action in ("#workspace-toggle-sidebar", "#workspace-show-outline"):
            expect(page.locator(f"#workspace-layout-menu {action}")).to_have_count(1)

        title = page.locator("#frontmatter-form input[name=title]")
        expect(page.locator("#frontmatter-form input[name=author]")).to_be_disabled()
        title.fill("Pending عنوان")
        page.locator("#sidebar-tab-assets").click()
        page.locator("#sidebar-tab-frontmatter").click()
        expect(title).to_have_value("Pending عنوان")
        expect(page.locator("#metadata-draft-status")).to_be_visible()
        page.locator("#metadata-apply").click()
        expect(page.locator("#markdown-editor")).to_have_value(re.compile('title: "Pending عنوان"'))
        page.locator(".cm-content").press("Control+z")
        expect(page.locator("#markdown-editor")).to_have_value(re.compile('title: "Existing"'))

        for width in (1600, 1440, 1280, 1240, 1153, 1152, 1101, 1100, 840):
            page.set_viewport_size({"width": width, "height": 820})
            page.wait_for_function(
                """() => {
                  const tool = document.querySelector('.document-toolbar');
                  const pane = document.querySelector('#document-tab-panel');
                  const b = tool.getBoundingClientRect();
                  return pane.clientWidth >= 380 &&
                    ['#insert-menu-button', '#format-find'].every(id => {
                      const control = document.querySelector(id);
                      const c = control.getBoundingClientRect();
                      const hit = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
                      return c.width > 0 && c.left >= b.left && c.right <= b.right && control.contains(hit);
                    });
                }"""
            )
        appearance = page.locator(".document-toolbar #writing-appearance-button")
        for size in (1920, 960, 840):
            page.set_viewport_size({"width": size, "height": 820})
            appearance.click()
            width_setting = page.locator("#writing-width")
            for width in (50, 75, 90, 100):
                width_setting.fill(str(width))
                assert page.locator(".cm-content").evaluate(
                    "(node, width) => Math.abs(node.offsetWidth / node.parentElement.clientWidth * 100 - width) < 1",
                    width,
                ), (size, width)
            page.keyboard.press("Escape")
            expect(appearance).to_be_focused()
        page.locator("#command-query").click()
        page.locator("#command-query").fill("درج جدول" if locale == "fa" else "insert table")
        expect(page.locator("#command-list .command-item").first).to_have_attribute(
            "data-command-id", "format-table"
        )
        page.locator("#command-query").fill("Heading")
        page.locator('[data-command-scope="headings"]').click()
        expect(page.locator("#command-query")).to_have_value("Heading")
        expect(page.locator("#command-list .command-item")).to_contain_text("Heading")
        page.locator('[data-command-scope="commands"]').click()
        expect(page.locator("#command-query")).to_have_value("Heading")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_shortcuts_follow_the_focused_surface_and_keyboard_layout(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "Scratch.md"
    source.write_text(SOURCE, encoding="utf-8")
    opened = tmp_path / "Imported.md"
    opened.write_text("# Imported from Library\n", encoding="utf-8")
    pickers: list[str] = []

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        if command in {"pick_library_files", "pick_markdown_files"}:
            pickers.append(command)
            return [str(opened)]
        return None

    with component_browser.new_page(viewport={"width": 1280, "height": 900}) as page:
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete:true, autoPreview:false, viewMode:'source'}));
                globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
                  event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        body = page.locator("body")
        mirror = page.locator("#markdown-editor")
        expect(mirror).to_have_value(SOURCE)
        page.locator(".cm-content").press("Control+End")
        page.keyboard.insert_text("Unsaved work")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")

        def shortcut(letter, **options):
            persian = {"n": "د", "o": "خ", "f": "ب", "p": "ح", "s": "س"}
            return page.evaluate(
                """options => document.activeElement.dispatchEvent(new KeyboardEvent(
                  'keydown', { bubbles:true, cancelable:true, composed:true, ctrlKey:true,
                    ...options }))""",
                {
                    "key": persian[letter] if locale == "fa" else letter,
                    "code": f"Key{letter.upper()}",
                }
                | options,
            )

        page.locator("#open-library").click()
        expect(body).to_have_attribute("data-view", "library")
        add = page.locator("#shelf-add")
        search = page.locator("#shelf-search")
        assert shortcut("n", isComposing=True)
        expect(add).to_have_attribute("aria-expanded", "false")
        assert not shortcut("s")
        assert not shortcut("s", shiftKey=True)
        assert not shortcut("f")
        expect(search).to_be_focused()
        expect(page.locator("#find-bar")).to_be_hidden()
        assert not shortcut("n")
        expect(add).to_have_attribute("aria-expanded", "true")
        expect(body).to_have_attribute("data-view", "library")
        page.keyboard.press("Escape")

        page.locator("#open-library").evaluate(
            """el => { el.focus(); el.addEventListener(
              'keydown', event => event.preventDefault(), { once:true }); }"""
        )
        assert not shortcut("p")
        query = page.locator("#command-query")
        expect(query).to_have_attribute("aria-expanded", "false")
        assert not shortcut("p")
        expect(query).to_be_focused()
        expect(page.locator('[data-command-scope="files"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        page.keyboard.press("Escape")

        assert not shortcut("o")
        expect(body).to_have_attribute("data-view", "workspace")
        expect(mirror).to_have_value("# Imported from Library\n")
        assert pickers == ["pick_library_files"]
        assert source.read_text(encoding="utf-8") == SOURCE

        page.locator("#document-tabs .tab-activate").first.click()
        expect(mirror).to_have_value(SOURCE + "Unsaved work")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")
        assert not shortcut("f")
        expect(page.locator("#find-query")).to_be_focused()
        page.keyboard.press("Escape")
        assert not shortcut("s")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
        assert source.read_text(encoding="utf-8") == SOURCE + "Unsaved work"

        page.locator('.area-nav [data-area="export"]').click()
        expect(body).to_have_attribute("data-view", "export")
        assert not shortcut("s")
        assert shortcut("f")
        expect(page.locator("#find-bar")).to_be_hidden()
        assert not shortcut("p", shiftKey=True)
        expect(page.locator('[data-command-scope="commands"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        page.keyboard.press("Escape")
        page.locator('.area-nav [data-area="workspace"]').click()
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_widening_workspace_recovers_focus_from_closing_drawer(
    component_browser, frontend_url, engine_service, tmp_path, locale
):
    source = tmp_path / "draft.md"
    source.write_text('---\ntitle: "Existing"\n---\n\n# Draft\n', encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 740, "height": 820}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#editor-path")).to_have_attribute("title", str(source))
        grid = page.locator(".authoring-grid")
        expect(grid).to_have_attribute("data-side-drawers", "true")
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
        title = page.locator("#frontmatter-form input[name=title]")
        title.focus()
        expect(title).to_be_focused()

        page.set_viewport_size({"width": 1500, "height": 820})
        expect(grid).to_have_attribute("data-side-drawers", "false")
        expect(grid).to_have_attribute("data-sidebar-open", "false")
        expect(page.locator("#markdown-editor")).to_have_value(source.read_text(encoding="utf-8"))
        expect(page.locator(".cm-content")).to_be_focused(timeout=2000)

        page.set_viewport_size({"width": 740, "height": 820})
        expect(grid).to_have_attribute("data-side-drawers", "true")
        expect(grid).to_have_attribute("data-sidebar-open", "false")
        expect(page.locator(".cm-content")).to_be_focused()

        page.set_viewport_size({"width": 1500, "height": 820})
        expect(grid).to_have_attribute("data-side-drawers", "false")
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
        expect(grid).to_have_attribute("data-sidebar-open", "true")
        title.focus()

        for width, drawers in [(740, "true"), (1500, "false")]:
            page.set_viewport_size({"width": width, "height": 820})
            expect(grid).to_have_attribute("data-side-drawers", drawers)
            expect(grid).to_have_attribute("data-sidebar-open", "true")
            expect(title).to_be_focused()


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_workspace_and_settings_restore_their_own_preferences(
    component_browser, frontend_url, engine_service, tmp_path, locale
):
    source = tmp_path / "layout.md"
    content = "# Outline\n\nKeep these bytes.\n"
    source.write_text(content, encoding="utf-8")
    layout_key = "mardas.desktop.workspace-layout.v2"
    settings_key = "mardas.desktop.preferences.v1"

    launch_paths = [str(source)]

    def native(command, args):
        if command == "take_launch_files":
            paths = launch_paths.copy()
            launch_paths.clear()
            return paths
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 1500, "height": 820}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"""if (!localStorage.getItem('{layout_key}')) {{
              localStorage.setItem('{layout_key}', JSON.stringify({{
                filesOpen:true, filesWidth:300, navigatorTab:'outline'
              }}));
              localStorage.setItem('{settings_key}', JSON.stringify({{
                onboardingComplete:true, theme:'light', documentZoom:110
              }}));
              localStorage.setItem('mardas.desktop.locale', '{locale}');
            }}
            globalThis.__TAURI__={{core:{{invoke:(c,a={{}})=>nativeInvoke(c,a)}},
              event:{{listen:async()=>()=>{{}}}}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#editor-path")).to_have_attribute("title", str(source))
        file_tab = page.locator("#navigator-tab-files")
        outline_tab = page.locator("#navigator-tab-outline")
        expect(outline_tab).to_have_attribute("aria-selected", "true")
        files_handle = page.locator("#file-resizer")
        expect(files_handle).to_have_attribute("aria-valuenow", "300")
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-files").click()
        page.keyboard.press("Escape")
        expect(file_tab).to_have_attribute("aria-selected", "true")
        file_tab.press("ArrowRight" if locale == "en" else "ArrowLeft")
        expect(outline_tab).to_be_focused()
        expect(outline_tab).to_have_attribute("aria-selected", "true")
        files_handle.press("End")
        expect(files_handle).to_have_attribute("aria-valuenow", "360")

        page.locator("#settings-button").click()
        page.locator('#setting-theme label:has(input[value="dark"])').click()
        page.locator("#setting-document-zoom").fill("125")
        page.locator("#settings-form button[type=submit]").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        expect(page.locator("html")).to_have_attribute("lang", locale)
        expect(page.locator("#document-zoom-reset")).to_have_text("125%")
        assert page.evaluate(
            "(key) => JSON.parse(localStorage.getItem(key)).onboardingComplete", settings_key
        )

        page.reload()
        page.locator('.area-nav [data-area="workspace"]').click()
        expect(page.locator("#editor-path")).to_have_attribute("title", str(source))
        expect(outline_tab).to_have_attribute("aria-selected", "true")
        expect(files_handle).to_have_attribute("aria-valuenow", "360")
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        expect(page.locator("html")).to_have_attribute("lang", locale)
        expect(page.locator("#document-zoom-reset")).to_have_text("125%")
        page.locator("#settings-button").click()
        zoom = page.locator("#setting-document-zoom")
        problem = page.locator("#settings-zoom-problem")
        submit = page.locator("#settings-form button[type=submit]")
        zoom.fill("")
        submit.click()
        expect(page.locator("#settings-modal")).to_be_visible()
        expect(zoom).to_be_focused()
        expect(zoom).to_have_attribute("aria-invalid", "true")
        expect(problem).to_have_text("Use a number." if locale == "en" else "یک عدد بنویس.")
        assert (
            page.evaluate(
                "(key) => JSON.parse(localStorage.getItem(key)).documentZoom", settings_key
            )
            == 125
        )

        zoom.fill("210")
        submit.click()
        expect(zoom).to_have_attribute("aria-invalid", "true")
        expect(problem).to_contain_text("outside" if locale == "en" else "محدوده")
        zoom.fill("135")
        expect(problem).to_be_empty()
        submit.click()
        expect(page.locator("#settings-modal")).to_be_hidden()
        expect(page.locator("#document-zoom-reset")).to_have_text("135%")
        assert source.read_text(encoding="utf-8") == content


def test_shell_grid_rows_have_one_unconditional_owner(component_browser, frontend_url):
    page = component_browser.new_page()
    try:
        page.goto(frontend_url + "/index.html")
        owners = page.evaluate(
            """() => {
              const selectors = ['.shell', 'body[data-view="workspace"] .shell',
                'body[data-view="workspace"] .editor-pane', '.preview-pane'];
              const owners = Object.fromEntries(selectors.map(key => [key, []]));
              function visit(sheet) {
                for (const rule of sheet.cssRules) {
                  if (rule instanceof CSSImportRule) visit(rule.styleSheet);
                  if (!(rule instanceof CSSStyleRule) || !rule.style.gridTemplateRows) continue;
                  for (const selector of rule.selectorText.split(', ')) {
                    if (Object.hasOwn(owners, selector)) owners[selector].push(sheet.href);
                  }
                }
              }
              for (const sheet of document.styleSheets) if (sheet.href) visit(sheet);
              return owners;
            }"""
        )
        for selector, paths in owners.items():
            assert len(paths) == 1, (selector, paths)
    finally:
        page.close()
