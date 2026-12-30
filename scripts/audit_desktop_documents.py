#!/usr/bin/env python3
"""Exercise tab history, caret/scroll restoration and metadata through the editor."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from lib.audit.desktop import (
    DEFAULT_DIST,
    INIT_SCRIPT,
    create_article,
    open_files_from_editor,
    serve,
)


def run_audit(dist: Path, output: Path) -> dict[str, object]:
    output.mkdir(parents=True, exist_ok=True)
    results = []
    with serve(dist) as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        for locale in ("en", "fa"):
            for theme in ("light", "dark"):
                context = browser.new_context(viewport={"width": 1280, "height": 900})
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.add_init_script(INIT_SCRIPT)
                page.add_init_script(
                    f"localStorage.setItem('mardas.desktop.locale', {json.dumps(locale)});"
                    "localStorage.setItem('mardas.desktop.preferences.v1', "
                    f"JSON.stringify({{theme: {json.dumps(theme)}, onboardingComplete: true, viewMode: 'source'}}));"
                )
                page.goto(url, wait_until="networkidle")
                create_article(page)
                editor = page.locator(".cm-content")
                mirror = page.locator("#markdown-editor")
                expect(editor).to_be_visible()
                source = "# History A\n\n" + "\n\n".join(
                    f"Paragraph {index}." for index in range(160)
                )
                editor.click()
                page.keyboard.press("Control+a")
                page.keyboard.insert_text(source)
                # Separate typing groups: the setup transaction must not undo
                # together with the change whose ownership the probe checks.
                page.wait_for_timeout(600)
                page.keyboard.press("Control+End")
                page.keyboard.insert_text("\n\nMARKER_A")
                expect(mirror).to_have_value(source + "\n\nMARKER_A")
                # CodeMirror can adjust the viewport on the next animation frame
                # after the text mirror has already received the edit.
                marker = page.locator(".cm-line", has_text="MARKER_A")
                expect(marker).to_be_in_viewport()
                scroll_a = page.wait_for_function("""async () => {
                    await document.fonts.ready;
                    const scroller = document.querySelector('.cm-scroller');
                    const top = scroller.scrollTop;
                    await new Promise(requestAnimationFrame);
                    return top > 0 && scroller.scrollTop === top && top;
                }""").json_value()
                cursor_a = page.locator("#cursor-status").inner_text()

                create_article(page)
                expect(page.locator(".document-tab")).to_have_count(2)
                base_b = mirror.input_value()
                editor.click()
                page.keyboard.press("Control+End")
                page.keyboard.insert_text("MARKER_B")
                page.keyboard.press("Control+z")
                expect(mirror).to_have_value(base_b)
                page.keyboard.press("Control+z")
                expect(mirror).to_have_value(base_b)

                page.locator(".tab-activate").first.click()
                expect(mirror).to_have_value(source + "\n\nMARKER_A")
                expect(page.locator("#cursor-status")).to_have_text(cursor_a)
                page.wait_for_function(
                    "expected => Math.abs(document.querySelector('.cm-scroller').scrollTop - expected) < 3",
                    arg=scroll_a,
                )
                expect(marker).to_be_in_viewport()
                page.keyboard.press("Control+z")
                expect(mirror).to_have_value(source)
                page.keyboard.press("Control+Shift+Z")
                expect(mirror).to_have_value(source + "\n\nMARKER_A")

                # Tabs use manual activation: arrow keys and Home move focus
                # without switching documents, and Enter opens the focused tab
                # and hands focus to its editor.
                tabs = page.locator(".tab-activate")
                tabs.first.focus()
                page.keyboard.press("ArrowLeft" if locale == "fa" else "ArrowRight")
                expect(tabs.nth(1)).to_be_focused()
                expect(tabs.first).to_have_attribute("aria-selected", "true")
                expect(mirror).to_have_value(source + "\n\nMARKER_A")
                page.keyboard.press("Enter")
                expect(mirror).to_have_value(base_b)
                expect(tabs.nth(1)).to_have_attribute("aria-selected", "true")
                expect(editor).to_be_focused()
                tabs.nth(1).focus()
                page.keyboard.press("Home")
                expect(tabs.first).to_be_focused()
                page.keyboard.press("Enter")
                expect(mirror).to_have_value(source + "\n\nMARKER_A")

                yaml = "---\ntitle: >-\n  A long\n  title\nauthor:\n  name: Jane\ncustom:\n  keep: true\n---\n\n# Body\n"
                editor.click()
                page.keyboard.press("Control+a")
                page.keyboard.insert_text(yaml)
                page.locator("#workspace-layout-button").click()
                page.locator("#workspace-toggle-sidebar").click()
                page.keyboard.press("Escape")
                page.locator('[data-sidebar="frontmatter"]').click()
                title = page.locator('#frontmatter-form [name="title"]')
                expect(title).to_have_value("A long title")
                expect(page.locator('#frontmatter-form [name="author"]')).to_be_disabled()
                apply_metadata = page.locator("#metadata-apply")
                expect(apply_metadata).to_be_disabled()
                expect(mirror).to_have_value(yaml)
                title.fill("New title")
                expect(apply_metadata).to_be_enabled()
                apply_metadata.click()
                expect(mirror).to_have_value(
                    yaml.replace("title: >-\n  A long\n  title", 'title: "New title"')
                )

                shell = page.evaluate("""() => ({
                    scroll: document.scrollingElement.scrollTop,
                    top: document.querySelector('.editor-header').getBoundingClientRect().top,
                    overflow: document.documentElement.scrollHeight > window.innerHeight
                })""")
                if errors or shell["scroll"] != 0 or shell["top"] < 0 or shell["overflow"]:
                    raise RuntimeError(f"{locale}/{theme}: errors={errors}, shell={shell}")
                results.append({"locale": locale, "theme": theme, "status": "passed"})
                context.close()
        browser.close()
    results.append(run_delayed_image_scope_audit(dist))
    results.append(run_tab_overflow_audit(dist))
    results.append(run_local_markdown_link_audit(dist))
    report = {"status": "passed", "scenarios": results}
    (output / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def run_delayed_image_scope_audit(dist: Path) -> dict[str, object]:
    """A pending native scope grant must never change the owner of visible text."""
    with serve(dist) as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 900})
        page = context.new_page()
        page.add_init_script(INIT_SCRIPT)
        page.add_init_script(r"""
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete: true, viewMode: 'source'
            }));
            const baseInvoke = globalThis.__TAURI__.core.invoke;
            globalThis.__pickedFiles = ['/fixtures/document-b.md'];
            globalThis.__scopeBlocked = true;
            globalThis.__scopeResolvers = [];
            globalThis.__TAURI__.core.invoke = async (command, args = {}) => {
                if (command === 'pick_markdown_files') return globalThis.__pickedFiles;
                if (command === 'allow_document_images' && globalThis.__scopeBlocked) {
                    return new Promise(resolve => globalThis.__scopeResolvers.push(resolve));
                }
                if (command === 'sidecar_request' && args.method === 'document.read') {
                    const path = args.params.path;
                    const name = path.includes('multi-c') ? 'C' : path.includes('multi-d') ? 'D' : 'B';
                    return {path, content: `# Document ${name}\n`,
                        revision: 'fixture-b', kind: 'markdown', read_only: false};
                }
                return baseInvoke(command, args);
            };
        """)
        page.goto(url, wait_until="networkidle")
        create_article(page)
        editor = page.locator(".cm-content")
        mirror = page.locator("#markdown-editor")
        editor.click()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text("# Document A\n")
        open_files_from_editor(page)
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        expect(mirror).to_have_value("# Document A\n")
        editor.click()
        page.keyboard.press("Control+End")
        page.keyboard.insert_text("EDIT_A_WHILE_B_OPENS")
        edited_a = "# Document A\nEDIT_A_WHILE_B_OPENS"
        page.evaluate("""() => {
            globalThis.__scopeBlocked = false;
            globalThis.__scopeResolvers.splice(0).forEach(resolve => resolve(null));
        }""")
        expect(mirror).to_have_value("# Document B\n")
        page.locator(".tab-activate").first.click()
        expect(mirror).to_have_value(edited_a)

        # A newer tab activation takes precedence over the earlier grant.
        page.evaluate("globalThis.__scopeBlocked = true")
        page.locator(".tab-activate").last.click()
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        page.locator(".tab-activate").first.focus()
        page.keyboard.press("Enter")
        page.evaluate("""() => {
            globalThis.__scopeBlocked = false;
            globalThis.__scopeResolvers.splice(0).forEach(resolve => resolve(null));
        }""")
        expect(mirror).to_have_value(edited_a)
        expect(page.locator(".tab-activate").first).to_have_attribute("aria-selected", "true")

        # Several paths must become visible as one completed activation. The
        # first ready grant cannot transfer ownership during the next grant.
        page.evaluate("""() => {
            globalThis.__pickedFiles = ['/fixtures/multi-c.md', '/fixtures/multi-d.md'];
            globalThis.__scopeBlocked = true;
        }""")
        open_files_from_editor(page)
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        editor.click()
        page.keyboard.press("Control+End")
        page.keyboard.insert_text("_DURING_C")
        page.evaluate("globalThis.__scopeResolvers.shift()(null)")
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        expect(mirror).to_have_value(edited_a + "_DURING_C")
        editor.click()
        page.keyboard.press("Control+End")
        page.keyboard.insert_text("_DURING_D")
        page.evaluate("""() => {
            globalThis.__scopeBlocked = false;
            globalThis.__scopeResolvers.splice(0).forEach(resolve => resolve(null));
        }""")
        expect(mirror).to_have_value("# Document D\n")
        expect(page.locator(".document-tab")).to_have_count(4)
        page.locator(".tab-activate").nth(2).click()
        expect(mirror).to_have_value("# Document C\n")
        page.locator(".tab-activate").first.click()
        edited_a += "_DURING_C_DURING_D"
        expect(mirror).to_have_value(edited_a)

        # Closing an inactive target while its activation is suspended must
        # keep the currently visible document and discard the pending intent.
        page.evaluate("globalThis.__scopeBlocked = true")
        page.locator(".tab-activate").last.click()
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        # An inactive tab shows its close button on hover.
        page.locator(".document-tab").last.hover()
        page.locator(".document-tab").last.locator(".tab-close").click()
        page.evaluate("""() => {
            globalThis.__scopeBlocked = false;
            globalThis.__scopeResolvers.splice(0).forEach(resolve => resolve(null));
        }""")
        expect(page.locator(".document-tab")).to_have_count(3)
        expect(page.locator(".tab-activate").first).to_have_attribute("aria-selected", "true")
        expect(mirror).to_have_value(edited_a)

        page.evaluate("globalThis.__scopeBlocked = true")
        page.locator(".tab-activate").nth(1).click()
        page.wait_for_function("() => globalThis.__scopeResolvers.length > 0")
        # A new tab supersedes the suspended activation. Its late grant must
        # leave the new tab selected until the user chooses a document type.
        page.locator("#tab-new-document").click()
        page.evaluate("""() => {
            globalThis.__scopeBlocked = false;
            globalThis.__scopeResolvers.splice(0).forEach(resolve => resolve(null));
        }""")
        expect(page.locator("#new-tab-page")).to_be_visible()
        expect(page.locator("#document-tab-new")).to_have_attribute("aria-selected", "true")
        create_article(page)
        expect(page.locator(".document-tab")).to_have_count(4)
        expect(page.locator(".tab-activate").last).to_have_attribute("aria-selected", "true")
        expect(mirror).to_have_value("")
        # A confirmed file open can finish in the background. Closing the last
        # document invalidates its activation and keeps the new tab selected.
        pending_context = browser.new_context(viewport={"width": 1280, "height": 900})
        pending_page = pending_context.new_page()
        pending_page.add_init_script(INIT_SCRIPT)
        pending_page.add_init_script("""
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete: true, viewMode: 'source'
            }));
            const baseInvoke = globalThis.__TAURI__.core.invoke;
            globalThis.__pendingRead = null;
            globalThis.__TAURI__.core.invoke = async (command, args = {}) => {
                if (command === 'pick_markdown_files') return ['/fixtures/late.md'];
                if (command === 'sidecar_request' && args.method === 'document.read') {
                    return new Promise(resolve => { globalThis.__pendingRead = resolve; });
                }
                return baseInvoke(command, args);
            };
        """)
        pending_page.goto(url, wait_until="networkidle")
        create_article(pending_page)
        open_files_from_editor(pending_page)
        pending_page.wait_for_function("() => typeof globalThis.__pendingRead === 'function'")
        pending_page.locator(".document-tab.active .tab-close").click()
        expect(pending_page.locator("#new-tab-page")).to_be_visible()
        pending_page.evaluate(r"""() => globalThis.__pendingRead({
            path: '/fixtures/late.md', content: '# Late document\n',
            revision: 'late', kind: 'markdown', read_only: false
        })""")
        late = pending_page.get_by_role("tab", name="late.md", exact=False)
        expect(late).to_have_attribute("aria-selected", "false")
        expect(pending_page.locator(".document-tab")).to_have_count(2)
        expect(pending_page.locator("#new-tab-page")).to_be_visible()
        expect(pending_page.locator("#document-tab-new")).to_have_attribute("aria-selected", "true")
        late.click()
        expect(pending_page.locator("#markdown-editor")).to_have_value("# Late document\n")
        pending_context.close()
        context.close()
        browser.close()
    return {"scenario": "delayed-native-image-scope", "status": "passed"}


def run_tab_overflow_audit(dist: Path) -> dict[str, object]:
    """Keyboard navigation keeps the focused tab visible in either direction."""
    with serve(dist) as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        for locale in ("en", "fa"):
            context = browser.new_context(viewport={"width": 720, "height": 800})
            page = context.new_page()
            page.add_init_script(INIT_SCRIPT)
            page.add_init_script(
                f"localStorage.setItem('mardas.desktop.locale', {json.dumps(locale)});"
                "localStorage.setItem('mardas.desktop.preferences.v1', "
                "JSON.stringify({onboardingComplete: true, viewMode: 'source'}));"
            )
            page.goto(url, wait_until="networkidle")
            create_article(page)
            for _ in range(8):
                page.keyboard.press("Control+n")
            expect(page.locator(".document-tab")).to_have_count(9)
            tabs = page.locator("#document-tabs")
            assert tabs.evaluate("node => node.scrollWidth > node.clientWidth")
            page.wait_for_function("""() => {
                const tab = document.querySelector('.document-tab.active').getBoundingClientRect();
                const strip = document.querySelector('#document-tabs').getBoundingClientRect();
                return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
            }""")
            page.set_viewport_size({"width": 600, "height": 800})
            page.wait_for_function("""() => {
                const tab = document.querySelector('.document-tab.active').getBoundingClientRect();
                const strip = document.querySelector('#document-tabs').getBoundingClientRect();
                return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
            }""")
            page.locator(".tab-activate[aria-selected='true']").focus()
            for key, position in (("Home", "first"), ("End", "last"), ("Home", "first")):
                page.keyboard.press(key)
                expect(getattr(page.locator(".tab-activate"), position)).to_be_focused()
                page.wait_for_function("""() => {
                    const focused = document.activeElement;
                    const container = document.querySelector('#document-tabs');
                    if (!focused?.matches('.tab-activate')) return false;
                    const tab = focused.getBoundingClientRect();
                    const strip = container.getBoundingClientRect();
                    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
                }""")
            context.close()
        browser.close()
    return {"scenario": "overflowing-document-tabs", "status": "passed"}


def run_local_markdown_link_audit(dist: Path) -> dict[str, object]:
    """An editor link opens its file and heading without navigating the WebView."""
    with serve(dist) as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1100, "height": 760})
        page = context.new_page()
        page.add_init_script(INIT_SCRIPT)
        page.add_init_script(r"""
            localStorage.setItem('mardas.desktop.preferences.v1', JSON.stringify({
                onboardingComplete: true, viewMode: 'source', autoPreview: false
            }));
            const baseInvoke = globalThis.__TAURI__.core.invoke;
            globalThis.__TAURI__.core.invoke = async (command, args = {}) => {
                if (command === 'take_launch_files') return ['/fixtures/first.md'];
                if (command === 'sidecar_request') {
                    const path = args.params?.path || args.params?.input_path;
                    if (args.method === 'document.read') return {
                        path, content: path.endsWith('next.md')
                            ? 'Intro\n'.repeat(149) + '# Destination\n'
                            : '# First\n\n[Next chapter](next.md#destination)\n\n[Image](image.png)\n',
                        revision: 'fixture', kind: 'markdown', read_only: false
                    };
                    if (args.method === 'preview.document_text') {
                        return {
                            body_html: '<p>Intro</p>'.repeat(149) + '<h1 id="destination">Destination</h1>',
                            source_map: [{id: 'destination', line: 150, level: 1}],
                            diagnostics: []
                        };
                    }
                    if (args.method === 'document.resolve_markdown_link') {
                        globalThis.__resolvedLink = args.params;
                        return {path: '/fixtures/next.md', relative_path: null, fragment: 'destination'};
                    }
                }
                return baseInvoke(command, args);
            };
        """)
        page.goto(url, wait_until="networkidle")

        def open_link_menu(label: str) -> None:
            line = page.locator(".cm-line", has_text=label)
            expect(line).to_be_visible()
            point = line.evaluate("""node => {
                const range = document.createRange();
                range.selectNodeContents(node);
                const rect = [...range.getClientRects()].find(r => r.width > 20 && r.width < node.offsetWidth);
                return {x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2};
            }""")
            page.mouse.click(point["x"], point["y"], button="right")

        follow = page.locator('[data-context-action="followLink"]')
        open_link_menu("Image")
        expect(follow).not_to_be_visible()
        page.keyboard.press("Escape")
        open_link_menu("Next chapter")
        expect(follow).to_be_enabled()
        follow.focus()
        page.keyboard.press("Enter")
        expect(page.locator("#editor-title")).to_contain_text("next.md")
        expect(page.locator(".document-tab")).to_have_count(2)
        expect(page.locator(".cm-line", has_text="Destination")).to_be_in_viewport()
        expect(page.locator(".cm-activeLine")).to_contain_text("Destination")
        assert page.evaluate("globalThis.__resolvedLink.href") == "next.md#destination"
        assert not page.evaluate("location.pathname.endsWith('next.md')")
        context.close()
        browser.close()
    return {"scenario": "local-markdown-link-and-heading", "status": "passed"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DEFAULT_DIST)
    parser.add_argument("--output-dir", type=Path, default=Path("build/desktop-document-audit"))
    args = parser.parse_args()
    print(json.dumps(run_audit(args.dist, args.output_dir), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
