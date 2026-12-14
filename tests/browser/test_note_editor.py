"""First-use and literal authoring through the Note surface and real engine."""

import json

import pytest
from playwright.sync_api import expect


@pytest.mark.parametrize(("locale", "theme", "width"), [("en", "light", 1180), ("fa", "dark", 740)])
def test_note_editor_starts_with_writing_and_keeps_literal_text(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, locale, theme, width
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    destination = tmp_path / "Meeting یادداشت.txt"
    editable_copy = tmp_path / "Meeting copy.txt"
    read_only = False
    article = tmp_path / "article.md"
    article.write_text("# Markdown heading\n", encoding="utf-8")
    literal = "**Meeting** # agenda\n  زمان: ۱۴۰۵/۰۱/۱۲\n  " + "ABC123" * 115
    title = "Note" if locale == "en" else "یادداشت"
    editor_name = "Note text" if locale == "en" else "متن یادداشت"

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method == "system.health":
                return {"engine_version": "component", "runtime": {"platform": "test"}}
            if method == "system.capabilities":
                return engine_service.capabilities()
            result = engine_service.dispatch(method, params)
            if method == "document.read_text" and read_only and params["path"] == str(destination):
                result["read_only"] = True
            return result
        if command == "take_launch_files":
            return []
        if command == "pick_text_output":
            assert args["suggested_path"].endswith(".txt")
            return str(editable_copy if read_only else destination)
        if command == "pick_markdown_files":
            return [str(article)]
        return None

    with component_browser.new_context(viewport={"width": width, "height": 800}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        settings = json.dumps(
            {"onboardingComplete": True, "autoPreview": False, "viewMode": "source", "theme": theme}
        )
        page.add_init_script(
            f"""
            localStorage.setItem('mardas.desktop.locale', {json.dumps(locale)});
            localStorage.setItem('mardas.desktop.preferences.v1', {json.dumps(settings)});
            globalThis.__TAURI__ = {{
              core: {{invoke: (c, a = {{}}) => nativeInvoke(c, a)}},
              event: {{listen: async () => () => {{}}}}
            }};
            """
        )
        page.goto(frontend_url)
        assert not errors, errors
        expect(page.locator("html")).to_have_attribute("dir", "rtl" if locale == "fa" else "ltr")
        expect(page.locator("html")).to_have_attribute("data-theme", theme)
        page.locator("#shelf-add").press("ArrowDown")
        page.get_by_role("menuitem", name=title, exact=True).press("Enter")
        note = page.locator('.library-item[data-type="note"]')
        note.locator(".library-open").click()

        editor = page.get_by_role("textbox", name=editor_name)
        controls = page.locator("#note-editor-controls")
        status = page.locator("#note-save-status")
        undo = page.locator(".document-history [data-editor-command=undo]")
        redo = page.locator(".document-history [data-editor-command=redo]")
        wrap = page.locator("#note-wrap")
        expect(controls).to_be_visible()
        expect(page.locator(".document-history button:visible")).to_have_count(2)
        expect(wrap).to_be_visible()
        expect(page.locator(".view-modes")).to_be_hidden()
        expect(page.locator("#workspace-toggle-formatting")).to_be_hidden()
        expect(status).to_have_attribute("data-state", "dirty")
        expect(undo).to_be_disabled()
        expect(editor).to_be_focused()
        expect(editor.locator(".cm-placeholder")).to_be_visible()
        page.keyboard.insert_text(literal)
        buffer = page.locator("#markdown-editor")
        expect(buffer).to_have_value(literal)
        expect(editor.locator(".cm-placeholder")).to_have_count(0)
        expect(undo).to_be_enabled()
        undo.click()
        expect(buffer).to_have_value("")
        expect(redo).to_be_enabled()
        redo.click()
        expect(buffer).to_have_value(literal)

        note_lines = editor.locator(".cm-line")
        expect(note_lines).to_have_count(3)
        expect(note_lines.nth(1)).to_have_text("  زمان: ۱۴۰۵/۰۱/۱۲", use_inner_text=True)
        assert note_lines.last.evaluate("el => el.offsetHeight") > note_lines.first.evaluate(
            "el => el.offsetHeight"
        )
        note_lines.first.hover()
        grip = page.locator(".text-document .cm-block-grip")
        expect(grip).to_be_visible()
        grip.press("ArrowDown")
        lines = literal.split("\n")
        expect(buffer).to_have_value("\n".join([lines[1], lines[0], lines[2]]))
        undo.click()
        expect(buffer).to_have_value(literal)
        wrap.click()
        expect(wrap).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#workspace-view")).to_have_attribute("data-note-wrap", "false")
        assert note_lines.last.evaluate("el => el.offsetHeight") == note_lines.first.evaluate(
            "el => el.offsetHeight"
        )
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        expect(buffer).to_have_value(literal)

        page.locator("#format-find").click()
        expect(page.locator("#format-find")).to_have_attribute("aria-expanded", "true")
        expect(page.locator("#find-query")).to_be_focused()
        page.locator("#find-query").fill("زمان")
        expect(page.locator("#find-count")).not_to_be_empty()
        page.keyboard.press("Escape")
        expect(editor).to_be_focused()

        editor.click(button="right")
        expect(page.locator('[data-context-action="paste"]')).to_be_enabled()
        expect(page.locator('[data-context-action="table"]')).to_have_count(0)
        page.keyboard.press("Escape")

        page.locator("#workspace-save").click()
        expect(status).to_have_attribute("data-state", "saved")
        assert destination.read_text(encoding="utf-8") == literal
        page.locator("#workspace-export").click()
        html_format = page.locator('#output-format input[value="html"]')
        page.locator('#output-format label:has(input[value="html"])').click()
        expect(html_format).to_be_checked()
        page.locator("#export-button").click()
        expect(page.locator("#export-result")).to_be_visible()
        published = destination.with_suffix(".html").read_text(encoding="utf-8")
        assert "**Meeting** # agenda" in published and "زمان: ۱۴۰۵/۰۱/۱۲" in published
        page.locator("#export-back").click()

        page.keyboard.press("Control+O")
        expect(page.locator("#editor-title")).to_have_text(article.name)
        expect(controls).to_be_hidden()
        expect(status).to_be_hidden()
        expect(page.locator(".view-modes")).to_be_visible()
        expect(page.locator(".cm-content")).to_have_attribute(
            "aria-label", "Markdown editor" if locale == "en" else "ویرایشگر Markdown"
        )

        page.locator("#open-library").click()
        note.locator(".library-open").click()
        expect(controls).to_be_visible()
        expect(wrap).to_have_attribute("aria-pressed", "false")
        expect(buffer).to_have_value(literal)
        page.locator(".document-tab.active .tab-close").click()
        page.locator("#open-library").click()
        read_only = True
        note.locator(".library-open").click()
        expect(controls).to_be_visible()
        expect(wrap).to_have_attribute("aria-pressed", "true")
        expect(buffer).to_have_value(literal)
        expect(status).to_have_attribute("data-state", "read-only")
        expect(page.locator("#workspace-save")).to_be_disabled()
        expect(page.locator("#note-edit-copy")).to_be_visible()
        page.locator("#note-edit-copy").click()
        expect(status).to_have_attribute("data-state", "saved")
        expect(page.locator("#note-edit-copy")).to_be_hidden()
        assert editable_copy.read_text(encoding="utf-8") == literal
        assert destination.read_text(encoding="utf-8") == literal
        assert not errors, errors
