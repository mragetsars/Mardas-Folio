"""User-visible export-settings behavior, using real Chromium keyboard and DOM APIs."""

import json

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.browser


@pytest.mark.parametrize(("locale", "theme", "width"), [("en", "light", 1240), ("fa", "dark", 840)])
def test_export_setup_shortcuts_and_error_recovery(
    component_browser, frontend_url, locale, theme, width
):
    with component_browser.new_context(viewport={"width": width, "height": 820}) as context:
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale', " + json.dumps(locale) + ");"
            "localStorage.setItem('mardas.desktop.preferences.v1', "
            + json.dumps(json.dumps({"onboardingComplete": True, "theme": theme}))
            + ");"
            """
            globalThis.renders = [];
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'pick_publication_source') return '/fixtures/گزارش.md';
                if (command === 'pick_pdf_output') {
                  if (!window.releaseOutput) {
                    return new Promise(resolve => {
                      window.releaseOutput = () => resolve('/fixtures/late.pdf');
                    });
                  }
                  return '/fixtures/fresh.pdf';
                }
                if (command === 'take_launch_files') return [];
                if (args.method === 'system.capabilities')
                  return {methods: [], output_formats: ['pdf', 'html', 'latex']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'publication.inspect_output') return {exists: false};
                if (args.method === 'render.document') {
                  renders.push(args.params);
                  return {output_path: args.params.output_path};
                }
                return {};
              }},
              event: {listen: async () => () => {}}
            };
            """
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        assert not errors, errors
        expect(page.locator("html")).to_have_attribute("data-theme", theme)
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        path = page.locator("#output-path")
        html = page.locator('#output-format input[value="html"]')
        expect(page.locator("#export-essentials [data-paper=light]")).to_have_attribute(
            "aria-checked", "true"
        )
        swatches = page.locator("#export-essentials .settings-accent-control [role=radio]")
        expect(swatches).to_have_count(7)
        expect(swatches.first.locator("span")).to_have_css("width", "16px")
        expect(swatches.first.locator("span")).to_have_css("outline-width", "1px")
        expect(swatches.first).to_have_css("width", "24px")
        expect(page.locator("#export-essentials .theme-switcher [data-paper]")).to_have_count(2)
        expect(page.locator("#adv-body-font")).to_have_value("theme")
        page.locator("#export-essentials [data-paper=dark]").click()
        size_input = page.locator("#adv-body-size-pt")
        expect(size_input).to_have_value("11")
        size_input.press("ArrowUp")
        expect(size_input).to_have_value("11.25")
        page.locator('[data-option-key="body_size_pt"] .option-reset').click()
        expect(size_input).to_have_value("11")
        scale = page.locator("#export-font-scale")
        expect(scale).to_have_value("11")
        scale.focus()
        scale.press("ArrowUp")
        expect(scale).to_be_focused()
        expect(page.locator("#adv-body-size-pt")).to_have_value("11.25")
        expect(page.locator("#export-essentials output")).to_have_text("102%")
        html.check()
        expect(scale).to_have_value("11.25")
        expect(page.locator("[data-paper]")).to_have_count(0)
        expect(page.locator("#export-reader-help")).to_be_visible()
        expect(path).to_have_value("/fixtures/گزارش.html")
        expect(page.locator("#export-preview-title")).to_contain_text(
            "پیش‌نمایش وب" if locale == "fa" else "Web preview"
        )
        page.locator('#output-format input[value="pdf"]').check()
        query = page.locator("#command-query")
        query.click()
        query.fill("margin_top")
        page.locator('[data-command-id="export-margin_top"]').click()
        expect(page.locator("#adv-margin-top")).to_be_focused()
        expect(page.locator("#command-popup")).to_be_hidden()
        page.locator("#export-close-settings").click()
        page_group = page.locator('[data-export-group="page"]')
        page_group.click()
        expect(page.locator("#option-category-title")).to_be_focused()
        size = page.locator("#adv-page-size")
        size.select_option("A4 landscape")
        expect(page.locator(".export-paper-sample")).to_have_attribute(
            "data-orientation", "landscape"
        )
        expect(
            page.locator('[data-option-key="page_size"] [data-option-source]')
        ).to_have_attribute("data-origin", "override")
        top = page.locator("#adv-margin-top")
        bottom = page.locator("#adv-margin-bottom")
        top.fill("21mm")
        bottom.click()
        expect(bottom).to_be_focused()  # Blurring another input must not replace the target.
        top.fill("wide")
        top.press("Enter")
        expect(page.locator("#export-invalid")).to_be_visible()
        expect(page.locator("#export-button")).to_be_disabled()
        page.locator("#export-close-settings").click()
        expect(page_group).to_be_focused()
        fix_settings = page.locator("#export-fix-settings")
        fix_settings.click()
        expect(top).to_be_focused()
        page.keyboard.press("Escape")
        expect(fix_settings).to_be_focused()
        fix_settings.click()
        expect(top).to_be_focused()
        expect(top).to_have_attribute("aria-invalid", "true")
        top.fill("22mm")
        top.press("Enter")
        expect(page.locator("#export-invalid")).to_be_hidden()
        page.keyboard.press("Escape")
        expect(page.locator("#export-open-settings")).to_be_focused()
        suggested = path.input_value()
        page.locator("#choose-output").click()
        page.wait_for_function("() => typeof window.releaseOutput === 'function'")
        page.locator("#export-button").click()
        result = page.locator("#export-result")
        expect(result).to_be_visible()
        assert page.evaluate("renders[0].output_path") == suggested
        page.evaluate(
            """async () => {
                window.releaseOutput();
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            }"""
        )
        expect(path).to_have_value(suggested, timeout=2000)
        expect(result).to_be_visible()
        page.locator("#choose-output").click()
        expect(path).to_have_value("/fixtures/fresh.pdf")
        assert page.evaluate("renders[0].options.body_size_pt") == 11.25
        assert page.evaluate("renders[0].options.page_size") == "A4 landscape"
        assert page.evaluate("renders[0].options.margin_top") == "22mm"
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_malformed_capabilities_and_protocol_error_leave_export_retriable(
    component_browser, frontend_url, engine_service, tmp_path, monkeypatch, locale
):
    from pypdf import PdfReader

    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    source = tmp_path / "گزارش.md"
    source.write_text("# Native typesetter recovery\n", encoding="utf-8")
    calls = []

    def native(command, args):
        if command == "pick_publication_source":
            return str(source)
        if command == "take_launch_files":
            return []
        if command != "sidecar_request":
            return None
        method = args["method"]
        calls.append(method)
        if method == "system.health":
            return engine_service.health()
        if method == "system.capabilities":
            return {"methods": ["preview.pdf", 42, "preview.pdf_page", "preview.pdf_release"]}
        if method == "render.document" and calls.count("render.document") == 1:
            return {
                "protocolError": {
                    "code": -32010,
                    "message": "The rendering engine returned an invalid JSON-RPC envelope.",
                    "data": {"code": "MARDAS-SIDECAR-PROTOCOL"},
                }
            }
        return engine_service.dispatch(method, args["params"])

    with component_browser.new_context(viewport={"width": 1240, "height": 820}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1',
                 JSON.stringify({onboardingComplete:true, autoPreview:false}));
               globalThis.__TAURI__ = {core:{invoke:async (command, args={})=>{
                 const result = await nativeInvoke(command,args);
                 if (result?.protocolError) throw JSON.stringify(result.protocolError);
                 return result;
               }}, event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        preview = page.frame_locator("#export-preview iframe")
        expect(preview.locator("h1")).to_contain_text("Native typesetter recovery", timeout=25000)
        assert not {"preview.pdf", "preview.pdf_page"}.intersection(calls)
        export = page.locator("#export-button")
        feedback = page.locator("#export-feedback")
        target = source.with_suffix(".pdf")
        export.click()
        expect(feedback).to_have_attribute("data-state", "error")
        expect(feedback).to_contain_text("invalid JSON-RPC envelope")
        expect(export).to_be_enabled()
        assert not target.exists()
        export.click()
        expect(feedback).to_have_attribute("data-state", "success", timeout=25000)
        assert "Native typesetter recovery" in PdfReader(target).pages[-1].extract_text()
        assert calls.count("render.document") == 2
        assert not errors


def test_existing_pdf_requires_confirmation_before_rendering(component_browser, frontend_url):
    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true}));
            globalThis.renders = [];
            globalThis.outputExists = true;
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'pick_publication_source') return '/fixtures/report.md';
                if (command === 'take_launch_files') return [];
                if (args.method === 'system.health')
                  return {status: 'ok', engine_version: 'test'};
                if (args.method === 'system.capabilities')
                  return {methods: [], output_formats: ['pdf']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'publication.inspect_output') return {exists: outputExists};
                if (args.method === 'render.document') {
                  renders.push(args.params);
                  return {output_path: args.params.output_path};
                }
                return {};
              }},
              event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute(
            "data-state", "ready", timeout=15000
        )
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        export = page.locator("#export-button")
        modal = page.locator("#confirm-modal")
        export.click()
        expect(modal).to_be_visible()
        expect(page.locator("#confirm-message")).to_contain_text("/fixtures/report.pdf")
        cancel = page.locator("#confirm-cancel")
        accept = page.locator("#confirm-accept")
        expect(cancel).to_be_focused()
        expect(page.locator("#confirm-alternate")).to_be_hidden()
        page.keyboard.press("Tab")
        expect(accept).to_be_focused()
        page.keyboard.press("Escape")
        expect(modal).to_be_hidden()
        expect(export).to_be_focused()
        assert page.evaluate("renders") == []

        export.click()
        page.locator("#confirm-accept").click()
        expect(page.locator("#export-feedback")).to_have_attribute("data-state", "success")
        render = page.evaluate("renders[0]")
        assert render["replace_existing"] is True
        assert render["output_path"] == "/fixtures/report.pdf"
        assert "create_only" not in render

        page.evaluate("globalThis.outputExists = false")
        export.click()
        expect(page.locator("#export-feedback")).to_have_attribute("data-state", "success")
        assert page.evaluate("renders[1].create_only") is True
        expect(modal).to_be_hidden()


def test_latex_export_carries_the_remote_image_permission(component_browser, frontend_url):
    """The LaTeX export downloads allowed remote images into its companion folder, so turning
    the Security option on must reach its request as it does the PDF's."""
    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true}));
            globalThis.renders = [];
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'pick_publication_source') return '/fixtures/report.md';
                if (command === 'take_launch_files') return [];
                if (args.method === 'system.capabilities')
                  return {methods: [], output_formats: ['pdf', 'html', 'latex']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'publication.inspect_output') return {exists: false};
                if (args.method === 'render.document') {
                  renders.push(args.params);
                  return {output_path: args.params.output_path};
                }
                return {};
              }},
              event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        page.locator('#output-format input[value="latex"]').check()
        expect(page.locator("#output-path")).to_have_value("/fixtures/report.tex")
        page.locator("#export-open-settings").click()
        page.locator("#option-category").select_option("security")
        remote = page.locator('[data-option-key="allow_remote_assets"] [role="radio"]')
        remote.nth(2).click()
        expect(remote.nth(2)).to_have_attribute("aria-checked", "true")
        page.locator("#export-close-settings").click()
        page.locator("#export-button").click()
        expect(page.locator("#export-feedback")).to_have_attribute("data-state", "success")
        assert page.evaluate("renders[0].output_path") == "/fixtures/report.tex"
        assert page.evaluate("renders[0].options.allow_remote_assets") is True


def test_export_preview_displays_engine_pages_and_loads_later_pages_on_demand(
    component_browser, frontend_url
):
    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true}));
            localStorage.setItem('mardas.desktop.locale', 'en');
            globalThis.requestedPages = [];
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'pick_publication_source') return '/fixtures/گزارش.md';
                if (command === 'take_launch_files') return [];
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'system.capabilities')
                  return {methods: ['preview.pdf', 'preview.pdf_page', 'preview.pdf_release']};
                if (args.method === 'preview.pdf')
                  return {pdf_id: 'printed', page_count: 8, has_cover: true};
                if (args.method === 'preview.pdf_page') {
                  requestedPages.push(args.params.page_number);
                  if (requestedPages.length === 1)
                    await new Promise(resolve => { window.releaseFirstPage = resolve; });
                  return {png_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII='};
                }
                if (args.method === 'preview.pdf_release') return {released: true};
                return {};
              }},
              event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url, wait_until="networkidle")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        page.wait_for_function("() => typeof window.releaseFirstPage === 'function'")
        expect(page.locator("#export-preview-state")).to_have_text("Updating…")
        page.evaluate("window.releaseFirstPage()")
        deck = page.frame_locator("#export-preview iframe")
        sheets = deck.locator(".pv-page[data-rendered=true]")
        expect(sheets).to_have_count(8)
        expect(sheets.first.locator("img")).to_be_visible()
        expect(page.locator("#export-preview-state")).to_be_empty()
        expect(sheets.first).to_have_attribute("data-kind", "cover")
        expect(page.locator("#export-preview-note")).to_be_hidden()
        assert 8 not in page.evaluate("requestedPages")
        for _index in range(7):
            page.locator("#preview-next-page").click()
        expect(sheets.last.locator("img")).to_be_visible()
        assert 8 in page.evaluate("requestedPages")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_studio_previews_html_as_a_web_page_and_latex_as_source(
    component_browser, frontend_url, tmp_path, locale
):
    from mardas_folio.application import EngineService
    from tests._paths import ROOT

    mathjax = ROOT / "src" / "mardas_folio" / "assets" / "mathjax" / "tex-svg-full.js"
    source = tmp_path / "report.md"
    source.write_text(
        "# Field report\n\nInline $x^2$ math and سلام.\n\n```python\nprint(1)\n```\n",
        encoding="utf-8",
    )
    engine = EngineService()
    calls: list[str] = []

    def engine_call(method, params):
        calls.append(method)
        return engine.dispatch(method, params)

    try:
        with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
            page = context.new_page()
            page.route(
                "**/js/vendor/mathjax/tex-svg-full.js",
                lambda route: route.fulfill(path=mathjax, content_type="text/javascript"),
            )
            page.expose_function("engineCall", engine_call)
            page.add_init_script(
                "localStorage.setItem('mardas.desktop.locale'," + json.dumps(locale) + ");"
                "globalThis.SOURCE = " + json.dumps(str(source)) + ";"
                """localStorage.setItem('mardas.desktop.preferences.v1',
                    JSON.stringify({onboardingComplete: true}));
                const real = ['document.read', 'preview.document_page', 'preview.publication'];
                globalThis.__TAURI__ = {
                  core: {invoke: async (command, args = {}) => {
                    if (command === 'pick_publication_source') return SOURCE;
                    if (command === 'take_launch_files') return [];
                    if (args.method === 'system.health') return {status: 'ok'};
                    if (args.method === 'library.read') return {items: [], revision: 0};
                    if (args.method === 'system.capabilities')
                      return {methods: real, output_formats: ['pdf', 'html', 'latex']};
                    if (real.includes(args.method)) return engineCall(args.method, args.params);
                    return {};
                  }},
                  event: {listen: async () => () => {}}
                };"""
            )
            page.goto(frontend_url)
            expect(page.locator("#engine-state")).to_have_attribute(
                "data-state", "ready", timeout=15000
            )
            page.locator('.area-nav [data-area="export"]').click()
            page.locator("#choose-source").click()
            panel = page.locator("#export-preview-panel")
            note = page.locator("#export-preview-note")

            page.locator('#output-format label:has(input[value="html"])').click()
            expect(panel).to_have_attribute("data-preview-kind", "html")
            screen = page.frame_locator("#export-publication iframe")
            expect(screen.locator("h1#field-report")).to_contain_text("Field report", timeout=20000)
            expect(screen.locator("mjx-container")).to_have_count(1, timeout=20000)
            expect(screen.locator("script")).to_have_count(0)
            expect(note).to_contain_text("1280")
            expect(page.locator("#preview-zoom-in")).to_be_hidden()
            expect(page.locator("#preview-prev-page")).to_be_hidden()
            page.locator('.preview-viewports [data-viewport="phone"]').click()
            expect(page.locator("#export-publication iframe")).to_have_css("width", "390px")
            expect(page.locator('[data-viewport="phone"]')).to_have_attribute(
                "aria-pressed", "true"
            )
            expect(note).to_contain_text("390")

            page.locator('#output-format label:has(input[value="latex"])').click()
            expect(panel).to_have_attribute("data-preview-kind", "latex")
            code = page.locator(".pub-latex-source")
            expect(code).to_contain_text("\\documentclass", timeout=20000)
            expect(code.locator(".pub-tex-command").first).to_be_visible()
            expect(page.locator(".pub-latex-facts")).to_contain_text("XeLaTeX")
            expect(page.locator("#preview-copy-latex")).to_be_visible()
            expect(page.locator(".preview-viewports")).to_be_hidden()
            assert str(tmp_path) not in code.inner_text()

            page.locator('#output-format label:has(input[value="pdf"])').click()
            expect(panel).to_have_attribute("data-preview-kind", "pages")
            expect(page.locator("#export-publication")).to_be_hidden()
            expect(page.locator("#preview-zoom-in")).to_be_visible()
    finally:
        engine.close()
    assert calls.count("preview.publication") >= 2
    assert sorted(path.name for path in tmp_path.iterdir()) == ["report.md"]


def test_studio_discards_a_late_print_during_format_changes(component_browser, frontend_url):
    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.add_init_script(
            r"""
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete: true, autoPreview: false}));
            const methods = ['preview.pdf', 'preview.pdf_page', 'preview.pdf_release', 'preview.publication'];
            window.calls = [];
            window.prints = 0;
            window.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'take_launch_files') return [];
                if (command === 'pick_publication_source') return '/fixtures/formats.md';
                if (args.method === 'system.capabilities')
                  return {methods, output_formats: ['pdf', 'html', 'latex']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'document.read') return {content: '# Formats'};
                if (!methods.includes(args.method)) return {};
                window.calls.push([args.method, args.params]);
                switch (args.method) {
                  case 'preview.pdf':
                    if (++window.prints === 1) await new Promise(resolve => { window.finishPrint = resolve; });
                    return {pdf_id: 'print-' + window.prints, page_count: 1};
                  case 'preview.pdf_page':
                    return {png_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII='};
                  case 'preview.publication':
                    if (args.params.format === 'latex')
                      return {format: 'latex', source: '\\documentclass{article}'};
                    return {format: 'html', content_html: '<h1>Formats</h1>', css: {}};
                  default: return {released: true};
                }
              }},
              event: {listen: async () => () => {}}
            };
            """
        )
        page.goto(frontend_url, wait_until="networkidle")
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        page.wait_for_function("() => typeof window.finishPrint === 'function'")
        page.locator('#output-format label:has(input[value="html"])').click()
        page.locator('#output-format label:has(input[value="latex"])').click()
        page.evaluate("window.finishPrint()")
        expect(page.locator(".pub-latex-source")).to_contain_text(r"\documentclass")
        assert page.evaluate(
            "calls.filter(([method]) => method === 'preview.pdf_release').map(([, args]) => args.pdf_id)"
        ) == ["print-1"]
        assert not page.evaluate("calls.some(([method]) => method === 'preview.pdf_page')")
        page.locator('#output-format label:has(input[value="pdf"])').click()
        pages = page.frame_locator("#export-preview iframe").locator(".pv-page img")
        expect(pages).to_be_visible()
        assert page.evaluate(
            "calls.filter(([method]) => method === 'preview.pdf_page').map(([, args]) => args.pdf_id)"
        ) == ["print-2"]


def test_publishing_follows_the_selected_document_and_keeps_a_file_chosen_in_the_studio(
    component_browser, frontend_url, tmp_path, monkeypatch
):
    from mardas_folio.application import EngineService

    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    first, second, chosen = (tmp_path / f"{name}.md" for name in ("first", "second", "chosen"))
    for path in (first, second, chosen):
        path.write_text(f"# {path.stem}\n", encoding="utf-8")
    engine = EngineService()
    pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII="

    def native(command, args):
        if command == "sidecar_request":
            if args["method"] == "preview.pdf":
                return {"pdf_id": "printed", "page_count": 1, "has_cover": False}
            if args["method"] == "preview.pdf_page":
                return {"png_base64": pixel}
            return engine.dispatch(args["method"], args.get("params", {}))
        if command == "take_launch_files":
            return [str(first), str(second)]
        if command == "pick_publication_source":
            return str(chosen)
        return None

    try:
        with component_browser.new_context(viewport={"width": 1440, "height": 900}) as context:
            page = context.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.expose_function("nativeInvoke", native)
            page.add_init_script(
                """localStorage.setItem('mardas.desktop.locale', 'en');
                localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                  onboardingComplete: true, autoPreview: false}));
                globalThis.__TAURI__ = {core: {invoke: (c, a = {}) => nativeInvoke(c, a)},
                  event: {listen: async () => () => {}}};"""
            )
            page.goto(frontend_url)
            tabs = page.locator("#document-tabs").get_by_role("tab")
            expect(tabs).to_have_count(2)
            source = page.locator("#export-source-name")

            def edit(index=None):
                page.locator('.area-nav [data-area="workspace"]').click()
                if index is not None:
                    tabs.nth(index).click()
                    expect(tabs.nth(index)).to_have_attribute("aria-selected", "true")

            def publish(expected):
                page.locator('.area-nav [data-area="export"]').click()
                expect(source).to_have_text(expected)

            edit(0)
            publish("first.md")
            # Another document selected for editing becomes the source.
            edit(1)
            publish("second.md")
            # A file chosen in the Studio stays while the same document is being edited...
            page.locator("#choose-source").click()
            expect(source).to_have_text("chosen.md")
            edit()
            publish("chosen.md")
            # ...and gives way once another one is selected.
            edit(0)
            publish("first.md")
            assert not errors, errors
    finally:
        engine.close()


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_publication_preparation_from_library_does_not_reopen_studio_after_returning_to_editor(
    component_browser, frontend_url, engine_service, tmp_path, locale
):
    source = tmp_path / "draft.md"
    source.write_text("# Draft", encoding="utf-8")

    def native(command, args):
        if command == "take_launch_files":
            return [str(source)]
        if command == "sidecar_request":
            match args["method"]:
                case "system.health":
                    return {"status": "ok"}
                case "system.capabilities":
                    return engine_service.capabilities()
                case method:
                    return engine_service.dispatch(method, args.get("params", {}))
        return None

    with component_browser.new_context() as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', '{locale}');"
            """localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'source'}));
            globalThis.__TAURI__ = {core: {invoke: async (command, args = {}) => {
              if (command === 'sidecar_request' && args.method === 'document.save') {
                await new Promise(resolve => { window.releaseWriter = resolve; });
              }
              return nativeInvoke(command, args);
            }}, event: {listen: async () => () => {}}};"""
        )
        page.goto(frontend_url)
        mirror = page.locator("#markdown-editor")
        expect(mirror).to_have_value("# Draft")
        editor = page.locator(".cm-content")
        editor.press("Control+End")
        page.keyboard.insert_text(" updated")
        expect(mirror).to_have_value("# Draft updated")
        rail = page.locator(".area-nav")
        rail.locator('[data-area="library"]').click()
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        rail.locator('[data-area="export"]').click()
        page.wait_for_function("() => typeof window.releaseWriter === 'function'")
        rail.locator('[data-area="workspace"]').click()
        expect(editor).to_be_focused()
        page.evaluate("() => window.releaseWriter()")
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
        page.evaluate(
            "() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
        )
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        expect(page.locator("#toast-region")).to_contain_text(
            "Export canceled because you changed views."
            if locale == "en"
            else "با تغییر نما، خروجی متوقف شد."
        )
        expect(rail.locator('[data-area="workspace"]')).to_have_attribute("aria-current", "page")
        expect(editor).to_be_focused()
        assert source.read_text(encoding="utf-8") == "# Draft updated"

        rail.locator('[data-area="export"]').click()
        expect(page.locator("#export-source-name")).to_have_text(source.name)
        page.locator("#export-back").click()
        expect(page.locator("body")).to_have_attribute("data-view", "workspace")
        expect(editor).to_be_focused()


def test_render_and_search_never_change_publication_options(export_panel):
    page = export_panel
    original = page.evaluate("window.panel.overrides()")
    page.locator("#option-search").fill("margin")
    page.locator("#show-expert").press("Space")
    page.evaluate("window.panel.render()")
    assert page.evaluate("window.panel.overrides()") == original
    assert page.evaluate("window.changes.length") == 1


def test_effective_appearance_does_not_override_explicit_settings(export_panel):
    page = export_panel
    page.locator('[data-paper="dark"]').click()
    page.evaluate("window.panel.setAppearance({mode: 'light', palette: 'rose'})")
    assert page.evaluate("window.panel.overrides()") == {"mode": "dark"}
    expect(page.locator('[data-paper="dark"]')).to_have_attribute("aria-checked", "true")
    page.locator('[data-option-key="mode"] .option-reset').click()
    assert page.evaluate("window.panel.overrides()") == {}
    expect(page.locator('[data-paper="light"]')).to_have_attribute("aria-checked", "true")


def test_preview_serializes_lazy_pages_and_releases_latest_print_when_idle(
    component_browser, frontend_url
):
    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true, theme: 'dark'}));
            const methods = ['preview.pdf', 'preview.pdf_page', 'preview.pdf_release'];
            globalThis.calls = [];
            globalThis.collisions = 0;
            let active = false;
            let printed = '';
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'pick_publication_source') return '/fixtures/گزارش با فاصله.md';
                if (command === 'take_launch_files') return [];
                if (args.method === 'system.capabilities')
                  return {methods, output_formats: ['pdf', 'html', 'latex']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (!methods.includes(args.method)) return {};
                if (active) {
                  collisions += 1;
                  throw new Error('The engine has an active job.');
                }
                active = true;
                calls.push([args.method, args.params]);
                try {
                  if (args.method === 'preview.pdf') {
                    printed = args.params.options.h1_page_break ? 'latest' : 'first';
                    return {pdf_id: printed, page_count: printed === 'latest' ? 3 : 8, has_cover: true};
                  }
                  if (args.method === 'preview.pdf_page') {
                    await new Promise(resolve => setTimeout(resolve, 160));
                    if (args.params.pdf_id !== printed) throw new Error('Expired preview');
                    return {png_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII='};
                  }
                  return {released: args.params.pdf_id === printed};
                } finally {
                  active = false;
                }
              }},
              event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url, wait_until="networkidle")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        page.wait_for_function("() => calls.some(([method]) => method === 'preview.pdf_page')")
        page.locator('[data-export-group="page"]').click()
        toggle = page.locator('[data-option-key="h1_page_break"] [role=radio]')
        toggle.nth(1).click()
        toggle.last.click()
        deck = page.frame_locator("#export-preview iframe")
        sheets = deck.locator(".pv-page[data-rendered=true]")
        expect(sheets).to_have_count(3)
        expect(sheets.first.locator("img")).to_be_visible()
        expect(page.locator("#export-preview-state")).to_be_empty()
        page.clock.install()
        page.locator("#export-back").click()
        # The engine keeps its preview so an unchanged document returns instantly...
        page.clock.run_for(60_000)
        assert page.evaluate("calls.filter(([method]) => method === 'preview.pdf_release')") == []
        # ...and gives the memory and temporary file back once the Studio stays closed.
        page.clock.run_for(5 * 60_000)
        page.wait_for_function("() => calls.some(([method]) => method === 'preview.pdf_release')")
        assert page.evaluate("calls.filter(([method]) => method === 'preview.pdf_release')") == [
            ["preview.pdf_release", {"pdf_id": "latest"}]
        ]
        assert page.evaluate("collisions") == 0


@pytest.mark.parametrize(
    ("capabilities", "layout_method"),
    [
        ({"methods": ["preview.document_page"]}, "preview.document_page"),
        ({"methods": ["preview.pdf", "preview.document_page"]}, "preview.document_page"),
        ({"methods": ["preview.pdf", 1]}, "preview.document_text"),
        (None, "preview.document_text"),
    ],
    ids=["no-pdfium", "incomplete-raster", "malformed", "unavailable"],
)
def test_pdf_preview_falls_back_when_raster_capability_is_incomplete(
    component_browser, frontend_url, capabilities, layout_method
):
    with component_browser.new_context(viewport={"width": 1240, "height": 820}) as context:
        page = context.new_page()
        page.add_init_script(
            "const offered = " + json.dumps(capabilities) + ";"
            """
            localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
                JSON.stringify({onboardingComplete: true}));
            globalThis.calls = [];
            globalThis.__TAURI__ = {
              core: {invoke: async (command, args = {}) => {
                if (command === 'take_launch_files') return [];
                if (command === 'pick_publication_source') return '/fixtures/notes.md';
                if (args.method === 'system.capabilities') {
                  if (!offered) throw new Error('Unknown method');
                  return offered;
                }
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'document.read') return {content: '# Source content'};
                if (args.method?.startsWith('preview.')) {
                  calls.push(args.method);
                  const html = '<p style="text-align:right">Source content</p>'
                    + '<style>main{letter-spacing:0.03em}</style>';
                  if (args.method === 'preview.document_text') return {body_html: html};
                  if (args.method === 'preview.document_page') {
                    return {content_html: html, page: {width_mm: 210, height_mm: 297},
                      css: {}, body_classes: ''};
                  }
                  throw new Error('Raster lifecycle is unavailable');
                }
                return {};
              }},
              event: {listen: async () => () => {}}
            };
            """
        )
        page.goto(frontend_url, wait_until="networkidle")
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        frame = page.frame_locator("#export-preview iframe")
        content = frame.get_by_text("Source content", exact=True)
        expect(content).to_be_visible()
        expect(content).to_have_css("text-align", "right")
        expect(frame.locator(".md2pdf-article style")).to_have_count(0, timeout=1000)
        expect(page.locator("#export-preview-state")).to_be_empty()
        expect(page.locator('#output-format input[value="pdf"]')).to_be_enabled()
        note = page.locator("#export-preview-note")
        if layout_method == "preview.document_text":
            expect(note).to_contain_text("The local engine is older than this interface")
        else:
            expect(note).not_to_contain_text("The local engine is older than this interface")
        assert set(page.evaluate("calls")) == {layout_method}


def test_palette_has_one_tab_stop_and_supports_directional_navigation(export_panel):
    page = export_panel
    radios = page.locator('[data-option-key="palette"] [role="radio"]')
    assert radios.count() == 7
    expect(page.locator('[data-option-key="palette"] [tabindex="0"]')).to_have_count(1)
    from mardas_folio.appearance import PALETTES

    panel = page.locator('[data-option-key="palette"]')
    painted = {}
    for index in range(radios.count()):
        radio = radios.nth(index)
        sample = radio.evaluate("node => node.style.getPropertyValue('--settings-accent-sample')")
        radio.click()
        palette = page.evaluate("window.panel.overrides().palette")
        painted[palette] = sample
    assert painted == {
        name: "var(--ui-accent-monochrome)" if name == "neutral" else palette["accent"]
        for name, palette in PALETTES.items()
    }
    panel.locator(".option-reset").click()
    selected = panel.locator('[aria-checked="true"]')
    selected.focus()
    right = "ArrowLeft" if page.locator("html").get_attribute("dir") == "rtl" else "ArrowRight"
    selected.press(right)
    assert page.evaluate("window.panel.overrides().palette") == "blue"
    expect(page.locator('[data-option-key="palette"] [aria-checked="true"]')).to_be_focused()
    page.locator('[data-option-key="palette"] [aria-checked="true"]').press("ArrowUp")
    page.locator('[data-option-key="palette"] .option-reset').click()
    assert "palette" not in page.evaluate("window.panel.overrides()")
    expect(page.locator('[data-option-key="palette"] [tabindex="0"]')).to_have_count(1)


def test_changing_and_resetting_option_restores_inheritance(export_panel):
    page = export_panel
    control = page.locator('[data-paper="dark"]')
    control.click()
    expect(control).to_be_focused()
    assert page.evaluate("window.panel.modifiedCount()") == 1
    page.locator('[data-option-key="mode"] .option-reset').click()
    assert "mode" not in page.evaluate("window.panel.overrides()")
    assert page.evaluate("window.panel.modifiedCount()") == 0
    expect(page.locator('[data-paper="light"]')).to_be_focused()


def test_accent_colour_inherits_the_palette_until_one_is_picked(export_panel):
    page = export_panel
    picker = page.locator("#adv-accent-color")
    readout = page.locator('[data-option-key="accent_color"] output')
    assert "accent_color" not in page.evaluate("window.panel.overrides()")
    picker.fill("#8a2be2")
    assert page.evaluate("window.panel.overrides().accent_color") == "#8a2be2"
    expect(readout).to_have_text("#8a2be2")
    page.locator('[data-option-key="accent_color"] .option-reset').click()
    assert "accent_color" not in page.evaluate("window.panel.overrides()")
    expect(page.locator('[data-option-key="accent_color"] output')).not_to_have_text("#8a2be2")


def test_invalid_draft_invalidates_previous_export_and_is_not_submitted(export_panel):
    page = export_panel
    page.locator("#option-category").select_option("page")
    margin = page.locator("#adv-margin-top")
    margin.fill("21mm")
    margin.press("Enter")
    assert page.evaluate("window.panel.overrides().margin_top") == "21mm"
    before = page.evaluate("window.changes.length")
    margin.fill("wide")
    margin.press("Enter")
    expect(margin).to_have_attribute("aria-invalid", "true")
    expect(page.locator("#adv-margin-top-problem")).not_to_be_empty()
    assert "margin_top" not in page.evaluate("window.panel.overrides()")
    assert page.evaluate("window.changes.length") == before + 1


def test_disabled_dependents_and_boolean_keyboard_state(export_panel):
    page = export_panel
    page.locator("#option-search").fill("toc")
    selected = page.locator('[data-option-key="toc"] [aria-checked="true"]')
    selected.focus()
    selected.press("ArrowDown")
    assert page.evaluate("window.panel.overrides().toc") is False
    expect(page.locator("#adv-toc-depth")).to_be_disabled()
    expect(page.locator('[data-option-key="toc"] [aria-checked="true"]')).to_be_focused()


def test_studio_option_picker_drops_results_after_leaving_the_area(component_browser, frontend_url):
    with component_browser.new_page(viewport={"width": 1440, "height": 960}) as page:
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            const selections = [];
            window.selections = selections;
            window.__TAURI__ = {
              core: {invoke: async (command, args={}) => {
                if (command === 'take_launch_files') return [];
                if (command === 'pick_publication_source') return '/fixtures/article.md';
                if (command === 'pick_document_asset') {
                  return new Promise((resolve, reject) => selections.push({resolve, reject}));
                }
                if (args.method === 'system.capabilities')
                  return {methods: [], output_formats: ['pdf', 'html', 'latex']};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'document.read') return {content: '# Article'};
                return {};
              }}, event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        studio = page.locator('.area-nav [data-area="export"]')
        library = page.locator("#open-library")
        studio.click()
        page.locator("#choose-source").click()
        expect(page.locator("#export-source-name")).to_have_text("article.md")
        page.locator("#export-open-settings").click()
        page.locator("#option-search").fill("cover_logo")
        browse = page.locator('[data-option-key="cover_logo"] .text-row button')
        logo = page.locator("#adv-cover-logo")

        browse.click()
        expect(browse).to_be_disabled()
        library.click()
        expect(page.locator("body")).to_have_attribute("data-view", "library")
        page.evaluate("window.selections[0].resolve('/late/logo.png')")
        expect(logo).to_have_value("", timeout=5000)
        studio.click()
        expect(logo).to_be_visible()
        expect(logo).to_have_value("")

        browse.click()
        expect(browse).to_be_disabled()
        library.click()
        page.evaluate("window.selections[1].reject(new Error('Discarded picker result'))")
        expect(browse).to_be_enabled()
        expect(page.locator("#toast-region")).not_to_contain_text("Discarded picker result")
        studio.click()
        expect(logo).to_have_value("")

        browse.click()
        expect(browse).to_be_disabled()
        page.evaluate("window.selections[2].resolve('/current/logo.png')")
        expect(logo).to_have_value("/current/logo.png")


@pytest.mark.parametrize("action", ["reset", "destroy"])
def test_late_native_picker_cannot_overwrite_a_replaced_or_disposed_draft(export_panel, action):
    page = export_panel
    page.locator("#option-search").fill("cover_logo")
    page.evaluate(
        "() => { window.pickPath = () => new Promise(resolve => window.finishPick = resolve); }"
    )
    page.locator('[data-option-key="cover_logo"] .text-row button').click()
    if action == "reset":
        page.evaluate("window.panel.reset()")
    else:
        page.evaluate("window.panel.destroy()")
    expected = page.evaluate("window.panel.overrides()")
    page.evaluate("window.finishPick('/late/logo.png')")
    assert page.evaluate("window.panel.overrides()") == expected


def test_native_picker_failure_is_reported_and_can_be_retried(export_panel):
    page = export_panel
    page.locator("#option-search").fill("cover_logo")
    page.evaluate(
        "() => { window.pickPath = async () => { throw new Error('Picker unavailable'); }; }"
    )
    button = page.locator('[data-option-key="cover_logo"] .text-row button')
    button.click()
    expect(button).to_be_enabled()
    assert page.evaluate("window.pickErrors") == ["Picker unavailable"]
    page.evaluate("() => { window.pickPath = async () => '/logo.png'; }")
    button.click()
    expect(page.locator("#adv-cover-logo")).to_have_value("/logo.png")


def test_disposal_removes_feature_listeners(export_panel):
    page = export_panel
    page.evaluate("window.panel.setOpen(true)")
    close = page.locator("#export-close-settings")
    settings = page.locator("#export-settings")
    page.evaluate("window.panel.destroy()")
    page.locator("#option-category").select_option("page")
    expect(page.locator("[data-paper]")).to_have_count(0)
    expect(page.locator("#adv-margin-top")).to_have_count(0)
    close.click()
    expect(settings).to_be_visible()
    assert page.evaluate("window.settingsClosed") == 0

    page.evaluate("window.mountExportOptionsPanel()")
    close.click()
    expect(settings).to_be_hidden()
    assert page.evaluate("window.settingsClosed") == 1


def test_watermark_fields_preserve_drafts_and_follow_the_active_source(export_panel):
    page = export_panel
    page.locator("#option-category").select_option("watermark")
    opacity = page.locator("#adv-watermark-opacity")
    width = page.locator("#adv-watermark-width")
    text = page.locator("#adv-watermark-text")
    image = page.locator("#adv-watermark-image")
    expect(opacity).to_have_value("0.065")
    expect(opacity).to_be_disabled()
    expect(width).to_be_disabled()
    text.fill("Proof")
    expect(opacity).to_be_enabled()
    opacity.press("Home")
    expect(opacity).to_be_focused()
    image.fill("/logo.png")
    expect(text).to_be_disabled()
    width.fill("۳۵٪")
    assert page.evaluate("window.panel.overrides()") == {
        "watermark_image": "/logo.png",
        "watermark_width": "35%",
        "watermark_opacity": 0,
    }
    image.fill("")
    expect(width).to_be_disabled()
    expect(text).to_have_value("Proof")
    assert page.evaluate("window.panel.overrides()") == {
        "watermark_text": "Proof",
        "watermark_opacity": 0,
    }


def test_inherited_dependencies_and_resets_follow_the_current_preview(export_panel):
    page = export_panel
    page.evaluate(
        "window.panel.setAppearance({mode:'dark',palette:'rose'}, {toc:false,watermark_image:true,watermark_opacity:0.14})"
    )
    page.locator("#option-category").select_option("contents")
    depth = page.locator("#adv-toc-depth")
    expect(depth).to_be_disabled()
    toggle = page.locator('[data-option-key="toc"] [role=radio]')
    toggle.nth(2).click()
    depth.fill("3")
    assert page.evaluate("window.panel.overrides().toc_depth") == 3
    toggle.first.click()
    expect(depth).to_be_disabled()
    assert page.evaluate("window.panel.overrides()") == {}
    toggle.nth(2).click()
    expect(depth).to_have_value("3")
    page.locator("#option-category").select_option("watermark")
    expect(page.locator("#adv-watermark-width")).to_be_enabled()
    expect(page.locator("#adv-watermark-opacity")).to_have_value("0.14")


def test_typography_inheritance_is_a_real_value_without_an_implicit_override(export_panel):
    page = export_panel
    page.locator("#option-category").select_option("typography")
    page.evaluate(
        "window.panel.setEffectiveTypography({body_size_pt:{value:13,from_project:true}})"
    )
    size = page.locator("#adv-body-size-pt")
    expect(size).to_have_value("13")
    size.press("Enter")
    assert page.evaluate("window.panel.overrides()") == {}
    size.press("ArrowUp")
    expect(size).to_have_value("13.25")
    page.evaluate(
        "window.panel.setEffectiveTypography({body_size_pt:{value:13.25,from_project:false}})"
    )
    page.locator('[data-option-key="body_size_pt"] .option-reset').click()
    expect(size).to_have_value("13")
    assert page.evaluate("window.panel.overrides()") == {}


@pytest.mark.parametrize("accepted", [True, False], ids=["cancelled", "finalizing"])
def test_studio_cancellation_keeps_progress_from_overwriting_its_feedback(
    component_browser, frontend_url, accepted
):
    with component_browser.new_context(viewport={"width": 1280, "height": 860}) as context:
        page = context.new_page()
        page.add_init_script(
            "window.acceptCancel = " + json.dumps(accepted) + ";"
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true,autoPreview:false}));
            globalThis.__TAURI__={
              core:{invoke:async(command,args={})=>{
                if(command==='take_launch_files') return [];
                if(command==='pick_publication_source') return '/fixtures/article.md';
                if(command==='sidecar_cancel') {
                  const ack = await new Promise(resolve => { window.releaseCancel = resolve; });
                  return {cancel_requested:ack};
                }
                if(args.method==='library.read') return {items:[],revision:0};
                if(args.method==='system.capabilities') return {methods:[]};
                if(args.method==='publication.inspect_output') return {exists:false};
                if(args.method==='render.document') {
                  window.studioJobId=args.request_id;
                  const finish = await new Promise(resolve => { window.finishStudioJob = resolve; });
                  if(finish) throw JSON.stringify({message:'Cancelled',
                    data:{application_code:'MARDAS-JOB-CANCELLED'}});
                  return {output_path:args.params.output_path};
                }
                return {};
              }},
              event:{listen:async(event, callback)=>{
                if(event==='sidecar-progress') window.progress = (id, fraction, message) =>
                  callback({payload:{params:{request_id:id, fraction, message}}});
                return ()=>{};
              }},
            };"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        expect(page.locator("#output-path")).to_have_value("/fixtures/article.pdf")
        page.locator("#export-button").click()
        page.wait_for_function("() => typeof finishStudioJob === 'function'")
        progress = page.locator("#progress-label")
        message = page.locator("#status-message")
        page.evaluate("progress('unrelated-job', 0.9, 'Other job')")
        expect(progress).to_have_text("0%")
        page.evaluate("progress(studioJobId, 0.35, 'Preparing pages')")
        expect(progress).to_have_text("35%")
        expect(message).to_have_text("Preparing pages")

        page.locator("#cancel-button").click()
        page.wait_for_function("() => typeof releaseCancel === 'function'")
        expect(message).to_have_text("Cancelling operation…")
        page.evaluate("progress(studioJobId, 0.8, 'Late progress')")
        expect(progress).to_have_text("35%")
        expect(message).to_have_text("Cancelling operation…")
        page.evaluate("releaseCancel(acceptCancel)")
        if not accepted:
            expect(message).to_have_text("Finalization has started. Waiting for the result…")
        page.evaluate("finishStudioJob(acceptCancel)")
        expect(page.locator("#export-feedback")).to_have_attribute(
            "data-state", "notice" if accepted else "success"
        )
        result = page.locator("#export-result")
        if accepted:
            expect(result).to_be_hidden()
        else:
            expect(result).to_have_attribute("title", "/fixtures/article.pdf")
        page.evaluate("progress(studioJobId, 0.98, 'After completion')")
        expect(message).not_to_have_text("After completion")
