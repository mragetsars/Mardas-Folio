# Versioning

`src/mardas_folio/__init__.py` declares the product version as `__version__`. The
CLI, sidecar, desktop frontend and release manifests use this [Semantic Versioning](https://semver.org/)
value. Engine API, document format, schema, protocol, database and dependency
versions evolve independently.

## Choose a milestone

| Stage | When to use it |
| --- | --- |
| 0.x | Early development with evolving interfaces |
| Alpha | New functionality is available for focused testing |
| Beta | Integrated features are ready for broader compatibility testing |
| Release candidate | The feature set is frozen and the full release checks are in progress |
| Stable | The maintainer has reviewed all required evidence and approved publication |

Use a major increment for an incompatible change, a minor increment for compatible
new features and a patch increment for compatible fixes. Start each prerelease
stage at 1 and increment its number for each new candidate. The updater and
Python tools agree that beta.10 follows beta.2 and that the final version follows
all candidates. The product accepts only the forms in the table below, without
build metadata. A changelog milestone records development history. Its date alone
does not establish that binaries were published.

## Prepare a change

With the development dependencies installed, run the consistency checker and
preview one forward change. Choose a target greater than the current version.

```bash
python scripts/check_version_consistency.py
python scripts/bump_version.py 1.0.0-rc.1 --dry-run
python scripts/bump_version.py 1.0.0-rc.1 --notes-file notes.md
python scripts/check_version_consistency.py --tag v1.0.0-rc.1
git diff
```

The same command accepts targets such as `1.0.0-beta.1`, `1.0.0`, `1.0.1` and
`1.1.0` when they advance the current version. The notes file contains a Markdown
body with optional level-three headings. The script adds the version heading
and the current UTC date. Use `--date YYYY-MM-DD` to supply the milestone date.
Without a notes file it creates a draft entry in [the changelog](CHANGELOG.md).
Replace the comment with reviewed notes before tagging. Tagged builds reject
empty, duplicate and unfinished sections.

The script validates the current files, stages all updates, verifies the staged
set and replaces each file atomically. Ordinary write failures trigger rollback.
Keep the checkout idle during the update. If power is lost, review the diff and
the original files under `.folio-version-*/original/` before resuming. Run the
checker again before packaging. No version command commits, tags or publishes.

The tool updates the application entries in both lockfiles, the package
manifests, the macOS property list, the README badge and paths, both guides and
the changelog. Both guide covers follow the release stage. Example document
statuses inside the guides stay independent. Rebuild the frontend, Python distributions and desktop runtime
as described in [the release checklist](RELEASE.md). Use `--installed` with
the checker after reinstalling to verify the distribution in that environment.

## Package versions

| Product, Cargo, npm, Tauri, updater | Python | macOS build | Debian control |
| --- | --- | --- | --- |
| 1.0.0-alpha.1 | 1.0.0a1 | 1.0.0a1 | 1.0.0~alpha.1 |
| 1.0.0-beta.1 | 1.0.0b1 | 1.0.0b1 | 1.0.0~beta.1 |
| 1.0.0-rc.1 | 1.0.0rc1 | 1.0.0fc1 | 1.0.0~rc.1 |
| 1.0.0 | 1.0.0 | 1.0.0 | 1.0.0 |

- Wheels, source distributions, installed metadata and the Python package entry
  in SPDX follow [Python version specifiers](https://packaging.python.org/en/latest/specifications/version-specifiers/).
  Offline bundle names and manifests use the product version.
- [Tauri](https://v2.tauri.app/reference/config/#version) carries the full
  version. Windows uses NSIS and numeric resources derived from the core version
  with a fourth component of zero. Compare full product versions for updates.
- Tauri merges `Info.plist` before signing the macOS app. The short version
  contains only the three numeric components. The [bundle build](https://developer.apple.com/library/archive/documentation/General/Reference/InfoPlistKeyReference/Articles/CoreFoundationKeys.html#//apple_ref/doc/uid/TP40009249-SW5)
  uses the development suffix shown above. Build numbers run from 1 through 255.
- The native builder normalizes the Debian control field before checksumming so
  [dpkg sorts the tilde before the final version](https://www.debian.org/doc/debian-policy/ch-controlfields.html#version).
  The downloadable file retains the full product version. The signed AppImage
  is a separate artifact.

## Channels

Prerelease tags stage draft prereleases and explicitly opt out of GitHub Latest.
Trial and prerelease binaries disable automatic checks and installation from
the stable feed. Test these builds manually. Keep the updater key and application
identifier unchanged. Before enabling stable checks on a new release line,
verify the actual Latest manifest and signed payloads. Existing installations
with a numerically higher version require a reviewed manual transition. See
[Updates](UPDATES.md) and the [release checklist](RELEASE.md).
