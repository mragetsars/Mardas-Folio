"""Real application composition with only the native bridge substituted."""

import json

import pytest
from playwright.sync_api import expect

BRIDGE = r"""
localStorage.setItem("mardas.desktop.preferences.v1", JSON.stringify({
  onboardingComplete: true, viewMode: "source", autoPreview: false
}));
globalThis.calls = [];
let library = JSON.parse(sessionStorage.getItem("legacy-book-library") || "null") ||
  {revision: 0, items: []};
globalThis.project = {
  path: "/fixtures/book", name: "کتاب Sample", config: "mardas.toml", config_sha256: "config-v1",
  files: [{path: "one.md", kind: "markdown"}],
  book: {title: "کتاب Sample", output: "dist/book.pdf", chapter_count: 1,
    chapters: [{path: "one.md", title: "فصل One"}]}
};
globalThis.__TAURI__ = {
  core: {invoke: async (command, args = {}) => {
    calls.push({command, ...args});
    if (command === "take_launch_files") return [];
    if (command === "updater_status") return {configured: true, current_version: "2.1.0"};
    if (command === "updater_check") {
      if (globalThis.holdUpdateCheck)
        await new Promise(resolve => {globalThis.releaseUpdateCheck = resolve;});
      return {available: true, version: "2.1.1"};
    }
    if (command === "updater_install" && globalThis.holdUpdateInstall)
      return new Promise(resolve => {globalThis.releaseUpdateInstall = resolve;});
    if (command === "pick_project_directory") {
      if (globalThis.holdBookParent) {
        globalThis.holdBookParent = false;
        return new Promise(resolve => {globalThis.finishBookParent = resolve;});
      }
      return globalThis.selectedProject || "/fixtures";
    }
    if (command === "pick_publication_source") return globalThis.selectedPublication || null;
    if (command === "pick_pdf_output") return "/fixtures/book/dist/whole-book.pdf";
    if (command === "sidecar_cancel") return {cancel_requested: true};
    if (command !== "sidecar_request") return null;
    switch (args.method) {
      case "system.health": return {engine_version: "test", runtime: {platform: "browser"}};
      case "system.capabilities": return {methods: ["document.assets", "bibliography.index"]};
      case "library.read": return library;
      case "library.write":
        library = {revision: library.revision + 1, items: args.params.items};
        return {revision: library.revision};
      case "book.create":
        if (globalThis.holdCreation) await new Promise(resolve => {globalThis.finishCreation = resolve;});
        if (globalThis.bookCreations) {
          await new Promise(resolve => {globalThis.bookCreations[args.params.folder_name] = resolve;});
        }
        return project;
      case "project.refresh":
        if (globalThis.holdBookRefresh) {
          globalThis.holdBookRefresh = false;
          await new Promise(resolve => {globalThis.releaseBookRefresh = resolve;});
        }
        return {project};
      case "project.open":
        if (globalThis.holdProjectOpen) {
          globalThis.holdProjectOpen = false;
          await new Promise(resolve => {globalThis.releaseProjectOpen = resolve;});
          return {project: {...project, path: args.params.path, name: "Replacement"}};
        }
        return {project};
      case "book.add_chapter":
      case "book.duplicate_chapter": {
        if (globalThis.holdChapter) {
          globalThis.holdChapter = false;
          await new Promise(resolve => {globalThis.finishChapter = resolve;});
        }
        const count = project.book.chapter_count + 1;
        const chapter = {path: "chapter-" + count + ".md", title: args.params.title};
        project = {
          ...project, config_sha256: "config-v" + count,
          files: [...project.files, {path: chapter.path, kind: "markdown"}],
          book: {...project.book, chapter_count: count, chapters: [...project.book.chapters, chapter]},
        };
        return {...project, created_chapter: chapter};
      }
      case "document.read":
        return {path: args.params.path, kind: "markdown", content: "# Standalone", revision: "solo"};
      case "project.read":
        if (args.params.relative_path !== "one.md") {
          const chapter = project.book.chapters.find(({path}) => path === args.params.relative_path);
          return {
            absolute_path: project.path + "/" + chapter.path, path: chapter.path, kind: "markdown",
            content: "# " + chapter.title, revision: "chapter", sha256: chapter.path,
          };
        }
        return {
          absolute_path: project.path + "/one.md", path: "one.md", kind: "markdown",
          content: "# فصل One\\n\\nEnglish and فارسی\\n", revision: "r1", sha256: "first"
        };
      case "project.search":
        if (globalThis.holdSearch) {
          await new Promise(resolve => {globalThis.finishSearch = resolve;});
          globalThis.holdSearch = false;
        }
        return {matches: [{path: "one.md", line: 3, column: 1, preview: args.params.query}],
          truncated: true, truncated_lines: 1, regex_line_limit: 2000};
      case "book.export":
        return {output_path: args.params.output_path, pages: 2};
      case "render.document":
        return {output_path: args.params.output_path, pages: 1};
      case "book.preview":
        if (globalThis.holdReview) {
          globalThis.holdReview = false;
          await new Promise(resolve => {globalThis.finishReview = resolve;});
          return {html: '<article class="md2pdf-article"><p>Old review</p></article>'};
        }
        if (args.params.project_path === "/fixtures/replacement")
          return {html: '<article class="md2pdf-article"><p>Replacement chapters</p></article>'};
        return {html: '<html lang="fa" dir="rtl"><head><style>body{display:none}</style></head><body dir="rtl"><article class="md2pdf-article"><section class="md2pdf-cover">COVER_ONLY</section><div class="md2pdf-watermark">WATERMARK_ONLY</div><a href="#one">فهرست</a><h1 id="one">فصل One</h1><p>Book review متن</p><script>window.previewExecuted=true</script></article></body></html>'};
      case "bibliography.index":
        if (globalThis.bibliographyProblem) {
          return {entries: [{key: 'active', title: 'Book reference'}],
            diagnostics: [{code: 'MARDAS-E701', severity: 'error', message: 'Project bibliography cannot be read'}]};
        }
        if (globalThis.releaseBibliography && args.params.query) {
          const key = args.params.query;
          await new Promise(resolve => { globalThis.releaseBibliography[key] = resolve; });
          return {entries: [{key, title: 'Result ' + key}], diagnostics: []};
        }
        return {entries: [], diagnostics: []};
      case "document.assets": return {assets: []};
      case "validate.document_text": return {valid: true, diagnostics: []};
      case "preview.document_text": return {body_html: "<h1>فصل One</h1>", diagnostics: []};
      default: return {};
    }
  }},
  event: {listen: async (name, handler) => {
    (globalThis.nativeEvents ??= {})[name] = handler;
    return () => { delete globalThis.nativeEvents[name]; };
  }}
};
"""


@pytest.fixture(params=["en", "fa"])
def book_page(component_browser, frontend_url, request):
    context = component_browser.new_context(viewport={"width": 1440, "height": 960})
    errors = []
    try:
        page = context.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(
            "localStorage.setItem('mardas.desktop.locale', "
            + json.dumps(request.param)
            + ");"
            + BRIDGE
        )
        page.goto(frontend_url, wait_until="networkidle")
        expect(page.locator("#engine-state")).to_have_attribute("data-state", "ready")
        yield page, request.param
        assert not errors, errors
    finally:
        context.close()


def open_book_form(page):
    page.locator("#shelf-add").press("ArrowDown")
    page.get_by_role("menuitem").filter(has=page.locator('.library-mini[data-type="book"]')).click()


def fill_book_form(page):
    open_book_form(page)
    expect(page.locator("#book-project-title-input")).to_be_focused()
    page.locator("#book-project-title-input").fill("کتاب Sample")
    expect(page.locator("#book-project-folder-input")).to_have_value("کتاب-sample")
    page.locator("#book-project-folder-input").fill("my-book")
    page.locator("#book-project-title-input").fill("کتاب Sample Updated")
    expect(page.locator("#book-project-folder-input")).to_have_value("my-book")
    page.locator("#choose-book-parent").click()


def submit_book_and_open_card(page):
    page.locator("#book-project-form button[type=submit]").click()
    expect(page.locator("#book-project-modal")).to_be_hidden()
    expect(page.locator("body")).to_have_attribute("data-view", "library")
    assert not page.evaluate("calls.some(call => call.method === 'project.read')")
    page.locator('[data-type="book"] .library-open').click()


def test_onboarding_keeps_keyboard_focus_and_runs_the_latest_intent(book_page):
    page, locale = book_page
    page.locator("#settings-button").click()
    page.locator('[aria-controls="settings-language"]').click()
    page.locator("#restart-onboarding").click()
    tour = page.locator("#onboarding-modal")
    book = tour.locator('[data-onboarding-action="book"]')
    document = tour.locator('[data-onboarding-action="document"]')
    next_step = tour.locator("#onboarding-next")
    back = tour.locator("#onboarding-back")

    expect(document).to_be_focused()
    book.focus()
    book.press("Enter")
    expect(next_step).to_be_focused()
    expect(tour.locator('[data-onboarding-step="1"]')).to_be_visible()
    expect(tour).to_have_accessible_name(
        "فایل‌هایت امن می‌مانند" if locale == "fa" else "Your files stay protected"
    )

    back.focus()
    back.press("Enter")
    expect(book).to_be_focused()
    expect(tour.locator('[data-onboarding-step="0"]')).to_be_visible()
    document.focus()
    document.press("Enter")
    next_step.press("Enter")
    expect(next_step).to_have_text("ساخت سند" if locale == "fa" else "Create document")
    expect(tour.locator("#onboarding-intent-title")).to_have_text(
        "سند جدید" if locale == "fa" else "New document"
    )
    next_step.press("Enter")

    expect(tour).to_be_hidden()
    expect(page.locator("#book-project-modal")).to_be_hidden()
    expect(page.locator("body")).to_have_attribute("data-view", "workspace")
    expect(page.locator("#document-tabs .document-tab[data-document-id]")).to_have_count(1)
    expect(page.locator(".cm-content")).to_be_focused()
    assert page.evaluate(
        "JSON.parse(localStorage.getItem('mardas.desktop.preferences.v1')).onboardingComplete"
    )

    settings = page.locator("#settings-button")
    settings.click()
    page.locator('[aria-controls="settings-language"]').click()
    page.locator("#restart-onboarding").click()
    book.click()
    next_step.press("Enter")
    next_step.press("Enter")
    expect(page.locator("#book-project-title-input")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#book-project-modal")).to_be_hidden()
    expect(settings).to_be_focused()


def test_book_creation_and_review_preserve_editor_focus_and_publication_scope(book_page):
    page, locale = book_page
    fill_book_form(page)
    expect(page.locator("#book-project-language")).to_have_value(
        "fa-IR" if locale == "fa" else "en-US"
    )
    expect(page.locator("#book-project-direction")).to_have_value(
        "rtl" if locale == "fa" else "ltr"
    )
    submit_book_and_open_card(page)
    expect(page.locator("#markdown-editor")).to_have_value("# فصل One\\n\\nEnglish and فارسی\\n")
    before = page.locator("#markdown-editor").input_value()
    mode = page.locator("#workspace-view").get_attribute("data-view-mode")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    expect(page.locator("#workspace-export")).to_have_text(
        "خروجی PDF فصل" if locale == "fa" else "Export chapter as PDF"
    )
    expect(page.locator("#book-export")).to_have_text(
        "خروجی کل کتاب" if locale == "fa" else "Export whole book"
    )
    page.locator("#book-preview").click()
    review = page.locator("#book-review-document")
    expect(page.locator("#book-review-modal")).to_be_visible()
    expect(page.locator("#close-book-review")).to_be_focused()
    expect(review).to_have_attribute("dir", "rtl")
    expect(review).to_have_attribute("lang", "fa")
    expect(review).to_contain_text("Book review متن")
    expect(review.locator("script,style,.md2pdf-cover,.md2pdf-watermark")).to_have_count(0)
    expect(review.locator("a")).to_have_attribute("href", "#book-review-one")
    expect(review.locator("#book-review-one")).to_have_text("فصل One")
    assert page.evaluate("window.previewExecuted || false") is False
    assert page.locator("body").evaluate("el => getComputedStyle(el).display") != "none"
    assert page.locator("#workspace-view").get_attribute("data-view-mode") == mode
    page.keyboard.press("Escape")
    expect(page.locator("#book-review-modal")).to_be_hidden()
    expect(page.locator("#book-preview")).to_be_focused()
    expect(review).to_be_empty()
    expect(page.locator("#markdown-editor")).to_have_value(before)
    page.locator("#close-book-project").click()
    expect(page.locator("#navigator-project-section")).to_be_hidden()
    expect(page.locator("#markdown-editor")).to_have_value(before)
    created = page.evaluate("calls.find(call => call.method === 'book.create').params")
    assert created == {
        "parent_path": "/fixtures",
        "folder_name": "my-book",
        "title": "کتاب Sample Updated",
        "language": "fa-IR" if locale == "fa" else "en-US",
        "direction": "rtl" if locale == "fa" else "ltr",
    }


@pytest.mark.parametrize("suffix", ["mdown", "mkd"])
def test_project_markdown_can_be_read_and_published_with_its_book(book_page, suffix):
    page, _ = book_page
    page.evaluate(
        """suffix => {
            const path = "chapter." + suffix;
            project.files = [{path, kind: "markdown"}];
            project.book.chapters = [{path, title: "Legacy chapter"}];
            window.selectedPublication = project.path + "/" + path;
        }""",
        suffix,
    )
    fill_book_form(page)
    submit_book_and_open_card(page)
    expect(page.locator("#editor-path")).to_have_attribute(
        "title", f"/fixtures/book/chapter.{suffix}"
    )
    expect(page.locator("#markdown-editor")).to_have_value("# Legacy chapter")

    export = page.locator("#workspace-export")
    expect(export).to_be_disabled(timeout=2000)
    assert ".md" in export.get_attribute("title")
    page.locator("#workspace-export-formats").click()
    for format_name in ("pdf", "html", "latex"):
        expect(
            page.locator(f'#workspace-export-menu [data-export-format="{format_name}"]')
        ).to_be_disabled()
    expect(page.locator('#workspace-export-menu [data-export-format="markdown"]')).to_be_enabled()
    page.keyboard.press("Escape")

    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    expect(page.locator("#book-export")).to_be_enabled()
    page.locator("#book-preview").click()
    expect(page.locator("#book-review-modal")).to_be_visible()
    page.keyboard.press("Escape")
    page.locator('.area-nav [data-area="export"]').click()
    page.locator("#choose-source").click()
    feedback = page.locator("#export-feedback")
    expect(feedback).to_have_attribute("data-state", "error")
    expect(feedback).to_contain_text(".md")
    expect(page.locator("#source-path")).to_have_value("")
    assert (
        page.evaluate(
            "calls.filter(call => /^(?:preview\\.document_|preview\\.pdf|render\\.document)/.test(call.method)).length"
        )
        == 0
    )


def test_book_folder_picker_cannot_overwrite_a_reopened_form(book_page):
    page, _ = book_page
    page.evaluate("window.holdBookParent = true")
    open_book_form(page)
    page.locator("#choose-book-parent").click()
    page.wait_for_function("() => typeof finishBookParent === 'function'")
    page.keyboard.press("Escape")
    expect(page.locator("#book-project-modal")).to_be_hidden()

    page.evaluate("window.selectedProject = '/fixtures/fresh'")
    fill_book_form(page)
    parent = page.locator("#book-project-parent-input")
    expect(parent).to_have_value("/fixtures/fresh")
    page.evaluate("() => finishBookParent('/fixtures/obsolete')")
    page.evaluate("() => new Promise(requestAnimationFrame)")
    expect(parent).to_have_value("/fixtures/fresh")
    submit_book_and_open_card(page)
    assert (
        page.evaluate("calls.find(call => call.method === 'book.create').params.parent_path")
        == "/fixtures/fresh"
    )


def test_book_creation_submissions_are_owned_by_the_form_that_started_them(book_page):
    page, _ = book_page
    page.evaluate("window.bookCreations = {}")
    fill_book_form(page)
    submit = page.locator("#book-project-form button[type=submit]")
    submit.click()
    page.wait_for_function("() => typeof bookCreations['my-book'] === 'function'")
    page.locator("#book-project-form").evaluate("(form) => form.requestSubmit()")
    assert page.evaluate("calls.filter(call => call.method === 'book.create').length") == 1

    page.keyboard.press("Escape")
    expect(page.locator("#book-project-modal")).to_be_hidden()
    fill_book_form(page)
    page.locator("#book-project-folder-input").fill("second-book")
    expect(submit).to_be_enabled()
    submit.click()
    expect(submit).to_be_disabled()
    page.evaluate("bookCreations['my-book']()")
    page.wait_for_function("() => typeof bookCreations['second-book'] === 'function'")
    expect(submit).to_be_disabled()
    expect(page.locator("#book-project-modal")).to_be_visible()
    page.evaluate("bookCreations['second-book']()")
    expect(page.locator("#book-project-modal")).to_be_hidden()
    assert page.evaluate(
        "calls.filter(call => call.method === 'book.create').map(call => call.params.folder_name)"
    ) == ["my-book", "second-book"]


def test_dismissed_creation_does_not_activate_a_late_project(book_page):
    page, _ = book_page
    page.evaluate("globalThis.holdCreation = true")
    fill_book_form(page)
    page.locator("#book-project-form button[type=submit]").click()
    page.wait_for_function("typeof finishCreation === 'function'")
    page.keyboard.press("Escape")
    expect(page.locator("#book-project-modal")).to_be_hidden()
    page.evaluate("finishCreation()")
    expect(page.locator("#book-project-form button[type=submit]")).to_be_enabled()
    expect(page.locator("#navigator-project-section")).to_be_hidden()
    assert page.evaluate("calls.some(call => call.method === 'project.read')") is False
    open_book_form(page)
    expect(page.locator("#book-project-title-input")).to_have_value("")
    expect(page.locator("#book-project-folder-input")).to_have_value("")


def test_dismissed_chapter_submit_does_not_close_a_new_dialog_or_take_focus(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    editor_path = page.locator("#editor-path")
    expect(editor_path).to_have_attribute("title", "/fixtures/book/one.md")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    page.evaluate("window.holdChapter = true")
    page.locator("#book-add-chapter").click()
    title = page.locator("#chapter-title-input")
    modal = page.locator("#chapter-modal")
    submit = modal.locator('button[type="submit"]')
    title.fill("First committed chapter")
    submit.click()
    page.wait_for_function("() => typeof window.finishChapter === 'function'")
    page.keyboard.press("Escape")
    expect(modal).to_be_hidden()

    first_chapter = page.locator('.book-chapter-row[data-path="one.md"]')
    first_chapter.hover()
    first_chapter.locator('[data-action="duplicate"]').click()
    title.fill("Copy still being edited")
    page.evaluate("window.finishChapter()")
    expect(page.locator("#book-chapter-count")).to_have_text("2")
    expect(modal).to_be_visible(timeout=2000)
    expect(title).to_have_value("Copy still being edited")
    expect(title).to_be_focused()
    expect(editor_path).to_have_attribute("title", "/fixtures/book/one.md")
    assert page.evaluate(
        "calls.filter(call => call.method === 'project.read').map(call => call.params.relative_path)"
    ) == ["one.md"]

    submit.click()
    expect(modal).to_be_hidden()
    expect(editor_path).to_have_attribute("title", "/fixtures/book/chapter-3.md")
    assert page.evaluate("calls.find(call => call.method === 'book.duplicate_chapter').params") == {
        "project_path": "/fixtures/book",
        "relative_path": "one.md",
        "title": "Copy still being edited",
        "expected_config_sha256": "config-v2",
    }


def test_project_search_cancellation_rejects_late_results_and_keeps_navigation(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    expect(page.locator("#markdown-editor")).to_have_value("# فصل One\\n\\nEnglish and فارسی\\n")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="project"]').click()
    page.evaluate("globalThis.holdSearch = true")
    page.locator("#project-search-query").fill("OLD_RESULT")
    page.locator("#run-project-search").click()
    page.wait_for_function("typeof finishSearch === 'function'")
    expect(page.locator("#run-project-search")).to_have_attribute("data-state", "running")
    page.locator("#run-project-search").click()
    expect(page.locator("#run-project-search")).to_have_attribute("data-state", "idle")
    assert page.evaluate("calls.filter(call => call.command === 'sidecar_cancel').length") == 1
    page.locator("#project-search-query").fill("English فارسی")
    page.locator("#project-search-regex").check()
    page.locator("#project-search-case").check()
    page.locator("#run-project-search").click()
    page.evaluate("finishSearch()")
    results = page.locator("#project-search-results")
    expect(results.locator(".match-preview")).to_have_text("English فارسی")
    expect(results).not_to_contain_text("OLD_RESULT")
    expect(results.locator(".search-limit-notice")).to_have_count(2)
    expect(page.locator("#run-project-search")).to_have_attribute("data-state", "idle")
    request = page.evaluate("calls.filter(call => call.method === 'project.search').at(-1).params")
    assert request == {
        "project_path": "/fixtures/book",
        "query": "English فارسی",
        "regex": True,
        "case_sensitive": True,
        "max_results": 200,
    }
    results.locator("button").click()
    expect(page.locator("#markdown-editor")).to_have_value("# فصل One\\n\\nEnglish and فارسی\\n")
    expect(page.locator(".cm-content")).to_be_focused()


def test_project_search_notices_follow_interface_language(book_page):
    page, locale = book_page
    other_locale = "fa" if locale == "en" else "en"
    fill_book_form(page)
    submit_book_and_open_card(page)
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="project"]').click()

    def change_language(value):
        page.locator("#app-utilities > summary").click()
        page.locator("#settings-button").click()
        page.locator('[aria-controls="settings-language"]').click()
        page.locator("#setting-locale").select_option(value)
        page.locator("#settings-form button[type=submit]").click()
        expect(page.locator("html")).to_have_attribute("lang", value)

    result_label = {"en": "Only the first results are shown", "fa": "فقط نخستین نتایج"}
    regex_label = {"en": "Regex character limit per line", "fa": "حد بررسی عبارت منظم"}
    no_results = {"en": "No matches found", "fa": "نتیجه‌ای پیدا نشد"}
    query = page.locator("#project-search-query")
    button = page.locator("#run-project-search")
    results = page.locator("#project-search-results")
    notices = results.locator(".search-limit-notice")

    query.fill("English فارسی")
    page.locator("#project-search-regex").check()
    button.click()
    expect(notices.first).to_contain_text(result_label[locale])
    expect(notices.last).to_contain_text(regex_label[locale])
    results.locator("button").evaluate("(row) => { window.originalSearchRow = row; }")

    change_language(other_locale)
    expect(notices.first).to_contain_text(result_label[other_locale])
    expect(notices.last).to_contain_text(regex_label[other_locale])
    expect(notices.last).to_contain_text("2000")
    expect(results.locator(".match-preview")).to_have_text("English فارسی")
    assert results.locator("button").evaluate("(row) => row === window.originalSearchRow")
    assert page.evaluate("calls.filter(call => call.method === 'project.search').length") == 1

    query.fill("")
    button.click()
    expect(results).to_have_text(no_results[other_locale])
    change_language(locale)
    expect(results).to_have_text(no_results[locale])
    assert page.evaluate("calls.filter(call => call.method === 'project.search').length") == 1


def test_bibliography_ignores_a_replaced_query_during_debounce(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="citations"]').click()
    page.evaluate("window.releaseBibliography = {}")
    query = page.locator("#citation-search")
    query.fill("older")
    page.wait_for_function("() => typeof releaseBibliography.older === 'function'")
    query.fill("current")
    page.evaluate("releaseBibliography.older()")
    page.wait_for_function("() => typeof releaseBibliography.current === 'function'")
    results = page.locator("#citation-list")
    expect(results).not_to_contain_text("Result older")
    page.evaluate("releaseBibliography.current()")
    expect(results).to_contain_text("Result current")


def test_detaching_project_clears_its_bibliography_diagnostics_and_keeps_draft(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    editor = page.locator("#markdown-editor")
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")
    page.locator(".cm-content").press("End")
    page.keyboard.insert_text(" — پیش‌نویس")
    content = editor.input_value()
    assert "پیش‌نویس" in content

    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.evaluate("window.bibliographyProblem = true")
    page.locator('[data-sidebar="citations"]').click()
    problems = page.locator("#problem-list")
    expect(problems).to_contain_text("Project bibliography cannot be read")
    expect(page.locator("#citation-list")).to_contain_text("Book reference")

    page.locator('[data-sidebar="book"]').click()
    page.locator("#close-book-project").click()
    expect(page.locator("#navigator-project-section")).to_be_hidden()
    expect(problems).not_to_contain_text("Project bibliography cannot be read")
    expect(page.locator("#citation-list")).not_to_contain_text("Book reference")
    expect(editor).to_have_value(content)
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")


def test_book_folder_with_a_trailing_separator_is_protected_while_a_chapter_is_open(book_page):
    page, locale = book_page
    page.evaluate(
        """() => sessionStorage.setItem('legacy-book-library', JSON.stringify({
          revision: 1, items: [{ id: 'legacy', path: '/fixtures/book/',
            type: 'book', title: 'Archived Book', appearance: {} }]
        }))"""
    )
    page.reload()
    card = page.locator('.library-item[data-type="book"]')
    card.locator(".library-open").click()
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    page.locator("#close-book-project").click()
    expect(page.locator("#navigator-project-section")).to_be_hidden()

    page.locator('.area-nav [data-area="library"]').click()
    card.locator(".library-open").hover()
    card.locator(".library-remove").click()
    dialog = page.locator(".library-remove-dialog")
    expect(dialog.locator(".library-source-path")).to_have_text("/fixtures/book/")
    dialog.locator(".modal-actions .danger").click()
    expect(dialog.locator("[role=alert]")).to_have_text(
        "Close the source document or book project before deleting it."
        if locale == "en"
        else "پیش از حذف، سند اصلی یا پروژهٔ باز کتاب را ببندید."
    )
    expect(dialog.locator(".library-source-path")).to_be_hidden()


def test_inspector_keyboard_navigation_skips_unavailable_project_tabs(book_page):
    page, locale = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    page.evaluate(
        """() => nativeEvents["desktop-open-files"]({payload: ["/fixtures/outside.md"]})"""
    )
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/outside.md")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()

    expect(page.locator("#sidebar-tab-project")).to_be_disabled()
    expect(page.locator("#sidebar-tab-book")).to_be_disabled()
    metadata = page.locator("#sidebar-tab-frontmatter")
    problems = page.locator("#sidebar-tab-problems")
    metadata.click()
    metadata.press("ArrowRight" if locale == "fa" else "ArrowLeft")
    expect(problems).to_be_focused()
    expect(problems).to_have_attribute("aria-selected", "true")
    expect(metadata).to_have_attribute("tabindex", "-1")
    problems.press("Home")
    expect(metadata).to_be_focused()
    expect(metadata).to_have_attribute("aria-selected", "true")
    expect(page.locator("#sidebar-panel-frontmatter")).to_have_attribute("aria-hidden", "false")
    metadata.press("End")
    expect(problems).to_be_focused()
    problems.press("ArrowDown")
    expect(metadata).to_be_focused()


def test_closing_project_discards_pending_book_review_before_opening_another(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    editor = page.locator("#markdown-editor")
    expect(editor).to_have_value("# فصل One\\n\\nEnglish and فارسی\\n")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    page.evaluate("window.holdReview = true")
    page.locator("#book-preview").click()
    page.wait_for_function("() => typeof window.finishReview === 'function'")
    page.locator("#close-book-project").click()
    expect(page.locator("#sidebar-open-project")).to_be_focused()
    expect(editor).to_have_value("# فصل One\\n\\nEnglish and فارسی\\n")
    assert page.evaluate("""() => {
      const review = calls.find(call => call.method === 'book.preview');
      return calls.some(call => call.command === 'sidecar_cancel' &&
                                call.request_id === review.request_id);
    }""")
    page.evaluate("""() => {
      window.selectedProject = '/fixtures/replacement';
      window.project = {
        ...window.project,
        path: window.selectedProject,
        name: 'Replacement',
        book: {...window.project.book, title: 'Replacement', chapter_count: 2},
      };
    }""")
    page.locator("#sidebar-open-project").click()
    page.evaluate("window.finishReview()")
    page.locator('[data-sidebar="book"]').click()
    expect(page.locator("#book-chapter-count")).to_have_text("2")
    modal = page.locator("#book-review-modal")
    expect(modal).to_be_hidden()
    page.locator("#book-preview").click()
    expect(modal).to_be_visible()
    expect(modal).to_contain_text("Replacement chapters")
    expect(modal).not_to_contain_text("Old review")
    page.keyboard.press("Escape")
    expect(modal).to_be_hidden()


def test_workspace_controls_fit_one_row_with_the_document_canvas(book_page):
    page, locale = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    editor = page.locator("#workspace-view")
    expect(page.locator(".view-modes")).to_be_visible()
    for name in ("files", "sidebar"):
        expect(editor).to_have_attribute(f"data-{name}-open", "false")
    # Book uses the common editor layout. Formatting starts open for a fresh
    # profile and can be collapsed independently of the three side panes.
    formatting = page.locator("#workspace-toggle-formatting")
    toolbar = page.locator("#format-bar")
    expect(editor).to_have_attribute("data-formatting-open", "true")
    expect(formatting).to_have_attribute("aria-expanded", "true")
    expect(toolbar).to_be_visible()
    page.locator("#workspace-layout-button").click()
    formatting.press("Space")
    page.keyboard.press("Escape")
    expect(editor).to_have_attribute("data-formatting-open", "false")
    expect(formatting).to_have_attribute("aria-expanded", "false")
    expect(toolbar).to_be_hidden()
    assert not page.evaluate(
        'JSON.parse(localStorage.getItem("mardas.desktop.workspace-layout.v2")).formattingOpen'
    )
    expect(page.locator("#preview-pane, #workspace-toggle-preview")).to_have_count(0)
    radios = page.locator(".view-modes button")
    for width in (1440, 840, 700):
        page.set_viewport_size({"width": width, "height": 760})
        first, second = [button.bounding_box() for button in radios.all()]
        assert first is not None and second is not None
        assert abs(first["y"] - second["y"]) <= 0.5
        assert abs(first["width"] - second["width"]) <= 0.5
        assert (first["x"] > second["x"]) == (locale == "fa")
    radios.nth(1).press("ArrowLeft" if locale == "en" else "ArrowRight")
    expect(radios.nth(0)).to_have_attribute("aria-checked", "true")
    expect(radios.nth(0)).to_be_focused()
    page.locator("#workspace-layout-button").click()
    page.locator("#workspace-reset-layout").click()
    expect(editor).to_have_attribute("data-formatting-open", "true")
    expect(toolbar).to_be_visible()


def test_book_and_studio_reveal_their_own_publication_results(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")
    page.locator('.area-nav [data-area="export"]').click()
    expect(page.locator("#output-path")).to_have_value("/fixtures/book/one.pdf")
    page.locator("#export-button").click()
    expect(page.locator("#export-result")).to_have_attribute("title", "/fixtures/book/one.pdf")

    page.locator('.area-nav [data-area="workspace"]').click()
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    page.locator("#book-export").click()
    page.locator("#export-format-pdf").click()
    book_result = "/fixtures/book/dist/whole-book.pdf"
    expect(page.locator("#book-output-result-path")).to_have_text(book_result)
    page.locator("#book-reveal-output").click()
    page.wait_for_function(
        "path => calls.some(call => call.command === 'reveal_path' && call.path === path)",
        arg=book_result,
    )

    page.locator('.area-nav [data-area="export"]').click()
    expect(page.locator("#export-result")).to_be_visible()
    page.locator("#reveal-pdf").click()
    assert page.evaluate(
        "calls.filter(call => call.command === 'reveal_path').map(call => call.path)"
    ) == [
        book_result,
        "/fixtures/book/one.pdf",
    ]


def test_update_waits_while_book_task_refreshes_project(book_page):
    page, locale = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="book"]').click()
    page.evaluate("window.holdBookRefresh = true")
    page.locator("#book-validate").click()
    page.wait_for_function("() => typeof releaseBookRefresh === 'function'")

    page.locator("#app-utilities > summary").click()
    page.locator("#settings-button").click()
    page.locator('[aria-controls="settings-updates"]').click()
    page.locator("#check-updates").click()
    install = page.locator("#install-update")
    expect(install).to_be_enabled()
    install.click()
    expect(page.locator("#toast-status")).to_have_text(
        "Finish or cancel the current operation before installing an update."
        if locale == "en"
        else "ابتدا عملیات جاری را تمام یا لغو کن، سپس بروزرسانی را نصب کن."
    )
    assert not page.evaluate("calls.some(call => call.command === 'updater_install')")
    page.evaluate("releaseBookRefresh()")
    page.wait_for_function("() => calls.some(call => call.method === 'book.validate')")
    expect(page.locator("#book-tools")).not_to_have_attribute("aria-busy", "true")
    install.click()
    page.wait_for_function("() => calls.some(call => call.command === 'updater_install')")


def test_update_check_and_install_progress_stay_current_after_language_change(book_page):
    page, locale = book_page
    new_locale = "fa" if locale == "en" else "en"
    checking = {"en": "Checking for updates", "fa": "در حال بررسی بروزرسانی"}
    page.evaluate("window.holdUpdateCheck = true; window.holdUpdateInstall = true")

    def open_settings(section):
        page.locator("#app-utilities > summary").click()
        page.locator("#settings-button").click()
        page.locator(f'[aria-controls="settings-{section}"]').click()

    page.keyboard.press("Control+Shift+P")
    page.locator("#command-query").fill("upgrade release")
    page.locator('[data-command-id="updates"]').click()
    check = page.locator("#check-updates")
    status = page.locator("#update-state")
    page.wait_for_function("() => typeof releaseUpdateCheck === 'function'")
    expect(status).to_have_text(checking[locale])
    page.keyboard.press("Escape")
    open_settings("language")
    page.locator("#setting-locale").select_option(new_locale)
    page.locator("#settings-form button[type=submit]").click()
    expect(page.locator("html")).to_have_attribute("lang", new_locale)
    open_settings("updates")
    expect(status).to_have_text(checking[new_locale])
    expect(check).to_be_disabled()
    assert page.evaluate("calls.filter(call => call.command === 'updater_check').length") == 1

    page.evaluate("releaseUpdateCheck()")
    expect(status).to_have_attribute("data-state", "available")
    page.locator("#install-update").click()
    page.wait_for_function("() => typeof releaseUpdateInstall === 'function'")
    bar = page.locator("#update-progress-bar")
    expect(bar).to_have_js_property("value", 0)

    def send_progress(version, chunk):
        page.evaluate(
            """([version, chunk]) => nativeEvents['desktop-update-progress']({
              payload: {event: 'progress', version, chunk_length: chunk, content_length: 10}
            })""",
            [version, chunk],
        )

    send_progress("2.0.0", 8)
    expect(bar).to_have_js_property("value", 0)
    send_progress("2.1.1", 3)
    expect(bar).to_have_js_property("value", 30)
    send_progress("2.0.0", 5)
    expect(bar).to_have_js_property("value", 30)
    page.evaluate("releaseUpdateInstall(true)")
    expect(page.locator("#update-progress")).to_be_hidden()


def test_replacing_project_abandons_search_started_during_project_load(book_page):
    page, _ = book_page
    fill_book_form(page)
    submit_book_and_open_card(page)
    expect(page.locator("#editor-path")).to_have_attribute("title", "/fixtures/book/one.md")
    if not page.locator("#author-sidebar").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-sidebar").click()
    page.locator('[data-sidebar="project"]').click()
    query = page.locator("#project-search-query")
    button = page.locator("#run-project-search")
    results = page.locator("#project-search-results")
    query.fill("EARLIER_RESULT")
    button.click()
    expect(results.locator(".match-preview")).to_have_text("EARLIER_RESULT")

    page.evaluate("""() => {
      window.selectedProject = "/fixtures/replacement";
      window.holdProjectOpen = true;
      window.holdSearch = true;
    }""")
    if not page.locator("#file-navigator").is_visible():
        page.locator("#workspace-layout-button").click()
        page.locator("#workspace-toggle-files").click()
    page.locator("#navigator-open-project").click()
    page.wait_for_function("() => typeof releaseProjectOpen === 'function'")
    query.fill("OLD_PROJECT_SEARCH")
    button.click()
    expect(button).to_have_attribute("data-state", "running")

    page.evaluate("releaseProjectOpen()")
    expect(page.locator("#project-name")).to_have_text("Replacement")
    expect(results.locator(".match-preview")).to_have_count(0, timeout=2000)
    expect(button).to_have_attribute("data-state", "idle")
    assert page.evaluate("""() => {
      const search = calls.find(call => call.method === "project.search" &&
        call.params.query === "OLD_PROJECT_SEARCH");
      return !search || calls.some(call => call.command === "sidecar_cancel" &&
        call.request_id === search.request_id);
    }""")

    page.evaluate("window.holdSearch = false; window.finishSearch?.()")
    query.fill("NEW_PROJECT_SEARCH")
    button.click()
    expect(results.locator(".match-preview")).to_have_text("NEW_PROJECT_SEARCH")
    assert (
        page.evaluate(
            "calls.filter(call => call.method === 'project.search').at(-1).params.project_path"
        )
        == "/fixtures/replacement"
    )
