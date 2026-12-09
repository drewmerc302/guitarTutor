# 06. Engine-only run: procedure for the lead

This is the run procedure for the first build. The lead is one Opus 5.5 session started with `/overnight`. It dispatches implementation agents, verifies their work itself, and stops at Gate E.

Read order for the lead: this file, then `05-delivery-plan.md`, then `02-architecture.md` and `03-engine-modules.md`. Do not open `01-feature-catalogue.md` or `04-ui-design.md`; neither is needed for this run.

---

## 1. Scope

Work packages WP-00 to WP-04 and WP-10 to WP-35 from `05-delivery-plan.md` section 4: 31 packages. The run ends when the Gate E checklist is proven.

Out of scope, whatever else a chapter says: P2, P3 and P4; anything under `v2/apps/web/`; React, DOM, Web Audio or any renderer; styling; audio playback; deployment; the Expo app at the repo root.

The only runnable surface in this run is the headless CLI (`v2/apps/cli/`, WP-33).

---

## 2. Hard limits

1. **Engine and back end only.** If a package seems to need a browser, it is out of scope or misread. Stop and re-read its section in chapter 03.
2. **Clean room.** Everything is written from scratch from chapters 02, 03 and 05. Those chapters contain our own algorithms, constants and names.
   - Do not open any research notes about other guitar applications, in this repository or anywhere else on the machine.
   - Do not search for, fetch or read other guitar applications, tab players or their source.
   - Allowed lookups: official documentation for alphaTab, TypeScript, Vitest, fast-check, pnpm, Node, api-extractor and Tonal.
   - Tonal is a test oracle only: a dev dependency used in test files, never imported by runtime code.
   - alphaTab is imported only by `v2/packages/importers/`.
   - If an agent notices it is reproducing a specific product's implementation from memory, it stops and derives the piece from the specification.
   - Every brief repeats this rule in one sentence.
3. **Tests first.** Each package lands as two commits: (A) types and the failing tests named in its section of chapter 03, (B) the implementation that makes them pass. The lead proves this itself (section 5).
4. **Git.** Work on the branch `v2-engine`, created from the default branch. Local commits only. Never push, never open a pull request, never rewrite history. Change nothing outside `v2/` and `docs/overnight-gates/`, apart from the one baseline commit that adds this specs folder. Run package-manager commands against `v2/` only (`pnpm --dir v2 ...`); never run an init or install at the repository root.
5. **Usage caps.** The limit-guard hook decides when to park and when to stop. Follow its injections and the overnight-park skill; never park early on your own judgment. A park resumes by itself. A weekly stop ends the session; the owner restarts with the same prompt.
6. **Privacy.** The corpus soak writes aggregates only. No file name or path from the owner's library appears in any committed file, ledger row, report or log.
7. **Orchestration.** No Workflow tool. At most 5 agents at once. Explicit `model` and `effort` on every dispatch, from the table in chapter 05; nothing above Opus. Agent shell commands never use `cd <dir> && <cmd>`; use `pnpm --dir v2`, `git -C <path>` and absolute paths.

---

## 3. Start or restart

The same prompt starts the run and restarts it.

**If `docs/overnight-gates/ledger.md` exists**, this is a restart. Reconcile it against `git status` and `git log` as `gates.md` describes, fix any row that does not match reality, and continue from the first row that is not VERIFIED. Do not redo verified work.

**Otherwise**, first start:

1. Confirm the working tree is clean apart from this specs folder being untracked. If anything else is modified, stop and report it; do not stash or discard the owner's changes.
2. Create the branch `v2-engine` from the default branch.
3. Commit this specs folder as the baseline commit (documentation only).
4. Open the ledger: baseline commit, then one PENDING row per work package (31 rows) with its write set from chapter 05.
5. Check tools: `node -v`, `pnpm -v`. If pnpm is missing, stop and report; do not install global tools.

---

## 4. Order of work

Follow the waves in `05-delivery-plan.md` section 4.

- P0 runs in order: WP-00, then WP-01, then WP-02 and WP-03 together, then WP-04.
- **Gate C does not block.** After WP-01, dispatch one fresh-context Opus reviewer with chapter 02 and the generated API report for `contracts`. Its question: does every type the engine sections of chapter 03 need exist, and is anything in `contracts` unexplained by chapters 02 and 03? Fix what it finds, write `docs/overnight-gates/gate-c-contracts.md` (what was reviewed, what changed, what the owner should look at), and continue.
- P1 runs in the listed waves. Write sets inside one wave are disjoint by design; check before dispatching.
- `contracts` has one writer. When a package needs a type it lacks, the agent stops and reports a change request. The lead applies it between waves, re-runs `pnpm --dir v2 verify`, logs it in the ledger, then re-dispatches.

---

## 5. Per package

**Brief.** Use the template in chapter 05 section 1. Fill "Tests first" with the test ids from the package's section in chapter 03 and quote that section's text, so the agent does not have to find it. State the write set. End with `/overnight`'s own closing paragraph, verbatim.

**Verification by the lead, not by the worker's report:**

1. Two commits exist for the package, in order.
2. Tests-first proof: check out commit A in a temporary worktree and run the package's tests. The new tests must fail there for the right reason (missing implementation, not a syntax error). Then confirm they pass at commit B. Remove the worktree.
3. Run `pnpm --dir v2 --filter <package> test` and `pnpm --dir v2 typecheck` yourself. Confirm the named test ids ran, by name, in the output.
4. Check the diff stays inside the write set.
5. Run the gates in `gates.md`: task conformance on every package (give it the package's row from chapter 05 and its section of chapter 03, verbatim), best practices on every package, security on WP-00 (dependencies), WP-20 (untrusted file parsing) and WP-32 (hostile URL and import input). There is no accessibility gate in this run because there is no UI.
6. Only then set the row to VERIFIED, with both commit ids and the test count as evidence.

A package whose tests pass but whose conformance gate lists "not checked" items is not VERIFIED until those items are checked or explicitly recorded as outstanding.

**Retries.** Two failed attempts at the same tier, then escalate one tier or take the package over as lead. Restore the write set before each retry. Never a third identical attempt.

---

## 6. Things only the owner can supply

Neither blocks the run.

| Item | If present | If absent |
|---|---|---|
| Two Guitar Pro saves in `v2/fixtures/real/` (`bends.gp5`, `bends.gp`; each with a half, a full and a one-and-a-half step bend) | test IM-10 runs | IM-10 is registered as a pending test and listed in the Gate E report |
| `GT_CORPUS_DIR` pointing at a mounted folder of Guitar Pro files | WP-35 runs | WP-35 is BLOCKED with that reason; everything else continues |

---

## 7. Done

The run is complete when all of these hold:

1. Every item in the Gate E checklist (`05-delivery-plan.md` section 2) is proven, with command output, in `docs/overnight-gates/gate-e-report.md`.
2. `pnpm --dir v2 verify` passes on a clean checkout of `v2-engine`.
3. Every ledger row is VERIFIED, or BLOCKED with a reason the owner can act on.
4. The report includes: `gt frames` output for the 12-bar fixture through a full bend; the corpus soak aggregates or why it did not run; every pending test; every judgment call made; every contract change; anything the owner should review first.
5. No file exists under `v2/apps/web/`.

Then follow `/overnight`'s completion steps and stop. Do not start P2. Do not offer to.
