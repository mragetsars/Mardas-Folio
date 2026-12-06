"""Keep a structured workspace document and its Studio print artifact in sync."""

import hashlib
import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from tests.browser.test_resume_form import serve_mathjax

pytestmark = pytest.mark.browser


def test_studio_retains_the_current_artifact_and_takes_new_saved_content(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "shelf"))
    résumé = tmp_path / "Sample.resume.json"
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
                    "output_formats": ["pdf"],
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
        studio.click()
        expect(page.locator("#preview-use-draft")).to_be_visible()
        expect(page.locator("#export-source-name")).to_have_text("")
        expect(printed).to_have_count(0)
        assert not errors, errors
