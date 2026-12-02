from __future__ import annotations

import re

from playwright.sync_api import expect

from mardas_folio.application import EngineService


def test_attached_tabs_preserve_names_and_header_geometry(
    component_browser, frontend_url, tmp_path, monkeypatch
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    files = [
        tmp_path / "GUIDE.en.md",
        tmp_path / "GUIDE.fa.md",
        tmp_path / "Editorial-handoff-release-14.fa.md",
        tmp_path / "Archive" / "2026" / "Report.md",
        tmp_path / "Drafts" / "2026" / "Report.md",
    ]
    for path in files:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("# " + path.name, encoding="utf-8")
    engine = EngineService()

    def native(command, args):
        if command == "sidecar_request":
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(path) for path in files]
        return None

    with component_browser.new_context(viewport={"width": 1440, "height": 780}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'write', theme:'dark'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        strip = page.locator("#document-tabs")
        tabs = strip.get_by_role("tab")
        expect(tabs).to_have_count(len(files))
        draft_title = "New article 13"
        long_tab = tabs.get_by_text(re.compile(r"^Edit.+….*14\.fa\.md$"))
        expect(long_tab).to_be_visible()
        expect(tabs.nth(2)).to_have_attribute("title", re.compile(re.escape(files[2].name)))
        expect(strip.locator(".tab-location:visible")).to_have_text(["Archive/2026", "Drafts/2026"])
        tabs.first.click()
        expect(tabs.first).to_have_attribute("aria-selected", "true")

        def geometry():
            return page.evaluate(
                """() => {
                  const row=document.querySelector('.editor-header');
                  const active=row.querySelector('.document-tab.active');
                  const bar=document.querySelector('.document-toolbar');
                  return {
                    seam:[row,active,bar].map((node,index)=>{
                      const bounds=node.getBoundingClientRect();
                      return index === 2 ? bounds.top : bounds.bottom;
                    }),
                    surface:[active,bar].map(node=>getComputedStyle(node).backgroundColor),
                    slots:['#workspace-save','#workspace-export']
                      .map(key=>document.querySelector(key).getBoundingClientRect().toJSON()),
                  };
                }"""
            )

        before = geometry()
        assert max(before["seam"]) - min(before["seam"]) < 0.5
        assert before["surface"][0] == before["surface"][1]
        close_slot = tabs.first.locator("xpath=following-sibling::button")
        close_bounds = close_slot.bounding_box()
        tabs.first.hover()
        assert close_slot.bounding_box() == close_bounds
        assert geometry() == before

        drag_source = tabs.first.locator("xpath=..")
        drag_target = tabs.nth(1).locator("xpath=..")
        tabs.nth(1).hover()
        transfer = page.evaluate_handle("new DataTransfer()")
        drag_source.dispatch_event("dragstart", {"dataTransfer": transfer})
        drag_target.dispatch_event("dragover", {"dataTransfer": transfer})
        expect(drag_target).to_have_attribute("data-drop", "after")
        expect(drag_target).to_have_css("box-shadow", re.compile(r"-2px 0px 0px 0px inset"))
        drag_source.dispatch_event("dragend", {"dataTransfer": transfer})
        expect(drag_target).not_to_have_attribute("data-drop", "after")

        page.locator(".cm-content").press("End")
        page.keyboard.insert_text(" edited")
        expect(tabs.first).to_have_attribute("aria-label", re.compile("Unsaved", re.I))
        assert close_slot.bounding_box() == close_bounds
        assert geometry() == before

        for _ in range(25):
            page.keyboard.press("Control+n")
        expect(tabs).to_have_count(30)
        strip.hover()
        scroll_before = strip.evaluate("strip => strip.scrollLeft")
        page.mouse.wheel(0, -40)
        page.wait_for_function(
            "before => document.querySelector('#document-tabs').scrollLeft < before",
            arg=scroll_before,
            timeout=2000,
        )
        order = [tab.get_attribute("id") for tab in tabs.all()]
        page.locator("#open-tabs-button").click()
        search = page.locator("#open-tabs-search")
        search.fill(draft_title)
        search.press("Enter")
        selected = strip.locator('[aria-selected="true"]')
        expect(selected.locator(".tab-name-text")).to_have_text(draft_title)
        expect(selected).to_be_focused()
        assert [tab.get_attribute("id") for tab in tabs.all()] == order
        viewport = strip.bounding_box()
        active = selected.bounding_box()
        assert viewport["x"] <= active["x"] and active["x"] + active["width"] <= (
            viewport["x"] + viewport["width"] + 1
        )
        assert geometry()["slots"] == before["slots"]
        page.set_viewport_size({"width": 840, "height": 680})
        page.locator("#open-tabs-button").click()
        search.fill("GUIDE.fa.md")
        search.press("Enter")
        expect(selected.locator(".tab-name-text")).to_have_text("GUIDE.fa.md")
        expect(selected.locator("xpath=..")).not_to_have_attribute("data-tab-edge", re.compile("."))
        assert strip.evaluate(
            """strip => Array.from(strip.children).some(tab => {
                 if (tab.classList.contains('active') || !tab.dataset.tabEdge) return false;
                 const visible = parseFloat(tab.style.getPropertyValue('--tab-visible'));
                 return visible > 0 && getComputedStyle(tab).maskImage !== 'none' &&
                   getComputedStyle(tab.querySelector('.tab-close')).visibility === 'hidden';
               })"""
        )
        assert page.locator(".editor-header").evaluate("el => el.scrollWidth <= el.clientWidth")
        assert max(geometry()["seam"]) - min(geometry()["seam"]) < 0.5
