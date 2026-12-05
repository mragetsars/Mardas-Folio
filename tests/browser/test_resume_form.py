"""Exercise the inline Résumé editor with the production shell and real storage engine."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from PIL import Image
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.resume import parse_resume

MATHJAX = Path(__file__).parents[2] / "src" / "mardas_folio" / "assets" / "mathjax"


def serve_mathjax(route) -> None:
    """The packaged app ships MathJax beside the frontend; the source tree keeps it in the engine."""
    route.fulfill(path=MATHJAX / "tex-svg-full.js", content_type="text/javascript")


class PrintWorker:
    """Run print measurements on a thread of their own, as the sidecar's job worker does.

    Chromium cannot be driven from inside a Playwright callback, which is where the page's
    engine calls arrive in these tests.
    """

    def __init__(self) -> None:
        self.engine = EngineService()
        self.pool = ThreadPoolExecutor(max_workers=1)

    def dispatch(self, method, params):
        return self.pool.submit(self.engine.dispatch, method, params).result()

    def close(self) -> None:
        self.pool.submit(self.engine.close).result()
        self.pool.shutdown()


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_resume_editor_edits_and_reopens_a_profile(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    engine_service: EngineService,
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    source = tmp_path / "Ava آوا.json"
    unknown = '"private":123456789012345678901'
    source.write_text(
        '{"kind":"mardas-resume","version":1,"basics":{"name":"Ava",'
        + unknown
        + '},"sections":[]}',
        encoding="utf-8",
    )
    legacy = tmp_path / "Legacy آوا.json"
    legacy.write_text(
        '{"basics":{"name":"Ava","location":{"city":"Shiraz",'
        + unknown
        + '}},"work":[{"position":"Engineer","name":"Firm"}]}',
        encoding="utf-8",
    )
    photo = tmp_path / "fictional-headshot.png"
    Image.new("RGB", (48, 32), "#017789").save(photo)
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "current",
                    "path": str(source),
                    "type": "resume",
                    "title": "Ava",
                    "appearance": {},
                },
                {
                    "id": "legacy",
                    "path": str(legacy),
                    "type": "resume",
                    "title": "Legacy",
                    "appearance": {},
                },
            ],
        },
    )

    printer = PrintWorker()

    def native(command, args):
        if command == "pick_document_asset":
            return str(photo)
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method.startswith("resume."):
                return printer.dispatch(method, params)
            return engine_service.dispatch(method, params)
        return [] if command == "take_launch_files" else None

    width = 1150 if locale == "en" else 760
    with component_browser.new_context(viewport={"width": width, "height": 870}) as context:
        page = context.new_page()
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1',"
            + json.dumps(
                json.dumps(
                    {
                        "onboardingComplete": True,
                        "autoPreview": False,
                        "viewMode": "source",
                        "theme": "light" if locale == "en" else "dark",
                    }
                )
            )
            + ");"
            """globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("html")).to_have_attribute("dir", "rtl" if locale == "fa" else "ltr")
        page.locator('.library-item[data-id="current"] .library-open').click()
        editor = page.locator("#resume-document")
        expect(editor).to_be_visible()
        assert editor.evaluate("view => view.scrollWidth <= view.clientWidth")

        def control(key):
            return editor.locator(f'[data-resume-focus="{key}"]')

        expect(control("name")).to_have_value("Ava")
        control("name").fill("آوا مهندس")
        control("summary").fill("متن دوزبانه Mixed-direction text " * 25)
        assert control("summary").evaluate("input => input.scrollWidth <= input.clientWidth")
        control("summary").fill("تجربهٔ آزمایشی / Test experience")
        editor.get_by_text(
            "Additional contact methods" if locale == "en" else "راه‌های تماس دیگر", exact=True
        ).click()
        control("add-contact").click()
        expect(control("contact-label-0")).to_be_focused()
        control("contact-label-0").fill("Portfolio")
        control("contact-value-0").fill("Design portfolio")
        control("contact-url-0").fill("https://example.com/portfolio")
        control("pane-add-section").press("Enter")
        expect(control("add-kind")).to_be_focused()
        control("add-kind").fill("experience" if locale == "en" else "سوابق کاری")
        control("add-section-work").click()
        expect(control("add-entry")).to_be_focused()
        control("add-entry").press("Enter")
        expect(control("entry-title")).to_be_focused()
        control("entry-title").fill("Engineer")
        control("entry-organization").fill("Company")
        control("startDate").fill("۲۰۲۳-۰۲")
        control("endDate").fill("2023-02-31")
        expect(control("endDate")).to_have_attribute("aria-invalid", "true")
        control("endDate").fill("2025-03")
        expect(control("endDate")).to_have_attribute("aria-invalid", "false")
        control("current").click()
        page.locator("#confirm-cancel").click()
        expect(control("current")).not_to_be_checked()
        expect(control("endDate")).to_have_value("2025-03")
        control("current").click()
        page.locator("#confirm-accept").click()
        expect(control("current")).to_be_checked()
        expect(control("endDate")).to_have_value("")

        control("add-entry").click()
        control("entry-title").fill("Designer")
        earlier = "Move earlier" if locale == "en" else "انتقال به قبل"
        control("entry-actions").press("ArrowDown")
        editor.get_by_role("menuitem", name=earlier).click()
        expect(control("entry-0")).to_contain_text("Designer")
        expect(control("entry-0")).to_be_focused()
        expect(control("entry-1")).to_contain_text("Engineer")
        remove = "Remove entry" if locale == "en" else "حذف مورد"
        control("entry-actions").click()
        editor.get_by_role("menuitem", name=remove).click()
        page.locator("#confirm-cancel").click()
        expect(control("entry-0")).to_contain_text("Designer")
        control("date-calendar").select_option("persian")
        control("startDate").fill("۱۴۰۳-۰۲")
        control("endDate").fill("۱۴۰۴")
        control("expected").check()
        editor.get_by_text(
            "Additional record fields" if locale == "en" else "فیلدهای تکمیلی سابقه",
            exact=True,
        ).click()
        control("add-record-field").click()
        control("record-field-label-0").fill("Supervisor")
        control("record-field-value-0").fill("Sam Example")
        control("section-layout").click()
        control("section-layout-timeline").check()
        expect(control("section-layout-timeline")).to_be_focused()
        control("section-order").select_option("reverse")

        control("pane-add-section").click()
        control("add-kind").fill("missing-fixture-value")
        expect(editor.locator(".resume-preset:visible")).to_have_count(0)
        control("add-kind").fill("bullet" if locale == "en" else "نشانه دار")
        control("add-kind").press("Enter")
        expect(control("add-entry")).to_be_focused()
        control("add-entry").click()
        control("undo").click()
        expect(control("entry-title")).to_have_count(0)
        control("redo").click()
        control("entry-title").fill("نشانهٔ آزمایشی\nSecond line")

        control("pane-publication").click()
        control("template-modern").check()
        control("undo").click()
        expect(control("template-minimal")).to_be_checked()
        control("section-1").click()
        expect(control("entry-title")).to_have_value("نشانهٔ آزمایشی\nSecond line")
        control("pane-publication").click()
        control("redo").click()
        expect(control("template-modern")).to_be_checked()
        control("page-fit").select_option("one-page")
        assert control("page-fit").get_attribute("aria-describedby") == "resume-fit-help"
        assert "HTML" in editor.locator("#resume-fit-help").inner_text()
        control("page-numbers").select_option("never")
        editor.get_by_text(
            "Include profile photo" if locale == "en" else "نمایش عکس پروفایل", exact=True
        ).click()
        control("choose-photo").click()
        expect(control("photo-path")).to_have_value("assets/fictional-headshot.png")
        control("photo-shape").select_option("square")
        editor.get_by_role(
            "checkbox", name="Experience" if locale == "en" else "سوابق کاری"
        ).uncheck()

        save = page.locator("#workspace-save")
        expect(save).to_have_attribute("data-state", "dirty")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        written = source.read_text(encoding="utf-8")
        parsed = parse_resume(written)
        assert parsed.basics["name"] == "آوا مهندس"
        assert [entry.title for entry in parsed.sections[0].entries] == ["Designer", "Engineer"]
        assert parsed.sections[0].entries[1].start_date == "2023-02"
        assert parsed.sections[0].entries[1].current is True
        assert parsed.sections[0].entries[1].end_date == ""
        enriched = json.loads(written)
        assert enriched["basics"]["contacts"][0]["url"] == "https://example.com/portfolio"
        assert enriched["sections"][0]["layout"] == "timeline"
        assert enriched["sections"][0]["order"] == "reverse"
        designer = enriched["sections"][0]["entries"][0]
        assert (designer["calendar"], designer["startDate"], designer["endDate"]) == (
            "persian",
            "1403-02",
            "1404",
        )
        assert designer["expected"] is True
        assert designer["fields"][0]["value"] == "Sam Example"
        assert enriched["sections"][1]["structure"] == "bullets"
        assert "Second line" in enriched["sections"][1]["entries"][0]["summary"]
        assert enriched["publication"]["photo"] == {
            "path": "assets/fictional-headshot.png",
            "enabled": True,
            "shape": "square",
        }
        assert (tmp_path / "assets" / photo.name).is_file()
        assert (parsed.template, parsed.fit, parsed.page_numbers) == ("modern", "one-page", "never")
        assert parsed.hidden_sections == {parsed.sections[0].id}
        assert unknown in written

        page.locator("#document-tabs .document-tab.active .tab-close").click()
        if page.locator("body").get_attribute("data-view") != "library":
            page.locator("#open-library").click()
        page.locator('.library-item[data-id="current"] .library-open').click()
        expect(control("name")).to_have_value("آوا مهندس")
        control("pane-publication").click()
        expect(control("template-modern")).to_be_checked()
        expect(control("page-fit")).to_have_value("one-page")
        expect(control("page-numbers")).to_have_value("never")

        page.locator("#open-library").click()
        page.locator('.library-item[data-id="legacy"] .library-open').click()
        expect(control("city")).to_have_value("Shiraz")
        control("city").fill("Tehran")
        control("pane-legacy").click()
        expect(editor.locator(".field-tree")).to_be_visible()
        expect(control("pane-publication")).to_have_count(0)
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        retained = legacy.read_text(encoding="utf-8")
        assert unknown in retained
        legacy_result = parse_resume(retained)
        assert legacy_result.legacy and legacy_result.basics["location"] == "Tehran"
        assert legacy_result.sections[0].entries[0].title == "Engineer"
        assert not errors, errors
    printer.close()


FICTIONAL_RESUME = {
    "kind": "mardas-resume",
    "version": 1,
    "basics": {"name": "Ava Matrix", "label": "Staff Engineer", "email": "ava@example.com"},
    "sections": [
        {
            "id": "work",
            "kind": "work",
            "entries": [
                {"title": "Engineer", "organization": "Example Labs", "startDate": "2021-04"},
                {"title": "Intern", "organization": "Sample Co", "startDate": "2019-06"},
            ],
        },
        {
            "id": "skills",
            "kind": "skills",
            "entries": [
                {"title": "Development", "keywords": ["Go", "PostgreSQL"]},
                {"title": "SQL"},
            ],
        },
        {
            "id": "languages",
            "kind": "languages",
            "entries": [{"title": "English", "subtitle": "C2"}],
        },
    ],
    "publication": {"fit": "one-page"},
}


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_resume_editor_shows_the_printed_page_beside_the_form(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    engine_service: EngineService,
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    source = tmp_path / "Ava.json"
    source.write_text(json.dumps(FICTIONAL_RESUME, indent=2), encoding="utf-8")
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "ava",
                    "path": str(source),
                    "type": "resume",
                    "title": "Ava",
                    "appearance": {},
                },
            ],
        },
    )
    printer = PrintWorker()

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method.startswith("resume."):
                return printer.dispatch(method, params)
            return engine_service.dispatch(method, params)
        return [] if command == "take_launch_files" else None

    width = 1360 if locale == "en" else 820
    with component_browser.new_context(viewport={"width": width, "height": 900}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1',"
            + json.dumps(json.dumps({"onboardingComplete": True, "autoPreview": False}))
            + ");"
            """globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator('.library-item[data-id="ava"] .library-open').click()
        editor = page.locator("#resume-document")
        output = page.locator("#resume-output")
        printed = page.frame_locator("#resume-output iframe")
        status = page.locator("#resume-output-status")

        def control(key):
            return editor.locator(f'[data-resume-focus="{key}"]')

        # The page beside the form is the engine's page, confirmed by printing it.
        expect(output).to_be_visible()
        expect(printed.locator("#resume-name").first).to_have_text("Ava Matrix")
        expect(status).to_contain_text(
            "Print check" if locale == "en" else "بررسی چاپ", timeout=60000
        )
        expect(status).to_have_attribute("data-tone", "ok")
        assert str(tmp_path) not in printed.locator("body").inner_html()

        def preview_tool(key):
            return output.locator(f'[data-resume-preview="{key}"]')

        expect(preview_tool("next")).to_be_disabled()
        preview_tool("expand").click()
        expect(editor.locator(".resume-editor-column")).to_be_hidden()
        preview_tool("fit-page").click()
        expect(preview_tool("fit-page")).to_have_attribute("aria-pressed", "true")
        preview_tool("zoom-in").click()
        expect(preview_tool("fit-page")).to_have_attribute("aria-pressed", "false")
        preview_tool("expand").press("Escape")
        expect(control("output-toggle")).to_be_focused()
        control("outline-filter").fill("PostgreSQL")
        expect(control("section-0")).to_have_count(0)
        control("section-1-entry-0").click()
        expect(control("entry-keywords")).to_have_value("Go\nPostgreSQL")
        control("entry-keywords").focus()
        preview_tool("expand").click()
        preview_tool("page-number").fill("1" if locale == "en" else "۱")
        preview_tool("page-number").press("Enter")
        expect(preview_tool("page-number")).to_have_value("1" if locale == "en" else "۱")
        preview_tool("page-number").press("Escape")
        expect(control("entry-keywords")).to_be_focused()
        control("outline-filter").fill("")

        # The rail lists sections and, under the selected one, its entries; choosing marks the page.
        control("section-0").click()
        revealed = printed.locator(".pv-revealed")
        expect(revealed.first).to_have_attribute("aria-labelledby", "resume-section-work")
        control("fold-0").click()
        expect(control("entry-1")).to_have_count(0)
        control("fold-0").click()
        control("entry-1").click()
        expect(revealed.first).to_contain_text("Intern")
        expect(control("entry-1")).to_have_attribute("aria-pressed", "true")

        entries = printed.locator(
            'section[aria-labelledby="resume-section-work"] .folio-resume-entry'
        )
        expect(entries).to_have_count(2)
        entries.first.click()
        expect(control("entry-title")).to_have_value("Engineer")
        expect(control("entry-title")).to_be_focused()
        control("entry-1").click()
        control("entry-actions").click()
        control("duplicate-entry").click()
        expect(control("entry-title")).to_be_focused()
        expect(control("entry-2")).to_contain_text("Intern")
        expect(entries).to_have_count(3)
        control("entry-visibility").click()
        expect(control("entry-visibility")).to_have_attribute("aria-pressed", "true")
        expect(control("entry-2")).to_contain_text(
            "Hidden in export" if locale == "en" else "پنهان در خروجی"
        )
        expect(entries).to_have_count(2)

        # The review names the hidden entry and goes straight to the control that shows it again.
        control("pane-review").click()
        notes = editor.locator(".resume-review-item")
        expect(notes).to_have_count(1)
        expect(notes.first).to_have_attribute("data-severity", "note")
        notes.first.get_by_role("button").click()
        expect(control("entry-visibility")).to_be_focused()

        control("output-toggle").click()
        expect(output).to_be_hidden()
        expect(control("output-toggle")).to_have_attribute("aria-expanded", "false")
        control("output-toggle").click()
        expect(output).to_be_visible()
        assert editor.evaluate("view => view.scrollWidth <= view.clientWidth")

        save = page.locator("#workspace-save")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        parsed = parse_resume(source.read_text(encoding="utf-8"))
        work = parsed.sections[0].entries
        assert [(entry.title, entry.hidden) for entry in work] == [
            ("Engineer", False),
            ("Intern", False),
            ("Intern", True),
        ]
        assert not errors, errors
    printer.close()


def test_resume_page_never_shows_another_open_resume(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
):
    # One page pane serves every open résumé. It kept the last résumé's pages, and its print
    # check, until the newly selected résumé's page was drawn: in the Trial the English guide's
    # form stood beside the Persian guide's printed page while the engine was busy.
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    second = {**FICTIONAL_RESUME, "basics": {**FICTIONAL_RESUME["basics"], "name": "Bo Sample"}}
    items = []
    for item_id, data in (("ava", FICTIONAL_RESUME), ("bo", second)):
        path = tmp_path / f"{item_id}.json"
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        items.append(
            {"id": item_id, "path": str(path), "type": "resume", "title": item_id, "appearance": {}}
        )
    engine_service.dispatch("library.write", {"expected_revision": 0, "items": items})
    printer = PrintWorker()

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method.startswith("resume."):
                return printer.dispatch(method, params)
            return engine_service.dispatch(method, params)
        return [] if command == "take_launch_files" else None

    def wait_until_held(page):
        # The shell's CSP forbids wait_for_function's string evaluation; poll instead.
        for _ in range(200):
            if page.evaluate("__held.length"):
                return
            page.wait_for_timeout(50)
        raise AssertionError("no page preview was requested")

    with component_browser.new_context(viewport={"width": 1360, "height": 900}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        # Page previews can be held back, to look at the pane while a page is on its way.
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale','en');"
            "localStorage.setItem('mardas.desktop.preferences.v1',"
            + json.dumps(json.dumps({"onboardingComplete": True, "autoPreview": False}))
            + ");"
            """globalThis.__held=[];globalThis.__hold=false;
            globalThis.__release=()=>{__hold=false;while(__held.length)__held.shift()();};
            globalThis.__TAURI__={core:{invoke:async(c,a={})=>{
              if(__hold&&c==='sidecar_request'&&a.method==='preview.document_page')
                await new Promise((resolve)=>__held.push(resolve));
              return nativeInvoke(c,a);}},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator('.library-item[data-id="ava"] .library-open').click()
        printed = page.frame_locator("#resume-output iframe")
        status = page.locator("#resume-output-status")
        name = printed.locator("#resume-name")
        expect(name.first).to_have_text("Ava Matrix")
        expect(status).to_contain_text("Print check", timeout=60000)

        page.evaluate("__hold = true")
        page.locator("#open-library").click()
        page.locator('.library-item[data-id="bo"] .library-open').click()
        expect(page.locator('#resume-document [data-resume-focus="name"]')).to_have_value(
            "Bo Sample"
        )
        wait_until_held(page)
        # While Bo's page is on its way, nothing of Ava's is shown beside Bo's form.
        expect(name).to_have_count(0)
        expect(status).to_have_attribute("data-tone", "busy")
        expect(status).not_to_contain_text("Print check")
        page.evaluate("__release()")
        expect(name.first).to_have_text("Bo Sample")
        expect(status).to_contain_text("Print check", timeout=60000)

        # Back to Ava: her page returns, and Bo's is not left standing while it does.
        page.evaluate("__hold = true")
        page.locator('[role=tab][aria-label^="ava"]').first.click()
        wait_until_held(page)
        expect(name).to_have_count(0)
        page.evaluate("__release()")
        expect(name.first).to_have_text("Ava Matrix")
        assert not errors, errors
    printer.close()
