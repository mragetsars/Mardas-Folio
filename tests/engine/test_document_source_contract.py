"""Publication acceptance for the same source examples used by desktop authoring."""

import json

import pytest

from mardas_folio.markdown import MarkdownInputError
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.resume import parse_resume
from mardas_folio.sheet import SheetSourceError
from mardas_folio.source_documents import compose_source, document_type
from tests._paths import ROOT

CASES = json.loads((ROOT / "tests/fixtures/document_sources.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("example", CASES, ids=lambda value: value["case"])
def test_shared_document_source_contract(example, tmp_path):
    source = tmp_path / example["file"]
    content = example["content"]
    source.write_text(content, encoding="utf-8")
    options = PdfOptions(source, tmp_path / "output.pdf")
    expected = example["publication_kind"]
    if expected is None:
        with pytest.raises((MarkdownInputError, SheetSourceError)):
            compose_source(options, content)
    else:
        assert document_type(options, content) == expected
        result = compose_source(options, content)
        if expected == "sheet":
            assert result.fixed_sheet_pages == 1
        elif expected == "resume":
            assert result.is_resume
            if example.get("legacy_resume"):
                parsed = parse_resume(content)
                assert parsed.legacy
                assert parsed.sections[0].entries[0].organization == "کارگاه آوا"
                assert parsed.source["work"][0]["archiveId"] == 90071992547409931231
                assert "کارگاه آوا" in result.body_html
                assert "حروف‌چینی" in result.body_html
        elif expected == "note":
            assert result.layout == "note"
            assert "# Plain [^1]" in result.body_html
        else:
            assert "<h1" in result.body_html
    assert source.read_text(encoding="utf-8") == content
