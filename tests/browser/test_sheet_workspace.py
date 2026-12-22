"""Exercise live Markdown cells and grid navigation in the production Sheet workspace."""

import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.sheet import parse_sheet
from tests._paths import ROOT

CONTRAST = """node => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (value) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const luminance = (value) => {
    const [r, g, b] = rgb(value).map((c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let surface = node;
  let background = "rgba(0, 0, 0, 0)";
  while (surface && /rgba\\(.*, 0\\)$/.test(background)) {
    background = getComputedStyle(surface).backgroundColor;
    surface = surface.parentElement;
  }
  const [a, b] = [luminance(getComputedStyle(node).color), luminance(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}"""


@pytest.mark.parametrize(("locale", "width", "theme"), [("en", 1280, "light"), ("fa", 920, "dark")])
def test_sheet_workspace_is_an_authoring_canvas(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
    locale: str,
    width: int,
    theme: str,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "Layout.sheet.json"
    original = (ROOT / f"docs/guides/GUIDE.{locale}.sheet.json").read_text(encoding="utf-8")
    source.write_text(original, encoding="utf-8")
    original_sheet = parse_sheet(original)
    target_id = original_sheet.pages[0].cells[0].id
    opened = False
    preview_inputs = []
    print_calls = []
    errors = []

    def native(command, args):
        nonlocal opened
        if command == "take_launch_files" and not opened:
            opened = True
            return [str(source)]
        if command != "sidecar_request":
            return None
        method, params = args["method"], args.get("params", {})
        if method == "system.health":
            return {"engine_version": "test", "runtime": {"platform": "test"}}
        if method.startswith(("sheet.", "preview.pdf", "preview.document_page")):
            print_calls.append(method)
        if method == "preview.document_text":
            preview_inputs.append(json.loads(params["content"]))
        return engine_service.dispatch(method, params)

    with component_browser.new_context(
        viewport={"width": width, "height": 860}, device_scale_factor=1.25, reduced_motion="reduce"
    ) as context:
        page = context.new_page()
        page.set_default_timeout(9000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route(
            "**/js/vendor/mathjax/tex-svg-full.js",
            lambda route: route.fulfill(
                path=ROOT / "src/mardas_folio/assets/mathjax/tex-svg-full.js",
                content_type="text/javascript",
            ),
        )
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({"
            "onboardingComplete:true, autoPreview:false, viewMode:'write', theme:"
            + json.dumps(theme)
            + "}));"
            """globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        sheet = page.locator("#sheet-document")
        selected = sheet.locator(f'.sheet-cell-tile[data-sheet-action="{target_id}"]')
        cells = sheet.locator(".sheet-cell-tile")
        count = len(original_sheet.pages[0].cells)
        current = sheet.locator('.sheet-cell-tile[aria-current="true"]')
        editor = current.locator(".sheet-cell-editor .cm-content")
        # Initial launch includes loading the editor bundle and the guide's live widgets.
        expect(editor).to_be_visible(timeout=15000)
        expect(sheet.locator(".sheet-cell-editor .cm-content")).to_have_count(count)
        expect(sheet.locator(".sheet-cell-render, .sheet-cell-caption")).to_have_count(0)
        assert not preview_inputs
        inactive = cells.nth(1).locator(".cm-activeLine").first
        expect(inactive).to_have_css("background-color", "rgba(0, 0, 0, 0)")
        original_editor = editor.element_handle()
        line = editor.locator(".cm-line").first
        style = """el => { const s = getComputedStyle(el); return [s.fontSize, s.fontFamily,
          s.lineHeight, s.direction, el.getBoundingClientRect().width, el.getBoundingClientRect().height] }"""
        before_style = line.evaluate(style)

        # No paper, no print furniture: the canvas is the application's surface. Its tools
        # take Markdown formatting's place in the workspace toolbar row, not a row of their own.
        expect(sheet.locator(".sheet-toolbar")).to_have_count(0)
        toolbar = page.locator(".document-toolbar #sheet-tools .sheet-toolbar")
        expect(toolbar).to_be_visible()
        expect(page.locator("#resume-tools")).to_be_hidden()
        assert page.locator(".document-toolbar").evaluate("node => node.offsetHeight") == 40
        expect(sheet.locator(".sheet-canvas")).to_be_visible()
        for gone in [".sheet-paper", ".sheet-fit-bar", ".sheet-board-heading", ".sheet-fit-badge"]:
            expect(sheet.locator(gone)).to_have_count(0)
        for action in ["sheetCheckFit", "sheet-zoom", "sheetPageSize", "appearance-scope"]:
            expect(sheet.locator(f'[data-sheet-action="{action}"]')).to_have_count(0)
        expect(page.locator(".document-history button:visible")).to_have_count(2)
        for action in ["sheetCellActions", "sheetAddCell"]:
            expect(toolbar.locator(f'[data-sheet-action="{action}"]')).to_have_count(1)
        # The Studio is opened from Export, like every other document.
        expect(page.locator('[data-sheet-action="designInStudio"]')).to_have_count(0)
        expect(sheet.locator(".cm-md-list-line").first).to_have_css(
            "direction", "rtl" if locale == "fa" else "ltr"
        )
        assert selected.evaluate(CONTRAST) >= 7
        if theme == "dark":
            assert selected.evaluate(
                "node => getComputedStyle(node).backgroundColor !== 'rgb(255, 255, 255)'"
            )
        # Every track keeps a comfortable minimum, however small its printed share.
        for box in sheet.locator(".sheet-cell-tile").evaluate_all(
            "tiles => tiles.map((tile) => tile.getBoundingClientRect().toJSON())"
        ):
            assert box["width"] >= 110 and box["height"] >= 70, box

        scroller = sheet.locator(".sheet-grid-viewport")
        y = toolbar.bounding_box()["y"]
        scroller.evaluate("node => node.scrollTop = 300")
        assert toolbar.bounding_box()["y"] == pytest.approx(y)
        scroller.evaluate("node => node.scrollTop = 0")
        add = toolbar.locator('[data-sheet-action="sheetAddCell"]')
        expect(add).to_have_attribute("aria-haspopup", "dialog")
        add.click()
        expect(sheet.locator(".sheet-space-notice")).to_be_visible()
        expect(sheet.locator('[data-sheet-action="add-page-for-cell"]')).to_be_visible()
        page.keyboard.press("Escape")
        expect(add).to_be_focused()
        # Direct focus, switching cells and Esc preserve the mounted editor.
        before = selected.bounding_box()
        line.click()
        expect(editor).to_be_focused()
        assert line.evaluate(style) == before_style
        expect(inactive).to_have_css("background-color", "rgba(0, 0, 0, 0)")
        expect(cells.nth(1).locator(".cm-scroller")).to_have_css("overflow-y", "visible")
        assert original_editor.evaluate("node => node === document.activeElement")
        cells.nth(1).locator(".cm-line").first.click()
        expect(cells.nth(1)).to_have_attribute("aria-current", "true")
        expect(editor).to_be_focused()
        editor.press("Escape")
        expect(cells.nth(1)).to_be_focused()
        selected.focus()
        selected.press("Enter")
        writer = sheet.locator(
            '.sheet-cell-tile[data-writing] .sheet-cell-writer, .sheet-cell-writer[data-placement="expanded"]'
        )
        expect(editor).to_be_focused()
        expect(toolbar.locator('[data-sheet-action="sheetWritingView"]')).to_have_count(0)
        assert editor.evaluate(CONTRAST) >= 7
        assert selected.bounding_box() == pytest.approx(before, abs=1)
        assert original_editor.evaluate("node => node === document.activeElement")
        expect(toolbar.locator(".sheet-writing-tools")).to_be_visible()
        if locale == "en":
            expect(writer).to_have_attribute("data-placement", "inline")
            expect(toolbar.locator('[data-sheet-action="sheetInlineWriter"]')).to_be_hidden()
            toolbar.locator('[data-sheet-action="sheetExpandWriter"]').click()
            expect(writer).to_have_attribute("data-placement", "expanded")
            expect(toolbar.locator('[data-sheet-action="sheetExpandWriter"]')).to_be_hidden()
            assert original_editor.evaluate("node => node === document.activeElement")
            toolbar.locator('[data-sheet-action="sheetInlineWriter"]').click()
            expect(writer).to_have_attribute("data-placement", "inline")
            assert original_editor.evaluate("node => node === document.activeElement")
        assert editor.evaluate(
            """node => node.clientWidth - parseFloat(getComputedStyle(node).paddingLeft)
                    - parseFloat(getComputedStyle(node).paddingRight) >= 300"""
        )
        expect(editor.locator(".cm-md-prose").first).to_have_css("text-align", "start")
        rendered_before = len(preview_inputs)
        editor.press("Control+End")
        page.keyboard.insert_text("\n\nبه‌روزرسانی Sheet")
        markdown = current.locator(".sheet-cell-source")
        edited = markdown.input_value()
        assert edited.rstrip().endswith("به‌روزرسانی Sheet")
        editor.press("Control+z")
        expect(markdown).to_have_value(original_sheet.pages[0].cells[0].markdown)
        editor.press("Control+Shift+z")
        expect(markdown).to_have_value(edited)
        page.wait_for_timeout(400)
        # No render request or DOM replacement on leaving the text.
        after_edit = editor.element_handle()
        editor.press("Escape")
        expect(selected).to_be_focused()
        expect(sheet.locator(".sheet-cell-editor .cm-content")).to_have_count(count)
        assert after_edit.evaluate("node => node.isConnected")
        expect(editor).to_contain_text("به‌روزرسانی Sheet")
        assert len(preview_inputs) == rendered_before == 0
        # The page panel opens beside its button and keeps only the logical grid.
        setup = toolbar.locator('[data-sheet-action="sheetPageSetup"]')
        setup.click()
        panel = sheet.locator("dialog.sheet-page-setup")
        expect(panel).to_be_visible()
        assert not panel.evaluate("node => node.matches(':modal')")
        rows = panel.locator('[data-sheet-action="sheetRowCount"]')
        weights = panel.locator('[data-sheet-action="sheetRows"]')
        advanced = panel.locator('[data-sheet-action="sheetTrackSizes"]')
        apply = panel.locator('[data-sheet-action="sheetApplyGrid"]')
        error = panel.locator("#sheet-layout-error")
        expect(rows).to_be_visible()
        saved_count = rows.input_value()
        saved_weights = weights.input_value()

        rows.fill("")
        apply.click()
        expect(rows).to_be_focused()
        expect(rows).to_have_attribute("aria-invalid", "true")
        expect(rows).to_have_attribute("aria-describedby", "sheet-layout-error")
        expect(error).to_have_text(
            "تعداد ردیف‌ها و ستون‌ها باید عددی صحیح بین ۱ تا ۲۴ باشد."
            if locale == "fa"
            else "Enter a whole number from 1 to 24 for each grid dimension."
        )
        rows.fill(saved_count)
        expect(rows).not_to_have_attribute("aria-invalid", "true")
        expect(error).to_be_empty()
        expect(sheet.locator(".sheet-grid-plan")).to_have_attribute("data-valid", "true")

        advanced.click()
        weights.fill("0")
        apply.click()
        expect(weights).to_be_focused()
        expect(weights).to_have_attribute("aria-invalid", "true")
        weights.fill(saved_weights)
        expect(weights).not_to_have_attribute("aria-invalid", "true")
        expect(error).to_be_empty()
        expect(cells).to_have_count(count)
        panel.press("Escape")
        expect(panel).to_be_hidden()
        expect(setup).to_be_focused()
        selected.click(position={"x": 4, "y": 4})
        expect(selected).to_be_focused()
        selected.click(position={"x": int(before["width"] / 2), "y": 17})
        expect(editor).to_be_focused()
        expect(markdown).to_have_value(edited)
        editor.press("Escape")
        expect(selected).to_be_focused()
        page.keyboard.press("Control+h")
        query = page.locator("#find-query")
        query.fill("JSON")
        expect(query).to_be_focused()
        expect(page.locator("#replace-all")).to_be_disabled()
        expect(markdown).to_have_value(original_sheet.pages[0].cells[2].markdown)
        other_page = original_sheet.pages[1]
        query.fill(other_page.cells[0].markdown.splitlines()[0])
        expect(query).to_be_focused()
        expect(toolbar.locator('[data-sheet-action="page-picker"]')).to_have_value(other_page.id)
        expect(markdown).to_have_value(other_page.cells[0].markdown)
        query.press("Escape")
        expect(editor).to_be_focused()
        assert not print_calls, print_calls
        assert source.read_text(encoding="utf-8") == original
        assert not errors, errors


@pytest.mark.parametrize("resize", [False, True], ids=["virtualized", "eight-edges"])
def test_sheet_row_growth_and_grid_interaction(
    resize, component_browser, frontend_url, tmp_path, monkeypatch, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "Large.sheet.json"
    cells = [
        {
            "id": f"cell-{n}",
            "markdown": f"## Heading {n}\n\nText {n}",
            "row": n // 2,
            "column": n % 2,
            "row_span": 1,
            "column_span": 1,
        }
        for n in range(40)
    ]
    if resize:
        cells = [dict(cells[0], row=1, column=1)]
    source.write_text(
        json.dumps(
            {
                "type": "mardas-folio-sheet",
                "version": 1,
                "id": "large",
                "title": "Large",
                "layout": {"rows": [1] * 3, "columns": [1] * 3}
                if resize
                else {"rows": [1] * 20, "columns": [1, 1]},
                "pages": [{"id": "many", "title": "Rows", "cells": cells}],
            }
        ),
        encoding="utf-8",
    )

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            if args["method"] == "system.health":
                return {"engine_version": "test", "runtime": {"platform": "test"}}
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 1060, "height": 710}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        page.add_init_script("""localStorage.setItem('mardas.desktop.preferences.v1',
          JSON.stringify({onboardingComplete:true,autoPreview:false,viewMode:'write'}));
          globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};""")
        page.goto(frontend_url)
        tiles = page.locator("#sheet-document .sheet-cell-tile")
        if resize:
            expect(tiles).to_have_count(1)
            tile = tiles.first
            expect(tile.locator(".sheet-cell-edge")).to_have_count(8)

            def drag(edge, row, column, cancel=False):
                handle = tile.locator(f'.sheet-cell-edge[data-edge="{edge}"]')
                expect(handle).to_have_css("cursor", edge + "-resize")
                slot = page.locator(
                    f'.sheet-slot[data-row="{row}"][data-column="{column}"]'
                ).bounding_box()
                handle.hover()
                page.mouse.down()
                page.mouse.move(
                    slot["x"] + slot["width"] / 2, slot["y"] + slot["height"] / 2, steps=5
                )
                expect(page.locator('.sheet-drop-preview[data-valid="true"]')).to_be_visible()
                if cancel:
                    page.keyboard.press("Escape")
                page.mouse.up()
                expect(page.locator(".sheet-drop-preview")).to_have_count(0)

            def relative_box():
                return tile.evaluate("""tile => {
                   const {x,y,width,height}=tile.getBoundingClientRect();
                   const grid=tile.parentElement.getBoundingClientRect();
                   return {x:x-grid.x,y:y-grid.y,width,height};
                }""")

            initial = relative_box()
            grid_size = page.locator(".sheet-grid-viewport").bounding_box()
            drag("nw", 0, 0, True)
            assert relative_box() == initial
            for edge in ["n", "ne", "e", "se", "s", "sw", "w", "nw"]:
                drag(edge, 0 if "n" in edge else 2, 0 if "w" in edge else 2)
                enlarged = tile.bounding_box()
                assert (enlarged["height"] > initial["height"] + 10) == ("n" in edge or "s" in edge)
                assert (enlarged["width"] > initial["width"] + 10) == ("e" in edge or "w" in edge)
                drag(edge, 1, 1)
                assert relative_box() == pytest.approx(initial, abs=1)
                assert page.locator(".sheet-grid-viewport").bounding_box() == grid_size
            assert not errors, errors
            return
        expect(tiles).to_have_count(40)
        first = tiles.first.locator(".cm-content")
        first.click()
        first.click(button="right")
        expect(page.locator('[data-context-action="table"]')).to_be_enabled()
        expect(page.locator('[data-context-action="image"]')).to_be_enabled()
        page.keyboard.press("Escape")
        first.press("Control+End")
        expect(page.locator("#cursor-status")).to_be_visible()
        # Exercise the shared clipboard path without using the system clipboard.
        page.evaluate("""Object.defineProperty(navigator,'clipboard',{value:{
          readText: async () => ' Paste'
        }})""")
        first.press("Control+Shift+v")
        expect(first).to_contain_text("Text 0 Paste")
        document = json.loads(page.locator("#markdown-editor").input_value())
        assert document["pages"][0]["cells"][0]["markdown"].endswith("Text 0 Paste")
        assert document["pages"][0]["cells"][1]["markdown"].endswith("Text 1")
        start = tiles.first.bounding_box()["height"]
        page.keyboard.insert_text("\n" + "بلند text " * 500)
        page.wait_for_function(
            'document.querySelector(".sheet-cell-tile").offsetHeight>innerHeight'
        )
        height = tiles.first.bounding_box()["height"]
        assert tiles.nth(1).bounding_box()["height"] == height
        assert tiles.first.locator(".cm-scroller").evaluate(
            "el=>el.scrollHeight<=el.clientHeight+1"
        )
        first.press("Control+a")
        page.keyboard.insert_text("Short")
        expect(first).to_have_text("Short")
        assert tiles.nth(1).bounding_box()["height"] <= start + 1
        line = first.locator(".cm-line").first
        line.hover()
        grip = tiles.first.locator(".cm-block-grip")
        grip.hover()
        rect = line.bounding_box()
        origin = grip.bounding_box()
        page.mouse.down()
        page.mouse.move(
            origin["x"] + origin["width"] / 2 + 30, origin["y"] + origin["height"] / 2 + 40, steps=4
        )
        ghost = tiles.first.locator(".cm-block-drag-ghost")
        expect(ghost).to_be_visible()
        assert ghost.bounding_box() == pytest.approx(
            {**rect, "x": rect["x"] + 30, "y": rect["y"] + 40}, abs=1
        )
        page.keyboard.press("Escape")
        page.mouse.up()
        expect(ghost).to_be_hidden()
        last = tiles.last.locator(".cm-content")
        expect(last).to_have_count(0)
        tiles.last.scroll_into_view_if_needed()
        expect(last).to_contain_text("Text 39")
        last.click()
        last.press("Control+End")
        page.keyboard.insert_text(" Persian فارسی")
        last.press("Escape")
        tiles.nth(38).focus()
        tiles.first.scroll_into_view_if_needed()
        expect(last).to_have_count(0)
        tiles.last.scroll_into_view_if_needed()
        expect(last).to_contain_text("Text 39 Persian فارسی")
        tiles.last.press("Enter")
        expect(last).to_be_focused()
        page.keyboard.insert_text("!")
        expect(tiles.last.locator("textarea")).to_have_value(
            "## Heading 39\n\nText 39 Persian فارسی!"
        )
        assert not errors, errors


@pytest.mark.parametrize("group", [".sheet-track-sizes", ".sheet-cell-actions"])
def test_sheet_disclosures_survive_redraw_before_toggle_event(
    component_browser, frontend_url, group
):
    with component_browser.new_page() as page:
        page.route(
            "**/sheet-inspector.html",
            lambda route: route.fulfill(
                content_type="text/html",
                body='<header id="tools"></header><main id="canvas"></main><footer id="status"></footer>',
            ),
        )
        page.goto(frontend_url + "/sheet-inspector.html")
        page.evaluate(
            """async () => {
                const {createSheetView} = await import('./js/features/documents/sheet-view.mjs');
                let current;
                const view = createSheetView(document.querySelector('#canvas'), {
                    t: key => key, current: () => current, editable: () => true,
                    toolbar: document.querySelector('#tools'), status: document.querySelector('#status'),
                    apply: () => true, cellEditor: () => null, onWriterChange() {},
                });
                const models = new Map(['first', 'second'].map(id => [id, {
                    content: JSON.stringify({type:'mardas-folio-sheet', version:1, id,
                        pages:[{id:'one', cells:[{id:'a', markdown:'Sheet'}]}]}),
                }]));
                window.renderSheet = (name, locale) => {
                    current = models.get(name);
                    view.render(current, locale);
                };
                renderSheet('first', 'en');
            }"""
        )
        details = page.locator(group)
        expect(details).not_to_have_attribute("open", "")
        details.locator(":scope > summary").evaluate(
            """summary => {
                summary.click();
                renderSheet('first', 'fa');
            }"""
        )
        expect(details).to_have_attribute("open", "", timeout=2000)
        page.evaluate("renderSheet('second', 'fa')")
        expect(details).not_to_have_attribute("open", "")
        page.evaluate("renderSheet('first', 'fa')")
        expect(details).to_have_attribute("open", "")
        details.locator(":scope > summary").evaluate(
            """summary => {
                summary.click();
                renderSheet('first', 'en');
            }"""
        )
        expect(details).not_to_have_attribute("open", "")
