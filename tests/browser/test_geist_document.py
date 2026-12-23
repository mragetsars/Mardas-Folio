from __future__ import annotations

import re
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.mermaid import render_mermaid_to_svg
from tests._paths import ROOT

GUIDE = (ROOT / "docs" / "guides" / "GUIDE.en.md").read_text(encoding="utf-8")
GUIDE_DIAGRAM = re.findall(r"```mermaid\s*\n(.*?)\n```", GUIDE, re.S)[1]

CODE = 'return_value = "test"\nprint(42)\n# ' + "keep this line visible " * 20

SOURCE = (
    GUIDE.split("\n---\n", 1)[0]
    + "\n---\n\n"
    + (
        "# Example document\n\n"
        "- [ ] Check the figures\n\n"
        "| Name | Value |\n| --- | ---: |\n| فارسی | 1 |\n| Two words | 2 |\n\n"
        '~~~{.python .numberLines title="main.py" linenostart=10 hl_lines="11"}\n'
        f"{CODE}\n~~~\n\n"
        "~~~diff\n+++ b/main.py\n-old\n+new\n~~~\n\n"
        "Use $E=mc^2$ in context.\n\n$$\nx^2+1\n$$\n\n"
        "<details><summary>More information</summary><p>Additional text</p></details>\n\n"
        f"~~~mermaid\n{GUIDE_DIAGRAM}\n~~~\n\n"
        "## Other topic\n\nParagraph under other topic.\n\n"
        "### Nested topic\n\nNested content.\n"
    )
)


def test_monochrome_editor_keeps_callout_colours(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "callouts.md"
    kinds = ("note", "important", "tip", "warning", "caution")
    source.write_text(
        "# Demo\n\n" + "\n\n".join(f"> [!{kind.upper()}]\n> Text" for kind in kinds),
        encoding="utf-8",
    )

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_page(viewport={"width": 1200, "height": 960}) as page:
        page.expose_function("nativeInvoke", native)
        page.add_init_script("""
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete:true, autoPreview:false, viewMode:'write'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
                event:{listen:async()=>()=>{}}};
        """)
        page.goto(frontend_url)
        expect(page.locator("html")).to_have_attribute("data-accent", "monochrome")
        badges = page.locator(".cm-md-callout-head .cm-callout-badge")
        expect(badges).to_have_count(len(kinds))
        for mode in ("light", "dark"):
            page.evaluate("theme => document.documentElement.dataset.theme = theme", mode)
            styles = badges.evaluate_all("""badges => badges.map(badge => [
                getComputedStyle(badge).color,
                getComputedStyle(badge.closest('.cm-md-callout-head')).backgroundColor
            ])""")
            labels, fills = zip(*styles, strict=True)
            assert len(set(labels)) == len(set(fills)) == len(kinds)
            assert all(len(set(re.findall(r"\d+", color))) > 1 for color in labels)


def test_editor_diagram_separates_repeated_connections(component_browser, frontend_url):
    for direction, axis, size in [("TD", "x", "width"), ("LR", "y", "height")]:
        svg = render_mermaid_to_svg(f"flowchart {direction}\nA -->|validate| B\nB -->|retry| A")
        assert svg
        with component_browser.new_page() as page:
            page.goto(f"{frontend_url}/styles/authoring.css")
            groups = page.evaluate(
                """async (markup) => {
                  const { prepareEditorDiagram } =
                    await import('/js/features/workspace/editor-diagram.mjs');
                  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
                  const svg = prepareEditorDiagram(doc.documentElement);
                  return [...svg.querySelectorAll('.md2pdf-mermaid-edge')].map(edge => ({
                    path: edge.querySelector('path').getAttribute('d'),
                    label: Object.fromEntries(['x','y','width','height'].map(name =>
                      [name, Number(edge.querySelector('rect').getAttribute(name))]))
                  }));
                }""",
                svg,
            )
        first, second = groups
        assert first["path"] != second["path"]
        near, far = sorted((first["label"], second["label"]), key=lambda label: label[axis])
        assert near[axis] + near[size] < far[axis]


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_geist_document_controls(
    component_browser, frontend_url, tmp_path: Path, monkeypatch, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    source = tmp_path / "report.md"
    source.write_text(SOURCE, encoding="utf-8")
    bibliography = ROOT / "docs" / "guides" / "GUIDE.references.bib"
    (tmp_path / bibliography.name).write_bytes(bibliography.read_bytes())
    markdown_output = tmp_path / "report-copy.md"
    json_source = tmp_path / "settings.json"
    json_source.write_text(
        '{"nested": {"label":"alpha", "enabled": true, "count":23}}', encoding="utf-8"
    )
    errors = []
    selections = iter([[str(source)], [str(json_source)]])

    def native(command, args):
        if command == "sidecar_request":
            if args["method"] == "system.health":
                return engine.health()
            if args["method"] == "system.capabilities":
                return engine.capabilities()
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return []
        if command == "pick_library_files":
            return next(selections)
        if command == "pick_markdown_output":
            assert args["suggested_path"].endswith("-copy.md")
            return str(markdown_output)
        return None

    with component_browser.new_context(
        viewport={"width": 1440, "height": 900},
        color_scheme="light",
        device_scale_factor=1.25 if locale == "fa" else 1,
    ) as context:
        page = context.new_page()
        page.set_default_timeout(7000)
        page.route(
            "**/js/vendor/mathjax/tex-svg-full.js",
            lambda route: route.fulfill(
                path=ROOT / "src" / "mardas_folio" / "assets" / "mathjax" / "tex-svg-full.js",
                content_type="text/javascript",
            ),
        )
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on(
            "console",
            lambda message: (
                errors.append(message.text)
                if message.text.startswith("CodeMirror plugin crashed")
                else None
            ),
        )
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1',JSON.stringify({
              onboardingComplete:true, autoPreview:true, viewMode:'write'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};

            Object.defineProperty(navigator, 'clipboard', {
              value: {writeText: async (value) => { window.copiedCode = value; }}
            });"""
        )
        page.goto(frontend_url)
        expect(page.locator('.editor-surface[data-editor="codemirror"]')).to_have_count(1)
        import_files = page.locator("#shelf-import")
        expect(import_files).to_have_css("background-color", "rgb(0, 0, 0)")
        expect(page.locator("#library-view")).to_have_css("background-color", "rgb(255, 255, 255)")
        expect(page.locator("[data-i18n=shelfHint]")).to_have_count(0)
        import_files.click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        write = page.locator('[data-view-mode="write"].view-mode')
        source_mode = page.locator('[data-view-mode="source"].view-mode')
        expect(write).to_have_attribute("aria-checked", "true")
        write.press("ArrowRight")
        expect(source_mode).to_have_attribute("aria-checked", "true")
        write.click()
        expect(write).to_have_attribute("aria-checked", "true")

        editor = page.locator(".cm-editor[data-editor-mode='live']")
        fold = editor.locator(".cm-section-toggle").first
        expect(fold).to_have_attribute("aria-expanded", "true")
        fold.click()
        expect(fold).to_have_attribute("aria-expanded", "false")
        expect(editor.locator(".cm-md-table")).to_be_hidden()
        fold.click()
        expect(fold).to_have_attribute("aria-expanded", "true")
        expect(editor.locator(".cm-md-table th")).to_have_count(2)
        expect(editor.locator(".cm-md-table th").nth(1)).to_have_css("border-left-width", "1px")
        table = editor.locator(".cm-md-table")
        cell = table.locator("td").first
        panel = page.locator(".cm-table-cell-editor")
        draft = page.locator(".cm-table-cell-input")
        source_text = page.locator("#markdown-editor")
        left = panel.locator("[data-cell-alignment=left]")
        center = panel.locator("[data-cell-alignment=center]")
        expect(cell).to_have_css("direction", "rtl")
        expect(cell).to_have_css("text-align", "start")
        expect(table.locator("th").nth(1)).to_have_css("text-align", "center")
        expect(table.locator("td").nth(1)).to_have_css("text-align", "center")
        rendered_cell = cell.locator(".cm-table-cell-content")
        geometry = rendered_cell.bounding_box()
        expect(table.locator(".cm-table-handle-active")).to_have_count(0)
        cell.click()
        expect(table.locator(".cm-table-handle-active")).to_have_count(2)
        assert rendered_cell.bounding_box() == geometry
        header_bounds = table.locator("th").first.bounding_box()
        row_control = table.locator(".cm-table-handle-active[data-table-select=row]").bounding_box()
        column_control = table.locator(
            ".cm-table-handle-active[data-table-select=column]"
        ).bounding_box()
        assert geometry and header_bounds and row_control and column_control
        assert abs(row_control["x"] + row_control["width"] / 2 - header_bounds["x"]) <= 2
        assert abs(column_control["y"] + column_control["height"] / 2 - header_bounds["y"]) <= 2
        assert (
            page.evaluate(
                "(b) => document.elementFromPoint(b.x + 2, b.y + b.height / 2)?.dataset.tableSelect",
                row_control,
            )
            == "row"
        )
        assert (
            page.evaluate(
                "(b) => document.elementFromPoint(b.x + b.width / 2, b.y + 2)?.dataset.tableSelect",
                column_control,
            )
            == "column"
        )

        expect(draft).to_be_focused()
        expect(draft).to_have_text("فارسی")
        expect(table.locator(".cm-table-handle-active")).to_have_count(2)
        draft.press("Control+b")
        expect(draft.locator("b, strong")).to_have_text("فارسی")
        draft.press("Enter")
        expect(source_text).to_have_value(SOURCE.replace("| فارسی", "| **فارسی**"))
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        cell.click()

        draft.press("End")
        page.keyboard.type(" test")
        expect(draft).to_have_text("فارسی test")
        expect(source_text).to_have_value(SOURCE)
        draft.press("Escape")
        expect(draft).to_have_count(0)
        cell.click()
        expect(panel.locator("[data-cell-format]")).to_have_count(0)
        expect(panel.locator(".cm-table-cell-structure")).to_be_hidden()
        left.click()
        expect(cell).to_have_css("text-align", "left")
        expect(source_text).to_have_value(
            SOURCE.replace("| فارسی", "| <!--folio-align:left--> فارسی")
        )
        expect(table.locator("td").nth(2)).to_have_css("text-align", "start")
        draft.press("Enter")
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        cell.click()
        table.locator("[data-table-select=row]").nth(1).click()
        expect(draft).to_be_hidden()
        expect(panel.locator(".cm-table-cell-structure button:visible")).to_have_count(5)
        expect(table.locator(".cm-table-cell-active")).to_have_count(2)
        left.click()
        expect(source_text).to_have_value(
            SOURCE.replace(
                "| فارسی | 1 |", "| <!--folio-align:left--> فارسی | <!--folio-align:left--> 1 |"
            )
        )
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        table.locator("td").nth(1).click()
        table.locator("[data-table-select=column]").nth(1).press("Enter")
        expect(draft).to_be_hidden()
        expect(panel.locator(".cm-table-cell-structure button:visible")).to_have_count(6)
        expect(table.locator(".cm-table-cell-active")).to_have_count(3)
        auto = panel.locator("[data-cell-alignment=auto]")
        expect(auto).to_have_attribute("aria-pressed", "true")
        expect(auto.locator("use")).to_have_attribute("href", "#icon-align-auto")
        panel.locator("[data-cell-alignment=right]").click()
        right_source = (
            SOURCE.replace("| Value |", "| <!--folio-align:right--> Value |")
            .replace("| 1 |", "| <!--folio-align:right--> 1 |")
            .replace("| 2 |", "| <!--folio-align:right--> 2 |")
        )
        expect(source_text).to_have_value(right_source)
        table.locator("td").nth(1).click()
        table.locator("[data-table-select=column]").nth(1).click()
        auto.click()
        expect(table.locator("td").nth(1)).to_have_css("text-align", "center")
        expect(source_text).to_have_value(SOURCE)
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(right_source)
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        table.locator("th").first.click()
        table.locator("td").nth(2).click(modifiers=["Shift"])
        expect(table.locator(".cm-table-cell-active")).to_have_count(3)
        page.keyboard.press("Escape")
        table.locator("th").first.click()
        table.locator("td").last.click(modifiers=["Shift"])
        expect(table.locator(".cm-table-cell-active")).to_have_count(6)
        expect(panel.locator(".cm-table-cell-structure")).to_be_hidden()
        page.keyboard.press("Escape")
        table.locator("th").first.click()
        table.locator("td").last.click(modifiers=["Control"])
        expect(table.locator(".cm-table-cell-active")).to_have_count(2)
        center.click()
        expect(source_text).to_have_value(
            SOURCE.replace("| Name |", "| <!--folio-align:center--> Name |").replace(
                "| 2 |", "| <!--folio-align:center--> 2 |"
            )
        )
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        cell.click()
        table.locator("[data-table-select=row]").nth(1).click()
        panel.locator("[data-table-action=move-row-after]").click()
        expect(table.locator("tbody tr").first).to_contain_text("Two words")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        cell.click()
        table.locator("[data-table-select=column]").first.click()
        panel.locator("[data-table-action=move-column-after]").click()
        expect(table.locator("th").first).to_have_text("Value")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        resize = table.get_by_role("separator")
        resize.press("Shift+ArrowRight")
        expect(source_text).to_have_value(re.compile(r"<!--folio-width:\d+-->"))
        expect(table.locator("table")).to_have_class("cm-table-sized")
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        table.hover()
        add_column = table.locator('[data-table-extend="column"]')
        add_column.click()
        expect(table.locator("th")).to_have_count(3)
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        table.hover()
        add_row = table.locator('[data-table-extend="row"]')
        box = add_row.bounding_box()
        assert box
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x, y + 31, steps=5)
        page.mouse.up()
        expect(table.locator("tbody tr")).to_have_count(4)
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        table.locator("th").first.hover()
        grip = editor.locator(".cm-block-grip")
        table_actions = table.locator(".cm-table-actions-trigger")
        viewport = editor.locator(".cm-scroller").bounding_box()
        cell = table.locator("th").first.bounding_box()
        assert viewport and cell
        page.mouse.move(viewport["x"] + 6, cell["y"] + cell["height"] / 2)
        expect(table_actions).to_have_css("opacity", "1")
        expect(grip).to_be_visible()
        a, b = grip.bounding_box(), table_actions.bounding_box()
        assert a and b and abs(a["x"] - b["x"]) <= 2 and b["y"] > a["y"]
        table_actions.click()
        table.locator(".cm-table-actions-menu button").first.click()
        copied_table = page.evaluate("window.copiedCode")
        assert copied_table.startswith("| Name | Value |")
        assert copied_table.endswith("| Two words | 2 |")
        table.locator(".cm-table-actions-menu button").last.click()
        expect(table).to_have_count(0)
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)

        code_line = editor.locator('[data-code-line="10"]')
        filename = editor.locator(".cm-code-filename")
        expect(filename).to_have_text("main.py")
        assert filename.evaluate("element => element.scrollWidth <= element.clientWidth")
        # Only callouts keep their semantic colour under the monochrome accent.
        string = code_line.get_by_text('"test"', exact=True)
        expect(string).to_have_css("color", re.compile(r"color\(srgb ([\d.]+) \1 \1\)"))
        page.evaluate("document.documentElement.dataset.accent = 'blue'")
        expect(string).to_have_css("color", "rgb(21, 128, 61)")
        page.evaluate("document.documentElement.dataset.accent = 'monochrome'")
        expect(editor.locator(".cm-code-highlighted")).to_have_attribute("data-code-line", "11")
        expect(editor.locator(".cm-code-removed")).to_have_text("-old")
        expect(editor.locator(".cm-code-added")).to_have_text("+new")
        # Keep this brief, styled row out of CodeMirror's default font sample.
        expect(editor.locator(".cm-code-added .cm-document-text-run")).to_have_text("+new")
        settings_trigger = editor.locator(".cm-code-settings").first
        code_settings = page.locator(".cm-code-options:popover-open")
        settings_trigger.click()
        expect(code_settings).to_be_visible()
        code_settings.locator("button").first.click()
        expect(editor.locator(".cm-code-added")).not_to_have_class(re.compile("cm-code-numbered"))
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        settings_trigger.click()
        code_settings.locator("button").nth(2).click()
        line_picker = editor.locator(".cm-code-pick-bar:visible")
        expect(line_picker).to_be_visible()
        expect(editor.locator('[data-code-line="12"]')).to_have_css("cursor", "cell")
        # Clear the previous number before picking a different row directly.
        line_picker.locator("input").fill("")
        editor.locator('[data-code-line="12"]').click()
        expect(editor.locator('[data-code-line="12"]')).to_have_attribute("data-code-picked", "")
        line_picker.locator("button").last.click()
        expect(editor.locator('[data-code-line="12"]')).to_have_class(re.compile("cm-code-added"))
        settings_trigger.click()
        code_settings.locator("button").last.click()
        line_picker.locator("input").fill("۱٠")
        line_picker.locator("button").last.click()
        expect(editor.locator('[data-code-line="10"]')).to_have_class(re.compile("cm-code-removed"))
        expect(source_text).to_have_value(re.compile('added="12" removed="10"'))
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        expect(source_text).to_have_value(SOURCE)
        task = editor.locator(".cm-md-task")
        expect(task).to_have_css("width", "16px")
        before_task = task.bounding_box()
        task.click()
        mirror = page.locator("#markdown-editor")
        expect(mirror).to_have_value(re.compile(r"\[x\]", re.IGNORECASE))
        assert task.bounding_box() == before_task
        task.click()
        expect(mirror).to_have_value(SOURCE)
        wrap = editor.locator(".code-wrap-button").first
        expect(wrap).to_have_attribute("aria-pressed", "true")
        wrap.click()
        expect(wrap).to_have_attribute("aria-pressed", "false")
        expect(code_line).to_have_css("white-space", "pre")
        long_line = editor.locator(".cm-code-nowrap", has_text="keep this line visible")
        assert long_line.evaluate("element => element.scrollWidth > element.clientWidth")
        assert (
            long_line.evaluate("element => { element.scrollLeft = 64; return element.scrollLeft; }")
            > 0
        )
        expect(source_text).to_have_value(SOURCE)
        wrap.click()
        expect(code_line).to_have_css("white-space", "pre-wrap")
        copy = editor.locator(".cm-code-copy").first
        copy.click()
        expect(copy.locator("use")).to_have_attribute("href", "#icon-check")
        assert page.evaluate("window.copiedCode").rstrip("\n") == CODE
        live_disclosure = editor.locator(".cm-document-disclosure details")
        expect(live_disclosure).to_have_js_property("open", False)
        live_disclosure.locator("summary").press("Enter")
        expect(live_disclosure.locator("p")).to_be_visible()
        live_disclosure.locator("summary").click()
        expect(live_disclosure.locator("p")).to_be_hidden()
        editor.locator(".cm-disclosure-edit").click()
        disclosure_form = editor.locator(".cm-document-disclosure .cm-visual-fields")
        expect(disclosure_form).to_be_visible()
        expect(mirror).to_have_value(SOURCE)
        disclosure_form.locator("textarea").fill("Updated disclosure")
        disclosure_form.locator('button[type="submit"]').click()
        expect(mirror).to_have_value(SOURCE.replace("Additional text", "Updated disclosure", 1))
        expect(editor.locator(".cm-content")).to_be_focused()
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        metadata = editor.locator("button.cm-md-frontmatter")
        metadata.press("Enter")
        form = editor.locator(".cm-md-frontmatter-block .cm-visual-fields")
        expect(form).to_be_visible()
        title = form.locator("[data-metadata-key=title]")
        expect(title).to_have_value("Mardas Folio Guide")
        expect(form.locator("textarea[data-metadata-key=summary]")).to_have_value(
            re.compile("A complete guide")
        )
        author = form.locator('[data-metadata-key="authors.1.name"]')
        author.locator("xpath=ancestor::details").locator("summary").click()
        expect(author).to_have_value("Mardas Folio Team")
        title.fill("Folio Guide Edited")
        author.fill("Documentation Team")
        form.locator("button[type=submit]").click()
        expect(mirror).to_have_value(
            SOURCE.replace('title: "Mardas Folio Guide"', 'title: "Folio Guide Edited"').replace(
                'name: "Mardas Folio Team"', 'name: "Documentation Team"'
            )
        )
        editor.locator(".cm-content").focus()
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        editor.locator(".cm-edit-yaml").click()
        yaml_dialog = page.locator(".cm-metadata-yaml")
        expect(yaml_dialog).to_be_visible()
        yaml_editor = yaml_dialog.locator(".cm-content")
        expect(yaml_editor).to_be_focused()
        expect(yaml_dialog.locator(".cm-editor-confirmation")).to_be_hidden()
        yaml_editor.press("Tab")
        expect(yaml_dialog.locator("button:focus")).to_be_visible()
        yaml_editor.press("Control+End")
        page.keyboard.insert_text("\ncustom: {alias: value, enabled: true}")
        yaml_dialog.locator('button[type="submit"]').click()
        expect(yaml_dialog).to_be_hidden()
        expect(mirror).to_have_value(re.compile(r"custom: \{alias: value, enabled: true\}"))
        editor.locator(".cm-content").focus()
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        yaml_button = editor.locator(".cm-edit-yaml")
        expect(yaml_button).to_have_text("ویرایش YAML" if locale == "fa" else "Edit YAML")
        other_locale = "en" if locale == "fa" else "fa"
        for target in (other_locale, locale):
            page.locator("#settings-button").click()
            page.locator('button[aria-controls="settings-language"]').click()
            page.locator("#setting-locale").select_option(target)
            page.locator("#settings-form button[type='submit']").click()
            expect(yaml_button).to_have_text("ویرایش YAML" if target == "fa" else "Edit YAML")
            expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-line", has_text="Example document").click(button="right")
        context_menu = page.locator("#editor-context-menu")
        expect(context_menu).to_be_visible()
        expect(context_menu.locator('[data-context-action="copyHtml"] svg')).to_be_visible()
        page.keyboard.press("End")
        expect(context_menu.locator('[data-context-action="reveal"]')).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(context_menu.locator("button:enabled").first).to_be_focused()
        page.keyboard.press("Tab")
        expect(context_menu).to_be_hidden()
        expect(editor.locator(".cm-content")).to_be_focused()

        expect(page.locator("#editor-preview-toggle, #preview-pane")).to_have_count(0)
        expect(editor.locator(".cm-document-disclosure details")).to_have_count(1)

        def ux(en, fa):
            return fa if locale == "fa" else en

        math_dialog = page.locator(".cm-math-dialog")
        apply_math = math_dialog.locator('button[type="submit"]')
        compare = math_dialog.get_by_text(
            ux("Compare MathJax output", "مقایسهٔ خروجی MathJax"), exact=True
        )
        inline = editor.locator(".cm-md-math-preview:not(.cm-md-math-block-preview)")
        inline.locator(".cm-math-edit").press("Enter")
        expression = math_dialog.get_by_role(
            "textbox", name="فرمول" if locale == "fa" else "Equation", exact=True
        ).first
        expect(expression).to_have_value("E=mc")
        assert math_dialog.evaluate(
            """dialog => dialog.getBoundingClientRect().height
                - dialog.querySelector("form").getBoundingClientRect().height < 4"""
        )
        expression.fill("F=ma")
        exponent = math_dialog.get_by_role(
            "textbox", name="توان" if locale == "fa" else "Exponent", exact=True
        )
        exponent.fill("3")
        expect(apply_math).to_be_enabled()
        math_dialog.locator('button[type="submit"]').click()
        expect(mirror).to_have_value(SOURCE.replace("E=mc^2", "F=ma^{3}"))
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)
        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        math_dialog.get_by_role(
            "button", name="کسر" if locale == "fa" else "Fraction", exact=True
        ).click()
        math_dialog.get_by_role(
            "textbox", name="صورت" if locale == "fa" else "Numerator", exact=True
        ).fill("a")
        math_dialog.get_by_role(
            "textbox", name="مخرج" if locale == "fa" else "Denominator", exact=True
        ).click()
        math_dialog.get_by_role(
            "button", name="ریشهٔ دوم" if locale == "fa" else "Square root", exact=True
        ).click()
        math_dialog.get_by_role(
            "textbox", name="عبارت زیر ریشه" if locale == "fa" else "Radicand", exact=True
        ).fill("b")
        math_dialog.get_by_role(
            "button", name="واگردانی" if locale == "fa" else "Undo", exact=True
        ).click()
        math_dialog.get_by_role(
            "button", name="انجام دوباره" if locale == "fa" else "Redo", exact=True
        ).click()
        math_dialog.get_by_text(
            "ورود یا مشاهدهٔ TeX" if locale == "fa" else "Import or view TeX", exact=True
        ).click()
        current_tex = math_dialog.get_by_role(
            "textbox", name=ux("Current TeX", "TeX فعلی"), exact=True
        )
        expect(current_tex).to_have_value(re.compile(r"x\^\{2\}\\frac\{a\}\{\\sqrt\{b\}\}"))
        math_dialog.locator('button[type="submit"]').click()
        expect(mirror).to_have_value(re.compile(r"\\frac\{a\}\{\\sqrt\{b\}\}"))
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        math_dialog.get_by_text(
            "ورود یا مشاهدهٔ TeX" if locale == "fa" else "Import or view TeX",
            exact=True,
        ).click()
        tex = math_dialog.get_by_role(
            "textbox", name=ux("TeX to import", "TeX برای ورود"), exact=True
        )
        read_tex = math_dialog.get_by_text(
            ux("Import or view TeX", "ورود یا مشاهدهٔ TeX"), exact=True
        )
        discard_math = math_dialog.get_by_role(
            "button", name=ux("Discard draft", "کنارگذاشتن پیش‌نویس"), exact=True
        )
        discard_graph = page.locator(".cm-diagram-dialog").get_by_role(
            "button", name=ux("Discard draft", "کنارگذاشتن پیش‌نویس"), exact=True
        )
        import_tex = math_dialog.get_by_role(
            "button",
            name="ورود TeX" if locale == "fa" else "Import TeX",
            exact=True,
        )
        compare.click()
        expect(math_dialog.locator(".cm-math-dialog-preview mjx-container")).to_be_visible()
        before = math_dialog.locator(".cm-math-dialog-preview").inner_html()
        read_tex.click()
        expect(current_tex).to_have_value("x^2+1")
        expect(tex).to_have_value("")
        tex.fill(r"\frac{")
        import_tex.click()
        expect(math_dialog.locator(".cm-editor-source [role=status]")).not_to_be_empty()
        assert math_dialog.locator(".cm-math-dialog-preview").inner_html() == before
        expect(mirror).to_have_value(SOURCE)
        tex.fill(r"\begin{pmatrix}1&2\\3&4\end{pmatrix}")
        import_tex.click()
        expect(math_dialog.locator(".cm-formula-grid-row")).to_have_count(2)
        first_cell = math_dialog.get_by_role("textbox", name=ux("Row 1, column 1", "سطر 1، ستون 1"))
        first_cell.press("ArrowDown")
        expect(
            math_dialog.get_by_role("textbox", name=ux("Row 2, column 1", "سطر 2، ستون 1"))
        ).to_be_focused()
        math_dialog.get_by_role(
            "button",
            name="افزودن سطر" if locale == "fa" else "Add row",
            exact=True,
        ).click()
        expect(math_dialog.locator(".cm-formula-grid-row")).to_have_count(3)
        math_dialog.get_by_role("button", name=ux("Add column", "افزودن ستون"), exact=True).click()
        cell = math_dialog.get_by_role("textbox", name=ux("Row 3, column 3", "سطر 3، ستون 3"))
        cell.fill("5")
        expect(current_tex).to_have_value(re.compile(r"\\begin\{pmatrix\}.*5"))
        page.keyboard.press("Escape")
        discard_math.click()
        expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        math_dialog.get_by_role("button", name=ux("Integral with limits", "انتگرال با حد")).click()
        lower = math_dialog.get_by_role("textbox", name=ux("Subscript", "زیروند"), exact=True)
        upper = math_dialog.get_by_role("textbox", name=ux("Exponent", "توان"), exact=True).last
        expect(lower).to_be_focused()
        lower.fill("0")
        expect(lower).to_have_value("0")
        lower.press("Tab")
        expect(upper).to_be_focused()
        upper.fill("1")
        expect(upper).to_have_value("1")
        expect(math_dialog.locator(".cm-source-current")).to_have_value(
            re.compile(r"\\int_\{0\}\^\{1\}")
        )
        compare.click()
        expect(apply_math).to_be_enabled()
        expect(math_dialog.locator(".cm-math-dialog-preview mjx-container")).to_be_visible()
        page.keyboard.press("Escape")
        discard_math.click()
        expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        math_dialog.get_by_text(ux("Import or view TeX", "ورود یا مشاهدهٔ TeX"), exact=True).click()
        tex.fill(r"\begin{array}{l|r}a&b\\c&d\end{array}")
        import_tex.click()
        aligned = math_dialog.get_by_role("textbox", name=ux("Row 1, column 1", "سطر 1، ستون 1"))
        aligned.click()
        expect(aligned).to_be_focused()
        math_dialog.get_by_role("combobox", name=ux("Column alignment", "تراز ستون")).select_option(
            "c"
        )
        expect(current_tex).to_have_value(re.compile(r"\{c\|r\}"))
        page.keyboard.press("Escape")
        discard_math.click()
        expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        palette = math_dialog.get_by_text(
            ux("Find symbols and structures", "یافتن نماد و ساختار"), exact=True
        )
        palette.click()
        tool_search = math_dialog.get_by_role("searchbox")
        tool_search.fill(ux("alpha", "آلفا"))
        alpha = math_dialog.get_by_role("button", name=ux("Alpha", "آلفا"), exact=True)
        expect(alpha).to_be_visible()
        tool_search.fill("no-such-symbol")
        expect(
            math_dialog.get_by_text(ux("No matching tools.", "ابزار منطبقی پیدا نشد."))
        ).to_be_visible()
        palette.click()
        library = math_dialog.get_by_text(
            ux("Reusable expressions", "عبارت‌های قابل استفادهٔ مجدد"), exact=True
        )
        library.click()
        math_dialog.get_by_role("button", name=ux("Define expression", "تعریف عبارت")).click()
        name = math_dialog.get_by_role("textbox", name=ux("Expression name", "نام عبارت"))
        save = math_dialog.get_by_role("button", name=ux("Save expression", "ذخیرهٔ عبارت"))
        label_text = ux("Area 2", "مساحت ۲")
        name.fill(label_text)
        save.click()
        expect(
            math_dialog.get_by_text(
                ux(
                    "Enter a valid replacement before saving.",
                    "پیش از ذخیره یک عبارت جایگزین معتبر وارد کنید.",
                )
            )
        ).to_be_visible()
        math_dialog.get_by_role("textbox", name=ux("Replacement", "عبارت جایگزین")).fill("a+b")
        save.click()
        use = math_dialog.get_by_role(
            "button", name=ux(f"Insert {label_text}", f"درج {label_text}"), exact=True
        )
        expect(use).to_be_visible()
        expect(math_dialog.locator(".cm-reusable-preview mjx-container")).to_be_visible()
        use.click()
        expect(math_dialog.locator(".cm-notation-reference mjx-container")).to_be_visible()
        math_dialog.get_by_role(
            "button", name=ux(f"Remove {label_text}", f"حذف {label_text}"), exact=True
        ).click()
        expect(
            math_dialog.get_by_text(
                ux(
                    "This expression is in use. Remove its references before deleting it.",
                    "این عبارت در حال استفاده است. ابتدا ارجاعاتش را حذف کنید.",
                )
            )
        ).to_be_visible()
        page.keyboard.press("Escape")
        keep = math_dialog.get_by_role("button", name=ux("Keep editing", "ادامهٔ ویرایش"))
        expect(keep).to_be_focused()
        keep.click()
        expect(use).to_be_visible()
        page.keyboard.press("Escape")
        discard_math.click()
        expect(mirror).to_have_value(SOURCE)

        diagram = editor.locator(".cm-diagram")
        expect(diagram.locator(".md2pdf-mermaid-svg")).to_be_visible()
        original_height = diagram.bounding_box()["height"]
        open_diagram = diagram.get_by_role("button", name=ux("Edit diagram", "ویرایش نمودار"))
        open_diagram.press("Enter")
        drawing = page.locator(".cm-diagram-dialog")
        canvas = drawing.locator(".cm-diagram-viewport")
        original_svg = canvas.locator(".md2pdf-mermaid-svg")
        expect(original_svg).to_be_visible()
        assert diagram.bounding_box()["height"] == original_height
        assert diagram.locator("input").count() == 0
        expect(original_svg.locator(".md2pdf-mermaid-bg")).to_have_count(0)
        node_fill = original_svg.locator(".md2pdf-mermaid-node-shape").first.evaluate(
            "el => getComputedStyle(el).fill"
        )
        assert node_fill not in {"none", "rgb(0, 0, 0)", "rgba(0, 0, 0, 0)"}

        properties = drawing.locator(".cm-diagram-properties")
        original_svg.locator('[data-diagram-pick="nodes"]').first.dblclick()
        label = properties.get_by_role("textbox", name=ux("Node label", "نام گره"))
        inline_label = drawing.get_by_role("textbox", name=ux("Edit node label", "ویرایش نام گره"))
        expect(inline_label).to_be_focused()
        inline_label.fill("Updated node")
        inline_label.press("Enter")
        expect(original_svg).to_contain_text("Updated node")
        expect(mirror).to_have_value(SOURCE)
        original_svg.locator('[data-diagram-pick="edges"]').last.press("Enter")
        edge_label = properties.get_by_role("textbox", name=ux("Connection label", "برچسب اتصال"))
        expect(edge_label).to_have_value("no")
        edge_label.fill("try again")
        expect(original_svg).to_contain_text("try again")
        apply_graph = drawing.locator('button[type="submit"]')
        apply_graph.click()
        expect(diagram.locator(".md2pdf-mermaid-svg")).to_contain_text("Updated node")
        expect(mirror).to_have_value(re.compile(r"-\.->\|try again\| Fix"))
        editor.locator(".cm-content").focus()
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)

        open_diagram.click()
        expect(original_svg).to_be_visible()
        nodes = original_svg.locator('[data-diagram-pick="nodes"]')
        drawing.get_by_role("button", name=ux("Connect nodes", "اتصال گره‌ها")).click()
        nodes.first.press("Space")
        nodes.last.press("Space")
        expect(properties.get_by_role("combobox")).to_have_count(3)
        expect(apply_graph).to_be_enabled()
        expect(mirror).to_have_value(SOURCE)
        page.keyboard.press("Escape")
        discard_graph.click()
        expect(drawing).to_have_count(0)
        expect(open_diagram).to_be_focused()

        open_diagram.click()
        source_button = drawing.get_by_role("button", name=ux("Mermaid source", "کد Mermaid"))
        source_button.click()
        diagram_code = drawing.get_by_role(
            "textbox", name=ux("Mermaid to import", "Mermaid برای ورود"), exact=True
        )
        current_graph = drawing.get_by_role(
            "textbox", name=ux("Current Mermaid", "Mermaid فعلی"), exact=True
        )
        expect(current_graph).to_have_attribute("readonly", "")
        expect(diagram_code).to_have_value("")
        import_diagram = drawing.get_by_role("button", name=ux("Import Mermaid", "ورود Mermaid"))
        diagram_code.fill("sequenceDiagram\nA->>B: Hello")
        import_diagram.click()
        expect(drawing.locator(".cm-diagram-source [role=status]")).not_to_be_empty()
        expect(mirror).to_have_value(SOURCE)
        diagram_code.fill("%% retained comment\nflowchart BT; A[Draft]; A --> B[Review]")
        import_diagram.click()
        expect(original_svg).to_contain_text("Review")
        nodes.first.press("Enter")
        drawing.get_by_role("button", name=ux("Duplicate", "تکثیر"), exact=True).click()
        expect(nodes).to_have_count(3)
        drawing.get_by_role(
            "button", name=ux("Undo diagram change", "واگردانی تغییر نمودار")
        ).click()
        expect(nodes).to_have_count(2)
        apply_graph.click()
        expect(mirror).to_have_value(
            re.compile(r"%% retained comment\nflowchart BT; A\[Draft\]; A --> B\[Review\]")
        )
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)

        open_diagram.click()
        source_button.click()
        sample = ["flowchart LR", *(f"n{i}[Item {i:02d}]" for i in range(50))]
        sample += [f"n{i} --> n{i + 1}" for i in range(49)]
        sample += [f"n{i} -.-> n{i + 2}" for i in range(21)]
        diagram_code.fill("\n".join(sample))
        import_diagram.click()
        expect(nodes).to_have_count(50)
        expect(original_svg.locator('[data-diagram-pick="edges"]')).to_have_count(70)
        finder = drawing.get_by_role(
            "searchbox", name=ux("Find nodes or connections", "یافتن گره یا اتصال")
        )
        finder.fill("Item 49")
        finder.press("Enter")
        expect(label).to_have_value("Item 49")
        zoom = drawing.locator(".cm-diagram-zoom output")
        drawing.get_by_role(
            "button", name=ux("Reset zoom to 100%", "بازنشانی بزرگ‌نمایی به ۱۰۰٪")
        ).click()
        expect(zoom).to_have_text("100%")
        drawing.get_by_role("button", name=ux("Zoom in", "بزرگ‌نمایی"), exact=True).click()
        expect(zoom).to_have_text("125%")
        drawing.get_by_role("button", name=ux("Pan canvas", "پیمایش بوم")).click()
        expect(canvas).to_have_class(re.compile("cm-diagram-panning"))
        assert canvas.evaluate("el => el.scrollWidth > el.clientWidth")
        canvas.evaluate("el => { el.scrollLeft = 500 }")
        bounds = canvas.bounding_box()
        start_x, y = bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2
        page.mouse.move(start_x, y)
        page.mouse.down()
        page.mouse.move(start_x - 130, y, steps=6)
        page.mouse.up()
        assert canvas.evaluate("el => el.scrollLeft") > 500
        drawing.get_by_role("button", name=ux("Fit to canvas", "جا دادن در بوم")).click()
        assert canvas.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        label.fill("Last station")
        expect(original_svg).to_contain_text("Last station")
        expect(label).to_be_focused()
        drawing.get_by_role("button", name=ux("Cancel", "لغو"), exact=True).click()
        discard_graph.click()
        expect(mirror).to_have_value(SOURCE)

        editor.locator(".cm-line", has_text="Paragraph under other topic.").click()
        page.locator("#insert-menu-button").click()
        page.locator('[data-editor-command="mermaid"][role="menuitem"]').click()
        starter = page.get_by_role("dialog", name=ux("Insert flowchart", "درج فلوچارت"))
        starter.get_by_role("combobox", name=ux("Starting point", "نقطهٔ شروع")).select_option(
            "blank"
        )
        starter.locator('button[type="submit"]').click()
        blank = editor.locator(".cm-diagram").filter(
            has_text=ux("Open the diagram to add a node.", "برای افزودن گره، نمودار را باز کنید.")
        )
        blank.locator(".cm-diagram-edit").click()
        add_node = drawing.get_by_role("button", name=ux("Add node", "افزودن گره"))
        add_node.click()
        expect(label).to_be_focused()
        label.fill("From scratch")
        properties.get_by_role("button", name=ux("Diamond", "لوزی"), exact=True).click()
        properties.get_by_role("button", name=ux("Add connected node", "افزودن گره متصل")).click()
        label.fill("Next step")
        expect(nodes).to_have_count(2)
        expect(original_svg.locator('[data-diagram-pick="edges"]')).to_have_count(1)
        apply_graph.click()
        expect(mirror).to_have_value(re.compile(r"node1\{.+From scratch"))
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)

        paragraph = editor.locator(".cm-content .cm-line", has_text="Paragraph under other topic.")
        nested = editor.locator(".cm-line", has_text="Nested topic")
        editor.locator(".cm-line", has_text="Nested content.").scroll_into_view_if_needed()
        paragraph.hover()
        grip = editor.locator(".cm-block-grip")
        expect(grip).to_be_visible()
        initial_grip = grip.bounding_box()
        line = paragraph.bounding_box()
        assert initial_grip and line
        content_edges = editor.locator(".cm-content").evaluate(
            """el => {
              const box = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              return [box.left + parseFloat(style.paddingLeft),
                      box.right - parseFloat(style.paddingRight)];
            }"""
        )
        y = line["y"] + line["height"] / 2
        left, right = content_edges
        for x in (left - 10, right + 10):
            page.mouse.move(x, y)
            expect(grip).to_be_visible()
            assert grip.bounding_box() == initial_grip
        surface = editor.bounding_box()
        assert surface
        gutter = surface["x"] + 3
        page.mouse.move(gutter, y)
        expect(grip).to_be_visible()
        assert grip.bounding_box() == initial_grip
        assert page.evaluate(
            "([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor", [gutter, y]
        ) in ("default", "auto")
        expect(paragraph.locator(".cm-document-text-run").first).to_have_css("cursor", "text")
        page.mouse.move(2, y)
        expect(grip).to_be_hidden()
        page.mouse.move(left - 10, y)
        expect(grip).to_be_visible()
        assert grip.bounding_box() == initial_grip
        sibling = nested.bounding_box()
        assert sibling
        page.mouse.move(left - 10, sibling["y"] + sibling["height"] / 2)
        expect(nested.locator(".cm-section-toggle")).to_have_css("opacity", "1")
        assert grip.bounding_box() != initial_grip
        page.mouse.move(left - 10, y)
        expect(grip).to_be_visible()

        box = grip.bounding_box()
        original_box = paragraph.bounding_box()
        target = nested.bounding_box()
        assert box and target
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        page.mouse.move(
            target["x"] + target["width"] / 2, target["y"] + target["height"] * 0.8, steps=10
        )
        ghost = editor.locator(".cm-block-drag-ghost")
        marker = editor.locator(".cm-block-drop")
        for dimension in ("width", "height"):
            assert ghost.bounding_box()[dimension] == pytest.approx(original_box[dimension], abs=1)
        expect(ghost.locator(".cm-md-prose")).to_have_text("Paragraph under other topic.")
        expect(ghost.locator(".cm-md-prose")).to_have_css("text-align", "start")
        expect(editor.locator(".cm-block-drag-ghost")).to_have_css(
            "background-color", "rgba(0, 0, 0, 0)"
        )
        expect(paragraph).to_have_class(re.compile(r"cm-block-drag-origin"))
        after_heading = marker.bounding_box()
        nested_content = editor.locator(".cm-line", has_text="Nested content.").bounding_box()
        assert after_heading and nested_content
        page.mouse.move(nested_content["x"] + nested_content["width"] / 2, nested_content["y"] + 3)
        assert marker.bounding_box() == after_heading
        page.mouse.up()
        expect(mirror).to_have_value(
            SOURCE.replace("Paragraph under other topic.\n\n", "").replace(
                "Nested content.", "Paragraph under other topic.\n\nNested content."
            )
        )
        expect(ghost).to_be_hidden()
        expect(marker).to_be_hidden()
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(SOURCE)

        paragraph.hover()
        grip_box = grip.bounding_box()
        target_box = nested.bounding_box()
        assert grip_box and target_box
        page.mouse.move(
            grip_box["x"] + grip_box["width"] / 2, grip_box["y"] + grip_box["height"] / 2
        )
        page.mouse.down()
        page.mouse.move(
            target_box["x"] + target_box["width"] / 2,
            target_box["y"] + target_box["height"] * 0.8,
            steps=8,
        )
        expect(marker).to_be_visible()
        page.mouse.move(2, 20)
        expect(marker).to_be_hidden()
        page.mouse.up()
        expect(mirror).to_have_value(SOURCE)

        trigger = page.locator("#workspace-export-formats")
        menu = page.locator("#workspace-export-menu")
        main_export = page.locator("#workspace-export")
        expect(main_export).to_have_text("خروجی PDF" if locale == "fa" else "Export as PDF")
        expect(main_export).to_have_css("height", "32px")
        expect(trigger).to_have_css("height", "32px")
        expect(main_export).to_have_css("border-top-width", "1px")
        trigger.press("ArrowDown")
        expect(menu.locator('[data-export-format="pdf"]')).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(menu.locator('[data-export-format="html"]')).to_be_focused()
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        expect(menu).to_be_hidden()

        trigger.click()
        menu.locator('[data-export-format="html"]').click()
        expect(page.locator("body")).to_have_attribute("data-view", "export")
        expect(page.locator('#output-format input[value="html"]')).to_be_checked()
        expect(page.locator("#output-path")).to_have_value(str(tmp_path / "report.html"))
        page.locator("#export-back").click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        trigger.click()
        menu.locator('[data-export-format="markdown"]').click()
        expect(page.locator(".toast").filter(has_text="report-copy.md")).to_be_visible()
        assert markdown_output.read_text(encoding="utf-8") == SOURCE
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")

        page.locator("#workspace-export").click()
        expect(page.locator("body")).to_have_attribute("data-view", "export")
        expect(page.locator("#source-path")).to_have_value(str(source))
        expect(page.locator("#export-format-modal")).to_be_hidden()
        page.locator("#export-back").click()

        page.locator("#settings-button").click()
        theme = page.locator("#setting-theme")
        expect(theme.locator('input[value="system"]')).to_be_checked()
        theme.locator('label:has(input[value="dark"])').click()
        page.locator("#setting-document-zoom").fill("75")
        page.locator("#settings-form button[type='submit']").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        expect(page.locator("#document-zoom-reset")).to_have_text("75%")
        page.set_viewport_size({"width": 860, "height": 660})
        editor.locator(".cm-scroller").evaluate("(el) => { el.scrollTop = 0 }")
        editor.locator(".cm-md-math-block-preview .cm-math-edit").press("Enter")
        expect(math_dialog.locator(".cm-formula-parts")).to_be_visible()
        assert math_dialog.evaluate(
            "(el) => { const r = el.getBoundingClientRect(); "
            "return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }"
        )
        page.keyboard.press("Escape")
        expect(math_dialog).to_have_count(0)
        expect(editor.locator(".cm-md-math-block-preview .cm-math-edit")).to_be_focused()
        expect(editor.locator(".cm-diagram .md2pdf-mermaid-svg")).to_be_visible()
        page.set_viewport_size({"width": 1440, "height": 900})
        page.locator("#settings-button").click()
        expect(theme.locator('input[value="dark"]')).to_be_checked()
        accent = page.locator("#setting-accent")
        expect(accent.locator('input[type="radio"]')).to_have_count(8)
        expect(accent.locator("input[value=gray]")).to_have_count(0)
        get_ends = """() => [...document.querySelectorAll('#setting-theme, #setting-accent')]
          .map(el => { const {left,right}=el.getBoundingClientRect();
             const row = el.closest('.settings-row').getBoundingClientRect();
             return document.dir === 'rtl' ? left-row.left : row.right-right; })"""
        assert page.evaluate(get_ends) == [0, 0]
        accent.locator("label:has(input[value=purple])").click()
        page.locator("#settings-form button[type='submit']").click()
        page.locator("#open-library").click()
        expect(page.locator("#library-view")).to_have_css("background-color", "rgb(0, 0, 0)")
        expect(import_files).to_have_css("background-color", "rgb(126, 58, 184)")
        page.locator("#settings-button").click()
        accent.locator("label:has(input[value=monochrome])").click()
        page.locator("#settings-form button[type='submit']").click()
        expect(import_files).to_have_css("background-color", "rgb(255, 255, 255)")
        import_files.click()
        json_document = page.locator("#json-document")
        json_document.locator("summary", has_text="nested").click()
        switch = json_document.get_by_role("switch", name="enabled")
        expect(switch).to_be_checked()
        text_field = json_document.get_by_role("textbox", name="label")
        text_field.fill("عنوان جدید")
        switch.click()
        expect(switch).not_to_be_checked()
        expect(page.locator("dialog[open]")).to_have_count(0)
        expect(mirror).to_have_value(
            '{"nested": {"label":"عنوان جدید", "enabled": false, "count":23}}'
        )
        switch.press("Control+z")
        expect(switch).to_be_checked()
        number = json_document.get_by_role("textbox", name="count")
        number.fill("-")
        expect(number).to_have_attribute("aria-invalid", "true")
        number.press("Escape")
        expect(number).to_have_value("23")
        number.press("Control+f")
        page.locator("#find-query").fill("جدید")
        page.keyboard.press("Enter")
        expect(json_document.locator(".json-field[data-match] textarea")).to_be_visible()
        page.keyboard.press("Escape")
        expect(text_field).to_be_focused()
        assert not errors, errors


def test_document_block_controls_keep_working_at_edges(
    component_browser, frontend_url, tmp_path, monkeypatch
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    source = tmp_path / "edges.md"
    content = (
        "---\ntitle: Edge interactions\n---\n\n"
        "## Edges\n\n"
        "- Bulleted item\n\n110. Numbered item\n\n- [ ] Checklist item\n\n"
        "<details><summary>Original &#x26; title</summary><p>Body</p></details>\n\n"
        "| Label | Detail |\n| --- | --- |\n| A | B |\n\n"
        + "~~~text linenos linenostart=10 {2}\n"
        + "".join(f"Row {number:03d}\n" for number in range(260))
        + "~~~\n"
    )
    source.write_text(content, encoding="utf-8")

    def native(command, args):
        if command == "sidecar_request":
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(source)]
        return None

    with component_browser.new_context(viewport={"width": 1200, "height": 730}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'write'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        editor = page.locator('.cm-editor[data-editor-mode="live"]')
        mirror = page.locator("#markdown-editor")
        expect(mirror).to_have_value(content)

        # The heading owns the entire section, including 260 virtualized lines.
        heading = editor.locator(".cm-line", has_text="Edges").last
        heading.hover()
        grip = editor.locator(".cm-block-grip")
        grip.hover()
        original = heading.bounding_box()
        start = grip.bounding_box()
        page.mouse.down()
        page.mouse.move(
            start["x"] + start["width"] / 2 + 64, start["y"] + start["height"] / 2 + 30, steps=6
        )
        ghost = editor.locator(".cm-block-drag-ghost")
        expect(ghost).to_be_visible()
        lifted = ghost.bounding_box()
        assert lifted["height"] > page.viewport_size["height"] * 4
        assert lifted["width"] == pytest.approx(original["width"], abs=1)
        assert lifted["x"] == pytest.approx(original["x"] + 64, abs=1)
        assert lifted["y"] == pytest.approx(original["y"] + 30, abs=1)
        expect(ghost.locator(".cm-block-drag-copy")).to_have_css("zoom", "1")
        page.keyboard.press("Escape")
        page.mouse.up()
        expect(ghost).to_be_hidden()
        expect(mirror).to_have_value(content)

        positions = [
            editor.get_by_text(item, exact=True).bounding_box()["x"]
            for item in ("Bulleted item", "Numbered item", "Checklist item")
        ]
        assert max(positions) - min(positions) <= 1

        disclosure = editor.locator(".cm-document-disclosure")
        disclosure.locator("summary").click()
        edit = disclosure.locator(".cm-disclosure-edit")
        edit.click()
        form = disclosure.locator("form")
        form.locator('button[type="submit"]').click()
        expect(mirror).to_have_value(content)
        expect(form).to_be_hidden()
        edit.click()
        form.locator("textarea").fill("Revised body")
        form.locator('button[type="submit"]').click()
        expect(disclosure.locator("details")).to_have_js_property("open", True)
        expect(mirror).to_have_value(content.replace("<p>Body</p>", "<p>Revised body</p>"))
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(content)

        yaml_button = editor.locator(".cm-edit-yaml")
        yaml_button.click()
        yaml_panel = page.locator(".cm-metadata-yaml")
        yaml_source = yaml_panel.locator(".cm-content")
        yaml_source.press("Control+a")
        page.keyboard.insert_text("- entry")
        yaml_panel.locator('button[type="submit"]').click()
        expect(yaml_panel.get_by_role("alert").filter(has_text="mapping")).to_be_visible()
        expect(mirror).to_have_value(content)
        page.keyboard.press("Escape")
        yaml_panel.locator(".cm-editor-discard").click()

        row = editor.locator('[data-table-extend="row"]')
        row.scroll_into_view_if_needed()
        box = row.bounding_box()
        assert box
        page.mouse.move(2, 20)
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] + 7)
        expect(row).to_have_attribute("data-near", "")
        expect(row).to_have_css("opacity", "1")

        settings = editor.locator(".cm-code-settings")
        settings.click()
        page.locator(".cm-code-options:popover-open button").nth(1).click()
        picker = editor.locator(".cm-code-pick-bar")
        expect(picker.locator("input")).to_have_value("11")
        picker.locator("input").fill("999")
        picker.get_by_role("button", name="Apply").click()
        expect(mirror).to_have_value(content)
        expect(picker).to_be_visible()
        scroll = editor.locator(".cm-scroller")
        scroll.hover()
        page.mouse.wheel(0, 10000)
        expect(settings).not_to_be_in_viewport()
        expect(picker).to_be_in_viewport()
        last = editor.locator('[data-code-line="269"]')
        # CodeMirror updates the estimated height after drawing the lower rows.
        expect(editor.locator('[data-code-line="259"]')).to_have_count(1)
        scroll.evaluate("el => el.scrollTop = el.scrollHeight")
        expect(last).to_have_count(1, timeout=6000)
        last.click()
        expect(last).to_have_attribute("data-code-picked", "")
        picker.get_by_role("button", name="Apply").click()
        expect(mirror).to_have_value(content.replace(" {2}", ' hl_lines="11, 269"'))
        expect(picker).to_have_count(0)
        page.keyboard.press("Control+z")
        expect(mirror).to_have_value(content)


def test_publishing_rail_follows_the_document_being_edited(
    component_browser, frontend_url, tmp_path, monkeypatch
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "profile"))
    engine = EngineService()
    source = tmp_path / "carried.md"
    source.write_text("# Carried over\n\nBody.\n", encoding="utf-8")

    def native(command, args):
        if command == "sidecar_request":
            if args["method"] == "system.capabilities":
                return engine.capabilities()
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(source)]
        return None

    with component_browser.new_context(viewport={"width": 1200, "height": 730}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#markdown-editor")).to_have_value("# Carried over\n\nBody.\n")
        page.locator('.area-nav [data-area="export"]').click()
        expect(page.locator("body")).to_have_attribute("data-view", "export")
        expect(page.locator("#export-source-name, #export-source")).to_contain_text("carried.md")
