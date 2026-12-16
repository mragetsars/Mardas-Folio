"""Browser behavior of the shared desktop dialog stack."""

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.browser


def test_top_dialog_owns_interaction_and_restores_focus(component_browser, frontend_url):
    with component_browser.new_context(viewport={"width": 960, "height": 720}) as context:
        page = context.new_page()
        page.route(
            "**/__modal-manager__.html",
            lambda route: route.fulfill(
                content_type="text/html",
                body="""
                  <!doctype html>
                  <link rel="stylesheet" href="/styles/base.css">
                  <link rel="stylesheet" href="/design/components.css">
                  <div class="shell">
                    <button id="open-first">Prepare export</button>
                    <button id="open-native">Library appearance</button>
                  </div>
                  <dialog id="native"><button id="native-focus">Cancel appearance</button></dialog>
                  <div id="confirm" role="dialog" class="modal hidden" aria-hidden="true">
                    <div class="modal-card">
                      <button id="confirm-cancel">Cancel</button><button>Replace file</button>
                    </div>
                  </div>
                  <div id="first" role="dialog" class="modal hidden" aria-hidden="true">
                    <div class="modal-card">
                      <button id="open-confirm">Export</button><button>Details</button>
                    </div>
                  </div>
                  <script type="module">
                    import {createModalManager} from '/js/ui/modal-manager.mjs';
                    import {enableDialogBackdrop} from '/js/ui/dialog-backdrop.mjs';
                    const manager = createModalManager(document);
                    const native = document.querySelector('#native');
                    enableDialogBackdrop(native, () => !window.keepNativeOpen);
                    document.querySelector('#open-native').addEventListener('click',
                      () => native.showModal());
                    const first = document.querySelector('#first');
                    const confirm = document.querySelector('#confirm');
                    document.querySelector('#open-first').addEventListener('click',
                      () => manager.open(first));
                    document.querySelector('#open-confirm').addEventListener('click',
                      () => manager.open(confirm));
                    document.querySelector('#confirm-cancel').addEventListener('click',
                      () => manager.close(confirm));
                    window.closeFirstDialog = () => manager.close(first);
                  </script>
                """,
            ),
        )
        page.goto(f"{frontend_url}/__modal-manager__.html")
        opener = page.locator("#open-first")
        first = page.locator("#first")
        nested_opener = page.locator("#open-confirm")
        confirmation = page.locator("#confirm")
        cancel = page.locator("#confirm-cancel")

        opener.click()
        expect(nested_opener).to_be_focused()
        nested_opener.click()
        expect(first).to_have_attribute("aria-hidden", "true")
        assert first.evaluate("dialog => dialog.inert")
        expect(cancel).to_be_focused()
        cancel.click()
        expect(confirmation).to_be_hidden()
        expect(first).to_have_attribute("aria-hidden", "false")
        expect(nested_opener).to_be_focused()

        nested_opener.click()
        expect(cancel).to_be_focused()
        page.evaluate("window.closeFirstDialog()")
        expect(cancel).to_be_focused()
        page.keyboard.press("Escape")
        expect(confirmation).to_be_hidden()
        expect(opener).to_be_focused()

        opener.click()
        expect(nested_opener).to_be_focused()
        card = first.locator(".modal-card").bounding_box()
        page.mouse.move(card["x"] + 5, card["y"] + 5)
        page.mouse.down()
        page.mouse.move(10, 300)
        page.mouse.up()
        expect(first).to_be_visible()
        page.mouse.click(10, 300)
        expect(first).to_be_hidden()
        expect(opener).to_be_focused()

        native_opener = page.locator("#open-native")
        native = page.locator("#native")
        native_opener.click()
        expect(page.locator("#native-focus")).to_be_focused()
        card = native.bounding_box()
        page.mouse.move(card["x"] + 5, card["y"] + 5)
        page.mouse.down()
        page.mouse.move(10, 300)
        page.mouse.up()
        expect(native).to_be_visible()
        page.evaluate("window.keepNativeOpen = true")
        page.mouse.click(10, 300)
        expect(native).to_be_visible()
        page.evaluate("window.keepNativeOpen = false")
        page.mouse.click(10, 300)
        expect(native).to_be_hidden()
        expect(native_opener).to_be_focused()
