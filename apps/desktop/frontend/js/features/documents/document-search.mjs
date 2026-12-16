import { replaceSelection } from "../../core/editor-commands.mjs";
import { createFindSession, replaceAllLiteral } from "../../core/find-replace.mjs";
import { authoringShortcutKey } from "../../core/keyboard-shortcuts.mjs";

export function createDocumentSearch({
  query: $,
  t,
  getLocale,
  readTarget,
  focusDocument,
  showSource,
  applyResult,
  onInput,
  updateMetrics,
  toast,
}) {
  const findSession = createFindSession();
  let structuredHit = null;
  let overlapFrame = null;
  let events;

  function clearStructuredHit() {
    structuredHit?.clear();
    structuredHit = null;
  }

  function isOpen() {
    return !$("#find-bar").classList.contains("hidden");
  }

  function findSnapshot({ documentId, structured, editor } = readTarget()) {
    // A single-line search cannot cross a field boundary. Projection offsets
    // belong to the displayed fields and must never be applied to the backing JSON.
    const fields = structured?.findFields?.();
    return {
      documentId,
      fields,
      text: fields ? fields.map((field) => field.text).join("\n") : editor.value,
      query: $("#find-query").value,
    };
  }

  function updateFindMatches(options = {}) {
    const target = readTarget();
    const { matches, index } = findSession.refresh(findSnapshot(target), options);
    const query = $("#find-query").value;
    const number = new Intl.NumberFormat(getLocale());
    $("#find-count").textContent = matches.length
      ? t("findOrdinal")
          .replace("%s", number.format(index + 1))
          .replace("%s", number.format(matches.length) + (matches.length === 10_000 ? "+" : ""))
      : query
        ? t("noFindResults")
        : t("findPrompt");
    $("#find-bar").dataset.noResults = String(Boolean(query) && !matches.length);
    $("#find-previous").disabled = $("#find-next").disabled = !matches.length;
    const current = matches[index];
    if (target.structured) {
      $("#replace-one").disabled = $("#replace-all").disabled = true;
      $("#find-scope").textContent = t("findStructuredHelp");
      $("#find-open-source").hidden = false;
      $("#find-open-source").textContent = t("viewSource");
      return matches;
    }
    $("#find-open-source").textContent = t("findOpenSource");
    const protectedMatch = current && !replaceableFindRange(target, current);
    $("#replace-one").disabled = !current || protectedMatch || !target.editable;
    const protectedCount =
      $("#toggle-replace").getAttribute("aria-expanded") === "true"
        ? matches.filter((match) => !replaceableFindRange(target, match)).length
        : 0;
    $("#replace-all").disabled = !matches.length || Boolean(protectedCount) || !target.editable;
    $("#find-scope").textContent = protectedCount
      ? t("findProtectedCount").replace("%s", number.format(protectedCount))
      : !target.markdown
        ? t("findInDocument")
        : t(protectedMatch ? "findProtectedHelp" : "findSourceHelp");
    $("#find-open-source").hidden = !protectedCount;
    target.adapter?.setSearchMatches?.(matches, index);
    return matches;
  }

  function selectFindMatch(index, { direction = null } = {}) {
    const target = readTarget();
    const { adapter, editor, structured } = target;
    const snapshot = findSnapshot(target);
    const match =
      direction === null
        ? findSession.select(snapshot, index)
        : findSession.move(snapshot, direction);
    if (!match) return;
    if (snapshot.fields) {
      clearStructuredHit();
      let offset = 0;
      for (const field of snapshot.fields) {
        if (match.start < offset + field.text.length) {
          structuredHit = structured.revealMatch(field, match.start - offset, match.end - offset);
          break;
        }
        offset += field.text.length + 1;
      }
      updateFindMatches();
      avoidFindOverlap();
      return;
    }
    // Keep typing and Enter/Shift+Enter in the search field. Drawing a result
    // must not steal focus after the first matching character of the query.
    if (editor.selectSearchMatch) editor.selectSearchMatch(match.start, match.end);
    else editor.setSelectionRange(match.start, match.end);
    // Only the textarea fallback needs help scrolling the match into view.
    // CodeMirror handles wrapping and scrolling its selection itself.
    if (adapter?.kind !== "codemirror") {
      const element = adapter?.element || $("#markdown-editor");
      const line = editor.value.slice(0, match.start).split("\n").length;
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 24;
      editor.scrollTop = Math.max(0, (line - 4) * lineHeight);
    }
    updateFindMatches();
    updateMetrics();
    avoidFindOverlap();
  }

  function avoidFindOverlap() {
    cancelAnimationFrame(overlapFrame);
    overlapFrame = requestAnimationFrame(() => {
      overlapFrame = null;
      const bar = $("#find-bar");
      if (!isOpen()) return;
      const target =
        structuredHit?.element.querySelector(".cm-findMatch-current") ||
        structuredHit?.element ||
        $(".editor-surface .cm-findMatch-current");
      if (!target) return;
      const hit = target.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      if (
        hit.top < box.bottom &&
        hit.bottom > box.top &&
        hit.left < box.right &&
        hit.right > box.left
      )
        bar.toggleAttribute("data-bottom", hit.top + hit.bottom < window.innerHeight);
    });
  }

  function showFindReplacement(replace) {
    $("#find-replace-row").classList.toggle("hidden", !replace);
    $("#toggle-replace").setAttribute("aria-expanded", String(replace));
  }

  function open({ replace = false } = {}) {
    $("#find-bar").classList.remove("hidden");
    $("#format-find").setAttribute("aria-expanded", "true");
    showFindReplacement(replace);
    const { editor, structured } = readTarget();
    const selected = structured
      ? ""
      : editor.value.slice(editor.selectionStart, editor.selectionEnd);
    if (selected && !selected.includes("\n")) $("#find-query").value = selected;
    if (updateFindMatches({ reset: true }).length && structured) selectFindMatch(0);
    $("#find-query").focus();
    $("#find-query").select();
  }

  function close({ restoreFocus = true } = {}) {
    $("#find-bar").classList.add("hidden");
    $("#format-find").setAttribute("aria-expanded", "false");
    findSession.clear();
    readTarget().adapter?.setSearchMatches?.();
    cancelAnimationFrame(overlapFrame);
    overlapFrame = null;
    $("#find-bar").removeAttribute("data-bottom");
    if (restoreFocus && structuredHit?.element.isConnected) structuredHit.focus();
    else if (restoreFocus) focusDocument();
    clearStructuredHit();
  }

  function moveFind(direction) {
    selectFindMatch(null, { direction });
  }

  function replaceableFindRange({ markdown, viewMode, adapter }, { start, end }) {
    if (!markdown || viewMode === "source") return true;
    return adapter?.canReplaceVisualRange?.(start, end) === true;
  }

  function replaceCurrentMatch() {
    const target = readTarget();
    if (target.structured || !target.editable) return;
    const previousFocus = document.activeElement?.matches?.("#find-query,#replace-query")
      ? document.activeElement
      : null;
    const { editor } = target;
    const match = findSession.current(findSnapshot(target));
    if (!match || !replaceableFindRange(target, match)) return;
    const replacement = $("#replace-query").value;
    applyResult(replaceSelection(editor.value, match.start, match.end, replacement));
    updateFindMatches({ anchor: match.start + replacement.length });
    const { index } = findSession.refresh(findSnapshot());
    if (index >= 0) selectFindMatch(index);
    if (previousFocus)
      (previousFocus.disabled ? $("#replace-query") : previousFocus).focus({ preventScroll: true });
  }

  function replaceAllMatches() {
    const target = readTarget();
    if (target.structured || !target.editable) return;
    const query = $("#find-query").value;
    if (!query) return;
    const replacement = $("#replace-query").value;
    const { editor } = target;
    const result = replaceAllLiteral(editor.value, query, replacement, (start, end) =>
      replaceableFindRange(target, { start, end }),
    );
    if (result.blocked) {
      $("#find-scope").textContent = t("findProtectedHelp");
      return;
    }
    if (!result.count) return;
    const cursor = Math.min(editor.selectionStart, result.text.length);
    if (editor.replaceRange)
      editor.replaceRange(0, editor.value.length, result.text, cursor, cursor, {
        focus: false,
        isolate: true,
      });
    else editor.value = result.text;
    onInput();
    updateFindMatches();
    toast(
      t("findReplaced").replace("%s", new Intl.NumberFormat(getLocale()).format(result.count)),
      "success",
    );
    $("#replace-query").focus({ preventScroll: true });
  }

  function bind() {
    events?.abort();
    events = new AbortController();
    const { signal } = events;
    function listen(selector, type, listener) {
      $(selector).addEventListener(type, listener, { signal });
    }
    function searchFromStart(event) {
      if (event.isComposing) return;
      clearStructuredHit();
      if (updateFindMatches({ reset: true }).length) selectFindMatch(0);
    }
    listen("#find-query", "input", searchFromStart);
    listen("#find-query", "compositionend", searchFromStart);
    listen("#find-query", "keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        moveFind(event.shiftKey ? -1 : 1);
      }
    });
    listen("#toggle-replace", "click", () => {
      showFindReplacement($("#toggle-replace").getAttribute("aria-expanded") !== "true");
      $("#find-query").focus();
    });
    listen("#find-bar", "keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      const shortcut = authoringShortcutKey(event);
      if (["f", "h"].includes(shortcut)) {
        event.preventDefault();
        event.stopPropagation();
        if (shortcut === "h") showFindReplacement(true);
        $("#find-query").focus();
        $("#find-query").select();
      }
    });
    listen("#replace-query", "keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        replaceCurrentMatch();
        $("#replace-query").focus();
      }
    });
    listen("#find-previous", "click", () => moveFind(-1));
    listen("#find-next", "click", () => moveFind(1));
    listen("#replace-one", "click", replaceCurrentMatch);
    listen("#replace-all", "click", replaceAllMatches);
    listen("#close-find", "click", close);
    listen("#find-open-source", "click", () => {
      clearStructuredHit();
      showSource();
      showFindReplacement(true);
      updateFindMatches();
      $("#find-query").focus();
    });
  }

  return {
    bind,
    open,
    close,
    isOpen,
    clearHit: clearStructuredHit,
    dismiss() {
      if (isOpen()) close({ restoreFocus: false });
    },
    refresh({ clearWhenClosed = false } = {}) {
      if (isOpen()) updateFindMatches();
      else if (clearWhenClosed) readTarget().adapter?.setSearchMatches?.();
    },
  };
}
