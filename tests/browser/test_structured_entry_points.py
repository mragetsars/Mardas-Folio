"""Follow the same generic Sheet through each authoring and publishing entry point."""

import json
from pathlib import Path

import pytest
from playwright.sync_api import expect

from tests._paths import ROOT

pytestmark = pytest.mark.browser


def test_generic_sheet_keeps_its_tools_and_save_policy_across_entry_points(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    root = tmp_path / "project"
    root.mkdir()
    (root / "mardas.toml").write_text("schema_version = 1\n", encoding="utf-8")
    (root / "overview.md").write_text("# Overview", encoding="utf-8")
    source = root / "Reference مرجع.json"
    initial = {
        "type": "mardas-folio-sheet",
        "version": 1,
        "id": "entry-points",
        "title": "Shared reference",
        "pages": [{"id": "one", "cells": [{"id": "main", "markdown": "Index term"}]}],
    }
    source.write_text(json.dumps(initial, ensure_ascii=False), encoding="utf-8")
    engine_service.dispatch(
        "library.write",
        {
            "expected_revision": 0,
            "items": [
                {
                    "id": "old-library-label",
                    "path": str(source),
                    "type": "resume",
                    "title": "Shared reference",
                    "appearance": {},
                }
            ],
        },
    )
    mutations = []
    image_grants = []

    def native(command, args):
        if command == "take_launch_files":
            return []
        if command == "pick_markdown_files":
            return [str(source)]
        if command == "pick_project_directory":
            return str(root)
        if command == "pick_publication_source":
            return str(source)
        if command == "allow_document_images":
            image_grants.append((args["path"], args["sources"]))
            return None
        if command == "sidecar_request":
            method = args["method"]
            params = args.get("params", {})
            if method == "system.health":
                return engine_service.health()
            if method == "system.capabilities":
                return engine_service.capabilities()
            if method in {"project.save", "document.save", "document.save_text"}:
                mutations.append((method, params))
            return engine_service.dispatch(method, params)
        return None

    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            """
            localStorage.setItem('mardas.desktop.locale', 'en');
            localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete: true, autoPreview: false, viewMode: 'write'}));
            window.pendingNativeCalls = 0;
            window.__TAURI__ = {core: {invoke: async (command, args={}) => {
              window.pendingNativeCalls++;
              try {
                if (command === 'allow_document_images' && args.path === window.heldImageGrant) {
                  window.heldImageGrant = null;
                  await new Promise(resolve => { window.releaseImageGrant = resolve; });
                }
                return await nativeInvoke(command, args);
              } finally { window.pendingNativeCalls--; }
            }}, event: {listen: async () => () => {}}};
            """
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        sheet = page.locator("#sheet-document")
        cell = sheet.locator(".sheet-cell-tile[aria-current=true] .cm-content")
        tabs = page.locator("#document-tabs .document-tab[data-document-id]")
        sheet_tab = tabs.filter(has=page.locator(f'.tab-activate[title*="{source.name}"]'))

        def assert_sheet(text):
            expect(sheet).to_be_visible()
            expect(page.locator("#sheet-tools")).to_be_visible()
            expect(page.locator("#resume-tools")).to_be_hidden()
            expect(cell).to_have_text(text)

        def edit_and_save(addition, expected_method):
            cell.press("Control+End")
            page.keyboard.insert_text(addition)
            save = page.locator("#workspace-save")
            expect(save).to_have_attribute("data-state", "dirty")
            save.click()
            expect(save).to_have_attribute("data-state", "saved")
            method, params = mutations[-1]
            assert method == expected_method
            assert params.get("expected_sha256") or params.get("expected_revision")

        def close_sheet():
            sheet_tab.locator(".tab-close").click()
            expect(sheet_tab).to_have_count(0)

        page.locator('.area-nav [data-area="workspace"]').click()
        page.keyboard.press("Control+o")
        assert_sheet("Index term")
        edit_and_save(" outside", "document.save_text")
        close_sheet()

        page.locator('.area-nav [data-area="library"]').click()
        page.locator('[data-id="old-library-label"] .library-open').click()
        assert_sheet("Index term outside")

        if not page.locator("#file-navigator").is_visible():
            page.locator("#workspace-layout-button").click()
            page.locator("#workspace-toggle-files").click()
        page.locator("#navigator-open-project").click()
        row = page.locator("#project-file-tree [data-project-path]").filter(has_text=source.name)
        overview = page.locator('#project-file-tree [data-project-path="overview.md"]')
        overview.click()
        close_sheet()
        row.click()
        assert_sheet("Index term outside")
        edit_and_save(" inside", "project.save")

        save = page.locator("#workspace-save")
        mode = source.stat().st_mode
        source.chmod(0o444)
        try:
            row.click()
            expect(save).to_be_disabled()
            expect(page.locator("#document-file-status")).to_have_text("Read-only")
            expect(cell).to_have_attribute("contenteditable", "false")
        finally:
            source.chmod(mode)
        row.click()
        expect(save).to_be_enabled()
        expect(cell).to_have_attribute("contenteditable", "true")

        original = source.read_bytes()
        cell.press("Control+End")
        page.keyboard.insert_text(" retained")
        expect(save).to_have_attribute("data-state", "dirty")
        source.chmod(0o444)
        try:
            save.click()
            expect(save).to_have_attribute("data-state", "error")
            expect(page.locator("#toast-alert")).to_contain_text("read-only")
            assert_sheet("Index term outside inside retained")
            assert source.read_bytes() == original
        finally:
            source.chmod(mode)
        save.click()
        expect(save).to_have_attribute("data-state", "saved")

        saved = source.read_bytes()
        external = json.loads(saved)
        external["pages"][0]["cells"][0]["markdown"] += " ![Diagram](images/changed.png)"
        source.write_text(json.dumps(external, ensure_ascii=False), encoding="utf-8")
        row.click()
        expect(cell).to_contain_text("Diagram")
        assert image_grants[-1] == (str(source), ["images/changed.png"])
        source.write_bytes(saved)
        row.click()
        assert_sheet("Index term outside inside retained")
        assert image_grants[-1] == (str(source), [])

        overview.click()
        close_sheet()
        page.evaluate("path => { window.heldImageGrant = path; }", str(source))
        row.click()
        page.wait_for_function("() => typeof window.releaseImageGrant === 'function'")
        overview.click()
        page.wait_for_function("() => window.pendingNativeCalls === 1")
        expect(sheet_tab).to_have_count(0)
        page.evaluate("window.releaseImageGrant()")
        page.wait_for_function("() => window.pendingNativeCalls === 0")
        expect(sheet_tab).to_have_count(0)

        page.locator('[data-sidebar="project"]').click()
        page.locator("#project-search-query").fill("Index term")
        page.locator("#run-project-search").click()
        hits = page.locator("#project-search-results button")
        expect(hits).to_have_count(1)
        hits.click()
        assert_sheet("Index term outside inside retained")
        cell.press("Control+End")
        page.keyboard.insert_text(" temporary draft")
        page.wait_for_function(
            """() => (localStorage.getItem('mardas.desktop.authoring-recovery.v1') || '').includes('temporary draft')"""
        )
        cell.press("Control+z")
        expect(save).to_have_attribute("data-state", "saved")
        overview_tab = tabs.filter(has=page.locator('.tab-activate[title*="overview.md"]'))
        overview_tab.locator(".tab-activate").click()
        sheet_tab.locator(".tab-activate").click()
        expect(page.locator("#recovery-modal")).to_be_hidden()
        assert_sheet("Index term outside inside retained")
        assert "temporary draft" not in page.evaluate(
            """() => localStorage.getItem('mardas.desktop.authoring-recovery.v1') || ''"""
        )

        cell.press("Control+End")
        page.keyboard.insert_text(" بازیابی")
        page.wait_for_function(
            """() => (localStorage.getItem('mardas.desktop.authoring-recovery.v1') || '').includes('بازیابی')"""
        )

        page.reload()
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        page.locator('.area-nav [data-area="workspace"]').click()
        page.locator("#navigator-tab-files").click()
        row.click()
        expect(page.locator("#recovery-modal")).to_be_visible()
        expect(page.locator("#restore-recovery")).to_be_focused()
        page.locator("#restore-recovery").click()
        assert_sheet("Index term outside inside retained بازیابی")
        page.locator("#workspace-save").click()
        expect(page.locator("#workspace-save")).to_have_attribute("data-state", "saved")
        assert mutations[-1][0] == "project.save"
        close_sheet()

        page.locator('.area-nav [data-area="export"]').click()
        page.locator("#choose-source").click()
        design = page.locator("#export-document-design")
        if design.get_attribute("open") is None:
            design.locator("summary").first.click()
        size = design.locator('[data-design-action="sheet-design-page-size"]')
        expect(size).to_be_visible()
        size.select_option("A5")
        page.wait_for_function("() => document.querySelector('#export-button').disabled === false")
        page.locator("#export-button").click()
        expect(page.locator("#export-feedback")).to_have_attribute(
            "data-state", "success", timeout=25000
        )
        assert mutations[-1][0] == "project.save"
        document = json.loads(source.read_text(encoding="utf-8"))
        assert document["pages"][0]["layout"]["page_size"] == "A5"
        assert (
            document["pages"][0]["cells"][0]["markdown"]
            == "Index term outside inside retained بازیابی"
        )

        page.locator('.area-nav [data-area="workspace"]').click()
        page.wait_for_function("() => window.pendingNativeCalls === 0")


@pytest.mark.parametrize("locale", ["en", "fa"])
def test_conflicting_native_sources_keep_their_raw_text(
    component_browser, frontend_url, tmp_path, monkeypatch, engine_service, locale
):
    monkeypatch.setenv("MARDAS_FOLIO_LIBRARY_DIR", str(tmp_path / "library"))
    fixtures = json.loads(
        (ROOT / "tests/fixtures/document_sources.json").read_text(encoding="utf-8")
    )
    invalid = [item for item in fixtures if item["publication_kind"] is None]
    paths = []
    for index, item in enumerate(invalid):
        target = tmp_path / f"{index}-{item['file']}"
        target.write_text(item["content"], encoding="utf-8")
        paths.append(str(target))

    def native(command, args):
        if command == "take_launch_files":
            return paths
        if command != "sidecar_request":
            return None
        method = args["method"]
        if method == "system.health":
            return engine_service.health()
        if method == "system.capabilities":
            return engine_service.capabilities()
        return engine_service.dispatch(method, args.get("params", {}))

    with component_browser.new_context(viewport={"width": 1440, "height": 960}) as context:
        page = context.new_page()
        page.expose_function("nativeInvoke", native)
        page.add_init_script(
            f"localStorage.setItem('mardas.desktop.locale', {json.dumps(locale)});"
            """localStorage.setItem('mardas.desktop.preferences.v1',
              JSON.stringify({onboardingComplete: true, autoPreview: false, viewMode: 'write'}));
            window.__TAURI__ = {core: {invoke: (c,a={}) => nativeInvoke(c,a)},
              event: {listen: async () => () => {}}};
            """
        )
        page.goto(frontend_url)
        expect(page.locator("#engine-state")).to_have_attribute(
            "data-state", "ready", timeout=15000
        )
        page.locator('.area-nav [data-area="workspace"]').click()
        tabs = page.locator("#document-tabs .document-tab[data-document-id]")
        expect(tabs).to_have_count(len(invalid))
        for index, item in enumerate(invalid):
            tab = tabs.locator(f'.tab-activate[title*="{index}-{item["file"]}"]')
            tab.evaluate("node => node.scrollIntoView()")
            tab.click()
            expect(tab).to_have_attribute("aria-selected", "true")
            expect(page.locator("#resume-tools")).to_be_hidden()
            if item["editor_kind"] == "sheet":
                sheet = page.locator("#sheet-document")
                expect(sheet).to_be_visible()
                expect(sheet.locator("p").first).to_contain_text(
                    "The Sheet source is invalid" if locale == "en" else "نامعتبر"
                )
            else:
                expect(page.locator("#sheet-tools")).to_be_hidden()
                form = page.locator("#json-document")
                expect(form).to_be_visible()
                if item["case"] == "incomplete":
                    expect(form.locator("p").first).to_contain_text(
                        "This JSON could not be read"
                        if locale == "en"
                        else "ساختار JSON خوانده نشد"
                    )
            page.locator('.view-mode[data-view-mode="source"]').click()
            expect(page.locator("#markdown-editor")).to_have_value(item["content"])

    assert [Path(path).read_text(encoding="utf-8") for path in paths] == [
        item["content"] for item in invalid
    ]
