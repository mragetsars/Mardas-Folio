"""Verify that importing a reference résumé creates a separate native document."""

import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mardas_folio.application import EngineService
from mardas_folio.resume import parse_resume
from tests._paths import ROOT


def test_reference_import_creates_and_saves_a_new_native_resume(
    component_browser,
    frontend_url,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    engine_service: EngineService,
) -> None:
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    reference = tmp_path / "reference.json"
    destination = tmp_path / "Imported.resume.json"
    source = json.dumps(
        {
            "language": "en",
            "name": "Aria Fiction",
            "role": "Systems Engineer",
            "contact": {"email": "aria@example.test"},
            "sections": [
                {"type": "paragraph", "title": "Summary", "content": "Builds public tools."},
                {
                    "type": "timeline",
                    "title": "Education",
                    "items": [
                        {
                            "title": "Engineering",
                            "subtitle": "Example University",
                            "period": "2021–2024",
                        }
                    ],
                },
            ],
            "photo": {"enabled": True, "path": "../untrusted/avatar.png"},
        }
    )
    reference.write_text(source, encoding="utf-8")

    def native(command, args):
        if command == "sidecar_request":
            method, params = args["method"], args.get("params", {})
            if method == "resume.measure":
                return {"pages": 1, "fits": True, "scale": 1}
            return engine_service.dispatch(method, params)
        if command == "pick_publication_source":
            return str(reference)
        if command == "pick_text_output":
            return str(destination)
        return [] if command == "take_launch_files" else None

    with component_browser.new_context(viewport={"width": 1200, "height": 900}) as context:
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route(
            "**/js/vendor/mathjax/tex-svg-full.js",
            lambda route: route.fulfill(
                path=ROOT / "src/mardas_folio/assets/mathjax/tex-svg-full.js",
                content_type="text/javascript",
            ),
        )
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
              onboardingComplete:true, autoPreview:false, viewMode:'source'
            }));
            globalThis.__TAURI__={core:{invoke:(c,a={})=>nativeInvoke(c,a)},
            event:{listen:async()=>()=>{}}};"""
        )
        page.goto(frontend_url)
        page.locator("#shelf-add").press("ArrowDown")
        page.get_by_role("menuitem", name="Résumé").click()
        page.locator('.library-item[data-type="resume"] .library-open').click()
        editor = page.locator("#resume-document")
        page.locator("#resume-tools").get_by_role("button", name="Document actions").click()
        editor.get_by_role("button", name="Import reference JSON").click()
        expect(editor.locator('[data-resume-focus="name"]')).to_have_text("Aria Fiction")
        expect(editor).to_contain_text("Import notes")
        expect(editor).to_contain_text("$.photo")
        expect(page.locator("#document-tabs .document-tab")).to_have_count(2)
        save = page.locator("#workspace-save")
        expect(save).to_have_attribute("data-state", "dirty")
        save.click()
        expect(save).to_have_attribute("data-state", "saved")
        assert reference.read_text(encoding="utf-8") == source
        written = destination.read_text(encoding="utf-8")
        assert "untrusted/avatar" not in written
        native_document = parse_resume(written)
        assert native_document.basics["name"] == "Aria Fiction"
        assert [section.title for section in native_document.sections] == ["Summary", "Education"]
        assert native_document.sections[1].entries[0].period == "2021–2024"
        assert not errors, errors


@pytest.mark.parametrize("delay", ["picker", "read", "read-error"])
def test_reference_import_stays_with_its_originating_view(component_browser, frontend_url, delay):
    with component_browser.new_page(viewport={"width": 1280, "height": 900}) as page:
        page.add_init_script(
            f"window.importDelay = {json.dumps(delay)};"
            """localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete:true, autoPreview:false}));
            window.referenceReads = [];
            window.pickCount = 0;
            window.__TAURI__ = {
              core: {invoke: async (command, args={}) => {
                if (command === 'take_launch_files') return ['/fixtures/active.md'];
                if (command === 'pick_publication_source') {
                  const picked = ++window.pickCount === 1 ? '/fixtures/old.json' : '/fixtures/fresh.json';
                  if (picked.endsWith('/old.json') && window.importDelay === 'picker') {
                    await new Promise(resolve => { window.releasePick = resolve; });
                  }
                  return picked;
                }
                if (args.method === 'system.capabilities') return {methods: []};
                if (args.method === 'library.read') return {items: [], revision: 0};
                if (args.method === 'document.read')
                  return {path:args.params.path, kind:'markdown', content:'# Original', revision:'1'};
                if (args.method === 'document.read_text') {
                  const path = args.params.path;
                  window.referenceReads.push(path);
                  if (path.endsWith('/old.json') && window.importDelay !== 'picker') {
                    await new Promise((resolve, reject) => {
                      window.releaseRead = window.importDelay === 'read-error'
                        ? () => reject(new Error('The previous reference was removed')) : resolve;
                    });
                  }
                  return {content: JSON.stringify({language:'en', role:'Editor', contact:{},
                    name:path.endsWith('/fresh.json') ? 'Fresh name' : 'Stale name',
                    sections:[{type:'paragraph', title:'Summary', content:'Writes documents.'}]})};
                }
                return {};
              }}, event: {listen: async () => () => {}}
            };"""
        )
        page.goto(frontend_url)
        expect(page.locator("#markdown-editor")).to_have_value("# Original")

        def start_import():
            page.keyboard.press("Control+Shift+p")
            page.locator("#command-query").fill("import reference")
            page.locator('#command-list [data-command-id="import-resume"]').click()

        start_import()
        release = "releasePick" if delay == "picker" else "releaseRead"
        page.wait_for_function(f"() => typeof window.{release} === 'function'")
        page.locator("#open-library").click()
        page.locator('.area-nav [data-area="workspace"]').click()
        expect(page.locator("#markdown-editor")).to_have_value("# Original")
        if delay != "picker":
            # The sidecar serializes reads, but the newer command can pick its file now.
            start_import()
            page.wait_for_function("() => window.pickCount === 2")
            assert page.evaluate("window.referenceReads") == ["/fixtures/old.json"]
        page.evaluate(
            """async release => {
                window[release]();
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            }""",
            release,
        )
        if delay == "picker":
            assert page.evaluate("window.referenceReads") == []
            expect(page.locator("#document-tabs .document-tab[data-document-id]")).to_have_count(1)
            start_import()
        expect(page.locator('#resume-document [data-resume-focus="name"]')).to_have_text(
            "Fresh name"
        )
        expect(page.locator("#document-tabs .document-tab[data-document-id]")).to_have_count(2)
        expect(page.locator("#toast-region")).not_to_contain_text(
            "The reference résumé file could not be read."
        )
