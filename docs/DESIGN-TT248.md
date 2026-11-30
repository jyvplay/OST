# TT248 — stale spreadsheet load and protected-file prompts

## Actual resources and evidence threshold

Used this repository, Node 22, Next development server, TypeScript production build, PostgreSQL, Chromium 143/Playwright, Python msoffcrypto-tool, openpyxl and python-docx. Real HTTP/database operations were used; browser request interception delays actual HTTP responses. No independent agents, theorem prover, human expert audit, production DB or simulator was used. Other independent oracle tools were installed for the full gate; installation is not a passing result. The actual test stimuli include deliberate network delays; they are not claims that these delays occurred naturally in production. React's [effect documentation](https://react.dev/reference/react/useEffect) describes cleanup and possible out-of-order responses, and [Strict Mode documentation](https://react.dev/reference/react/StrictMode) describes development-only effect replay under applicable boundaries. No code was copied from these sources.

Admissible objects: a spreadsheet window, its path, async load effect, HTTP import/read results, password prompt and protected workbook. The test can delay a response and close a window but cannot enumerate every scheduler interleaving. Resources counted are observed dialogs, responses and requests, not user-perceived speed. For every stale load in the bounded design, if cleanup runs before the import error or encrypted read finishes, its later completion must not enqueue an unlock prompt or update protection state; for an active load, correct protected open and recovery must remain functional. Failure means a stale continuation causes such a side effect or an active open/recovery regresses. Observation of no dialog is bounded to one second after delivered test responses; it is not a universal proof. Required evidence threshold for this bounded patch: pre-patch counterexample, real encrypted workbook/DB/Chromium retest, a distinct read-stage attack, affected lifecycle/layout/encryption tests, and build. The full OS, Class-A and all-app goals have not met their own threshold.

H+ is supported for tested stale import/read completions. H− holds for a system that cannot distinguish an obsolete completion from a current one but is expected to suppress only the former. H∂ covers cancellation timing, paths, component lifetime and prompts already enqueued. React cleanup ordering is not a guarantee of server rollback and does not cancel an already queued modal. The open interface is ownership/cancellation of a prompt that was already opened when its owner unmounted, and any unobserved late completion or cross-window behavior. This patch does not implement that cancellation.

## Mechanism and experiments

An XLSX load effect previously checked `alive` only after all awaits, while its error branch could fetch encrypted bytes, enqueue `unlockOffice`, and mutate protection state first. The changed effect checks liveness on entry to the error branch, after the encrypted read, after the prompt returns, and after decrypted import; obsolete failures do not emit a toast. This prevents those later side effects when cleanup already happened. It does not cancel a prompt already open before cleanup, abort the HTTP operation, or provide cross-window authorization. Writer's independent load path was not changed.

Baseline existing `e2e-tt70-seal`: 1/2 (spreadsheet prompt stayed open during dev-server recovery); after patch 2/2, including password-changed draft, wrong password, cancel, restore, retained current encryption, and independent decryption/read. This is consistent with an obsolete effect enqueueing a duplicate prompt, but no per-effect request trace proves the precise count or identity of every baseline prompt.

New `e2e-tt248-sheet-stale-load`: actual encrypted XLSX uploaded to disposable DB. It holds the real import error or encrypted-file read response, closes the window, delivers it, then observes the DOM for one second. On the original code the import attack failed 0/1 (observer recorded four mutations containing an ask); on the repair import and separately added read attack passed 2/2. A later rerun after build also passed 2/2. The count of DOM mutations is not the count of dialogs. TT70 seal passed 2/2, TT69 lifecycle 6/6, spreadsheet layout 7/7, and Next production build/TypeScript passed. These browser tests used a development server, not an independently deployed production server. The new suite is included in the gate and requires the same exclusive disposable DB and server.

## Negative space: 17 misleading result shapes

1. Checking liveness only at final render does not stop an earlier prompt; delayed-import attack.
2. Checking only before starting read does not protect a delayed read; read-stage attack.
3. Checking after prompt but not before it still creates an orphan dialog.
4. Suppressing a prompt from an active load would break legitimate unlocking; TT70 active path.
5. A cancelled network client is not proof that the server did not process a request.
6. A closed window without delayed response does not exercise stale continuation.
7. A simulated encrypted marker is not an Office package; real encrypted XLSX is uploaded.
8. A password dialog disappearing says nothing about data decryption; msoffcrypto and openpyxl verify saved bytes.
9. Correctly opening the old draft must not replace the current workbook password; TT70 tests P1 versus P2.
10. Wrong-password acceptance is not recovery; TT70 checks inline error.
11. Cancel discarding a recovery offer is not successful preservation; TT70 checks banner returns.
12. An absent dialog at one instant does not rule out later dialogs; one-second observer has an explicit bound.
13. A pre-existing prompt that outlives its owner is not fixed by a post-await liveness check.
14. A stale import mutating shared protection state is not fixed merely by hiding the UI; the checks cover its tested boundaries.
15. Strict Mode is not production concurrency, and one dev test does not prove all schedules.
16. Writer passing is not proof its own async load is safe; it is a separate implementation.
17. Passing build or a few real tests is not complete OS, security review, performance or Class-A certification.

## Six approaches and adversaries

| Mechanism and artifact | Verified portion | Strong attacker, gap and cheapest test |
|---|---|---|
| Final-only liveness check, old Spreadsheet | Normal completion rendered | Stale error enqueues modal; delayed-import counterexample, local gap. |
| Liveness at each side-effect boundary, this patch | Import/read attacks 2/2; active encryption/lifecycle retained | Prompt already open when cleanup happens; scoped cancellation remains local interface. |
| AbortController for HTTP | Design only; reduces client work | Response or prompt can precede abort and server may complete; race test needed. |
| Owner-scoped cancellable ask queue | Design only | Abort while validating or queued behind other owner; test settlement exactly once and no unrelated cancellation. |
| Shared single-flight open | Design only | Two windows with different passwords/permissions must not be accidentally coalesced; identity and ownership are original concurrency gap. |
| Epoch/generation ownership | Design only | Reset/reuse and already-enqueued prompt need explicit cancellation; stale-path test, local gap. |

No independent implementation or proof is implied by design-only alternatives. The complete OS goal remains a different, much larger problem. Next high-information attack: close or switch the path *after* the password prompt has opened and test owner-scoped cancellation without cancelling another window's dialog.

## Scope left open

No ten additional Class-A features, exhaustive visual review, original graphics, significant measured Pareto speedup or defensible modern-OS feature-distance estimate was achieved. Existing ledger counts are not independently verified parity measurements. Earlier full-gate failures and interrupted runs are in DESIGN-TT247; full-gate outcome for this turn is recorded below when available.

## Completed full gate

The full gate `.cache/gate/20261130T201530Z/run-5146-YlJYmF` completed with exit 1. New stale-load suite 2/2, TT70 sealed recovery 2/2, TT69 lifecycle 6/6, sheet layout 7/7, a11y 9/9 and TT123 density 23/23 passed. Four suites failed: e2e-layout (dock magnification, 11/12), e2e-tt129-offline (0/4), tt124-density (Routines 306/300), and tt125-density (Files 367/260). Offline tests were run against the dev server; that failure does not establish production service-worker behavior. None of these failures has been diagnosed or waived. Spreadsheet ESLint reported no errors and two existing image-element warnings. No full-OS acceptance follows from these results.
