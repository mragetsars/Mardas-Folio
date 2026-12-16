"""Keep a structured workspace document and its Studio print artifact in sync."""

import hashlib
import json
from pathlib import Path

import pytest
from playwright.sync_api import expect
from pypdf import PdfReader

from mardas_folio.application import EngineError, EngineService
from tests.browser.test_resume_form import serve_mathjax

pytestmark = pytest.mark.browser


def test_sheet_studio_skips_queued_checks_for_a_replaced_design(component_browser, frontend_url):
    with component_browser.new_page() as page:
        page.route(
            "**/sheet-fit-test.html",
            lambda route: route.fulfill(content_type="text/html", body='<main id="fit"></main>'),
        )
        page.goto(frontend_url + "/sheet-fit-test.html")
        page.evaluate(
            """async () => {
                const {createSheetDesign} = await import('./js/features/documents/sheet-design.mjs');
                const host = document.querySelector('#fit');
                window.measured = [];
                const panel = createSheetDesign(host, {
                    t: key => key,
                    supports: method => method === 'sheet.measure',
                    measure(source) {
                        const id = JSON.parse(source).id;
                        measured.push(id);
                        if (id === 'first') return new Promise(resolve => { window.releaseFit = resolve; });
                        return Promise.resolve({cells: [{cell:'test', page_id:'one', fits:true}]});
                    },
                });
                window.checkFit = (id) => {
                    const content = JSON.stringify({
                        type:'mardas-folio-sheet', version:1, id,
                        pages:[{id:'one', cells:[{id:'test', markdown:id}]}],
                    });
                    panel.render({model:{content}, apply:() => {}, locale:'en', context:id});
                    host.querySelector('[data-design-action="sheetCheckFit"]').click();
                };
                checkFit('first');
            }"""
        )
        page.wait_for_function("() => typeof releaseFit === 'function'")
        page.evaluate(
            """() => {
                checkFit('removed');
                checkFit('current');
                releaseFit({cells:[{cell:'test', page_id:'one', fits:false}]});
            }"""
        )
        expect(page.locator(".studio-design-fit")).to_have_attribute("data-state", "ok")
        assert page.evaluate("measured") == ["first", "current"]


def test_studio_retains_the_current_artifact_and_takes_new_saved_content(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    résumé = tmp_path / "Sample.resume.json"
    draft_source = tmp_path / "Draft.resume.json"
    résumé.write_text(
        json.dumps({"kind": "mardas-resume", "version": 1, "basics": {"name": "Ari Quinn"}}),
        encoding="utf-8",
    )
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "sample",
                    "path": str(résumé),
                    "type": "resume",
                    "title": "Sample",
                    "appearance": {},
                }
            ],
        },
    )
    requests = []

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return {
                    "methods": [
                        "preview.pdf",
                        "preview.pdf_page",
                        "preview.pdf_release",
                        "preview.document_page",
                    ],
                    "output_formats": ["pdf", "html", "latex"],
                }
            if method in {"preview.document_page", "resume.measure"}:
                requests.append(method)
            if method == "preview.pdf":
                requests.append(method)
                current = Path(params["input_path"]).read_bytes()
                return {
                    "pdf_id": hashlib.sha256(current).hexdigest(),
                    "page_count": 7,
                    "page": {},
                }
            if method == "preview.pdf_page":
                requests.append(method)
                return {
                    "png_base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklE"
                    "QVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==",
                }
            if method == "preview.pdf_release":
                return {"released": True}
            return engine_service.dispatch(method, params)
        if command == "pick_text_output":
            return str(draft_source)
        if command == "take_launch_files":
            return []
        return None

    with component_browser.new_context(viewport={"width": 1330, "height": 900}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            globalThis.__holdPrint=false;
            globalThis.__heldPrint=null;
            globalThis.__TAURI__={core:{invoke:async(c,a={})=>{
              if(c==='sidecar_request' && a.method==='preview.pdf' && __holdPrint)
                await new Promise(resolve => { __heldPrint=resolve; });
              if(c==='pick_text_output' && globalThis.holdDraftSave)
                await new Promise(resolve => { globalThis.finishDraftSave=resolve; });
              return nativeInvoke(c,a);
            }},event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator('.library-item[data-id="sample"] .library-open').click()
        expect(page.locator("#resume-document")).to_be_visible()
        studio = page.locator('.area-nav [data-area="export"]')
        authoring = page.locator('.area-nav [data-area="workspace"]')
        printed = page.frame_locator("#export-preview iframe").locator(".pv-pdf-image").first
        ready = page.locator("#export-preview-state")

        name = page.locator('#resume-document [data-resume-focus="name"]')
        expect(name).to_have_text("Ari Quinn")
        name.fill("Ari Draft")
        expect(name).to_have_text("Ari Draft")
        assert "preview.document_page" not in requests and "resume.measure" not in requests
        studio.click()
        expect(page.locator("#export-source-name")).to_have_text(résumé.name)
        assert json.loads(résumé.read_text(encoding="utf-8"))["basics"]["name"] == "Ari Draft"
        expect(printed).to_be_visible(timeout=12000)
        expect(ready).to_have_text("")
        printed.evaluate("image => image.dataset.qaOriginal = 'true'")
        rasters = requests.count("preview.pdf_page")
        authoring.click()
        expect(name).to_be_focused()
        studio.click()
        expect(ready).to_have_text("", timeout=60000)
        expect(printed).to_have_attribute("data-qa-original", "true")
        assert requests.count("preview.pdf_page") == rasters

        authoring.click()
        page.evaluate("__holdPrint = true")
        studio.click()
        for _ in range(100):
            if page.evaluate("Boolean(__heldPrint)"):
                break
            page.wait_for_timeout(40)
        assert page.evaluate("Boolean(__heldPrint)")
        final_page = page.frame_locator("#export-preview iframe").locator(".pv-page").last
        final_page.evaluate("paper => paper.scrollIntoView()")
        page.wait_for_timeout(100)
        expect(final_page.locator(".pv-pdf-image")).to_have_count(0)
        page.evaluate("__holdPrint = false; __heldPrint()")
        expect(final_page.locator(".pv-pdf-image")).to_be_visible(timeout=12000)
        expect(ready).to_have_text("")

        authoring.click()
        page.locator('#resume-document [data-resume-focus="name"]').fill("Ari Edited")
        studio.click()
        expect(printed).not_to_have_attribute("data-qa-original", "true", timeout=12000)
        expect(ready).to_have_text("", timeout=12000)
        assert json.loads(résumé.read_text(encoding="utf-8"))["basics"]["name"] == "Ari Edited"
        assert printed.get_attribute("data-qa-original") is None

        page.locator('.area-nav [data-area="library"]').click()
        page.locator("#shelf-add").press("ArrowDown")
        page.get_by_role("menuitem", name="Résumé").click()
        page.locator(
            '.library-item[data-type="resume"]:not([data-id="sample"]) .library-open'
        ).click()
        expect(name).to_have_text("")
        name.fill("New draft writer")
        studio.click()
        use_draft = page.locator("#preview-use-draft")
        expect(use_draft).to_be_visible()
        expect(page.locator("#export-source-name")).to_have_text("")
        expect(printed).to_have_count(0)
        for format_name in ("html", "latex"):
            page.locator(f'#output-format label:has(input[value="{format_name}"])').click()
            expect(page.locator("#export-view")).to_have_attribute("data-format", format_name)
            expect(use_draft).to_be_visible()
            expect(page.locator("#export-template-name")).to_have_text("Minimal résumé")
            authoring.click()
            studio.click()
            expect(page.locator("#export-view")).to_have_attribute("data-format", format_name)
            expect(use_draft).to_be_visible()

        page.locator('#output-format label:has(input[value="html"])').click()
        page.evaluate("window.holdDraftSave = true")
        use_draft.click()
        page.wait_for_function("() => typeof finishDraftSave === 'function'")
        page.locator('#output-format label:has(input[value="latex"])').click()
        page.evaluate("window.holdDraftSave = false; finishDraftSave()")
        expect(page.locator("#editor-path")).to_have_attribute("title", str(draft_source))
        expect(page.locator("#export-source-name")).to_have_text("")
        expect(use_draft).to_be_visible()

        use_draft.click()
        expect(page.locator("#export-source-name")).to_have_text(draft_source.name)
        expect(page.locator("#output-path")).to_have_value(str(draft_source.with_suffix(".tex")))
        expect(page.locator("#export-view")).to_have_attribute("data-format", "latex")
        assert (
            json.loads(draft_source.read_text(encoding="utf-8"))["basics"]["name"]
            == "New draft writer"
        )
        assert not errors, errors


def test_resume_preview_ignores_old_document_after_locale_change(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    documents = [("old", "Previous writer", "en"), ("active", "ویراستار فعلی", "fa")]
    records = []
    for identifier, name, language in documents:
        source = tmp_path / f"{identifier}.resume.json"
        source.write_text(
            json.dumps(
                {"kind": "mardas-resume", "version": 1, "lang": language, "basics": {"name": name}},
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        records.append(
            {
                "id": identifier,
                "path": str(source),
                "type": "resume",
                "title": name,
                "appearance": {},
            }
        )
    engine_service.dispatch("library.write", {"expected_revision": 0, "items": records})
    raster_ids: list[str] = []

    def native(command, args):
        if command == "take_launch_files":
            return []
        if command != "sidecar_request":
            return None
        method = args["method"]
        params = args.get("params", {})
        if method == "system.health":
            return engine_service.health()
        if method == "system.capabilities":
            return {
                "methods": [
                    "preview.pdf",
                    "preview.pdf_page",
                    "preview.pdf_release",
                    "preview.document_page",
                ],
                "output_formats": ["pdf"],
            }
        if method == "preview.pdf":
            return {"pdf_id": Path(params["input_path"]).stem, "page_count": 1, "page": {}}
        if method == "preview.pdf_page":
            raster_ids.append(params["pdf_id"])
            return {
                "png_base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklE"
                "QVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=="
            }
        if method == "preview.pdf_release":
            return {"released": True}
        return engine_service.dispatch(method, params)

    with component_browser.new_page(viewport={"width": 1380, "height": 900}) as page:
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            window.__TAURI__={core:{invoke:async(c,a={})=>{
              if(c==='sidecar_request' && a.method==='preview.pdf' &&
                 a.params.input_path.endsWith('old.resume.json') && !window.releaseOldPreview)
                await new Promise(resolve => { window.releaseOldPreview=resolve; });
              return nativeInvoke(c,a);
            }},event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        open_area = page.locator('.area-nav [data-area="export"]')
        page.locator('.library-item[data-id="active"] .library-open').click()
        expect(page.locator("#resume-document .resume-doc-paper")).to_have_attribute("lang", "fa")
        page.locator("#open-library").click()
        page.locator('.library-item[data-id="old"] .library-open').click()
        expect(page.locator("#resume-document .resume-doc-paper")).to_have_attribute("lang", "en")
        open_area.click()
        page.wait_for_function("() => typeof window.releaseOldPreview === 'function'")

        page.locator("#app-utilities > summary").click()
        page.locator("#settings-button").click()
        page.locator('[aria-controls="settings-language"]').click()
        page.locator("#setting-locale").select_option("fa")
        page.locator("#settings-form button[type=submit]").click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")

        page.locator('.area-nav [data-area="workspace"]').click()
        page.locator("#document-tabs .tab-activate").filter(has_text="active.resume.json").click()
        expect(page.locator("#resume-document .resume-doc-paper")).to_have_attribute("lang", "fa")
        expect(page.locator('#resume-document [data-resume-focus="name"]')).to_have_text(
            "ویراستار فعلی"
        )
        open_area.click()
        expect(page.locator("#export-source-name")).to_have_text("active.resume.json")
        page.evaluate("window.releaseOldPreview()")
        raster = page.frame_locator("#export-preview iframe").locator(".pv-pdf-image")
        expect(raster).to_be_visible(timeout=15000)
        expect(page.locator("#export-preview-state")).to_have_text("")
        assert raster_ids and set(raster_ids) == {"active.resume"}
        previous = json.loads((tmp_path / "old.resume.json").read_text(encoding="utf-8"))
        assert previous["basics"]["name"] == "Previous writer"


@pytest.mark.parametrize(
    ("kind", "outcome", "output_format", "entry"),
    [
        (kind, "render", output_format, entry)
        for kind in ("sheet", "resume")
        for entry in ("direct", "open-tab")
        for output_format in ("pdf", "html", "latex")
    ]
    + [
        ("generic-sheet", "render", "pdf", "direct"),
        ("sheet", "conflict", "pdf", "direct"),
        ("sheet", "cancel", "pdf", "direct"),
        ("resume", "conflict", "html", "direct"),
        ("resume", "cancel", "latex", "direct"),
        ("resume", "validate", "pdf", "direct"),
        ("sheet", "update", "pdf", "direct"),
        ("sheet", "close", "pdf", "direct"),
        ("sheet", "conflict", "html", "open-tab"),
        ("resume", "cancel", "latex", "open-tab"),
    ],
)
def test_studio_saves_structured_source_before_export(
    kind,
    outcome,
    output_format,
    entry,
    component_browser,
    frontend_url,
    tmp_path,
    monkeypatch,
    engine_service,
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    if kind != "resume":
        source = tmp_path / ("source.sheet.json" if kind == "sheet" else "source.json")
        content = {
            "type": "mardas-folio-sheet",
            "version": 1,
            "id": "sample",
            "title": "Sample",
            "pages": [{"id": "one", "cells": [{"id": "a", "markdown": "Studio design"}]}],
        }
        selector = '[data-design-action="sheet-design-page-size"]'
        value = "A5"
    else:
        source = tmp_path / "source.resume.json"
        content = {"kind": "mardas-resume", "version": 1, "basics": {"name": "Ari Quinn"}}
        publication_key = "lang" if output_format == "html" else "pageNumbers"
        selector = (
            '[data-resume-focus="publication-language"]'
            if output_format == "html"
            else '[data-resume-focus="page-numbers"]'
        )
        value = "fa" if output_format == "html" else "always"
    suffix = {"pdf": "pdf", "html": "html", "latex": "tex"}[output_format]
    output = tmp_path / (f"source.resume.{suffix}" if kind == "resume" else f"source.{suffix}")

    def assert_saved_design(document):
        if kind == "resume":
            assert document["publication"][publication_key] == value
        else:
            assert document["pages"][0]["layout"]["page_size"] == value

    source.write_text(json.dumps(content), encoding="utf-8")
    saved = []
    rendered = []
    validated = []
    installed = []

    def native(command, args):
        if command == "updater_status" and outcome == "update":
            return {"configured": True, "channel": "stable", "current_version": "2.1.0"}
        if command == "updater_check":
            return {"available": True, "version": "2.1.1"}
        if command == "updater_install":
            installed.append(json.loads(source.read_text(encoding="utf-8")))
            return None
        if command == "pick_markdown_files":
            return [str(source)]
        if command == "pick_publication_source":
            return str(source)
        if command == "take_launch_files":
            return [str(source)] if entry == "open-tab" else []
        if command != "sidecar_request":
            return None
        method, params = args["method"], args["params"]
        if method == "system.health":
            return engine_service.health()
        if method == "system.capabilities":
            return {
                "methods": ["preview.document_page"],
                "output_formats": ["pdf", "html", "latex"],
            }
        if method in {"document.save", "document.save_text"}:
            saved.append((method, params))
        if method == "render.document":
            rendered.append(json.loads(source.read_text(encoding="utf-8")))
        if method == "validate.document":
            validated.append(json.loads(source.read_text(encoding="utf-8")))
        try:
            return engine_service.dispatch(method, params)
        except EngineError as error:
            return {"testEngineError": error.to_dict()}

    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.route("**/js/vendor/mathjax/tex-svg-full.js", serve_mathjax)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            globalThis.__TAURI__={core:{invoke:async(c,a={})=>{
              if(c==='sidecar_request' && /^document\\.save(?:_text)?$/.test(a.method))
                await new Promise(resolve => { globalThis.releaseStudioSave=resolve; });
              const result = await nativeInvoke(c,a);
              if (result?.testEngineError) throw JSON.stringify(result.testEngineError);
              return result;
            }},event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute(
            "data-state", "ready", timeout=15000
        )
        if entry == "open-tab":
            expect(page.locator("#editor-path")).to_have_attribute("title", str(source))
            page.locator("#workspace-export").click()
        else:
            page.locator('.area-nav [data-area="export"]').click()
            page.locator("#choose-source").click()
        expect(page.locator("#export-source-name")).to_have_text(source.name)
        page.locator(f'#output-format label:has(input[value="{output_format}"])').click()
        expect(page.locator("#output-path")).to_have_value(str(output))
        design = page.locator("#export-document-design")
        design.locator("summary").first.click()
        if kind == "resume" and output_format == "html":
            design.locator(selector).fill(value)
        else:
            design.locator(selector).select_option(value)
        if outcome == "update":
            page.locator("#settings-button").click()
            page.locator('[aria-controls="settings-updates"]').click()
            page.locator("#check-updates").click()
            page.locator("#install-update").click()
            page.wait_for_function("() => typeof window.releaseStudioSave === 'function'")
            assert not installed
            assert json.loads(source.read_text(encoding="utf-8")) == content
            page.evaluate("window.releaseStudioSave()")
            expect(page.locator("#update-state")).not_to_have_attribute("data-state", "working")
            expect(page.locator("#toast-status")).to_contain_text("installed")
            assert installed[0]["pages"][0]["layout"]["page_size"] == value
            assert not rendered and not validated
            return
        if outcome == "close":
            page.wait_for_function("() => typeof window.releaseStudioSave === 'function'")
            assert not saved
            page.reload()
            expect(page.locator("#engine-state")).to_have_attribute(
                "data-state", "ready", timeout=15000
            )
            assert json.loads(source.read_text(encoding="utf-8")) == content
            page.locator('.area-nav [data-area="workspace"]').click()
            page.keyboard.press("Control+o")
            expect(page.locator("#recovery-modal")).to_be_visible()
            page.locator("#restore-recovery").click()
            expect(page.locator("#workspace-save")).to_have_attribute("data-state", "dirty")
            assert not saved
            return
        page.locator("#validate-button" if outcome == "validate" else "#export-button").click()
        page.wait_for_function("() => Boolean(globalThis.releaseStudioSave)", timeout=5000)

        assert not rendered and not validated
        assert not output.exists()
        assert json.loads(source.read_text(encoding="utf-8")) == content
        if outcome == "conflict":
            external = {**content, "title": "Edited outside Studio"}
            source.write_text(json.dumps(external), encoding="utf-8")
        if outcome == "cancel":
            page.locator("#cancel-button").click()
        page.evaluate("releaseStudioSave()")
        if outcome == "conflict":
            expect(page.locator("#export-feedback")).to_have_attribute("data-state", "error")
            assert not rendered
            assert not output.exists()
            assert json.loads(source.read_text(encoding="utf-8")) == external
            recovered = page.evaluate(
                """() => JSON.parse(localStorage.getItem('mardas.desktop.authoring-recovery.v1'))"""
            )
            assert_saved_design(json.loads(recovered[0]["content"]))
            expect(design.locator(selector)).to_have_value(value)
            return
        expect(page.locator("#export-feedback")).to_have_attribute(
            "data-state", "notice" if outcome == "cancel" else "success", timeout=15000
        )
        method, params = saved[0]
        assert method == "document.save_text"
        assert params["expected_revision"]
        actual = json.loads(source.read_text(encoding="utf-8"))
        assert_saved_design(actual)
        if outcome == "cancel":
            assert not rendered and not validated
            assert not output.exists()
            return
        if outcome == "validate":
            assert not rendered and validated == [actual]
            return
        assert rendered == [actual]
        if output_format == "pdf":
            first_page = PdfReader(output).pages[0]
            if kind == "resume":
                assert "Ari Quinn" in first_page.extract_text()
                assert first_page.extract_text().split()[-1] == "1/1"
            else:
                assert float(first_page.mediabox.width) == pytest.approx(419.53, abs=0.1)
        else:
            artifact = output.read_text(encoding="utf-8")
            assert ("Ari Quinn" if kind == "resume" else "Studio design") in artifact
            if output_format == "html":
                assert "<html" in artifact
                if kind == "resume":
                    assert '<html lang="fa" dir="rtl">' in artifact
            else:
                assert r"\begin{document}" in artifact

        if entry == "direct":
            page.locator("#choose-source").click()
            expect(design.locator(selector)).to_have_value(value)
        else:
            page.locator("#export-back").click()
            expect(page.locator("#editor-path")).to_have_attribute("title", str(source))
            undo = page.locator('[data-editor-command="undo"]:visible')
            expect(undo).to_be_enabled()
            source_editor = page.locator("#markdown-editor")
            if kind == "sheet":
                tile = page.locator('.sheet-cell-tile[aria-current="true"]')
                expect(tile).to_be_focused()
                page.keyboard.press("Control+z")
                expect(source_editor).to_have_value(json.dumps(content), timeout=2000)
                expect(tile).to_be_focused()
                page.keyboard.press("Control+Shift+z")
                expect(source_editor).not_to_have_value(json.dumps(content))
                assert json.loads(source_editor.input_value()) == actual
            undo.click()
            expect(source_editor).to_have_value(json.dumps(content))
            assert json.loads(source.read_text(encoding="utf-8")) == actual
