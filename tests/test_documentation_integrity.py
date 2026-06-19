from __future__ import annotations

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
GUIDES = [
    ROOT / "docs/guides/GUIDE.en.md",
    ROOT / "docs/guides/GUIDE.fa.md",
]
VERSION_RE = re.compile(r"^## (\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?) - \d{4}-\d{2}-\d{2}$", re.MULTILINE)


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
        assert metadata.get("version") == "0.9.0"
        assert metadata.get("branding", {}).get("mode") == "full"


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
    assert changelog.count("All notable changes to Mardas MD2PDF are tracked here.") == 1
    versions = VERSION_RE.findall(changelog)
    assert versions == [
        "0.9.0",
        "0.8.0",
        "0.7.0",
        "0.6.0",
        "0.5.0",
        "0.4.0",
        "0.3.0",
        "0.2.0",
        "0.1.0",
    ]
    assert "docs/ROADMAP.md" not in changelog


def test_documentation_map_exists_and_mentions_guides():
    docs = (ROOT / "docs/DOCUMENTATION.md").read_text(encoding="utf-8")

    assert "Documentation map" in docs
    assert "docs/guides/GUIDE.en.md" in docs
    assert "docs/guides/GUIDE.fa.md" in docs
    assert "Changelog policy" in docs
    assert "Historical changelog reconstruction" in docs
    assert "docs/PERSIAN-RTL.md" in docs
    assert "docs/ROADMAP.md" not in docs


def test_persian_rtl_reference_document_exists():
    docs = (ROOT / "docs/PERSIAN-RTL.md").read_text(encoding="utf-8")

    assert "Persian and RTL Quality" in docs
    assert "mixed-script" in docs
    assert "mixed-numeral" in docs
    assert "table-wrap--rtl" in docs
    assert "persian-numeral" in docs
    assert "rtl-ascii-punctuation" in docs
    assert "md2pdf-caption--persian" in docs
    assert "Persian navigation and references" in docs
    assert "persian-generated-number" in docs
    assert "footnotes--rtl" in docs
