import pytest
from playwright.sync_api import expect


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_saving_a_json_document_reveals_the_invalid_field(
    component_browser, frontend_url, engine_service, tmp_path, locale
):
    source = tmp_path / "example.json"
    original = '{"nested":{"count":17},"payload":{"text":"متن"}}'
    source.write_text(original, encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            return engine_service.dispatch(args["method"], args.get("params", {}))
        return None

    with component_browser.new_context() as context:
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
        json = page.locator("#json-document")
        branch = json.locator("summary", has_text="nested")
        branch.click()
        number = json.get_by_role("textbox", name="count")
        number.fill("-")
        expect(number).to_have_attribute("aria-invalid", "true")
        branch.click()
        expect(json.locator('input[aria-label="count"]')).to_be_hidden()

        page.keyboard.press("Control+s")
        expect(number).to_be_focused()
        message = (
            "Enter a valid value of the same type. Use Source to change type."
            if locale == "en"
            else "مقدار معتبر و هم‌نوع وارد کنید. تغییر نوع در سورس امکان‌پذیر است."
        )
        expect(number).to_have_accessible_description(message)
        expect(number).to_have_value("-")
        assert source.read_text(encoding="utf-8") == original

        write_mode = page.locator('button[data-view-mode="write"]')
        source_mode = page.locator('button[data-view-mode="source"]')
        next_mode = "ArrowLeft" if locale == "fa" else "ArrowRight"
        write_mode.press(next_mode)
        expect(write_mode).to_have_attribute("aria-checked", "true")
        expect(source_mode).to_have_attribute("aria-checked", "false")
        expect(number).to_be_focused()
        expect(number).to_have_accessible_description(message)

        number.press("Escape")
        expect(number).to_have_value("17")
        expect(number).to_have_attribute("aria-invalid", "false")
        expect(number).to_have_accessible_description("")
        write_mode.press(next_mode)
        expect(source_mode).to_be_focused()
        expect(source_mode).to_have_attribute("aria-checked", "true")
        expect(json).to_be_hidden()
        source_mode.press("Home")
        expect(write_mode).to_be_focused()
        expect(write_mode).to_have_attribute("aria-checked", "true")
        expect(json).to_be_visible()
        if not number.is_visible():
            branch.click()
        number.fill("23")
        page.keyboard.press("Control+s")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
        assert source.read_text(encoding="utf-8") == original.replace("17", "23")


def test_json_field_draft_and_caret_survive_a_locale_refresh(component_browser, frontend_url):
    with component_browser.new_context() as context:
        page = context.new_page()
        page.route(
            "**/json-field-fixture.html",
            lambda route: route.fulfill(
                content_type="text/html", body='<div id="json-fields"></div>'
            ),
        )
        page.goto(f"{frontend_url}/json-field-fixture.html")
        page.evaluate(
            """async () => {
                const { createJsonView } = await import('/js/features/documents/json-view.mjs');
                const { createTranslator } = await import('/js/core/i18n.mjs');
                const translator = createTranslator('en');
                const model = { content: '{"nested":{"count":17}}' };
                const view = createJsonView(document.querySelector('#json-fields'), {
                    t: key => translator.t(key),
                    current: () => model,
                    editable: () => true,
                    apply(content) {
                        model.content = content;
                        return true;
                    }
                });
                window.redrawJson = locale => {
                    translator.locale = document.documentElement.lang = locale;
                    document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
                    view.render(model, locale);
                };
                window.jsonSource = () => model.content;
                window.replaceJsonSource = content => {
                    model.content = content;
                    view.render(model, translator.locale);
                };
                window.redrawJson('en');
            }"""
        )
        page.locator("summary", has_text="nested").click()
        number = page.get_by_role("textbox", name="count")
        number.fill("1e-")
        number.press("ArrowLeft")
        assert number.evaluate("input => input.selectionStart") == 2
        page.evaluate("() => window.redrawJson('fa')")
        expect(number).to_be_focused()
        expect(number).to_have_value("1e-")
        expect(number).to_have_accessible_description(
            "مقدار معتبر و هم‌نوع وارد کنید. تغییر نوع در سورس امکان‌پذیر است."
        )
        assert number.evaluate("input => input.selectionStart") == 2
        assert page.evaluate("() => window.jsonSource()") == '{"nested":{"count":17}}'
        page.evaluate("content => window.replaceJsonSource(content)", '{"nested":{"count":91}}')
        expect(number).to_have_value("91")
        expect(number).to_have_accessible_description("")
