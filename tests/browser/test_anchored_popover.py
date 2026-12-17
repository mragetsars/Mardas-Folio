from playwright.sync_api import expect


def test_a_reopened_popover_keeps_its_new_anchor_and_dismiss_listeners(
    component_browser, frontend_url
):
    page = component_browser.new_page(viewport={"width": 900, "height": 600})
    try:
        page.route(
            "**/__anchored_popover__.html",
            lambda route: route.fulfill(
                content_type="text/html",
                body="""
                    <button id="first">Original</button>
                    <button id="second">Current</button>
                    <button id="outside">Outside</button>
                    <dialog><button autofocus>Inside</button></dialog>
                """,
            ),
        )
        page.goto(f"{frontend_url}/__anchored_popover__.html")
        page.evaluate(
            """async () => {
                const { anchorPopover } = await import('/js/ui/anchored-popover.mjs');
                const dialog = document.querySelector('dialog');
                const first = document.querySelector('#first');
                const second = document.querySelector('#second');
                second.addEventListener('click', () => anchorPopover(dialog, second));
                anchorPopover(dialog, first);
                const closed = new Promise((resolve) =>
                    dialog.addEventListener('close', resolve, { once: true }),
                );
                dialog.close();
                anchorPopover(dialog, second);
                await closed;
            }"""
        )
        dialog = page.locator("dialog")
        expect(dialog).to_be_visible()
        outside = page.locator("#outside")
        outside.click()
        expect(dialog).to_be_hidden()
        expect(outside).to_be_focused()

        second = page.locator("#second")
        second.click()
        expect(dialog).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        expect(second).to_be_focused()
    finally:
        page.close()
