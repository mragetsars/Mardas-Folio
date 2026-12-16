import json
from pathlib import Path
from shutil import copyfile

import pytest
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_tool_choices_follow_the_writer_across_documents(
    component_browser, frontend_url, tmp_path, monkeypatch, locale, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    paths = [
        tmp_path / name for name in ["article.md", "note.txt", "cv.resume.json", "grid.sheet.json"]
    ]
    paths[0].write_text("Start", encoding="utf-8")
    paths[1].write_text("Plain", encoding="utf-8")
    for target, kind in zip(paths[2:], ("resume", "sheet"), strict=True):
        copyfile(ROOT / f"docs/guides/GUIDE.{locale}.{kind}.json", target)

    def native(command, args):
        if command == "take_launch_files":
            return list(map(str, paths))
        if command == "sidecar_request":
            method = args["method"]
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return engine_service.capabilities()
            return engine_service.dispatch(method, args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 840, "height": 680}) as context:
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale',"
            + json.dumps(locale)
            + ");"
            + """
          localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
          onboardingComplete:true,autoPreview:false,viewMode:'write'}));
          globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},event:{listen:async()=>()=>{}}};
        """
        )
        page.goto(frontend_url)
        tabs = page.locator("#document-tabs [role=tab]")
        expect(page.locator("#engine-state")).to_have_attribute(
            "data-state", "ready", timeout=15000
        )
        expect(tabs).to_have_count(4)

        def choose(path):
            tabs.filter(has_text=path.name).click()
            return page.locator(".document-toolbar").evaluate("""bar => {
                const box=bar.getBoundingClientRect();
                return ['.document-history','#format-overflow-button','#format-find','#writing-appearance-button','#workspace-save','#workspace-export'].map(id=>{
                  const el=bar.querySelector(id), r=el.getBoundingClientRect();
                  if (r.top < box.top || r.bottom>box.bottom || !r.width) throw new Error(id);
                  return Math.round(r.left);
                });
            }""")

        positions = choose(paths[0])
        more = page.locator("#format-overflow-button")
        modal = page.locator("#toolbar-modal")
        more.click()
        page.locator("[data-customize]").click()
        expect(modal).to_be_visible()
        modal.locator("[data-tool-row=bold] input").uncheck()
        modal.locator("[data-tool-row=quote] input").check()
        expect(modal.locator("[data-tool-row]").first).to_have_attribute("data-tool-row", "quote")
        modal.locator('[data-tool-row=insert] [data-shift="-1"]').click()
        expect(modal.locator("[data-tool-row]").first).to_have_attribute("data-tool-row", "insert")
        insert = modal.locator("[data-tool-row=insert]")
        insert.locator("input").press("Alt+ArrowDown")
        expect(modal.locator("[data-tool-row]").first).to_have_attribute("data-tool-row", "quote")
        insert.locator(".tool-grip").drag_to(modal.locator("[data-tool-row=quote]"))
        expect(modal.locator("[data-tool-row]").first).to_have_attribute("data-tool-row", "insert")
        page.locator("#toolbar-save").click()
        expect(more).to_be_focused()
        expect(page.locator("#format-bar [data-tool=bold]")).to_be_hidden()
        quote = page.locator("#format-bar [data-tool=quote]")
        expect(quote).to_be_visible()
        editor = page.locator(".editor-surface .cm-content:visible").first
        editor.press("Control+a")
        more.click()
        page.locator("[data-run-tool=bold]").click()
        expect(page.locator("#markdown-editor")).to_have_value("**Start**")
        editor.press("Control+z")
        expect(page.locator("#markdown-editor")).to_have_value("Start")
        for path in paths[1:]:
            assert choose(path) == positions
        page.locator(".sheet-cell-tile").first.press("Enter")
        expect(page.locator("#format-bar [data-tool=quote]")).to_be_visible()
        expect(page.locator("#format-bar [data-tool=bold]")).to_be_hidden()
        page.locator("#insert-menu-button").click()
        choices = page.locator("#insert-menu")
        expect(choices).to_be_visible()
        assert choices.locator("button").evaluate_all("""items=>items.every(item=>{
           const r=item.getBoundingClientRect();
           return item.querySelector("span").offsetWidth>20 &&
             item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })""")
        page.keyboard.press("Escape")
        choose(paths[0])
        page.reload()
        choose(paths[0])
        expect(quote).to_be_visible()
        page.locator(".document-toolbar").click(button="right")
        expect(modal).to_be_visible()
        page.locator("#toolbar-defaults").click()
        page.keyboard.press("Escape")
        expect(quote).to_be_visible()
        page.locator("#workspace-layout-button").click()
        page.locator("#toolbar-customize").click()
        page.locator("#toolbar-defaults").click()
        page.locator("#toolbar-save").click()
        expect(quote).to_be_hidden()
        expect(page.locator("#format-bar [data-tool=bold]")).to_be_visible()
        assert not errors, errors
