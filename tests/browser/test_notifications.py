"""Keep existing notification controls in the current interface language."""

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.browser


def test_settings_toast_updates_its_controls_when_language_changes(component_browser, frontend_url):
    with component_browser.new_context(viewport={"width": 1280, "height": 860}) as context:
        page = context.new_page()
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            globalThis.__TAURI__={core:{invoke:async()=>({})},
              event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("html")).to_have_attribute("lang", "en")
        page.clock.install()

        def save_settings(locale=None):
            page.locator("#app-utilities > summary").click()
            page.locator("#settings-button").click()
            if locale:
                page.locator('[aria-controls="settings-language"]').click()
                page.locator("#setting-locale").select_option(locale)
            page.locator("#settings-form button[type=submit]").click()

        save_settings()
        save_settings()
        notice = page.locator("#toast-region .toast.success").first
        dismiss = notice.locator(".toast-close")
        original = notice.locator(".toast-text").inner_text()
        expect(dismiss).to_have_accessible_name("Dismiss notification")
        expect(notice.locator(".toast-count")).to_have_text("×2")

        save_settings("fa")
        expect(page.locator("html")).to_have_attribute("lang", "fa")
        expect(notice.locator(".toast-text")).to_have_text(original)
        expect(dismiss).to_have_accessible_name("بستن اعلان")
        expect(dismiss).to_have_attribute("title", "بستن اعلان")
        expect(notice.locator(".toast-count")).to_have_text("×۲")

        save_settings("en")
        expect(page.locator("html")).to_have_attribute("lang", "en")
        expect(dismiss).to_have_accessible_name("Dismiss notification")
        expect(notice.locator(".toast-count")).to_have_text("×3")
        opener = page.locator("#app-utilities > summary")
        opener.focus()
        dismiss.focus()
        page.keyboard.press("Enter")
        expect(page.locator("#toast-region").get_by_text(original, exact=True)).to_have_count(0)
        expect(opener).to_be_focused()
        announcement = page.locator("#toast-status")
        expect(announcement).to_be_empty()
        save_settings()
        expect(announcement).to_have_text(original)
