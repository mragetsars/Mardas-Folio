"""Use the production Sheet workspace with real Chromium editing and engine markup."""

import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.sheet import parse_sheet
from tests._paths import ROOT


@pytest.mark.parametrize(("locale", "width"), [("en", 1280), ("fa", 920)])
def test_sheet_workspace_keeps_the_canvas_and_writer_in_context(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
    locale: str,
    width: int,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "Layout.sheet.json"
    original = (ROOT / f"docs/guides/GUIDE.{locale}.sheet.json").read_text(encoding="utf-8")
    source.write_text(original, encoding="utf-8")
    original_sheet = parse_sheet(original)
    target_id = original_sheet.pages[0].cells[0].id
    expected_page = original_sheet.pages[0].id
    opened = False
    preview_inputs = []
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
        if method == "system.capabilities":
            capabilities = engine_service.capabilities()
            return {
                **capabilities,
                "methods": [key for key in capabilities["methods"] if key != "sheet.measure"],
            }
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
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'write'
            }));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        sheet = page.locator("#sheet-document")
        selected = sheet.locator(f'.sheet-cell-tile[data-sheet-action="{target_id}"]')
        expect(selected).to_have_attribute("data-content", "rendered")
        assert [page["id"] for page in preview_inputs[0]["pages"]] == [expected_page]

        toolbar = sheet.locator(".sheet-toolbar")
        scroller = sheet.locator(".sheet-grid-viewport")
        y = toolbar.bounding_box()["y"]
        scroller.evaluate("node => node.scrollTop = 300")
        assert scroller.evaluate("node => node.scrollTop") > 0
        assert toolbar.bounding_box()["y"] == pytest.approx(y)
        zoom = sheet.locator('[data-sheet-action="sheet-zoom"]')
        zoom.select_option("fit-page")
        expect(sheet.locator(".sheet-paper")).to_have_attribute("data-zoom", "fit-page")
        assert (
            sheet.locator(".sheet-paper").bounding_box()["height"]
            <= scroller.bounding_box()["height"]
        )

        # A narrow window opens the writer on demand. Escape restores the canvas selection.
        selected.focus()
        selected.press("Enter")
        editor = sheet.locator(".sheet-cell-editor .cm-content")
        expect(editor).to_be_focused()
        assert editor.evaluate(
            """node => node.clientWidth - parseFloat(getComputedStyle(node).paddingLeft)
                    - parseFloat(getComputedStyle(node).paddingRight) >= 330"""
        )
        expect(editor.locator(".cm-md-prose").first).to_have_css("text-align", "start")
        editor.press("Control+End")
        page.keyboard.insert_text("\n\nبه‌روزرسانی Sheet")
        editor.press("Escape")
        expect(selected).to_be_focused()
        expect(selected.locator(".sheet-cell-render")).to_contain_text("به‌روزرسانی Sheet")
        assert all(
            [cell["id"] for cell in draft["pages"][0]["cells"]] == [target_id]
            for draft in preview_inputs[1:]
        )
        assert len(preview_inputs) >= 2
        assert source.read_text(encoding="utf-8") == original
        assert not errors, errors
