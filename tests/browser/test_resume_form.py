def test_resume_form_edits_sections_and_keeps_unedited_source(component_browser, frontend_url):
    page = component_browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.route(
            "**/__resume__.html", lambda route: route.fulfill(body="<html lang='en'></html>")
        )
        page.goto(f"{frontend_url}/__resume__.html")
        page.evaluate(
            """async () => {
              const {editResume} = await import('/js/features/library/resume.mjs');
              const {createTranslator} = await import('/js/core/i18n.mjs');
              const {t} = createTranslator('en');
              window.profile = {content: '{"kind":"mardas-resume","version":1,"basics":{"name":"Ava","private":123456789012345678901},"sections":[]}'};
              window.openResume = () => editResume(window.profile, t, (content) => {
                window.profile.content = content;
                return true;
              }, () => {});
              window.openResume();
            }"""
        )
        page.get_by_role("button", name="Add section").click()
        page.get_by_role("button", name="Add entry").click()
        page.get_by_label("Title", exact=True).fill("Engineer")
        page.get_by_label("Start date", exact=False).fill("2023-02")
        page.get_by_label("Ongoing").check()
        page.get_by_role("button", name="Add entry").click()
        page.get_by_label("Title", exact=True).fill("Designer")
        page.get_by_role("button", name="Move earlier").last.click()
        page.get_by_label("Publication template").select_option("modern")
        page.get_by_label("Page fit").select_option("one-page")
        assert page.get_by_label("Page fit").get_attribute("aria-describedby") == "resume-fit-help"
        assert "HTML and LaTeX" in page.locator("#resume-fit-help").inner_text()
        page.get_by_label("Page numbers").select_option("never")
        page.get_by_label("Show section in output").uncheck()
        page.get_by_role("button", name="Apply", exact=True).click()

        text = page.evaluate("window.profile.content")
        data = page.evaluate("JSON.parse(window.profile.content)")
        section = data["sections"][0]
        assert [entry["title"] for entry in section["entries"]] == ["Designer", "Engineer"]
        assert section["entries"][1]["startDate"] == "2023-02"
        assert section["entries"][1]["current"] is True
        assert data["publication"] == {
            "template": "modern",
            "fit": "one-page",
            "pageNumbers": "never",
            "hiddenSections": [section["id"]],
        }
        assert '"private":123456789012345678901' in text

        page.evaluate("window.openResume()")
        assert page.get_by_label("Publication template").input_value() == "modern"
        assert page.get_by_label("Page fit").input_value() == "one-page"
        assert page.get_by_label("Page numbers").input_value() == "never"
        page.get_by_role("button", name="Remove section").click()
        page.get_by_role("button", name="Cancel", exact=True).click()
        assert page.evaluate("window.profile.content") == text
        assert not errors
    finally:
        page.close()
