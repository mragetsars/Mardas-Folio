from __future__ import annotations

import json
import os
import shutil
import subprocess
from datetime import date

import pytest
from bump_version import bump
from check_version_consistency import CHANGELOG, FILES, GUIDES, changelog_versions, check_versions
from extract_release_notes import extract_release_notes
from generate_update_manifest import UpdateManifestError, build_update_manifest
from packaging.version import Version
from verify_native_desktop import classify_native_artifact
from verify_platform_signing import EVIDENCE_NAME_RE

from lib.versions import macos_versions, product_version, project_version, python_version
from tests._paths import ROOT

DAY = date(2026, 12, 28)


@pytest.mark.parametrize(
    ("product", "distribution", "build"),
    [
        ("1.0.0-alpha.1", "1.0.0a1", "1.0.0a1"),
        ("1.0.0-beta.12", "1.0.0b12", "1.0.0b12"),
        ("1.0.0-rc.1", "1.0.0rc1", "1.0.0fc1"),
        ("1.0.0", "1.0.0", "1.0.0"),
    ],
)
def test_product_mapping_and_signed_package_names(product, distribution, build, tmp_path):
    assert python_version(product) == distribution == str(Version(product))
    assert product_version(distribution) == product
    assert macos_versions(product) == {
        "CFBundleShortVersionString": "1.0.0",
        "CFBundleVersion": build,
    }
    for artifact in (
        "windows-x86_64-setup.exe",
        "windows-x86_64-setup.exe.sig",
        "linux-x86_64.AppImage",
        "linux-x86_64.deb",
        "macos-arm64.dmg",
        "macos-arm64-updater.tar.gz.sig",
    ):
        name = f"Mardas-Folio-{product}-{artifact}"
        assert classify_native_artifact(name, expected_version=product)[1] == artifact.split("-")[0]
        with pytest.raises(ValueError):
            classify_native_artifact(name, expected_version="1.0.1")
    assert EVIDENCE_NAME_RE.fullmatch(f"Mardas-Folio-{product}-macos-arm64-signing-evidence.json")
    signature = tmp_path / "app.sig"
    signature.write_text("test", encoding="utf-8")
    manifest = build_update_manifest(
        version=f"v{product}",
        platform_specs=[("windows-x86_64", "https://example.invalid/setup", signature)],
    )
    assert manifest["version"] == product


@pytest.mark.parametrize(
    "invalid", ["1.0", "01.0.0", "1.0.0-rc", "1.0.0-rc.01", "1.0.0-rc.0", "1.0.0b1", "1.0.0-../rc"]
)
def test_invalid_product_versions_are_rejected(invalid):
    with pytest.raises(ValueError):
        python_version(invalid)
    with pytest.raises(UpdateManifestError, match="version"):
        build_update_manifest(version=invalid, platform_specs=[])


def test_precedence_and_exact_candidate_notes():
    versions = ["1.0.0", "1.0.0-rc.1", "1.0.0-beta.10", "1.0.0-beta.2", "1.0.0-alpha.4", "0.9.0"]
    text = "".join(f"## {v} - 2026-12-28\n\n{v} notes.\n\n" for v in versions)
    assert changelog_versions(text) == versions
    with pytest.raises(ValueError):
        changelog_versions(text + text)
    with pytest.raises(ValueError):
        changelog_versions(text.replace("beta.10", "beta.1"))
    candidate = "## 1.0.0-rc.1 - 2026-12-27\n\nCandidate.\n"
    with pytest.raises(ValueError, match="does not contain"):
        extract_release_notes(candidate, version="1.0.0")
    assert (
        extract_release_notes(candidate + text, version="1.0.0")
        == "# Mardas Folio 1.0.0\n\n1.0.0 notes.\n"
    )
    with pytest.raises(ValueError, match="Duplicate"):
        extract_release_notes(candidate + text, version="1.0.0-rc.1")


@pytest.fixture
def version_tree(tmp_path):
    for name in FILES:
        target = tmp_path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, target)
    current = project_version(tmp_path)
    (tmp_path / CHANGELOG).write_text(
        f"# Changelog\n\n## {current} - {DAY}\n\nExisting notes.\n", encoding="utf-8"
    )
    return tmp_path, f"{int(current.split('.')[0]) + 1}.0.0"


def snapshot(root):
    return {name: (root / name).read_bytes() for name in FILES}


def test_checked_bump_preserves_dependencies_and_old_notes(version_tree):
    root, final = version_tree
    before = snapshot(root)
    beta = f"{final}-beta.1"
    assert bump(root, beta, day=DAY, dry_run=True) == list(FILES)
    assert snapshot(root) == before
    bump(root, beta, day=DAY)
    assert check_versions(root) == beta
    with pytest.raises(ValueError, match="unreviewed"):
        extract_release_notes((root / CHANGELOG).read_text(encoding="utf-8"), version=beta)
    for next_version in (f"{final}-rc.1", final):
        bump(root, next_version, day=DAY, notes="Reviewed changes.")
        assert check_versions(root) == next_version
    with pytest.raises(ValueError, match="greater"):
        bump(root, beta, day=DAY)
    lock = "apps/desktop/package-lock.json"

    def dependencies(blob):
        packages = json.loads(blob)["packages"]
        del packages[""]
        return packages

    assert dependencies(before[lock]) == dependencies((root / lock).read_bytes())
    cargo = "apps/desktop/src-tauri/Cargo.lock"
    old = project_version(ROOT)
    assert before[cargo].replace(b"\r\n", b"\n").replace(
        f'name = "mardas-folio"\nversion = "{old}"'.encode(),
        f'name = "mardas-folio"\nversion = "{final}"'.encode(),
    ) == (root / cargo).read_bytes().replace(b"\r\n", b"\n")
    assert "Existing notes." in (root / CHANGELOG).read_text(encoding="utf-8")


@pytest.mark.parametrize("name", GUIDES)
def test_guide_cover_follows_release_stage_without_changing_examples(version_tree, name):
    root, final = version_tree
    guide = root / name
    for version, status in [(f"{final}-rc.1", "Prerelease"), (final, "Stable")]:
        bump(root, version, day=DAY, notes="Reviewed changes.")
        text = guide.read_text(encoding="utf-8")
        front, _, body = text.partition("\n---")
        assert f'status: "{status}"' in front
        assert 'status: "Draft"' in body
    guide.write_text(text.replace('status: "Stable"', 'status: "Prerelease"', 1), encoding="utf-8")
    with pytest.raises(ValueError, match="cover status"):
        check_versions(root)


def test_mid_bump_failure_restores_original_files(version_tree, monkeypatch):
    root, final = version_tree
    before = snapshot(root)
    replace = os.replace

    def fail_on_cargo(source, target):
        if target.name == "Cargo.toml":
            raise OSError("failed replacement")
        replace(source, target)

    monkeypatch.setattr(os, "replace", fail_on_cargo)
    with pytest.raises(OSError, match="failed replacement"):
        bump(root, final, day=DAY)
    assert snapshot(root) == before
    assert not list(root.glob(".folio-version-*"))


def test_rollback_failure_keeps_unrestored_original(version_tree, monkeypatch):
    root, final = version_tree
    original = (root / "pyproject.toml").read_bytes()
    replace = os.replace

    def fail_on_restore(source, target):
        if target.name == "Cargo.toml" or (
            target.name == "pyproject.toml" and source.parent.name == "original"
        ):
            raise OSError("failed replacement")
        replace(source, target)

    monkeypatch.setattr(os, "replace", fail_on_restore)
    with pytest.raises(OSError, match="Incomplete rollback"):
        bump(root, final, day=DAY)
    (saved,) = root.glob(".folio-version-*/original/pyproject.toml")
    assert saved.read_bytes() == original


def test_existing_drift_blocks_changes(version_tree):
    root, final = version_tree
    package = root / "apps/desktop/package.json"
    payload = json.loads(package.read_text(encoding="utf-8"))
    payload["version"] = "0.0.0"
    package.write_text(json.dumps(payload), encoding="utf-8")
    before = snapshot(root)
    with pytest.raises(ValueError, match="package.json"):
        bump(root, final, day=DAY)
    assert snapshot(root) == before


@pytest.mark.skipif(
    not shutil.which("dpkg-deb") or not shutil.which("dpkg"), reason="Debian tooling unavailable"
)
def test_prerelease_deb_sorts_before_stable(tmp_path):
    from build_native_desktop import _normalize_debian_version

    package = tmp_path / "package"
    control = package / "DEBIAN/control"
    control.parent.mkdir(parents=True)
    control.parent.chmod(0o755)
    control.write_text(
        "Package: mardas-folio\nVersion: 1.0.0-beta.10\nArchitecture: all\nMaintainer: Example <example@example.invalid>\nDescription: Version test\n",
        encoding="utf-8",
    )
    candidate = tmp_path / "test.deb"
    subprocess.run(["dpkg-deb", "--build", str(package), str(candidate)], check=True)
    _normalize_debian_version(candidate, "1.0.0-beta.10")
    version = subprocess.check_output(
        ["dpkg-deb", "--field", str(candidate), "Version"], text=True
    ).strip()
    assert version == "1.0.0~beta.10"
    subprocess.run(["dpkg", "--compare-versions", version, "lt", "1.0.0"], check=True)
