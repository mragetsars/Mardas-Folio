"""Exercise the inline Résumé editor with the production shell and real storage engine."""

import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.resume import parse_resume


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

    def native(command, args):
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return [] if command == "take_launch_files" else None

    width = 1150 if locale == "en" else 760
    with component_browser.new_context(viewport={"width": width, "height": 870}) as context:
        page = context.new_page()
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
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
        control("summary").fill("تجربهٔ آزمایشی / Test experience")
        control("pane-sections").press("Enter")
        expect(control("panel")).to_be_focused()
        control("add-kind").select_option("work")
        control("add-section").click()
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
        editor.locator(".resume-entry").get_by_role("button", name=earlier).click()
        expect(control("entry-0")).to_contain_text("Designer")
        expect(control("entry-0")).to_be_focused()
        expect(control("entry-1")).to_contain_text("Engineer")
        remove = "Remove entry" if locale == "en" else "حذف مورد"
        editor.get_by_role("button", name=remove).click()
        page.locator("#confirm-cancel").click()
        expect(control("entry-0")).to_contain_text("Designer")

        control("pane-publication").click()
        control("template-modern").check()
        control("page-fit").select_option("one-page")
        assert control("page-fit").get_attribute("aria-describedby") == "resume-fit-help"
        assert "HTML" in editor.locator("#resume-fit-help").inner_text()
        control("page-numbers").select_option("never")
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
