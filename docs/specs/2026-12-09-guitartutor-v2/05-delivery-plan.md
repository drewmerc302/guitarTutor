# 05. Delivery plan for the orchestrator

Part of the Guitar Tutor v2 design. Read `README.md` first. This chapter tells an orchestrating Claude how to run the build: phases, gates, work packages with write sets, model and effort per package, and how each is verified.

The plan is shaped to fit the `/overnight` skill and its `gates.md` (run ledger, WRITE SETs, explicit model on every dispatch, the four gates). It also works for a daytime orchestrator.

**Decided by the owner on 2026-12-09:** the first run builds the engine only (P0 and P1, 31 work packages, ending at Gate E). No UI, harness or web app work is scheduled until every engine package is complete, verified and passing. The run instructions for that first run are in `06-engine-run.md`. Sections on P2 to P4 below are kept as the forward plan and are not to be dispatched.

---

## 1. Rules of the run

1. **Engine before UI, enforced by gates.** No file under `v2/apps/web/` exists before Gate E passes. No styled component exists before Gate H passes. This is the user's stated requirement, not a preference.
2. **Tests first, and provably so.** Every engine work package lands as two commits on its branch: (a) types plus failing tests, (b) implementation. The task-conformance gate checks out commit (a) and confirms the new tests fail for the expected reason (missing implementation, not a syntax or import error), then checks out (b) and confirms they pass. A package that arrives as one commit is rejected.
3. **Contracts are single-writer.** Only WP-01 writes `v2/packages/contracts/`. Any other package that needs a contract change stops and files a "contract change request" row in the ledger. The orchestrator applies requests serially between dispatches. After Gate E, only additive changes are allowed without the user's approval.
4. **Write sets do not overlap.** Each package below declares its WRITE SET. Packages whose write sets are disjoint may run in parallel (cap: 5 concurrent agents). Use worktrees when two running packages touch the same package directory.
5. **Explicit model and effort on every dispatch.** Use the column in section 4. The default is Sonnet; Opus is for packages where the algorithm is the risk; The lead runs as Opus 5.5 and no package is dispatched to a tier above the lead. Haiku is for locate, grep and fixture conversion sub-steps inside a package.
6. **Direct subagent dispatch only.** Do not use the Workflow tool. In subagent Bash calls never use `cd <dir> && <cmd>` compounds (they hang on a permission prompt); use absolute paths or the tool's `--dir`/`-C` flag.
7. **Clean room.** Every implementation is written from scratch from `03-engine-modules.md` and `02-architecture.md`, which are clean-room specifications: they contain our own algorithms, constants and names. Implementation agents are briefed from those two chapters and this one only. They are not pointed at `01-feature-catalogue.md` (product analysis, for the owner and the orchestrator), and they never receive, search for or fetch other guitar applications, their source, or the private research notes, which are kept outside this repository. No third-party code, data table, constant, identifier or text is copied. If an agent recognises that it is reproducing a specific product's implementation from memory, it stops and derives the piece from the specification instead.
8. **Verified, not just implemented.** A package is done when its verification command passed in the agent's own run and again in the gate. "Should work" is a failure report.
9. **Nothing is pushed or merged to the default branch without the user saying so.**

### Brief footer

Every brief to an implementation agent ends with this paragraph, verbatim, followed by the WRITE SET line. (When running under `/overnight`, use that skill's own copy of the paragraph; the two are kept in sync.)

> Keep working until everything in this brief is done. Stop early only if you can't go on without information you don't have, or before a risky or irreversible step; then say exactly what is blocking you. When the work in this brief is done and checked, stop and report. Don't add features, tests, files, docs or refactors the brief didn't ask for; if you think one would help, say so in your report instead. When you change code that can be run, built, or type-checked, run a real check that exercises the change before reporting it done: the project's tests, type-checker, or build, or the changed command itself. A syntax-only check, or a check command that failed to start, does not count. If only the project's declared dependencies are missing, install them with its own package manager and lockfile, never via sudo or the system package manager. If no real check can run, say which one you did not run and why instead of reporting the change as done.

> WRITE SET: `<paths>`. Touch nothing outside it.

### Brief template

```
WP-<id>: <title>
Goal: <one sentence>
Read first: docs/specs/2026-12-09-guitartutor-v2/<chapter>#<section>, plus <other files>
Depends on (already merged): <WP ids>
Deliver:
  commit A: types and failing tests listed under "Tests first"
  commit B: implementation that makes them pass
Tests first: <the TDD cases from 03-engine-modules.md for this module, by id>
Acceptance: <bullets>
Verify with: pnpm --dir v2 --filter <pkg> test && pnpm --dir v2 typecheck
<brief footer>
```

---

## 2. Phases and gates

| Phase | What exists at the end | Gate | Who decides |
|---|---|---|---|
| P0 Foundations | monorepo, contracts v0, ported legacy engine, test kit, fixture corpus | **Gate C**: contracts review | in an unattended run this gate does not block: a fresh-context Opus reviewer checks `contracts` against chapters 02 and 03, findings are fixed, and a summary is written to `docs/overnight-gates/gate-c-contracts.md` for the owner to read later. A contract the owner changes afterwards is handled as a change request |
| P1 Engines | every engine package implemented and tested, headless CLI, corpus soak | **Gate E**: engine freeze. **The engine-only run stops here** | orchestrator proves the checklist and writes `docs/overnight-gates/gate-e-report.md`; the owner approves the freeze |
| P2 Harness | unstyled browser harness: import a file, hear it, watch a wireframe neck | **Gate H**: behaviour demo | user plays 3 files and signs off on behaviour |
| P3 UI | the app in the chosen design language | **Gate U** (before P3 starts): direction chosen; a11y gate per package | user picks A, B, C or D |
| P4 Hardening | performance, offline, corpus soak, cutover | release checklist | user |

### Gate E checklist (engine freeze)

All must be true, with command output pasted into the ledger:

- `pnpm --dir v2 verify` passes (typecheck, lint, all tests).
- Line coverage at least 90% and branch coverage at least 85% in `theory`, `fretboard`, `score`, `timeline`, `lens`, `generators`.
- Property tests run at 1,000 cases each with a fixed seed and pass.
- Oracle tests against Tonal pass for scales, chords and intervals (section 5).
- Every fixture in `v2/fixtures/` has a committed golden event table and at least 3 golden frames; `gt frames` reproduces them byte for byte.
- `api-extractor` reports for all packages are committed; no `any` in public signatures.
- `frameAt` median under 0.5 ms and p99 under 2 ms on the 12-bar fixture (Node, measured by the benchmark script).
- No package other than `importers` imports `@coderline/alphatab`. No engine package imports DOM or Web Audio types.
- The legacy parity suite (the 212 ported tests) passes or each deviation is listed with a reason.
- On the 12-bar blues fixture, inferred fingering matches the hand-annotated fingering for at least 90% of notes, and the automatic lens track matches the hand-written segment list exactly.
- AP-2 passes: the audio pitch automation and `frameAt`'s `pitchOffset` agree at every sampled tick of every bend fixture.
- WP-35's corpus soak meets its pass criteria, or is listed as not run with the reason.
- `gt frames` prints a readable ASCII neck for the 12-bar fixture through a full bend, and that output is pasted into the report. With no UI, this is the proof that the engine works end to end.
- No file exists under `v2/apps/web/`.
- The report lists every test registered as pending (IM-10 if the owner's two Guitar Pro saves were not supplied) and every task-conformance "not checked" item.

### Gate H checklist (harness demo)

- The user loads three files of their own (one with bends and vibrato, one with repeats, one in an alternate tuning) in the harness and confirms: notes light on the right string and fret, bends deflect and reach the labelled amount, audio and visual stay in sync at 50% and 100% speed, loop and step mode work.
- Measured: 60 fps sustained on the target device during the bend fixture, audio-to-visual offset under 30 ms after calibration.
- The user chooses, by eye, the three defaults that the reference video and this design disagree on or leave open: bend depiction (`across` or `along`), lookahead (`off`, `next` or `bar`), and colour of the sounding note (finger or role). The harness has a switch for each. The user also tunes the deflection constant (0.5 string spacing per semitone to start).
- Any behaviour the user wants changed becomes a contract change request and is fixed in the engine before P3.

---

## 3. Repository layout

v2 is built inside the existing repo under `v2/`. The Expo app at the repo root keeps working until cutover.

```
v2/
  packages/
    contracts/     types only, no runtime (the frozen surface)
    theory/        notes, spelling, intervals, scales, chords, harmony
    fretboard/     instrument, tuning, capo, positions, voicings, triads, arpeggios, voice leading
    score/         canonical Score model, validation, transforms
    importers/     alphaTab adapter (GP3 to GP8, MusicXML, alphaTex) to Score, import report
    timeline/      Score or generator output to Timeline, pitch curves, clocks, transport model
    lens/          lens resolution, frameAt (marker state), camera
    generators/    metronome, exercises and pick sequencer, strumming, backing
    practice/      log, mastery, weak-item weighting
    audioplan/     pure audio event plans
    viewmodels/    render-ready view-models
    persistence/   state schema, URL codec, library schema, migrations
    testkit/       dev only: fixtures loader, ASCII neck, golden helpers, seeded RNG, oracles
  apps/
    cli/           headless demo and golden generator (gt)
    web/           React + Vite app (P2 onward)
  fixtures/        alphaTex sources, self-authored .gp files, golden tables and frames
  scripts/         verify, bench, corpus soak
```

Tooling: pnpm workspaces, TypeScript strict, Vitest, fast-check, ESLint, api-extractor, Playwright (P2 onward). One command, `pnpm --dir v2 verify`, runs everything.

---

## 4. Work packages (v1)

Effort is the reasoning-effort setting for the agent. "Par" lists packages that can run at the same time once dependencies are merged. Sizes are estimates of implementation plus tests in lines, to help the orchestrator budget; they are assumptions, not measurements.

### P0 Foundations

| WP | Title | WRITE SET | Depends | Model / effort | Size | Verify |
|---|---|---|---|---|---|---|
| 00 | Scaffold monorepo and `verify` | `v2/package.json`, `v2/pnpm-workspace.yaml`, `v2/tsconfig*.json`, `v2/vitest.workspace.ts`, `v2/eslint.config.js`, `v2/scripts/`, empty `package.json` + `src/index.ts` per package | none | sonnet / medium | 300 | `pnpm --dir v2 verify` |
| 01 | Contracts v0 | `v2/packages/contracts/` | 00 | opus / high | 900 | typecheck; api-extractor report committed |
| 02 | Port legacy engine and its 212 tests | `v2/packages/theory/src/legacy/`, `v2/packages/fretboard/src/legacy/`, matching `test/legacy/` | 00 | sonnet / medium | 4,000 (mostly moved) | ported tests pass under Vitest |
| 03 | Test kit | `v2/packages/testkit/` | 01 | sonnet / medium | 700 | own tests |
| 04 | Fixture corpus and hand-derived expectations | `v2/fixtures/` | 01, 03 | opus / high | 1,500 | fixture lint script; expectations reviewed at Gate C |

Par: 02 with 01; 03 and 04 after 01.

WP-04 is where musical correctness is decided. Each fixture is a short alphaTex source plus a hand-written table of expected events (tick, string, fret, pitch curve points, technique flags). The fixtures to author: bend full; bend half; bend and release; pre-bend and release; bend tied across two beats; vibrato slight and wide; hammer-on and pull-off chain; slide shift, legato slide, slide in from below, slide out down; palm mute span; let ring span; dead note; ghost note; natural harmonic; tap; grace note before the beat; eighth-note triplets; tempo change mid-piece; repeat with first and second endings; drop D with capo 2; 7-string; double-stop bend; unison bend against a held note; bend released into a pull-off; a 12-bar minor blues in B that combines several of these and changes position at least twice (the reference piece for demos and benchmarks; it also carries hand-annotated fingering and a hand-written list of expected lens segments with titles). Two extra fixtures are real Guitar Pro saves, one `.gp5` and one `.gp`, each holding a half, a full and a one-and-a-half step bend. They pin bend units (IM-10) and cannot be authored in alphaTex, so only the owner can supply them, in `v2/fixtures/real/`. If they are absent, IM-10 is registered as a pending test, listed in the Gate E report as not checked, and the run continues; the corpus soak (WP-35) then carries the real-file evidence on its own. All fixtures are original; no transcriptions of commercial recordings.

### P1 Engines

| WP | Title | WRITE SET | Depends | Model / effort | Size | Spec |
|---|---|---|---|---|---|---|
| 10 | Notes and spelling | `theory/src/notes/`, `theory/test/notes/` | 01, 03 | sonnet / medium | 600 | 03 §1.1 |
| 11 | Scale catalogue and modes | `theory/src/scales/`, tests | 10 | sonnet / medium | 800 | 03 §1.2 |
| 12 | Chords: qualities, parse, name, harmonise, numerals | `theory/src/chords/`, tests | 10 | opus / high | 1,400 | 03 §1.3 |
| 13 | Harmony: key detection, chord-scale scoring, presets, transposition, capo chart | `theory/src/harmony/`, tests | 11, 12 | opus / medium | 1,200 | 03 §1.4 |
| 14 | Instrument: tunings, N strings, capo, note map | `fretboard/src/instrument/`, tests | 10 | sonnet / low | 500 | 03 §2.1 |
| 15 | Positions: pentatonic boxes, CAGED, 3NPS, windows | `fretboard/src/positions/`, tests | 11, 14 | opus / high | 1,300 | 03 §2.2 |
| 16 | Voicings: finder, authored shapes, CAGED forms, fingering | `fretboard/src/voicings/`, tests | 12, 14 | opus / high | 1,800 | 03 §2.3 |
| 17 | Triads and arpeggios | `fretboard/src/triads/`, `fretboard/src/arpeggios/`, tests | 12, 14 | sonnet / high | 1,200 | 03 §2.4 |
| 18 | Voice-leading sequence selection | `fretboard/src/voiceleading/`, tests | 16 | opus / medium | 600 | 03 §2.5 |
| 19 | Score model, validation, transforms | `score/` | 01, 14 | sonnet / high | 1,400 | 03 §3 |
| 20 | alphaTab adapter and import report | `importers/` | 19, 04 | opus / high | 1,500 | 03 §4 |
| 21 | Timeline compiler (pitch curves, links, ties, unroll) | `timeline/src/compile/`, tests | 19, 04 | opus / high | 1,800 | 03 §5.1 |
| 22 | Clocks and transport model | `timeline/src/transport/`, tests | 21 | sonnet / high | 900 | 03 §5.2 |
| 23 | Lens resolution and auto-lens | `lens/src/resolve/`, tests | 13, 15, 16, 17 | sonnet / high | 1,000 | 03 §6.1 |
| 24 | `frameAt` marker state and camera | `lens/src/frame/`, tests | 21, 23 | opus / high | 1,400 | 03 §6.2 |
| 25 | Metronome | `generators/src/metronome/`, tests | 01, 03 | sonnet / medium | 700 | 03 §7.1 |
| 26 | Exercises and pick sequencer | `generators/src/exercises/`, tests | 15, 17, 19 | sonnet / high | 1,300 | 03 §7.2 |
| 27 | Strumming grammar and player model | `generators/src/strum/`, tests | 16, 19 | sonnet / medium | 900 | 03 §7.3 |
| 28 | Backing, lite (drums, comping, root bass) | `generators/src/backing/`, tests | 18, 27 | sonnet / high | 1,200 | 03 §7.4 |
| 29 | Practice log and mastery | `practice/` | 01, 03 | sonnet / medium | 700 | 03 §8 |
| 30 | Audio plans | `audioplan/` | 21, 25, 27, 28 | sonnet / high | 900 | 03 §9 |
| 31 | View-models | `viewmodels/` | 23, 24, 22, 26, 27 | sonnet / high | 1,600 | 03 §10 |
| 32 | Persistence schema and URL codec | `persistence/` | 01 | sonnet / medium | 800 | 03 §11 |
| 33 | Headless CLI and golden generator | `apps/cli/` | 20, 24, 31 | sonnet / medium | 600 | 03 §12 |
| 34 | Hand positions and fingering inference | `timeline/src/hand/`, tests | 21 | opus / high | 900 | 03 §5.3 |
| 35 | Corpus soak through our own adapter, compiler and `frameAt` | `v2/scripts/corpus-soak.ts`, `docs/overnight-gates/corpus-soak.md` | 20, 21, 24, 33 | sonnet / medium | 400 | below |

WP-35 is the engine's real-world acceptance test. It reads every Guitar Pro file under the folder named in the environment variable `GT_CORPUS_DIR` (read-only), runs import, compile and `frameAt` at 20 evenly spaced ticks per file, and writes aggregates only: counts by format, failures grouped by cause, how many files needed the bend guard, the distribution of bend sizes after the guard (every value must be between 0 and 12 quarter tones), invariant violations (overlapping events on one string, a frame that throws), and timings. It never writes a file name or a path into the report, and the corpus is never copied or committed. Baseline to beat, from the design-time run with bare alphaTab: 1,846 of 1,858 files parse in 15 seconds. Pass criteria: parse rate no lower than the baseline, zero invariant violations in files that parse, zero uncaught exceptions. If `GT_CORPUS_DIR` is unset or the folder is not mounted, the package is recorded as BLOCKED with that reason; it is not marked done and it does not stop the rest of the run.

Suggested waves (5 concurrent at most):

1. 10, 25, 29, 32 (after 01 and 03)
2. 11, 12, 14, 19
3. 13, 15, 16, 17, 20
4. 18, 21, 26, 27
5. 22, 28, 34 (22 and 34 write different folders inside `timeline/`)
6. 23, 30
7. 24
8. 31, then 33, then 35, then Gate E

WP-23 depends on WP-34 as well as the packages in its row, because the automatic lens track is built from hand positions.

The critical path is 01, 19, 21, 34, 23, 24, 31, 33. WP-21 and WP-24 are the two packages where a wrong design costs the most; give them the strongest model and do not parallelise anything else into their directories.

### P2 Harness (after Gate E)

| WP | Title | WRITE SET | Depends | Model / effort | Extra gates |
|---|---|---|---|---|---|
| 40 | Web scaffold (Vite, React, routing, test setup) | `apps/web/` config and `src/app/` | E | sonnet / medium | security (deps) |
| 41 | Audio sink: sampler with pitch automation, strum, click, drums, unlock, latency offset | `apps/web/src/audio/`, `apps/web/public/samples/` | 30, 40 | opus / high | security (asset licences recorded) |
| 42 | Transport runtime: scheduler and frame loop bound to the audio clock | `apps/web/src/transport/` | 22, 41 | sonnet / high | none |
| 43 | Reference renderers, unstyled: neck, ribbon, chord diagram, strum grid; Playwright snapshots of golden frames | `apps/web/src/reference/`, `apps/web/e2e/` | 31, 40 | sonnet / high | a11y |
| 44 | Import harness: drop file, track picker, report, play | `apps/web/src/harness/` | 20, 42, 43 | sonnet / medium | security (file parsing) |

### P3 UI (after Gates H and U)

| WP | Title | WRITE SET | Model / effort | Extra gates |
|---|---|---|---|---|
| 50 | Design tokens, type, primitives for the chosen direction | `apps/web/src/design/` | opus / high | a11y |
| 51 | Themed neck (all layers, bend deflection, markers, outlines) | `apps/web/src/neck/` | opus / high | a11y |
| 52 | Play screen and Stage mode | `apps/web/src/screens/play/` | sonnet / high | a11y |
| 53 | Explore screen | `apps/web/src/screens/explore/` | sonnet / high | a11y |
| 54 | Practice: metronome, exercises, strumming, log | `apps/web/src/screens/practice/` | sonnet / high | a11y |
| 55 | Library, import, progression builder | `apps/web/src/screens/library/` | sonnet / high | a11y, security |
| 56 | Context bar, settings sheet, hands-free keys | `apps/web/src/shell/` | sonnet / medium | a11y |
| 57 | Responsive pass across the four classes | touches 51 to 56, run alone | opus / medium | a11y |
| 58 | Accessibility pass (screen reader names, keyboard grid, reduced motion) | touches 51 to 56, run alone | sonnet / high | a11y |
| 59 | Dark mode for the chosen direction | `apps/web/src/design/` | opus / medium | a11y |

52 to 56 can run in parallel after 50 and 51. 57, 58 and 59 run one at a time.

### P4 Hardening

| WP | Title | WRITE SET | Model / effort |
|---|---|---|---|
| 60 | Performance and offline (service worker, sample caching, frame budget) | `apps/web/` service worker and build config | sonnet / high |
| 61 | Repeat the corpus soak (WP-35) inside the browser build, to catch anything that differs from Node | `apps/web/e2e/` | sonnet / medium |
| 62 | Cutover: README, deploy config, retire or archive the Expo app | repo root docs | sonnet / low |

**Count: 49 work packages for v1** (5 foundations, 26 engine, 5 harness, 10 UI, 3 hardening). **The engine-only run is the first 31.** At 4 to 6 packages per 5-hour usage window, the engine run needs roughly 6 to 8 windows if nothing bounces; plan for 8 to 11, because the two hard packages (WP-21 and WP-24) will not land first time. The run parks itself at the 5-hour cap and resumes on reset. If the weekly cap stops it, the owner restarts it after the weekly reset with the same prompt and it continues from the ledger.

### Later (titles only; each gets its own brief when scheduled)

v1.x: staged triad lab; strumming curriculum content; backing band with re-roll per pass and walking bass; ear trainer; theory and fretboard quizzes with weak-item weighting; tuner (YIN); PDF and PNG export (tab with note names, chord chart); tab editor with GP7 and alphaTex export; full engraved page view (alphaTab renderer); optional iOS wrapper (unscheduled); MIDI export.

v2: PDF import through pdf2gp v2; sync to audio or video; microphone play-along with wait mode; optional AI progression and explanation enhancer; melody writer; 7 and 8-string and bass UI; accounts and sync; native SwiftUI shell.

---

## 5. Test strategy

| Layer | Technique | Where |
|---|---|---|
| Example tests | the TDD cases listed per module in `03-engine-modules.md` | every engine package |
| Property tests (fast-check, 1,000 cases, fixed seed) | invariants: every voicing's pitch classes are a subset of the chord's; every 3NPS position has exactly 18 notes on 6 strings; `transpose(n)` then `transpose(-n)` is identity; `decode(encode(state)) = state`; timeline events are sorted and never overlap on one string; `frameAt` is pure and total over the timeline's range | theory, fretboard, score, timeline, lens, persistence |
| Oracle tests | compare scale and chord pitch-class sets and interval names with Tonal (dev dependency only, never shipped) | theory |
| Golden tables | fixture to event table, compared exactly | importers, timeline |
| Golden frames | fixture, lens and time to an ASCII neck and a JSON frame, compared exactly | lens, viewmodels, cli |
| Characterisation | the 212 legacy tests, kept green | theory, fretboard |
| Benchmarks | `frameAt`, voicing finder, compile | scripts/bench |
| Browser | Playwright snapshots of the reference renderers on golden frames; audio scheduling tested against a mocked clock | apps/web (P2) |
| Soak | the user's own files, local only | P4 |

A golden file changes only in a commit whose message says why, and the conformance gate reads that message.

---

## 6. Quality gates per step

From `~/.claude/skills/overnight/gates.md`, applied as follows:

| Gate | Fires on | Agent | Given |
|---|---|---|---|
| Best practices | every step | sonnet | the diff |
| Task conformance | every multi-file step | `task-conformance-verifier` (sonnet) | the original brief text verbatim, the diff, the acceptance bullets; never the implementer's summary |
| Security | WP-20, 32, 40, 41, 44, 55, 60 (file parsing, URL decoding, dependencies, service worker) | sonnet | the diff |
| Accessibility | every package under `apps/web/` that renders UI | `a11y-reviewer` | the diff and the relevant section of `04-ui-design.md` |

The ledger lives at `docs/overnight-gates/ledger.md`, one row per atomic step: WP, model, effort, WRITE SET, commits A and B, gate results, contract change requests raised.

---

## 7. Risks the orchestrator should watch

| Risk | Signal | Response |
|---|---|---|
| Agents write implementation before tests | one commit, or tests that pass at commit A | reject at the conformance gate; re-dispatch |
| Contract churn | more than 3 change requests in a wave | stop the wave, send the requests to one Opus review of `contracts`, resume |
| WP-21 compiles bends wrongly but consistently | golden tables were generated from the implementation instead of written by hand | golden tables for the WP-04 fixtures are hand-derived and locked before WP-21 starts |
| alphaTab model drift between versions | adapter tests fail after an upgrade | pin the exact version; the adapter is the only importer of alphaTab, so the blast radius is one package |
| UI starts to compute music | a component imports from `theory` or `fretboard` | lint rule: `apps/web/src/**` may import only `contracts`, `viewmodels`, `persistence` and the runtime folders |
| Scope creep from the catalogue | a brief references a v1.x feature | the orchestrator dispatches only packages listed in section 4 |
| Fingering inference is wrong often enough to mislead | Gate E's 90% check fails, or the user disagrees with fingers at Gate H | ship with `colorBy: role` as the default and fingers as an opt-in; the lens track and camera do not depend on per-note fingers, only on hand positions |
| Bend units wrong for some Guitar Pro files | already observed: 133 of the owner's 1,846 files carry bend values 25 times too large (see `02-architecture.md` section 6.1). IM-10 or IM-11 fails, or bends look wildly oversized at Gate H | the guard lives in the adapter (03 §4 rule 1); never compensate downstream |
| The engine run is too large to finish | more than 11 usage windows consumed before Gate E | do not cut silently. Mark the remaining rows BLOCKED with the reason "budget", in this order of least harm: WP-28 backing lite, WP-29 practice log, the starter strumming content inside WP-27. Never drop anything on the Play path (WP-19 to WP-24, 30, 31, 33, 34, 35) |
| Sample licences | a sample set without a recorded licence appears in `public/samples/` | security gate blocks; record source and licence in `apps/web/public/samples/LICENSES.md` |
