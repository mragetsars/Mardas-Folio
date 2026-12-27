"""Exercise the document-native résumé editor through the production shell."""

import json
from pathlib import Path

import pytest
from PIL import Image
from playwright.sync_api import expect

from mardas_folio.resume import parse_resume

MATHJAX = Path(__file__).parents[2] / "src" / "mardas_folio" / "assets" / "mathjax"


def serve_mathjax(route):
    route.fulfill(path=MATHJAX / "tex-svg-full.js", content_type="text/javascript")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_resume_document_editing_round_trips_source(
    component_browser, frontend_url, tmp_path, monkeypatch, locale, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    source = tmp_path / "Current.resume.json"
    unknown = '"private":123456789012345678901'
    source.write_text(
        '{"kind":"mardas-resume","version":1,"basics":{"name":"Ava","email":"a@example.org",'
        + unknown
        + '},"sections":[]}',
        encoding="utf-8",
    )
    legacy = tmp_path / "Legacy.resume.json"
    legacy.write_text(
        json.dumps(
            {
                "basics": {"name": "Legacy Person", "location": {"city": "Shiraz"}},
                "work": [{"position": "Engineer", "name": "Firm"}],
            }
        ),
        encoding="utf-8",
    )
    asset = tmp_path / "fictional-headshot.png"
    Image.new("RGB", (48, 32), "#017789").save(asset)
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {"id": key, "path": str(path), "type": "resume", "title": key, "appearance": {}}
                for key, path in [("current", source), ("legacy", legacy)]
            ],
        },
    )
    calls, errors = [], []

    def native(command, args):
        if command == "pick_document_asset":
            return str(asset)
        if command == "sidecar_request":
            method = args["method"]
            calls.append(method)
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return engine_service.capabilities()
            if method.startswith(("resume.measure", "preview.document_page", "preview.pdf")):
                return None
            return engine_service.dispatch(method, args.get("params", {}))
        return [] if command == "take_launch_files" else None

    width = 1260 if locale == "en" else 760
    with component_browser.new_context(viewport={"width": width, "height": 850}) as context:
        page = context.new_page()
        page.set_default_timeout(6500)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        preferences = {"onboardingComplete": True, "theme": "dark" if locale == "fa" else "light"}
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1',"
            + json.dumps(json.dumps(preferences))
            + ");"
            """window.assetImports = 0;
            globalThis.__TAURI__={core:{invoke:(c,a={})=>{
              if (c === 'pick_document_asset' && window.holdResumeAsset) {
                window.holdResumeAsset = false;
                return new Promise(resolve => { window.finishResumeAsset = resolve; });
              }
              if (c === 'sidecar_request' && a.method === 'document.import_asset') {
                window.assetImports += 1;
              }
              return nativeInvoke(c,a);
            }}, event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator('.library-item[data-id="current"] .library-open').click()
        editor = page.locator("#resume-document")
        paper = editor.locator(".resume-doc-paper")
        dialog = editor.get_by_role("dialog")
        expect(paper).to_be_visible()
        expect(editor.locator("iframe,.resume-panel")).to_have_count(0)

        # A writing surface like Markdown's: no paper or frame, set by View settings.
        frame = paper.evaluate(
            """node => {
              const s = getComputedStyle(node);
              const surface = getComputedStyle(node.closest('.resume-doc-surface'));
              const editor = getComputedStyle(
                document.querySelector('.editor-surface[data-editor="codemirror"] .codemirror-mount')
              );
              return {
                border: s.borderTopWidth, paper: s.backgroundColor, shadow: s.boxShadow,
                surface: [surface.backgroundColor, editor.backgroundColor],
              };
            }"""
        )
        assert frame["surface"][0] == frame["surface"][1], frame
        assert (frame["border"], frame["paper"], frame["shadow"]) == (
            "0px",
            "rgba(0, 0, 0, 0)",
            "none",
        )
        metrics = "node => [parseFloat(getComputedStyle(node).fontSize), node.clientWidth]"
        size, column = paper.evaluate(metrics)
        page.locator("#writing-appearance-button").click()
        page.locator("#document-zoom-in").click()
        page.locator("#writing-width").fill("50")
        grown, narrowed = paper.evaluate(metrics)
        assert grown > size * 1.05 and narrowed < column * 0.8
        page.locator("#document-zoom-reset").click()
        page.locator("#writing-width").fill("75")
        page.keyboard.press("Escape")

        def control(key):
            # The document, and the résumé's tools in the workspace toolbar row.
            return page.locator(f':is(#resume-document, #resume-tools) [data-resume-focus="{key}"]')

        # Its tools take Markdown formatting's place in the shared row: no second toolbar.
        expect(editor.locator(".resume-doc-toolbar")).to_have_count(0)
        tools = page.locator(".document-toolbar #resume-tools")
        expect(tools).to_be_visible()
        for key in [
            "pane-add-section",
            "resume-document-actions",
        ]:
            expect(tools.locator(f'[data-resume-focus="{key}"]')).to_have_count(1)
        expect(page.locator("#sheet-tools")).to_be_hidden()

        expect(control("name")).to_have_text("Ava")
        control("name").fill("آوا مهندس")
        expect(control("name")).to_have_css("outline-style", "none")
        control("name").press("Enter")
        expect(control("label")).to_be_focused()
        control("label").press("Home")
        control("label").press("ArrowUp")
        expect(control("name")).to_be_focused()
        control("label").fill("Designer")
        control("email").fill("ava@example.com")
        expect(control("phone")).to_have_count(0)
        expect(control("summary")).to_have_count(0)
        control("pane-profile").click()
        expect(dialog.locator("input,textarea,[contenteditable]")).to_have_count(0)
        control("profile-add-phone").click()
        expect(control("phone")).to_be_focused()
        control("phone").fill("+98 21 0000 0123")
        control("pane-profile").click()
        control("profile-add-profiles").click()
        control("link-0").fill("Code")
        control("url-0").fill("https://example.org/code")
        control("pane-profile").click()
        control("profile-add-summary").click()
        control("summary").fill("خلاصه حرفه‌ای Mixed-direction text " * 22)
        assert paper.evaluate("node => node.scrollWidth <= node.clientWidth")
        control("summary").fill("تجربهٔ آزمایشی / Test experience")
        control("pane-add-section").click()
        dialog.locator("input").fill("experience" if locale == "en" else "سوابق کاری")
        control("add-section-work").click()
        expect(dialog).to_be_hidden()
        section = paper.locator(".resume-doc-section").last
        field = section.locator("h3 [contenteditable]")
        expect(field).to_be_focused()
        field.fill("Engineer")
        section.locator(".resume-doc-entry-meta [contenteditable]").first.fill("Example Labs")
        record = section.locator(".resume-doc-entry").first
        record.locator("h3").hover()
        record.locator('[data-resume-focus$="-add"]').click()
        control("entry-add-description").click()
        record.locator(".resume-doc-copy [contenteditable]").fill("Built a bilingual document.")
        record.locator("h3").hover()
        record.locator('[data-resume-focus$="-add"]').click()
        control("entry-add-url").click()
        expect(dialog).to_be_hidden()
        record.locator(".resume-inline-url [contenteditable]").fill("https://example.org/work")
        record.locator(".resume-date-button").click()
        expect(
            dialog.locator("textarea,input:not([type=checkbox]),[contenteditable]")
        ).to_have_count(0)
        control("date-calendar").select_option("persian")
        control("date-year").select_option("1403")
        control("date-month").select_option("2")
        dialog.locator('[data-precision="month"]').click()
        expect(control("endDate")).to_have_attribute("aria-pressed", "true")
        control("date-year").select_option("1402")
        dialog.locator('[data-precision="year"]').click()
        expect(control("dates-apply")).to_be_disabled()
        control("date-year").select_option("1404")
        dialog.locator('[data-precision="year"]').click()
        control("expected").check()
        control("dates-apply").click()
        expect(dialog).to_be_hidden()
        expect(record).to_contain_text("۱۴۰۳" if locale == "fa" else "1403")
        record.locator(".resume-date-button").click()
        control("date-month").select_option("12")
        dialog.locator('[data-date="1403-12-30"]').click()
        control("current").check()
        expect(control("expected")).to_be_disabled()
        dialog.press("Escape")
        expect(record).to_contain_text("۱۴۰۴" if locale == "fa" else "1404")

        record.locator("h3").hover()
        record.locator(".resume-block-grip").click()
        control("entry-copy").click()
        expect(section.locator(".resume-doc-entry")).to_have_count(2)
        copied = section.locator(".resume-doc-entry").nth(1)
        copied.locator("h3 [contenteditable]").fill("Designer")
        copied.locator("h3").hover()
        copied.locator(".resume-block-grip").click()
        control("entry-earlier").click()
        expect(section.locator("h3").first).to_have_text("Designer")
        page.locator(".document-history [data-editor-command=undo]").click()
        expect(section.locator("h3").first).to_have_text("Engineer")
        page.locator(".document-history [data-editor-command=redo]").click()
        expect(section.locator("h3").first).to_have_text("Designer")
        copied.locator("h3").hover()
        copied.locator(".resume-block-grip").click()
        control("entry-visibility").click()
        expect(copied).to_have_attribute("data-excluded", "true")
        copied.locator("h3").hover()
        copied.locator(".resume-block-grip").click()
        control("entry-visibility").click()
        expect(copied).to_have_attribute("data-excluded", "false")
        copied.locator("h3").hover()
        copied.locator(".resume-block-grip").click()
        control("entry-remove").click()
        page.locator("#confirm-cancel").click()
        expect(section.locator(".resume-doc-entry")).to_have_count(2)

        control("pane-add-section").click()
        dialog.locator("input").fill("technical skills" if locale == "en" else "مهارت‌های فنی")
        control("add-section-skills").click()
        skills = paper.locator(".resume-doc-section").last
        skills.locator("h3 [contenteditable]").fill("Tools")
        skills.locator(".resume-doc-add-line").click()
        skills.locator(".resume-doc-skills [contenteditable]").fill("PostgreSQL")
        blocks = paper.locator(".resume-doc-section")
        first = blocks.first
        second = blocks.nth(1)
        heading = second.locator("h2")
        handles = second.locator(".resume-doc-handles")
        earlier = first.locator(".resume-doc-handles")
        desk = paper.locator("..")
        heading.scroll_into_view_if_needed()
        box = heading.bounding_box()
        viewport = desk.bounding_box()
        # Hover from the far margin, outside both the heading and its tools.
        x = viewport["x"] + 19 if locale == "en" else viewport["x"] + viewport["width"] - 19
        page.mouse.move(x, box["y"] + box["height"] / 2)
        expect(handles).to_have_css("opacity", "1")
        expect(earlier).to_have_css("opacity", "0")
        expect(paper.locator("[data-block-hover]")).to_have_count(1)
        heading.locator("[contenteditable]").focus()
        page.mouse.move(1, 1)
        expect(handles).to_have_css("opacity", "0")
        expect(heading.locator("[contenteditable]")).to_have_css(
            "background-color", "rgba(0, 0, 0, 0)"
        )
        assert (
            heading.evaluate("node=>getComputedStyle(node.parentElement,'::after').content")
            == "none"
        )
        # A lifted section retains its full measured size and pointer offset,
        # even when most of it lies outside the visible desk.
        skill = second.locator(".resume-doc-skills [contenteditable]")
        skill.fill("PostgreSQL " * 460)
        heading.scroll_into_view_if_needed()
        heading.hover()
        grip = handles.locator(".resume-block-grip")
        grip.hover()
        original = second.bounding_box()
        assert original["height"] > page.viewport_size["height"]
        point = grip.bounding_box()
        page.mouse.down()
        page.mouse.move(
            point["x"] + point["width"] / 2 + 36, point["y"] + point["height"] / 2 + 20, steps=4
        )
        ghost = page.locator(".cm-block-drag-ghost:not([hidden])")
        expect(ghost).to_be_visible()
        assert ghost.bounding_box() == pytest.approx(
            {**original, "x": original["x"] + 36, "y": original["y"] + 20}, abs=1
        )
        page.keyboard.press("Escape")
        page.mouse.up()
        expect(ghost).to_have_count(0)
        skill.fill("PostgreSQL")
        heading.hover()
        second.locator(".resume-doc-handles .resume-block-grip").drag_to(first.locator("h2"))
        expect(first.locator("h3").first).to_have_text("Tools")
        first.locator(".resume-doc-handles .resume-block-grip").press("Alt+ArrowDown")
        expect(second.locator("h3")).to_have_text("Tools")
        second.locator("h2").hover()
        second.locator('.resume-doc-handles [data-resume-focus$="-edit"]').click()
        expect(dialog.locator("textarea,input[type=text],[contenteditable]")).to_have_count(0)
        control("section-kind").select_option("projects")
        expect(control("section-kind")).to_have_value("projects")
        control("section-kind").select_option("skills")
        page.keyboard.press("Escape")
        expect(second.locator("h3")).to_have_text("Tools")
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-show-outline").click()
        # The outline opens beside its button without blocking the document, as a hierarchy.
        assert not dialog.evaluate("node => node.matches(':modal')")
        expect(dialog.locator('[data-outline-level="1"]').first).to_be_visible()
        expect(dialog.locator('[data-outline-level="2"]').first).to_be_visible()
        dialog.locator("input").fill("PostgreSQL")
        dialog.get_by_role("button", name="Tools").click()
        expect(skills.locator("h3 [contenteditable]")).to_be_focused()
        page.keyboard.press("Control+h")
        query = page.locator("#find-query")
        query.fill("PostgreSQL")
        expect(query).to_be_focused()
        expect(page.locator("#replace-all")).to_be_disabled()
        query.press("Escape")
        expect(skills.locator(".resume-doc-skills [contenteditable]")).to_be_focused()
        assert page.evaluate("getSelection().toString()") == "PostgreSQL"
        control("resume-document-actions").click()
        control("resume-source").click()
        expect(page.locator(".editor-surface .cm-content:visible").first).to_contain_text(
            "PostgreSQL"
        )
        page.locator('[data-view-mode="write"]').click()
        expect(skills.locator(".resume-doc-skills [contenteditable]")).to_have_text("PostgreSQL")

        # The editor holds no presentation: template, fit and photo belong to the Studio.
        expect(control("pane-publication")).to_have_count(0)
        assert not any(
            method.startswith(("resume.measure", "preview.document_page", "preview.pdf"))
            for method in calls
        )
        save = page.locator("#workspace-save")
        expect(save).to_have_attribute("data-state", "dirty")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        expect(control("resume-publish")).to_have_count(0)
        page.locator("#workspace-export").click()
        design = page.locator("#export-document-design")
        expect(design).to_be_visible()

        def studio(key):
            return design.locator(f'[data-resume-focus="{key}"]')

        design.locator("summary").first.click()
        language = studio("publication-language")
        language_problem = design.locator("#resume-error-publication-language")
        saved_language = language.input_value()
        before_invalid = source.read_bytes()
        language.fill("invalid_locale!")
        expect(language).to_have_attribute("aria-invalid", "true")
        assert "resume-error-publication-language" in language.get_attribute("aria-describedby")
        expect(language_problem).to_have_text(
            "برچسب زبانی مانند fa یا en-US وارد کنید."
            if locale == "fa"
            else "Use a language tag such as fa or en-US."
        )
        assert source.read_bytes() == before_invalid
        language.fill(saved_language)
        expect(language).to_have_attribute("aria-invalid", "false")
        expect(language_problem).to_be_empty()
        assert source.read_bytes() == before_invalid
        expect(design.locator('input[name="resume-template"]')).to_have_count(0)
        studio("page-fit").select_option("one-page")
        design.get_by_text(
            "Include profile photo" if locale == "en" else "نمایش عکس پروفایل", exact=True
        ).click()
        page.evaluate("window.holdResumeAsset = true")
        studio("choose-photo").click()
        page.wait_for_function("() => typeof window.finishResumeAsset === 'function'")
        page.locator('.area-nav [data-area="library"]').click()
        page.evaluate(
            """async path => {
                finishResumeAsset(path);
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            }""",
            str(asset),
        )
        assert page.evaluate("window.assetImports") == 0
        assert not (tmp_path / "assets" / asset.name).exists()
        page.locator('.area-nav [data-area="export"]').click()
        expect(design).to_be_visible()
        if design.get_attribute("open") is None:
            design.locator(":scope > summary").click()
        photo_group = design.locator("details.resume-extra").filter(
            has=page.locator('[data-resume-focus="photo-path"]')
        )
        expect(photo_group).to_be_visible()
        if photo_group.get_attribute("open") is None:
            photo_group.locator(":scope > summary").click()
        expect(studio("photo-path")).to_have_value("")
        studio("choose-photo").click()
        expect(studio("photo-path")).to_have_value("assets/fictional-headshot.png")
        # Studio changes are saved to the document, which the preview reads.
        for _ in range(80):
            written = source.read_text(encoding="utf-8")
            parsed = parse_resume(written)
            if (parsed.fit, parsed.photo.enabled) == ("one-page", True):
                break
            page.wait_for_timeout(100)
        assert unknown in written
        assert parsed.basics["name"] == "آوا مهندس"
        assert parsed.basics["phone"] == "+98 21 0000 0123"
        assert parsed.profiles == (("Code", "https://example.org/code"),)
        assert parsed.sections[0].entries[1].url == "https://example.org/work"
        assert parsed.basics["summary"] == "تجربهٔ آزمایشی / Test experience"
        assert [item.title for item in parsed.sections[0].entries] == ["Designer", "Engineer"]
        assert parsed.sections[0].entries[1].start_date == "1403-02"
        assert parsed.sections[0].entries[1].calendar == "persian"
        assert parsed.sections[1].entries[0].keywords == ("PostgreSQL",)
        assert (parsed.fit, parsed.photo.enabled) == ("one-page", True)
        assert (tmp_path / "assets" / asset.name).is_file()

        page.locator("#open-library").click()
        page.locator('.library-item[data-id="legacy"] .library-open').click()
        expect(control("name")).to_have_text("Legacy Person")
        control("city").fill("Tehran")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        retained = parse_resume(legacy.read_text(encoding="utf-8"))
        assert retained.legacy and retained.basics["location"] == "Tehran"
        assert retained.sections[0].entries[0].title == "Engineer"

        # Create a real draft through New Tab, without pre-populating any contact.
        page.keyboard.press("Control+t")
        page.locator("button.new-tab-type[data-type=resume]").click()
        expect(control("name")).to_be_focused()
        expect(paper.locator("[contenteditable]")).to_have_count(2)
        expect(paper.locator(".resume-doc-section")).to_have_count(0)
        control("name").fill("آوا میرزایی")
        control("pane-profile").click()
        control("profile-add-email").click()
        expect(control("email")).to_be_focused()
        control("email").fill("cv@example.com")
        control("email-remove").click()
        expect(control("email")).to_have_count(0)
        control("pane-profile").click()
        control("profile-add-contacts").click()
        control("contact-label-0").fill("Mobile")
        control("contact-value-0").fill("+12345")
        control("contact-url-0-add").click()
        control("contact-url-0").fill("tel:+12345")
        control("contact-visibility-0").click()
        expect(paper.locator(".resume-contact")).to_have_attribute("data-excluded", "true")
        control("paper-add-section").click()
        control("add-section-education").click()
        field = paper.locator("h3 [contenteditable]")
        expect(field).to_be_focused()
        field.fill("Computer Science")
        paper.locator(".resume-date-button").click()
        expect(control("date-calendar")).to_have_value("persian" if locale == "fa" else "gregorian")
        control("date-calendar").select_option("gregorian")
        control("date-year").select_option("2024")
        control("date-month").select_option("2")
        leap_day = dialog.locator('[data-date="2024-02-29"]')
        leap_day.press("ArrowDown")
        expect(dialog.locator('[data-date="2024-03-07"]')).to_be_focused()
        page.keyboard.press("ArrowUp")
        expect(leap_day).to_be_focused()
        leap_day.press("Enter")
        control("current").check()
        control("dates-apply").click()
        data = json.loads(page.locator("#markdown-editor").input_value())
        assert data["basics"]["contacts"][0]["url"] == "tel:+12345"
        assert "email" not in data["basics"]
        item = data["sections"][0]["entries"][0]
        assert item["startDate"] == "2024-02-29" and item["current"]
        assert not item.get("endDate")
        page.locator(".document-history [data-editor-command=undo]").click()
        assert "2024-02-29" not in page.locator("#markdown-editor").input_value()
        expect(field).to_have_text("Computer Science")
        assert not errors, errors


@pytest.mark.parametrize(
    ("locale", "lang", "title"),
    [("fa", "en", "Professional summary"), ("en", "fa", "خلاصه حرفه‌ای")],
)
def test_resume_default_section_titles_follow_the_document_language(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service, locale, lang, title
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    source = tmp_path / "Sample.resume.json"
    source.write_text(
        json.dumps(
            {
                "kind": "mardas-resume",
                "version": 1,
                "lang": lang,
                "basics": {"name": "Sample Person"},
                "sections": [{"id": "s1", "kind": "summary", "entries": [{"summary": "Text."}]}],
            }
        ),
        encoding="utf-8",
    )
    errors = []

    def native(command, args):
        if command == "sidecar_request":
            method = args["method"]
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return engine_service.capabilities()
            return engine_service.dispatch(method, args.get("params", {}))
        return [str(source)] if command == "take_launch_files" else None

    with component_browser.new_context(viewport={"width": 1100, "height": 760}) as context:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1',"
            + json.dumps(json.dumps({"onboardingComplete": True}))
            + ");"
            """globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        heading = page.locator("#resume-document .resume-doc-section h2").first
        expect(heading).to_have_text(title)
        expect(page.locator("#resume-document .resume-doc-paper")).to_have_attribute("lang", lang)
        assert not errors


def test_resume_photo_disclosure_survives_render_before_toggle_event(
    component_browser, frontend_url
):
    with component_browser.new_page() as page:
        page.route(
            "**/resume-inspector.html",
            lambda route: route.fulfill(
                content_type="text/html", body='<main id="inspector"></main>'
            ),
        )
        page.goto(frontend_url + "/resume-inspector.html")
        page.evaluate(
            """async () => {
                const {createResumeInspector} = await import('./js/features/documents/resume-view.mjs');
                const host = document.querySelector('#inspector');
                let current;
                const inspector = createResumeInspector(host, {
                    t: key => key, current: () => current, editable: () => true,
                    apply: () => true, pickAsset: () => null, context: {pane: 'publication'},
                });
                const models = new Map(['first', 'second'].map(name => [name, {
                    path: name + '.resume.json',
                    content: JSON.stringify({kind:'mardas-resume', version:1, basics:{name}}),
                }]));
                window.renderResume = (name, locale) => {
                    current = models.get(name);
                    inspector.render(current, locale);
                };
                renderResume('first', 'en');
            }"""
        )
        photo = page.locator("details").filter(
            has=page.locator('[data-resume-focus="choose-photo"]')
        )
        expect(photo).not_to_have_attribute("open", "")
        photo.locator("summary").evaluate(
            """summary => {
                summary.click();
                renderResume('first', 'fa');
            }"""
        )
        expect(photo).to_have_attribute("open", "")
        page.evaluate("renderResume('second', 'fa')")
        expect(photo).not_to_have_attribute("open", "")
        page.evaluate("renderResume('first', 'fa')")
        expect(photo).to_have_attribute("open", "")
        photo.locator("summary").evaluate(
            """summary => {
                summary.click();
                renderResume('first', 'en');
            }"""
        )
        expect(photo).not_to_have_attribute("open", "")
