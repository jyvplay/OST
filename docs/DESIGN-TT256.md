# TT256 — bounded CSV correctness and alpha handoff

## Runtime and outcome

Used shell, Node 22, npm, TypeScript, ESLint, Git/GitHub CLI, CPython's standard `csv` module, and a web search. No independent agents, theorem prover, browser, real device, database server, simulator or external reviewer was used this turn. Existing npm dependencies were installed from the lockfile; no production dependency or external code was added. This is not a visual audit and no module is certified Class A. There is no evidence for ten newly completed Class A features. The requested whole-OS percentage is not measurable responsibly without a weighted, device-tested inventory; the register's `built` labels are not independent production certification.

Previous-turn follow-up: TT255's full gate failed, with live GitHub framing and data-dependent Files/Routines density failures (see `DESIGN-TT255.md`). Those failures were not re-run or fixed here. We did not claim they passed. No full gate was run: the required exclusive disposable PostgreSQL server, browser and independent oracle corpus were not provisioned. A separate inspection found Contacts autosaves can overlap and an unmount flush can race an outstanding write; the status version only protects the displayed status, not the final server contents. Do not infer this turn repairs Contacts. It needs a serialized, revision-aware save protocol and tests for delayed writes, path changes, offline replay and pagehide.

## Contract and result

For valid delimited text within 64 MiB of UTF-8-encoded input, return rows with explicit empty fields and blank records intact. Empty input is zero rows. `limitRows` is an integer 0–1,000,000; return at most that many rows and flag omitted records. Reject fields over 1,048,576 UTF-16 code units (including unquoted and doubled-quote paths); report UTF-8 byte size. Preview reports columns omitted anywhere in the input, including hidden rows. Malformed quoted input remains best-effort with warnings, not a standards-complete recovery guarantee. This library is a separate CSV implementation; the main Spreadsheet and Tables currently use other parsers, so these fixes must not be described as UI end-to-end improvements.

Fixed: dropped final blank records, lost quoted empty EOF field, off-by-one row limit, unchecked invalid limits, missing field cap on unquoted and escaped quotes, misleading UTF-8 byte count/limit, and preview hidden-column miscount. The old test expecting zero hidden columns was corrected to one, not relaxed. A field that is too long in an omitted row can still cause refusal; the parser does not promise lazy validation. The bounded write-side formula guard remains incomplete (including leading whitespace and some minus-prefixed payloads); do not treat CSV export as safe for untrusted spreadsheet content. `writeCsv` preserves its existing opt-out and behavior.

H+ is supported by bounded examples and differential testing, not a universal proof. H−: unrestricted native OS equivalence is outside a browser's privileges. H∂: storage durability, background execution, supported APIs and permissions depend on browser, platform and user decisions. MDN describes best-effort storage eviction and persistent-storage distinctions: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria . A self-hosted Next/PostgreSQL service is also a runtime requirement of this repository; a PWA install does not turn it into a single self-contained offline HTML file.

Six alternatives and falsifiers: (1) pop a last empty row: fails `a\n\n`; (2) count one extra row then truncate implicitly: fails exact limit; (3) cap only quoted fields: fails a long unquoted field; (4) JS length as bytes: fails `é`; (5) measure columns after slicing: fails `[a,b]` with one shown column; (6) delegate everything to another parser: needs license, footprint, integration, malformed-input and security review, not performed. The implementation uses explicit row and field accounting, UTF-8 measurement, and source-width preview. Its remaining gaps are parser coverage and callers/integration, not a proof of the entire OS.

## Checks

- `npm run typecheck`: passed.
- Scoped `eslint src/lib/csv.ts`: passed.
- Existing `tt139-engines`: 57 passed, 0 failed.
- New `tt256-csv`: 4 passed, 0 failed, including row/field boundaries, multibyte size, and empty rows.
- New `tt256-csv-oracle`: 1 passed, 0 failed; 300 deterministic valid CSV books compared in both directions with CPython's independent `csv` reader/writer. Neither this nor the examples prove malformed input behavior exhaustively.
- `JOBS=2 bash scripts/run-fast.sh tt256-csv tt256-csv-oracle`: passed. An attempted `HARNESS_ONLY=1` invocation correctly failed with zero selected tests; rerunning without that filter passed. No speedup was benchmarked or claimed. The two new suites were added to the existing pure gate.

## Alpha roadmap / next highest-information tests

1. Establish an isolated, repeatable production build + PostgreSQL + browser baseline; investigate TT255's density/session-data and certificate failures without raising bounds or weakening assertions. Capture screenshots for every app at compact and wide sizes and review with keyboard/screen reader.
2. Eliminate data-loss risks: serialized, revision-checked document writes (including Contacts), explicit pending/offline/conflict states, recovery after crash and safe independent backup/restore drills. Test multi-window and two-tab racing writes, disk-full, disconnect, kill and power interruption.
3. Long sessions: repeatable 8–24-hour multi-window soak on at least two actual devices/browsers, sleep/resume and clock change, memory/CPU/battery measurements, tab discard and restore, focus and input-device coverage. Define budgets before measurement.
4. Multimedia: validate actual codec/container playback and editing/export on real files and hardware, large-file memory limits, permission revocation, offline behavior and honest unsupported cases. Add externally generated fixture/oracle comparisons and project recovery.
5. Integrate the corrected CSV engine only after mapping semantics to existing import/export UX, migration and formula-injection policies; exercise real import previews and round trips. Compare all parsers rather than quietly replacing established behavior.
6. Publish explicit support matrix, security/privacy threat model, accessibility and device acceptance results; define a weighted feature inventory and evidence-based maturity metric before estimating parity or production readiness. Native-only goals require a separately designed and tested native component, not a PWA claim.
