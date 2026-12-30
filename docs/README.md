# Project Documentation

This directory uses a **guide-first documentation model**. The English and Persian guides are the complete user manuals, the feature references, and the live renderer samples. They teach the feature, show runnable Markdown examples, and are rebuilt into the official PDFs under `examples/`.

Feature documentation is intentionally **not** split into separate reference pages. Earlier standalone feature notes were retired because they duplicated the guides and created drift. Keep user-facing explanations in the guides, and keep this directory focused on operations, release discipline, security, and documentation policy.

## Canonical user guides

- [English guide](./guides/GUIDE.en.md) — complete English user manual and live rendering sample.
- [راهنمای فارسی](./guides/GUIDE.fa.md) — complete Persian user manual and RTL/Persian live rendering sample.

Get [all six PDF samples](https://mragetsars.github.io/Mardas-Folio/) or run `./scripts/build_examples.sh` in the repository root to build them under `examples/`. Git tracks the editable sources and required assets. See [sample publishing](./MAINTENANCE.md#publishing-the-current-samples) for verification and updates.

### Native document guides

Sheets and résumés are JSON documents, so each has its own guide written in its own format. Open one in the app to see the editor it describes, or publish it to PDF, HTML or LaTeX to see the output. They are also regression fixtures for the Sheet and Résumé engines.

- [English Sheet guide](./guides/GUIDE.en.sheet.json) and [راهنمای برگه](./guides/GUIDE.fa.sheet.json): pages, sizes, orientation and margins; grids and spans; cell appearance; Markdown inside cells; direction and alignment; fitting, continuation and overflow.
- [English Résumé guide](./guides/GUIDE.en.resume.json) and [راهنمای رزومه](./guides/GUIDE.fa.resume.json): a clearly fictional résumé that uses every section kind and a custom section, optional fields, years, months and days in dates, ongoing entries, hidden data, and publication settings.

The Editor holds content and structure; **Export** opens Publishing Studio,
where presentation is decided. A Sheet's or Résumé's tools sit in the toolbar
row under the tabs, where Markdown's formatting does. In Sheet, double-click a cell or select
it and press Enter to write in it; the writer is never smaller than a
comfortable size, however small the printed cell. Use **Cell actions** for
placement and **Page and grid settings** for the grid. Paper size, cell styling,
print fit and continuing overflowing cells are under **Document design** in the
Studio. In Résumé, select content on the page to edit it and use the outline to
find a section; the template, page fit, photo and the rest of the presentation
are in the Studio.

ویرایشگر محتوا و ساختار را نگه می‌دارد و دکمهٔ «خروجی» استودیو انتشار را
باز می‌کند که ظاهر در آن تعیین می‌شود. ابزارهای برگه و رزومه مانند ابزارهای
قالب‌بندی Markdown در نوار ابزار زیر زبانه‌ها قرار دارند. در برگه، روی یک خانه دوبار کلیک کنید
یا آن را انتخاب کنید و Enter بزنید تا در آن بنویسید؛ ویرایشگر خانه هرقدر هم
خانهٔ چاپی کوچک باشد، اندازه‌ای راحت دارد. برای جابه‌جایی از «ابزارهای خانه» و
برای شبکه از «تنظیمات صفحه و شبکه» استفاده کنید. اندازهٔ کاغذ، سبک خانه‌ها،
جای‌گیری در چاپ و ادامهٔ خانه‌هایی که جا نمی‌شوند در بخش «طراحی سند» استودیو
است. در رزومه، محتوا را روی صفحه ویرایش کنید و بخش موردنظر را از فهرست بخش‌ها
بیابید؛ قالب، جای‌گیری در صفحه، عکس و بقیهٔ ظاهر در استودیو تنظیم می‌شوند.

Their published outputs are not committed. Build them as described in the [maintenance workflow](./MAINTENANCE.md#native-document-guides).

## Operations and governance

- [Changelog](./CHANGELOG.md) — version-by-version release ledger.
- [Release checklist](./RELEASE.md) — release gate, build, tag, and artifact workflow.
- [Maintenance workflow](./MAINTENANCE.md) — routine local checks, guide builds, distribution builds, and patch hygiene.
- [Engineering guide](./ENGINEERING.md) — module ownership, fixtures, behavioral testing, design-system rules and verification commands.
- [معیارهای نگارش و انتشار](./UX_AUTHORING_AUDIT.fa.md) — usability criteria and acceptance scenarios for native documents.
- [قرارداد محیط کار](./WORKSPACE_PRODUCT_CONTRACT.fa.md) — workspace interaction requirements.
- [Versioning](./VERSIONING.md) — product lifecycle, validation and release metadata.
- [Security policy](./SECURITY.md) — trust boundaries for Markdown, HTML, assets, Studio, the typesetter, and PDF metadata.
- [Native distribution](./DISTRIBUTION.md) — Windows/macOS/Linux package contracts and clean-machine release boundary.
- [Desktop update readiness](./UPDATES.md) — signed updater metadata, key handling, and activation gates.
- [Documentation system](./DOCUMENTATION.md) — ownership rules for guides, operations docs, changelog entries, and generated examples.
- [Architecture decisions](./architecture/) — accepted desktop product boundaries, sidecar protocol, and frozen-runtime design:
  - [Desktop product boundaries](./architecture/ADR-001-desktop-product-boundaries.md)
  - [Sidecar IPC](./architecture/ADR-002-sidecar-ipc.md)
  - [Frozen runtime](./architecture/ADR-003-frozen-runtime.md)
  - [Native Tauri shell](./architecture/ADR-004-native-tauri-shell.md)
  - [Service and UI module boundaries](./architecture/ADR-005-service-and-ui-module-boundaries.md)
  - [Sidecar protocol v1](./architecture/SIDECAR-PROTOCOL-v1.md)

## Rule of thumb

When writing for users, update `docs/guides/GUIDE.en.md` and `docs/guides/GUIDE.fa.md`, and the native Sheet or Résumé guides when the change is to one of those document types. When documenting a release gate, maintenance command, security boundary, or documentation policy, update the appropriate operations file above. Do not create a parallel feature manual under `docs/`.
