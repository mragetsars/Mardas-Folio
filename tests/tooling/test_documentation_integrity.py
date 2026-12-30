from __future__ import annotations

import re
import struct
import xml.etree.ElementTree as ET
from pathlib import Path

import yaml
from bs4 import BeautifulSoup
from packaging.version import Version
from visual_qa import read_png

from mardas_folio import __version__
from mardas_folio.markdown import render_markdown_file
from tests._paths import ROOT

GUIDES = [
    ROOT / "docs/guides/GUIDE.en.md",
    ROOT / "docs/guides/GUIDE.fa.md",
]
VERSION_RE = re.compile(r"^## (\S+) - \d{4}-\d{2}-\d{2}$", re.MULTILINE)


def _front_matter(path: Path) -> dict[str, object]:
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---\n"), f"{path} must start with YAML front matter"
    end = text.find("\n---", 4)
    assert end != -1, f"{path} front matter must have a closing fence"
    raw = text[4:end]
    data = yaml.safe_load(raw)
    assert isinstance(data, dict), f"{path} front matter must parse as a YAML mapping"
    return data


def test_guides_start_with_valid_front_matter():
    for guide in GUIDES:
        metadata = _front_matter(guide)
        assert metadata.get("title")
        assert metadata.get("summary")
        assert metadata.get("version") == __version__
        assert metadata.get("branding", {}).get("mode") == "full"


def test_guides_share_mardas_appearance_contract():
    expected = {"style": "modern", "palette": "neutral", "mode": "light"}

    for guide in GUIDES:
        metadata = _front_matter(guide)
        assert metadata.get("appearance") == expected
        assert metadata.get("brand") is None

    assert not (ROOT / "docs/guides/images/brand-mark.svg").exists()


def _png_dimensions(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    return struct.unpack(">II", data[16:24])


def test_windows_icon_contains_the_expected_png_frames(tmp_path: Path) -> None:
    data = (ROOT / "apps/desktop/src-tauri/icons/icon.ico").read_bytes()
    expected = {16, 20, 24, 32, 40, 48, 64, 128, 256}
    assert struct.unpack_from("<HHH", data) == (0, 1, len(expected))
    sizes = set()
    for index in range(len(expected)):
        width, height, length, offset = struct.unpack_from("<BB6xII", data, 6 + 16 * index)
        # ICO encodes a 256-pixel dimension with a zero byte.
        size = width or 256
        assert size == (height or 256)
        assert 6 + 16 * len(expected) <= offset < offset + length <= len(data)
        frame = tmp_path / f"{size}.png"
        frame.write_bytes(data[offset : offset + length])
        image = read_png(frame)
        assert (image.width, image.height, image.channels) == (size, size, 4)
        if size == 256:
            # Check exact colors on the original frame, before downsampling.
            assert image.pixels[3] == 0
            assert (0, 184, 169, 255) in struct.iter_unpack("4B", image.pixels)
        sizes.add(size)
    assert sizes == expected


def test_project_logo_assets_are_packaged_and_documented():
    logo = ROOT / "src/mardas_folio/assets/mardas-folio-logo.png"
    logo_white = ROOT / "src/mardas_folio/assets/mardas-folio-logo-white.png"
    mark = ROOT / "src/mardas_folio/assets/mardas-folio-mark.svg"
    mark_white = ROOT / "src/mardas_folio/assets/mardas-folio-mark-white.svg"
    app_icon = ROOT / "src/mardas_folio/assets/mardas-folio-app-icon.svg"
    gui_mark_mask = ROOT / "src/mardas_folio/assets/mardas-folio-mark-gui-mask.svg"
    guide_logo_png = ROOT / "docs/guides/images/logo.png"
    readme_png = ROOT / "assets/readme/mardas-folio.png"
    documentation_docs = (ROOT / "docs/DOCUMENTATION.md").read_text(encoding="utf-8")
    pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8")

    for asset in (logo, logo_white, guide_logo_png):
        assert asset.exists(), f"missing canonical logo asset: {asset}"
        assert _png_dimensions(asset) == (768, 768)

    assert readme_png.exists()
    assert _png_dimensions(readme_png) == (1200, 400)

    for asset in (mark, mark_white, app_icon, gui_mark_mask):
        assert asset.exists(), f"missing logo asset: {asset}"
        svg_text = asset.read_text(encoding="utf-8")
        assert svg_text.startswith("<svg")
        if asset == mark:
            assert 'fill="#00A396"' in svg_text
        if asset == app_icon:
            assert all(colour in svg_text for colour in ("#00B8A9", "url(#surface)", "url(#rim)"))
        if asset == gui_mark_mask:
            # A CSS `mask` shorthand leaves mask-mode at match-source, which
            # Chromium resolves to luminance for an SVG referenced as an
            # image: a black silhouette has luminance 0 and masks away to
            # nothing, leaving the Studio's brand corner empty. White is
            # fully opaque under luminance and under alpha both.
            assert "mask" in svg_text
            assert "#FFFFFF" in svg_text
            assert "#000000" not in svg_text

    # The generated desktop icons drifted from their source once already, so
    # the generator has to name the canonical icon rather than any other SVG.
    icon_generator = (ROOT / "scripts/generate_desktop_icons.py").read_text(encoding="utf-8")
    assert f'"{app_icon.name}"' in icon_generator
    assert (
        ROOT / "apps/desktop/frontend/assets/app-icon.svg"
    ).read_bytes() == app_icon.read_bytes()
    assert (
        ROOT / "apps/desktop/frontend/assets/workspace-mark.svg"
    ).read_bytes() == mark.read_bytes()
    assert guide_logo_png.read_bytes() == logo.read_bytes()

    # Only colour and placement may differ between the Folio variants.
    glyph = ET.parse(mark).find("{*}path[@id='folio-mark']")
    assert glyph is not None and glyph.get("d")
    for asset in (mark_white, app_icon, gui_mark_mask):
        paths = ET.parse(asset).findall(".//{*}path")
        assert len(paths) == 1 and paths[0].get("d") == glyph.get("d")
    assert "#FFFFFF" in mark_white.read_text(encoding="utf-8")
    for artwork, size in (
        (readme_png.with_suffix(".svg"), "1200 400"),
        (readme_png.with_name("mardas-folio-cover.svg"), "1200 630"),
        (readme_png.with_name("mardas-folio-wordmark.svg"), "626 116"),
        (ROOT / "assets/guides/architecture.svg", "1200 600"),
    ):
        drawing = ET.parse(artwork)
        assert drawing.getroot().get("viewBox") == f"0 0 {size}"
        assert drawing.find(".//{*}image") is None  # Portable, entirely vector artwork.
        embedded = drawing.find(".//{*}path[@id='folio-mark']")
        assert embedded is not None and embedded.get("d") == glyph.get("d")
    assert not (ROOT / "docs/guides/images/logo.svg").exists()
    architecture = ROOT / "docs/guides/images/architecture.png"
    assert architecture.exists()
    assert _png_dimensions(architecture) == (1200, 600)
    assert architecture.stat().st_size < 450_000
    assert not (ROOT / "docs/guides/images/architecture.svg").exists()
    assert not (ROOT / "src/mardas_folio/assets" / ("Mardas" + ".png")).exists()
    assert '"assets/*.png"' in pyproject
    assert '"assets/*.svg"' in pyproject
    assert "mardas-folio-logo.png" in documentation_docs
    assert "mardas-folio-logo-white.png" in documentation_docs
    assert "mardas-folio-mark.svg" in documentation_docs
    assert "mardas-folio-mark-white.svg" in documentation_docs
    assert "mardas-folio-app-icon.svg" in documentation_docs
    assert "mardas-folio-mark-gui-mask.svg" in documentation_docs
    assert (
        "should use `brand.logo` only for their own organization or lab logo" in documentation_docs
    )
    assert "Asset layout policy" in documentation_docs
    assert "`src/mardas_folio/assets/`" in documentation_docs
    assert "`docs/guides/images/`" in documentation_docs
    assert "`assets/readme/mardas-folio.png`" in documentation_docs


def test_guides_reuse_architecture_banner_for_safe_html_examples():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    assert (
        '<img src="images/architecture.png" width="760" alt="Architecture diagram rendered from safe HTML with explicit width">'
        in en
    )
    assert (
        '<img src="images/architecture.png" width="760" alt="نمودار معماری با اندازه مشخص در HTML امن">'
        in fa
    )
    assert '<img src="images/logo.svg"' not in en
    assert '<img src="images/logo.svg"' not in fa


def test_guides_do_not_duplicate_toc_navigation_note():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    assert en.count("Visible TOC links") == 1
    assert fa.count("لینک‌های فهرست مطالب چاپی") == 1
    assert "Visible TOC links" not in en.split("---", 2)[1]
    assert "لینک‌های فهرست مطالب چاپی" not in fa.split("---", 2)[1]


def test_changelog_is_descending_and_has_single_intro():
    changelog = (ROOT / "docs/CHANGELOG.md").read_text(encoding="utf-8")

    assert changelog.startswith("# Changelog\n\nAll notable changes")
    assert changelog.count("All notable changes to Mardas Folio are tracked here.") == 1
    labels = VERSION_RE.findall(changelog)
    assert len(labels) == len(re.findall(r"^## ", changelog, re.MULTILINE))
    versions = [Version(label) for label in labels]
    assert versions == sorted(versions, reverse=True)
    assert len(versions) == len(set(versions))
    assert labels[0] == __version__
    assert "0.1.0" in labels
    assert any(label.startswith("1.0.0-alpha.") for label in labels)
    assert any(label.startswith("1.0.0-beta.") for label in labels)
    assert "docs/ROADMAP.md" not in changelog


def test_documentation_map_exists_and_mentions_guides():
    docs = (ROOT / "docs/DOCUMENTATION.md").read_text(encoding="utf-8")

    assert "Documentation map" in docs
    assert "docs/guides/GUIDE.en.md" in docs
    assert "docs/guides/GUIDE.fa.md" in docs
    assert "Changelog policy" in docs
    assert "Historical changelog reconstruction" in docs
    assert "Retired feature-reference pages" in docs
    assert "Guide coverage policy" in docs
    assert "live rendering samples" in docs
    assert "docs/ROADMAP.md" not in docs


def test_docs_readme_is_lean_and_guide_first():
    docs = (ROOT / "docs/README.md").read_text(encoding="utf-8")

    assert "guide-first documentation model" in docs
    assert "Feature documentation is intentionally" in docs
    assert "./guides/GUIDE.en.md" in docs
    assert "./guides/GUIDE.fa.md" in docs
    for guide in ("en.sheet", "fa.sheet", "en.resume", "fa.resume"):
        assert f"./guides/GUIDE.{guide}.json" in docs
        assert (ROOT / f"docs/guides/GUIDE.{guide}.json").is_file()
    assert "./RELEASE.md" in docs
    assert "./MAINTENANCE.md" in docs
    assert "./SECURITY.md" in docs
    assert "docs/ROADMAP.md" not in docs


def test_advanced_code_samples_keep_highlight_ranges_visible():
    files = [
        ROOT / "docs/guides/GUIDE.en.md",
        ROOT / "docs/guides/GUIDE.fa.md",
        ROOT / "src/mardas_folio/assets/gui.html",
    ]
    for path in files:
        text = path.read_text(encoding="utf-8")
        assert '```python title="renderer.py" {2,5-6} linenos' in text
        assert "metadata = inspect_pdf(pdf)" in text
        assert "log_export(metadata)" in text
        assert "return pdf" in text


def test_obsolete_feature_reference_docs_are_removed():
    removed_docs = [
        "APPEARANCE.md",
        "BRANDING.md",
        "MARKDOWN-FIDELITY.md",
        "PDF-NAVIGATION.md",
        "PDF-TYPOGRAPHY.md",
        "PERSIAN-RTL.md",
        "STUDIO.md",
        "VISUAL-QA.md",
    ]
    for filename in removed_docs:
        assert not (ROOT / "docs" / filename).exists(), filename

    docs_index = (ROOT / "docs/README.md").read_text(encoding="utf-8")
    documentation_policy = (ROOT / "docs/DOCUMENTATION.md").read_text(encoding="utf-8")
    for filename in removed_docs:
        assert f"./{filename}" not in docs_index
        assert f"docs/{filename}" not in documentation_policy
    assert "Retired feature-reference pages" in documentation_policy


def test_guides_state_that_feature_docs_were_retired():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    assert "complete user manual" in en
    assert "instead of maintaining parallel feature-reference pages" in en
    assert "مرجع کامل کاربر" in fa
    assert "صفحه‌های feature/reference موازی حذف شده‌اند" in fa


def test_guides_include_persian_rtl_live_smoke_samples():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    assert "Persian/RTL visual smoke sample" in en
    assert "نمونه smoke تصویری فارسی/RTL" in fa
    assert f"version {__version__}" in en
    assert f"version {__version__}" in fa
    assert "۱۴۰۵" in en
    assert "۱۴۰۵" in fa
    assert "جدول ۱۲. نمونه جدول فارسی/RTL با عددهای ترکیبی." in en
    assert "جدول ۱۲. نمونه جدول فارسی/RTL با عددهای ترکیبی." in fa
    assert "[^rtl-smoke]" in en
    assert "[^footnote-demo]" in en
    assert "[^rtl-smoke]" in fa
    assert "[^footnote-demo]" in fa


def test_docs_describe_live_Studio_project_workspace_boundaries():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    security = (ROOT / "docs/SECURITY.md").read_text(encoding="utf-8")
    maintenance = (ROOT / "docs/MAINTENANCE.md").read_text(encoding="utf-8")
    release = (ROOT / "docs/RELEASE.md").read_text(encoding="utf-8")

    for source in (readme, en, fa):
        assert "folio-gui --project path/to/project" in source
        assert "Project Workspace" in source
        assert "Open Bundle" in source
        assert "Save Bundle" in source
        assert ".mardas.json" in source
    assert "SHA-256" in en
    assert "SHA-256" in fa
    assert "files larger than 4 MiB" in security
    assert "symbolic links" in security
    assert "project-relative" in security
    assert "tests/engine/test_studio_project_workspace.py" in maintenance
    assert "--project path/to/book-project" in maintenance
    assert "tests/engine/test_studio_project_workspace.py" in release
    assert "build/studio-project-audit" in release


def test_guides_render_callouts_without_raw_alert_markers():
    for guide in GUIDES:
        result = render_markdown_file(guide, toc=True)
        html = result.body_html
        assert "[!NOTE]" not in html
        assert "[!TIP]" not in html
        assert "[!IMPORTANT]" not in html
        assert "[!WARNING]" not in html
        assert "callout-note" in html
        assert "callout-tip" in html
        assert "callout-warning" in html
        if guide.name.endswith("fa.md"):
            assert '<strong class="callout-title">نکته</strong>' in html
            assert '<strong class="callout-title">مهم</strong>' in html
        else:
            assert '<strong class="callout-title">Note</strong>' in html
            assert '<strong class="callout-title">Important</strong>' in html


def test_guides_render_persian_rtl_samples_as_semantic_audit_html():
    for guide in GUIDES:
        result = render_markdown_file(guide, toc=True)
        html = result.body_html + result.toc_html
        assert "table-wrap--persian-caption" in html
        assert "table-wrap--mixed-number" in html
        assert "md2pdf-caption--persian" in html
        assert "footnote-backrefs" in html
        if guide.name.endswith("fa.md"):
            assert "toc-item--mixed" in html or "toc-item--persian" in html
        else:
            assert "md2pdf-rtl-text" in html or "mixed-script" in html


def test_ci_uploads_visual_qa_artifacts():
    workflow = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")

    assert "Visual QA artifacts" in workflow
    assert "scripts/audit_appearance_matrix.py" in workflow
    assert "scripts/audit_pdf_features.py" in workflow
    assert "scripts/audit_studio_visual.py" in workflow
    assert "actions/upload-artifact@v7" in workflow
    assert "build/visual-qa/" in workflow


def test_guides_cover_retired_feature_reference_topics():
    combined = (
        (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
        + "\n"
        + (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    )

    required = [
        "Appearance",
        "Cover Branding",
        "Enhanced code fences",
        "PDF navigation",
        "Persian/RTL visual smoke sample",
        "GUI Workflow",
        "PDF Preflight Checks",
        "Mermaid Flowcharts",
        "Cross-references and Numbering",
        "ارجاع متقابل و شماره‌گذاری",
        "Bibliography and Citations",
        "کتاب‌نامه و استناد",
        "Verifying Release Artifacts",
        "اعتبارسنجی فایل‌های Release",
    ]
    for marker in required:
        assert marker in combined


def test_guides_include_live_cross_reference_samples():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")

    for guide in [en, fa]:
        assert "list_of_figures: true" in guide
        assert "list_of_tables: true" in guide
        assert "list_of_equations: true" in guide
        assert "list_of_listings: true" in guide
        assert "{#fig:guide-reference-flow}" in guide
        assert "{#tbl:guide-reference-kinds}" in guide
        assert "{#eq:guide-reference-energy}" in guide
        assert "{#lst:guide-reference-code}" in guide

    assert "references.py" in readme
    assert "@fig:architecture" in readme


def test_guides_render_cross_reference_destinations_and_lists():
    for guide in GUIDES:
        result = render_markdown_file(guide, toc=True)
        html = result.body_html + result.reference_lists_html
        assert not [item for item in result.diagnostics if item.severity == "error"]
        assert len(result.reference_objects) == 4
        for target in [
            "xref-fig-guide-reference-flow",
            "xref-tbl-guide-reference-kinds",
            "xref-eq-guide-reference-energy",
            "xref-lst-guide-reference-code",
        ]:
            assert f'id="{target}"' in html
            assert f'href="#{target}"' in html
        assert "md2pdf-reference-list" in result.reference_lists_html


def test_guides_include_and_render_live_citation_samples():
    for guide in GUIDES:
        source = guide.read_text(encoding="utf-8")
        assert "bibliography: GUIDE.references.bib" in source
        assert "style: author-date" in source
        assert "[@mardas2026a, p. 14; @mardas2026b]" in source
        assert "@ahmadi1404" in source

        result = render_markdown_file(guide, toc=True)
        assert not [item for item in result.diagnostics if item.severity == "error"]
        assert result.cited_keys == ("mardas2026a", "mardas2026b", "ahmadi1404")
        assert len(result.citation_entries) == 3
        combined = result.body_html + result.bibliography_html
        soup = BeautifulSoup(combined, "html.parser")
        assert len(soup.select("section.md2pdf-bibliography")) == 1
        for key in ["mardas2026a", "mardas2026b", "ahmadi1404"]:
            assert soup.select_one(f'[data-md2pdf-bibliography-key="{key}"]')
            assert soup.select_one(f'a[href^="#bib-"][data-md2pdf-citation-key="{key}"]')
        assert "2026a" in combined
        assert "2026b" in combined


def test_readme_has_no_stale_feature_reference_links():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    docs_index = (ROOT / "docs/README.md").read_text(encoding="utf-8")
    combined = readme + "\n" + docs_index
    for stale in [
        "docs/APPEARANCE.md",
        "docs/BRANDING.md",
        "docs/MARKDOWN-FIDELITY.md",
        "docs/PDF-NAVIGATION.md",
        "docs/PDF-TYPOGRAPHY.md",
        "docs/PERSIAN-RTL.md",
        "docs/STUDIO.md",
        "docs/VISUAL-QA.md",
    ]:
        assert stale not in combined


def test_guides_document_pdf_preflight_smoke_checks():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    assert "PDF Preflight Checks" in en
    assert "بررسی Preflight فایل PDF" in fa
    assert "scripts/check_pdf_preflight.py" in en
    assert "scripts/check_pdf_preflight.py" in fa
    assert "build/pdf-preflight.json" in en
    assert "build/pdf-preflight.json" in fa


def test_guides_document_project_configuration_and_diagnostics() -> None:
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    for text in (en, fa):
        assert "mardas.toml" in text
        assert "schema_version = 1" in text
        assert "folio init" in text
        assert "folio validate" in text
        assert "folio doctor" in text
        assert "folio explain-config" in text
        assert "--format json" in text
        assert "MARDAS-E103" in text
        assert "MARDAS-W301" in text


def test_guides_document_multi_file_book_mode() -> None:
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")

    for marker in [
        "# Multi-file Book Mode",
        "folio init my-book --book",
        "folio validate-book my-book",
        "folio explain-book my-book --format json",
        "folio build-book my-book",
        "chapter_page_break = true",
        "Relative Markdown links",
    ]:
        assert marker in en
    for marker in [
        "# حالت کتاب چندفایلی",
        "folio init my-book --book",
        "folio validate-book my-book",
        "folio explain-book my-book --format json",
        "folio build-book my-book",
        "chapter_page_break = true",
        "لینک نسبی Markdown",
    ]:
        assert marker in fa


def test_readme_surfaces_book_mode_and_architecture_module() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")

    assert "ordered multi-file books" in readme
    assert "folio init my-book --book" in readme
    assert "folio validate-book my-book" in readme
    assert "folio build-book my-book" in readme
    assert "book.py" in readme
    assert "cross-links" in readme


def test_docs_describe_accessibility_and_archival_readiness_without_false_claims():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    maintenance = (ROOT / "docs/MAINTENANCE.md").read_text(encoding="utf-8")
    release = (ROOT / "docs/RELEASE.md").read_text(encoding="utf-8")
    security = (ROOT / "docs/SECURITY.md").read_text(encoding="utf-8")
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    combined = "\n".join((readme, maintenance, release, security, en, fa))

    for command in (
        "audit-accessibility",
        "audit-book-accessibility",
        "audit-pdf",
    ):
        assert command in combined

    assert "tests/tooling/test_accessibility_audit.py" in maintenance
    assert "tests/tooling/test_pdf_accessibility_audit.py" in maintenance
    assert "PDF/UA or PDF/A conformance" in readme
    assert "independent validator" in combined
    assert "does **not** claim PDF/UA or PDF/A conformance" in readme
    assert "Accessibility and Archival Readiness" in en
    assert "دسترس‌پذیری و آمادگی آرشیوی" in fa
    assert "not claimed to be PDF/UA compliant" in en
    assert "does **not** claim PDF/UA or PDF/A conformance" in readme


def test_sidecar_architecture_and_protocol_docs_are_complete():
    docs_index = (ROOT / "docs/README.md").read_text(encoding="utf-8")
    protocol_doc = (ROOT / "docs/architecture/SIDECAR-PROTOCOL-v1.md").read_text(encoding="utf-8")
    for filename in (
        "ADR-001-desktop-product-boundaries.md",
        "ADR-002-sidecar-ipc.md",
        "ADR-003-frozen-runtime.md",
        "SIDECAR-PROTOCOL-v1.md",
    ):
        assert filename in docs_index
        assert (ROOT / "docs/architecture" / filename).is_file()

    assert "JSON-RPC 2.0" in protocol_doc
    assert "stdin" in protocol_doc and "stdout" in protocol_doc
    assert "job.progress" in protocol_doc
    assert "job.cancel" in protocol_doc
    assert "render.document" in protocol_doc
    assert "render.book" in protocol_doc
    assert "document.read" in protocol_doc
    assert "document.save" in protocol_doc
    assert "preview.document_text" in protocol_doc
    assert "MARDAS-DOCUMENT-CONFLICT" in protocol_doc


def test_sidecar_json_schemas_are_valid_and_versioned():
    import json

    schema_root = ROOT / "schemas/sidecar/v1"
    for filename in (
        "request.schema.json",
        "response.schema.json",
        "notification.schema.json",
    ):
        payload = json.loads((schema_root / filename).read_text(encoding="utf-8"))
        assert payload["$schema"] == "https://json-schema.org/draft/2020-12/schema"
        assert "/sidecar/v1/" in payload["$id"]
        assert payload["type"] == "object"


def test_guides_document_the_standalone_runtime_boundary():
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")

    for source in (readme, en, fa):
        assert "folio-sidecar" in source
        assert "build_standalone_runtime.py" in source
        assert "verify_standalone_runtime.py" in source
        assert __version__ in source


def test_docs_describe_native_authoring_boundaries():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    desktop = (ROOT / "apps/desktop/README.md").read_text(encoding="utf-8")
    en = (ROOT / "docs/guides/GUIDE.en.md").read_text(encoding="utf-8")
    fa = (ROOT / "docs/guides/GUIDE.fa.md").read_text(encoding="utf-8")
    security = (ROOT / "docs/SECURITY.md").read_text(encoding="utf-8")
    maintenance = (ROOT / "docs/MAINTENANCE.md").read_text(encoding="utf-8")

    for source in (readme, desktop, en, fa):
        assert "conflict" in source.casefold()
        assert "recovery" in source.casefold()
        assert "textarea" in source.casefold()
    assert "MARDAS-DOCUMENT-CONFLICT" in security or "revision tokens" in security
    assert "unsaved-buffer preview/validation" in maintenance
