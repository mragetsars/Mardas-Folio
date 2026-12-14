"""Inline `==highlight==` parsed alongside Markdown emphasis."""

from markdown_it import MarkdownIt
from markdown_it.rules_inline.state_inline import Delimiter, StateInline


def _tokenize(state: StateInline, silent: bool) -> bool:
    start = state.pos
    if silent or not state.src.startswith("==", start):
        return False

    scanned = state.scanDelims(start, True)
    token = state.push("text", "", 0)
    token.content = "=" * scanned.length
    if scanned.length == 2:
        # Match the editor's rule: no padding just inside either delimiter.
        after = start + 2
        state.delimiters.append(
            Delimiter(
                marker=ord("="),
                length=0,
                token=len(state.tokens) - 1,
                end=-1,
                open=after < state.posMax and not state.src[after].isspace(),
                close=start > 0 and not state.src[start - 1].isspace(),
            )
        )
    state.pos += scanned.length
    return True


def _postprocess(state: StateInline) -> None:
    for delimiters in (
        state.delimiters,
        *(meta["delimiters"] for meta in state.tokens_meta if meta and "delimiters" in meta),
    ):
        for opener in delimiters:
            if opener.marker != ord("=") or opener.end < 0:
                continue
            closer = delimiters[opener.end]
            for index, name, nesting in (
                (opener.token, "mark_open", 1),
                (closer.token, "mark_close", -1),
            ):
                token = state.tokens[index]
                token.type = name
                token.tag = "mark"
                token.nesting = nesting
                token.markup = "=="
                token.content = ""


def inline_highlight(parser: MarkdownIt) -> None:
    parser.inline.ruler.before("emphasis", "folio_highlight", _tokenize)
    parser.inline.ruler2.before("emphasis", "folio_highlight", _postprocess)
