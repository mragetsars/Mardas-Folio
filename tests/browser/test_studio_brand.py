"""Check the browser Studio's packaged mark in the rendered header."""

from bs4 import BeautifulSoup

from mardas_folio.brand_assets import PRODUCT_MARK_SVG, packaged_asset_path


def test_studio_mark_loads_without_a_background_in_both_themes(component_browser, frontend_url):
    markup = BeautifulSoup(packaged_asset_path("gui.html").read_text("utf-8"), "html.parser")
    for script in markup.find_all("script"):
        script.decompose()
    with component_browser.new_page() as page:
        page.route(
            "**/studio",
            lambda route: route.fulfill(body=str(markup), content_type="text/html"),
        )
        page.route(
            f"**/assets/{PRODUCT_MARK_SVG}",
            lambda route: route.fulfill(
                path=packaged_asset_path(PRODUCT_MARK_SVG), content_type="image/svg+xml"
            ),
        )
        page.goto(f"{frontend_url}/studio")
        mark = page.locator(".brand-mark")
        for light in (False, True):
            page.evaluate("light => document.body.classList.toggle('light-mode', light)", light)
            assert mark.is_visible()
            result = mark.evaluate("""async img => {
                await img.decode();
                const style = getComputedStyle(img);
                return [img.width, img.height, style.backgroundColor, style.backgroundImage,
                        style.borderStyle, style.boxShadow];
            }""")
            assert result == [32, 32, "rgba(0, 0, 0, 0)", "none", "none", "none"]
