# TT249: owner-scoped spreadsheet unlock prompt

## Scope, resources and evidence threshold

Used this checkout, Node 22, TypeScript/Next build, real PostgreSQL, Chromium 143/Playwright, and test-only Python msoffcrypto, openpyxl and python-docx. No independent agents, theorem prover, simulator, production database or independent expert review were used. The full gate requires independent oracle packages; their presence alone does not establish correctness. Consulted [MDN AbortSignal](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal): abort signals communicate cancellation; an already aborted signal must be checked and event listeners should be removed on normal completion. No external implementation code was copied.

Objects are ask queue entries, independent owner signals, and a spreadsheet effect opening an encrypted workbook. Access is in-process queue operations and an effect-scoped AbortController; real browser test opens two encrypted files on a disposable database. Count queue entries and settlements, with 25-second browser wait bounds; no latency or performance target is established. For each signaled ask, an already-aborted owner must not enqueue; aborting an active or queued request must settle only that request as cancellation; other queued requests remain usable. For spreadsheet unlock only, effect cleanup aborts its own pending prompt. Success of this bounded claim requires unit cancellation, reentrant validation and independence attacks, a real two-window browser test with counterexample against previous code, existing encrypted recovery/lifecycle and build. Evidence is finite, not a formal proof for every schedule. Adjacent problems include canceling HTTP/server work, a draft-recovery prompt or Writer prompt already open, hostile signals, authentication, mobile assistive technology, and full PWA OS parity.

H+ is supported by targeted experiments for this scoped behavior. H−: without owner identity, indiscriminate cancel-all cannot both remove one owner's request and preserve another. H∂: applies only to callers passing a signal and to ordinary cooperative event dispatch; browser lifecycle, already completed validation and other prompts have different boundaries. Abort does not roll back server writes. Open interface: owner-scoped cancellation for recovery dialogs and other modules, including when the requester disappears after a prompt opens.

## Construction and tests

`askForm` accepts an optional signal, returns null if already aborted, subscribes to abort for that specific ID, and removes the listener on any settlement including cancel-all. `askText` forwards it. `unlockOffice` optionally accepts a signal; Spreadsheet creates one per load effect and aborts it in cleanup. Other callers retain their original behavior. Reentrant validators can abort while `answerAsk` is executing: it now checks whether its own ID still exists before proceeding, and removes by ID rather than stale index. Validation remains synchronous; JavaScript cannot interrupt a running decrypt in the same event loop.

Baseline browser counterexample: previous Spreadsheet implementation left its visible dialog after the owning window was programmatically closed (0/1). Patched real two-window browser test 1/1: both prompts genuinely queued, active owner's actual close control is invoked by script because the modal blocks pointer access, its dialog disappears and the other workbook unlocks with its own password. It is not a claim that users can click through the modal. Unit test 5/5 includes pre-abort, active versus queued independence, abort during validator (new patch-specific attack), and abort after settlement. Original queue suite TT28 5/5, TT248 delayed import/read 2/2, encrypted recovery TT70 2/2, lifecycle TT69 6/6, Next production build and targeted ESLint passed. Browser tests used a development server, not production deployment. No full-OS or security certification follows.

## Negative space: misleading results

1. Hide dialog visually but leave promise pending: queue/settlement test.
2. Cancel all dialogs: queued owner independence test.
3. Cancel by stale array index: validator-abort attack.
4. Observe abort only after queuing a pre-aborted signal: pre-abort test.
5. Leave abort listener after normal response: late-abort test; code removes it.
6. Abort active but not queued: queued owner test.
7. Keep active but accidentally drop next: active owner test.
8. Ignore dialog already shown and check only pre-prompt liveness: browser baseline.
9. Check disappearance without confirming the second dialog works: browser unlock assertion.
10. Replace real XLSX with synthetic marker: actual encrypted workbook and database.
11. Mistake scripted click for normal user pointer access: explicitly disclose instrumentation.
12. Cancel HTTP and assume database rolled back: no such claim.
13. Simultaneous owner cancellation and synchronous validation assumed impossible: explicit reentrant test.
14. Treat timeout as proof of complete absence: bounded real test only.
15. Apply cancellation to a shared signal accidentally: other owner uses separate signal in tests.
16. Treat Writer and recovery prompts as fixed: they do not pass this signal.
17. Treat successful build as whole-OS Class-A certification: no such claim.

## Mechanism portfolio

| Mechanism / artifact | Tested or derived portion | Adversary and exact interface |
|---|---|---|
| Final liveness flag, TT248 | Blocks stale continuation after await | Already displayed prompt remains; browser baseline; local gap. |
| Global cancel-all, existing ask store | Closes all queued asks | Another window loses its ask; wrong ownership, local counterexample. |
| Owner signal + ID-scoped removal, this patch | Unit 5/5 and browser 1/1 | Listener propagation sabotage or reentrant validator; latter tested, hostile event manipulation not covered. |
| Abort network fetch | Could avoid pending client work | Server may finish; cannot remove already enqueued dialog alone; causal design. |
| Explicit owner-keyed queue API | Could remove all asks belonging to a window | Owner ID reuse and ownership propagation; not implemented; local design. |
| Shared operation journal | Could reconcile durable server operations | Crash and atomicity/retention; does not solve prompt lifecycle by itself, different reconciliation problem. |

Each alternative is a counterexample or causal design, not a claim of six implementations or independent parallel agents. See DESIGN-TT248 for 17 earlier negative shapes and prior load portfolio.

## Limits and next step

The mandatory ten Class-A features, exhaustive all-app visual review, original graphics and measured significant Pareto speedup are not achieved. Historical ledger figures are not independently validated modern-OS coverage. Highest-information next work: use owner cancellation for recovery and Writer prompts, test queued owner cancellation during real navigation/path replacement, and independently assess accessibility and production deployment. Last completed gate had four failures (DESIGN-TT248); this turn's gate outcome is recorded below.

## Completed full gate

Gate `.cache/gate/20261201T000939Z/run-3007-oqwPwQ` completed exit 1: failed e2e-tt55-files (dual-pane paste), e2e-layout (dock magnification), e2e-tt129-offline (four cases on the dev server), e2e-tt128-photos (slideshow), tt124-density (Routines 306/300), and tt123-density (Files 366/320). None was diagnosed or waived; a dev-server offline failure does not establish production behavior. TT125 density happened to pass in this run and is not proof of a general fix. New owner test 1/1, TT248 2/2, TT70 2/2 and accessibility suite 9/9 passed in this gate.
