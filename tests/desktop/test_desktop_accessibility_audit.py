"""Structural checks must recognize native HTML label associations."""

import pytest
from scripts.audit_desktop_accessibility import DEFAULT_INPUT, audit_html


@pytest.mark.parametrize("tag", ["input", "select", "textarea"])
def test_external_label_names_its_control(tag):
    html = f'<label for="setting">تنظیمات</label><{tag} id="setting"></{tag}>'
    assert not any(item.code == "A11Y-FORM-LABEL" for item in audit_html(html))


@pytest.mark.parametrize(
    "label",
    [
        '<label for="different">Theme</label>',
        '<label for="setting"> </label>',
        "<label>Theme</label>",
    ],
)
def test_unrelated_or_empty_label_does_not_name_a_control(label):
    findings = audit_html(f'{label}<input id="setting">')
    assert [item.element for item in findings if item.code == "A11Y-FORM-LABEL"] == [
        "input#setting"
    ]


@pytest.mark.parametrize("role", ["status", "alert"])
def test_notifications_need_both_live_announcers(role):
    html = f'<div id="toast-region"></div><div id="toast-{role}" role="{role}"></div>'
    assert any(item.code == "A11Y-LIVE-REGION" for item in audit_html(html))


def test_desktop_html_has_no_structural_accessibility_findings():
    assert audit_html(DEFAULT_INPUT.read_text(encoding="utf-8")) == []


def test_modeless_dialog_does_not_require_modal_semantics():
    html = '<section class="popover-menu" role="dialog" aria-label="Open documents"></section>'
    assert not any(item.code.startswith("A11Y-DIALOG-") for item in audit_html(html))


@pytest.mark.parametrize("modal_attribute", ["", 'aria-modal="false"', 'aria-modal="invalid"'])
def test_modal_container_requires_modal_semantics(modal_attribute):
    html = f'<section class="modal" role="dialog" aria-label="Confirm" {modal_attribute}></section>'
    assert [item.code for item in audit_html(html) if item.code.startswith("A11Y-DIALOG-")] == [
        "A11Y-DIALOG-MODAL"
    ]
