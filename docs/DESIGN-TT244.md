# TT244/TT245: routine generation guard (bounded work)

## Environment and scope

Work used this repository, Node 22, TypeScript/Next build, a disposable PostgreSQL instance, HTTP, and real Chromium 143. No independent agents, theorem prover, expert review, or independent security audit were used. Browser compatibility test intercepts a real browser's GET response to remove a field; it is not an actual old-server deployment. PostgreSQL is an actual database, not a simulator. Source consulted: PostgreSQL [CREATE TRIGGER](https://www.postgresql.org/docs/current/sql-createtrigger.html) and [transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html). No external implementation code was copied.

## Model and threshold

Objects: one `routines` row, its enabled boolean, its UUID generation, and clients that have observed that UUID. Access: Read Committed PostgreSQL and HTTP; legacy writers may issue ordinary INSERT/UPDATE/DELETE. Count successful operations and intervening committed row updates, not wall-clock speed. Conditional claim: for each guarded update using an observed token, if no UUID collision, restoration/reuse, privileged schema/function tampering, trigger bypass/disable period, or unusual trigger interaction occurs, and all intervening updates fire the installed trigger, then any intervening row update makes the observed token stale. A conditional UPDATE checks token and trigger catalog in one statement. Two requests with the same token cannot both update the row under these assumptions. Evidence threshold for this bounded claim: migration, real HTTP/DB ABA, no-op and concurrent tests, plus browser regression. This is experimental support, not formal proof of all deployments. The objective of a complete Class-A PWA OS is much broader and no passing threshold for it has been met.

H+ is supported for this bounded conditional safeguard; H− applies to detecting arbitrary unrecorded writes after a trigger was disabled and later re-enabled (the old observation and history can be indistinguishable); H∂ covers trigger configuration, transaction isolation, privileges, collisions, restore and deployment. PostgreSQL documents that under Read Committed an UPDATE waiting for another UPDATE re-evaluates its WHERE on the updated row; it does not establish exactly-once execution or protect cross-row invariants. BEFORE row triggers may alter NEW; this does not protect against privileged alteration, disabled triggers, replication bypass or later conflicting trigger behavior. The open interface is operational integrity/history of the trigger and durable result reconciliation.

## Construction and deployment

`src/db/migrations/tt244-routine-generation.sql` adds the UUID column and installs an all-insert/all-update BEFORE trigger; rerunning deliberately rotates all existing tokens. Apply it *before* deploying code that selects the column; back up and schedule maintenance, as the transaction locks/updates the table. It requires PostgreSQL 13+ and sufficient privileges. Deployment should verify schema, trigger and permissions, and prohibit application writers from disabling/altering it. Recovery after any bypass requires re-running migration before guarded requests are trusted; current catalog state cannot reveal prior bypass. Sandbox bootstrap installs it after disposable schema push. Rollback/rolling upgrade and restore should be planned by the operator; no live production migration was performed.

The new `/api/routines/guarded` POST is a distinct endpoint: the old `/api/routines` POST can interpret an unknown operation as routine creation. The UI requires a generation and does not fall back to a weaker write; missing-token older servers therefore disable toggles. Existing PATCH is retained for legacy compatibility and may still overwrite without a guard. Catalog check rejects missing/disabled expected trigger and replication role in that statement, but verifies identity/configuration, not function body integrity or historical operation. 409 intentionally conflates missing, stale, and unavailable guard. UI notices remain uncertain because a client timeout does not roll back a server transaction. Updates to unrelated routine fields also invalidate tokens by design.

## Result shapes that do not meet the contract

1. Comparing only `enabled`: ABA passes; HTTP and browser ABA attacks distinguish it.
2. Client-only lock: another panel writes; two-panel test.
3. Read then unconditional write: competing update between statements; concurrent test.
4. Timestamp as revision: limited resolution and clock behavior; repeated writes within its unit.
5. In-memory revision: restart loses history; restart attack.
6. Token generated only by new API: legacy SQL no-op; SQL-writer attack.
7. Trigger only on `enabled` column: unrelated write or trigger-induced change; all-update test needed.
8. Guard preflight then update: configuration can change between steps; catalog predicate belongs in mutation.
9. Accepting malformed tokens: database cast errors or unintended behavior; malformed test.
10. Treating a missing row as success: delete before click; existing browser test.
11. Treating timeout as rollback: held row lock with later commit; TT241 test.
12. Retrying blindly after lost response: duplicate or ambiguous operation; durable request-ID/result retention required.
13. Silent fallback to old PATCH: missing-generation browser test.
14. Reinstalling trigger without rotating existing tokens: a bypass history remains invisible; migration re-run test.
15. Assuming enabled catalog proves uninterrupted history: disable, mutate, re-enable; history not observable from current catalog.
16. Calling backend protection authorization: authenticated/authorized access is separate and not established here.
17. Equating build success or one app review with full OS, Class A, graphics, privacy or performance acceptance.

## Mechanism portfolio and attacks

| Mechanism / artifact | Established portion | Strongest cheap attack and unresolved interface |
|---|---|---|
| Boolean CAS, TT243 HTTP suite | Changed current boolean rejected | ABA passes; original history problem remains. |
| Client lock, Routines toggleLocks | Prevents same-panel overlap | Two contexts bypass; local gap, not cross-client safety. |
| Transaction row lock | Serializes writers while held | Stale observer before lock still has no revision; local interface. |
| UUID + DB trigger, this migration and tests | Conditional observed ABA/no-op/conflict rejected in tested database | Disable, write, re-enable; history and privileged tampering remain. |
| Monotone DB sequence/revision | Counter per write could replace UUID collision assumption | Reset/restore/overflow and bypass; not implemented or proved. |
| Append-only durable request log | Could reconcile request IDs and ambiguous outcomes | Crash between recording and mutation; needs atomic transaction, retention and idempotency design; original reconciliation gap. |

Every alternative here is an executable artifact elsewhere, a testable counterexample, or a causal design—not a claim of independent implementation. No imported result shows whole-system correctness.

## Evidence and residual gaps

Baseline TT244 HTTP suite: 0/5 with no generation field. After implementation: 7/7 (including malformed UUID and migration rerun). TT243 legacy HTTP 7/7, TT240 HTTP 6/6; real Chromium TT240 2/2, TT241 1/1, TT242 3/3, and expanded TT243 3/3 including ABA and missing-generation interception. TypeScript and optimized Next build passed. These tests use one disposable deployment, not exhaustive interleavings, production migration, assistive technology, security or compatibility certification. The full gate initially refused at absent independent oracle prerequisites; see turn report for any subsequent run. Earlier full gate failed density limits (TT124 Routines, TT125/TT123 Files); they were not relaxed.

No claim of ten Class-A features, exhaustive all-app visual review, original artwork, significant Pareto speedup, or complete OS equivalence is made. Existing historical ledger numbers are not verified modern-OS coverage. Next high-information work: test an actual old server/new client and rolling deployments; implement durable request/result reconciliation; verify trigger integrity and recovery after bypass; run the full oracle gate, remediate density without hiding content, and undertake independent app-by-app usability/security/performance reviews.

Full gate subsequently ran at `.cache/gate/20261130T062105Z/run-2931-nHQstU`, exit 1. Guarded HTTP 7/7, expanded browser 3/3 and a11y 9/9 passed. Failing suites: e2e-tt194-files-typeahead, e2e-tt190-revoke-panels, e2e-tt55-files, e2e-tt172-backup-inventory, e2e-tt169-storage-recovery, e2e-tt165-token-recovery, e2e-layout, e2e-tt70-seal, e2e-tt129-offline, e2e-tt122, tt124-density, tt125-density, tt123-density. The density observations were Routines 306/300, Files 366/260 and 367/320, respectively. Other failures include timeouts or unexpected UI state; they were not diagnosed or independently rerun and must not be dismissed as flaky. The gate used a disposable dev server; offline/service-worker failures do not establish behavior of a production build. All failures remain open.
