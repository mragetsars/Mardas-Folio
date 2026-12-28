"""Exercise the release audit against the packaged Studio settings."""

from audit_studio_visual import _settings_checks
from bs4 import BeautifulSoup

from mardas_folio.brand_assets import packaged_asset_path


def test_studio_audit_opens_settings_and_requires_each_choice_group(component_browser):
    markup = BeautifulSoup(packaged_asset_path("gui.html").read_text("utf-8"), "html.parser")
    sidebar = str(markup.select_one("#sidebar"))
    with component_browser.new_page() as page:
        for group in ("palette", "mode", "branding"):
            page.set_content(sidebar)
            assert _settings_checks(page) == {
                "appearance_section_visible": True,
                "branding_section_visible": True,
            }
            page.locator(f'[data-choice-group="{group}"]').evaluate(
                "node => node.replaceChildren()"
            )
            assert _settings_checks(page) == {
                "appearance_section_visible": group == "branding",
                "branding_section_visible": group != "branding",
            }
