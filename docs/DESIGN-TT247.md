# TT247: recovery and delayed-response test fidelity

## Runtime and scope

Used Node 22, Next, TypeScript, ESLint, real PostgreSQL and Chromium 143/Playwright on a disposable database. Restored independent oracle tools for the full gate; presence alone is not execution evidence. No independent agents, theorem prover, expert review or production database were used. Request interception injects controlled network faults or delays around the real app and, in the delayed case, fetches an actual database-backed response. It is test instrumentation, not a production network or proof of every interleaving. Consulted the [React Strict Mode documentation](https://react.dev/reference/react/StrictMode): when root Strict Mode applies, development performs an extra effect setup/cleanup cycle, not a production guarantee. We independently wrote the test changes, without importing external code.

## Model, hypotheses and threshold

Admissible objects are mounted browser panels, their outstanding list requests and responses, an actual DB token, an uncertain marker, and a retry action. The observer may instrument HTTP in the test and control one DB row lock; it cannot infer which component initiated a request from global request ordinal. Count observed requests, responses and assertions; units of time are milliseconds, with bounded test deadlines rather than latency guarantees. For each exercised initial-failure test, all list GETs before user retry fail, the UI must show unavailable rather than falsely empty, and after retry is allowed a real listing must appear. For each exercised delayed-list case, a real pre-revocation live response is held, a different panel marks the same token uncertain while its revoke is DB-blocked, and after that response is delivered and its newly minted row appears, both panels must still show uncertainty. Failure is any counterexample to these stated conditions. The threshold for accepting this patch is passing the unchanged surrounding real-browser assertions, the new held-response-applied witness, affected suites and a successful build. These observations do not establish correctness over all request schedules or Class-A OS completeness.

H+ is supported for the tested controlled schedules; H− holds for any proposed observer relying solely on a global request number when extra startup requests can be issued by indistinguishable panels; H∂ covers effect lifecycle, timing, response ordering, storage availability and actual server failures. React documents development effect repetition as a diagnostic, not evidence of why every failed test occurred. Actual observed initial conditions were that one injected failure was followed by a successful state, and in TT190 two panels were already populated despite holding one selected GET. The exact request-to-panel mapping was not independently traced. Adjacent problems not solved include production app functionality, authentication/security, durable token reconciliation, behavior after reload or across all browsers, and overall OS parity.

## Experiments and repair

Baseline on the current checkout: TT190 delayed test 0/1, TT169 4/5, TT172 3/4 and TT165 2/4, matching last turn's failures. TT190 now waits until both panels have genuinely loaded, creates a token in panel 2 to cause a known refresh, captures and holds its real response, asserts the target token was live in that snapshot, and revokes from panel 1 while a real database lock blocks commit. The delivery is explicitly awaited and a newly created row must appear in panel 2 before its uncertain marker is checked again. This additional witness detects a misleading result where a response was merely delivered but never applied. Capture and delivery have explicit deadlines. The test continues to deny sessionStorage and checks both panels as before; it now attacks a stale *refresh* rather than claiming coverage of a stale *initial* load. Initial-load timing remains open.

Three initial-failure tests now fail every initial GET until the user-visible error has been asserted, then permit the retry. This tests service unavailability, rather than an implementation-dependent number of startup effects. The older-success/newer-failure token case likewise fails every newer GET until retry, rather than allowing the third request to repair the state before the assertion. Refresh-failure and out-of-order tests remain intact. No app code or feature was removed or changed.

After repair: TT190 3/3, TT169 5/5, TT172 4/4 and TT165 4/4 in real Chromium and PostgreSQL. TT190 was repeated after adding the response-applied witness and deadline/error handling; 3/3. TypeScript/Next production build, ESLint on the four changed scripts and `git diff --check` passed. These are regression-test reliability improvements and stronger witnesses, not demonstrated faster scripts: no controlled same-work benchmark or CPU comparison was run. Full gate status is recorded below when available.

## Negative space: misleading success shapes

1. One rejected initial request followed by a successful newer request does not establish error presentation; hold failures through retry.
2. A visible search box alone does not identify the panel with the held response; TT190 original baseline fails.
3. A global second GET does not identify a specific panel if mount effects issue extra requests.
4. A held response after state changed is not necessarily a stale live snapshot; inspect its actual DB-backed contents.
5. Delivering a response does not prove React applied it; require a newly minted row only present in the refresh.
6. Showing uncertainty before delivery says nothing about post-delivery state; assert it again after application.
7. Checking only the initiating panel misses peer synchronization; check both.
8. A warning after a completed DELETE is not the blocked-in-flight case; observe the actual PostgreSQL lock wait.
9. A server timeout is not rollback; blocked DB request can commit later.
10. Testing only normal storage misses denied sessionStorage; intercept actual storage operations in the browser.
11. An injected failure forever does not test recovery; lift the fault only immediately before retry and verify real rows.
12. A failed response with malformed body is not equivalent to an HTTP success; the surrounding tests retain both checks.
13. A fake API body is not a real stale DB snapshot; delayed test uses route.fetch.
14. A visible stale badge without checking the response-applied witness can pass before asynchronous rendering.
15. One passing rerun is not proof of no flakiness or every interleaving.
16. A build or green test suite is not production security, accessibility, privacy, performance, or complete OS certification.
17. Strict Mode documentation alone does not prove this instance's request causality; explicit network evidence is needed.

## Six distinct mechanisms / counterattacks

| Construction and artifact | Established evidence | Cheapest attack and unresolved interface |
|---|---|---|
| Fixed global request ordinal, old TT190 | Reproduced 0/1 on dev server | Repeat mount requests; original mapping problem, test replaced. |
| Select loaded panel by DOM search box, old TT190 | Both boxes present in baseline | Both panels may already render; local identification gap. |
| One-shot fault, old recovery tests | Reproduced TT169 4/5, TT172 3/4 and TT165 2/4 | Additional startup GET succeeds; local experiment-control gap. |
| Fault every GET until explicit retry, changed tests | 5/5, 4/4, 4/4 | Retry while service remains down or late failure after newer success; retained tests cover some, not all schedules. |
| DB lock plus delayed real refresh, TT190 | 3/3, including newly minted row applied and two uncertainty markers | Browser closes, extra refresh, lock or storage timing; deadlines and single-held-response assertion bound test, no universal proof. |
| Durable operation journal (design only) | Causal proposal to reconcile late commits | Crash between journal and mutation unless one transaction, retention/authorization/mixed versions; original reconciliation gap. |

Every row is an experiment, counterexample or causal design; alternatives are not independent-agent implementations. See `DESIGN-TT244.md` and `DESIGN-TT246.md` for prior guard portfolio and deployment boundaries.

## Remaining gap

The earlier completed full gate failed density checks and other browser suites; this turn does not establish green, nor ten Class-A features, full visual review, original artwork, a Pareto speedup, or defensible modern-OS distance. Next: test a held *initial* list response with panel-identifiable control, inspect real production-mode behavior, investigate the Files dual-pane failure without weakening it, and run completed whole-app accessibility, privacy and visual reviews.

## Gate follow-up

Full gate `.cache/gate/20261130T162352Z/run-4504-Vxx7zB` was started after oracle preparation and run on the dev server. All four repaired suites passed in that run (TT190 3/3, TT169 5/5, TT172 4/4, TT165 4/4). Files TT55 also passed 15/15 in this run; this does not diagnose or erase its earlier failures. Before the gate finished, it reported failures in TT70 sealed spreadsheet recovery, TT134 review repairs (GitHub framing), TT132 planner, TT129 offline and TT122. The run was intentionally stopped during e2e-a11y; results generated by interruption are not a completed a11y result, and later density suites were not run. The server was Next dev, so the offline failures do not establish production service-worker behavior. No diagnosis is claimed for the other failures.

The TT122 failure identified an exact selector issue: the substring `Lap` also matched a dev overlay control named `Collapse issues badge`. Changed the test to require the exact accessible name `Lap`; a separate full TT122 rerun passed 3/3. No additional full-gate run after this one-line selector repair was completed, and this test-only change does not repair any application code.
