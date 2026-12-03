# TT250 — Writer unlock prompt ownership

## Runtime, model and evidence threshold

Tools actually used: Node 22, Next development server, PostgreSQL in a disposable database, Chromium 143/Playwright, TypeScript/Next build, Python python-docx, msoffcrypto-tool and openpyxl. No independent agents, simulator, theorem prover, expert review or production database were used. Real browser tests dispatch the existing close button via script because the modal prevents pointer access to the window behind it; this is not a real pointer click. External documentation consulted: [React useEffect](https://react.dev/reference/react/useEffect) describes effect cleanup and out-of-order async responses; [AbortSignal](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) describes cancellation signaling, not server rollback. No third-party implementation code copied.

Objects: a Writer window, a load effect, its encrypted document and ask-queue request; separate windows have separate owner signals. Information: in-process lifecycle, HTTP results, and browser-visible prompts; the experiment cannot observe all interleavings. Count requests, queue entries and settlements; browser test wait tolerance 25 seconds. For every tested effect, once cleanup runs, that effect must no longer leave its unlock ask pending or apply a late document; canceling one must not cancel the other. Active load must still open an independently created encrypted DOCX. Success here requires baseline counterexample, active and queued owner attacks, encrypted recovery and lifecycle retests, and build. This is bounded evidence, not proof of all paths or an all-Class-A OS. Similar but different problems: recovery-prompt ownership, user-initiated file input, stale path changes, HTTP cancellation/server rollback, document integrity/security audits, and assistive-technology review.

H+ is supported by tested active/queued window cases; H− applies to global cancellation if independent requests must survive; H∂ covers lifecycle, queue order, path transitions, synchronous decryption and untested caller paths. React effect cleanup and JavaScript signals do not establish complete browser scheduling, persistence, privacy or reliability. Open interface: independently owned recovery prompts and user-initiated file opens, plus path replacement and any async completion after cleanup.

## Construction and evidence

Writer's initial effect creates an AbortController and passes its signal into `loadBytes` and `unlockOffice`; cleanup aborts it, preventing an ownerless queued or visible unlock prompt. It also avoids committing a parsed document or fallback toast after cleanup. The signal remains optional for existing user-driven and recovery calls; they are not claimed fixed. Baseline actual Chromium/PostgreSQL two-window experiment failed 0/1: after programmatic close the first prompt remained. After patch, active-owner and queued-owner attacks pass 2/2 and the remaining real DOCX unlocks. Queue TT249 5/5, spreadsheet owner 1/1, spreadsheet stale reads 2/2, encrypted recovery TT70 2/2, document lifecycle TT69 6/6, production build/TypeScript and test ESLint passed. A distinct queued-owner case was added after the patch. These tests used a disposable dev server, not production deployment.

## Negative space

1. Hide a prompt but leave it queued; queue/other owner test.
2. Cancel all prompts; independent second window test.
3. Cancel active but not queued; separate queued-owner attack.
4. Cancel queued but not active; separate active-owner attack.
5. Check a window disappeared without checking prompt; baseline fails.
6. Check prompt disappeared without unlocking second window; second real document must open.
7. Treat programmatic click as pointer interaction; test explicitly labels it.
8. Fake an encrypted response; test uploads real encrypted DOCX.
9. Treat abort as server rollback; no such claim.
10. Check only before await; signal and post-await guard are both required.
11. Treat user-driven import as effect-owned; not connected here.
12. Treat recovery prompt as fixed; it remains unowned.
13. Test one current request but not competing windows; test opens two.
14. Assume no UI update after cancellation without testing late parsing; guard exists but delayed parse attack remains open.
15. Ignore error-path async blank document; guard after await added, but no held-out error attack.
16. Count development Strict Mode as a production guarantee; tests and constraints explicitly separate them.
17. Treat build or selected tests as an OS security, accessibility, speed or Class-A certification.

## Six approaches and attacker-specific gaps

| Mechanism/artifact | Evidence or causal construction | Strongest cheap attack and gap |
|---|---|---|
| Existing live flag | Checks before load, baseline 0/1 | close while prompt open; local lifecycle gap |
| Global cancel-all | Existing ask queue supports it | second owner's request disappears; violates isolation |
| Per-effect signal | Active/queued real-browser tests 2/2 | independent recovery prompt or file input; uncovered scope |
| Shared single-flight unlock | Design only | two document owners/passwords wrongly coupled; original ownership issue |
| Owner-keyed queue | Design only | reused key or nested ownership; no implementation/proof |
| Network abort | Design only | already queued dialog or server work survives; not equivalent to queue cancellation |

The alternatives are counterexamples or causal models, not independent agent implementations. Prior scope and portfolio in DESIGN-TT249 remain applicable.

## Limits

No ten Class-A features, comprehensive all-app visual review, original graphics, significant measured Pareto speedup or credible quantitative modern-OS distance achieved. Recovery prompts and Writer user-selected file imports remain open. Previous full gate failed six suites (DESIGN-TT249); current gate status recorded below when known. Next high-information test: close a Writer/Spreadsheet window with a recovery-password dialog open while another owner's dialog remains queued; then implement owner cancellation without breaking draft retention.

### Current full-gate attempt

The disposable full gate was stopped before completion while `e2e-tt231-storage-duplicates` was running; no final gate verdict is available. The preceding TT250 Writer suite passed 2/2, TT249 owner 1/1, TT248 stale load 2/2, TT246 deployment 4/4 and TT244 generation 7/7 in that run. Many later browser and density suites did not run, so this is not a green full gate. Logs were under `.cache/gate/20261203T005008Z/run-4460-kDjNUZ` in the test environment.
