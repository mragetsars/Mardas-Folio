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

        # Dragging a tab carries it along the strip; its neighbour slides aside
        # under it, and Escape puts everything back.
        drag_source = tabs.first.locator("xpath=..")
        drag_target = tabs.nth(1).locator("xpath=..")
        source_box = drag_source.bounding_box()
        target_box = drag_target.bounding_box()
        assert source_box and target_box
        start = (source_box["x"] + source_box["width"] / 2, source_box["y"] + 14)
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(start[0] + 3, start[1])
        expect(strip).not_to_have_attribute("data-reordering", "")
        target_x = target_box["x"] + target_box["width"] / 2
        page.mouse.move(target_x + (target_x - start[0]) * 0.3, start[1], steps=6)
        expect(strip).to_have_attribute("data-reordering", "")
        expect(drag_source).to_have_attribute("data-dragging", "")
        assert (
            drag_target.evaluate("tab => Math.abs(parseFloat(tab.style.transform.slice(11)))") > 10
        )
        page.keyboard.press("Escape")
        expect(strip).not_to_have_attribute("data-reordering", "")
        page.mouse.up()
        expect(drag_source).not_to_have_attribute("data-dragging", "")
        assert drag_target.evaluate("tab => tab.style.transform") == ""
        # A cancelled tab glides back to its place.
        drag_source.evaluate("tab => Promise.all(tab.getAnimations().map(run => run.finished))")
        assert geometry() == before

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
        # The strip, not a tab, fades on a side with hidden tabs; a selected tab is revealed
        # clear of that fade, and every tab keeps its close button.
        assert strip.evaluate(
            """strip => {
                 const fade = parseFloat(getComputedStyle(strip).getPropertyValue('--document-tab-fade'));
                 const bounds = strip.getBoundingClientRect();
                 const tab = strip.querySelector('.document-tab.active').getBoundingClientRect();
                 return (strip.hasAttribute('data-fade-left') || strip.hasAttribute('data-fade-right'))
                   && getComputedStyle(strip).maskImage !== 'none'
                   && tab.left >= bounds.left + fade - 1 && tab.right <= bounds.right - fade + 1
                   && !strip.querySelector('[data-tab-edge]');
               }"""
        )
        assert strip.evaluate(
            """strip => Array.from(strip.querySelectorAll('.document-tab:not(.dirty) .tab-close svg'))
                 .every(icon => getComputedStyle(icon).opacity === '1'
                   && getComputedStyle(icon.parentElement).visibility === 'visible')"""
        )
        # The new-tab button sits on the tab labels' line, not the row's middle.
        assert page.evaluate(
            """() => {
                 const center = (node) => { const r = node.getBoundingClientRect(); return r.top + r.height / 2; };
                 return Math.abs(center(document.querySelector('#tab-new-document'))
                   - center(document.querySelector('.document-tab.active'))) < 1;
               }"""
        )
        assert page.locator(".editor-header").evaluate("el => el.scrollWidth <= el.clientWidth")
        assert max(geometry()["seam"]) - min(geometry()["seam"]) < 0.5


def test_session_restores_selected_tab_beyond_the_saved_path_limit(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    files = [tmp_path / f"سند-{index:02}.md" for index in range(12)]
    for path in files:
        path.write_text("# " + path.stem + "\n", encoding="utf-8")
    launch = [str(path) for path in files]

    def native(command, args):
        if command == "take_launch_files":
            paths = launch.copy()
            launch.clear()
            return paths
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context(viewport={"width": 1280, "height": 800}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'fa');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'source'}));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        tabs = page.locator("#document-tabs").get_by_role("tab")
        expect(tabs).to_have_count(len(files))
        tabs.last.click()
        expect(page.locator("#editor-path")).to_have_attribute("title", str(files[-1]))

        page.reload()
        page.locator('.area-nav [data-area="workspace"]').click()
        expect(tabs).to_have_count(10)
        expect(page.locator("#editor-path")).to_have_attribute("title", str(files[-1]))
        expect(tabs.last).to_have_attribute("aria-selected", "true")
        expect(page.locator("#markdown-editor")).to_have_value(
            files[-1].read_text(encoding="utf-8")
        )
