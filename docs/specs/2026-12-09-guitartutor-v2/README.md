# Guitar Tutor v2: design

Status on 2026-12-09: design complete, decisions below recorded, nothing built, nothing committed.

This folder is the design for a rebuilt Guitar Tutor, written so that an orchestrating Claude can run the build with implementation agents.

| File | Read it for |
|---|---|
| `06-engine-run.md` | **the procedure for the first run: engine only, ending at Gate E** |
| `05-delivery-plan.md` | phases, gates, 49 work packages with write sets and model per package, test strategy, risks |
| `02-architecture.md` | the Lens x Timeline model, platform, domain types, the live fretboard contract, import pipeline, measured facts about the owner's tab library |
| `03-engine-modules.md` | every engine module: API, algorithm, and the 196 test cases to write first. A clean-room specification |
| `04-ui-design.md` | deferred. Principles, four design directions, screens bound to view-models |
| `01-feature-catalogue.md` | product analysis for the owner: what the studied products visibly do, which approach is best, what to leave out, licensing. Not an implementation source |
| `tools/library-soak.mjs` | the script behind the library measurements in chapter 02 |

Design directions canvas (private to the owner): https://claude.ai/artifact/AKciB95v6Upx1v1K9S3saR

---

## 1. The idea

Guitar learning tools come in three kinds: fretboard reference tools, practice tools, and score-driven players. They are one machine. A **Lens** decides what theory is drawn on the neck. A **Timeline** decides what is sounding at time t. One pure function, `frameAt(timeline, lensTrack, t)`, returns everything the neck draws.

- Explore is a lens with no timeline.
- Practice is a generator that emits a timeline from a lens (a scale exercise, a strum pattern, a backing loop).
- Play is a timeline compiled from a tab file, with the lens following the music automatically.

So there is one neck, one player, and the scale you study is the same layer your song plays on top of.

**The feature that matters most is the one nobody has.** A fretboard that shows bends bending, driven by the file, does not exist in any product checked. The lesson video that inspired it is animated by hand. The file data is all there, so this is buildable, and it is the reason to do the project. It is also why the engine has to exist and be proven before any UI: the animation is a function of the score, and that function is the product.

---

## 2. Decisions

Made by the owner on 2026-12-09:

| Decision | Outcome |
|---|---|
| Platform | **Web first.** TypeScript engine, alphaTab as the file parser, a web app later. An iOS or tablet-specific view may come later or not at all |
| Build order | **Engine and back end only in the first run.** UI is deferred until every engine package is complete, verified and passing (Gate E) |
| Clean room | **Throughout.** No direct use of any studied product's implementation details. Chapters 02 and 03 are written as clean-room specifications |
| Research material | **Kept privately outside this repository**, for reference only. Never committed here, never given to implementation agents |
| Strumming content | An original graded set written by us. No third-party pattern list is bundled |
| Greenfield | Built under `v2/` in this repository; the existing ~700-line engine and its 212 tests are ported as a parity suite; the React Native UI is left behind |
| Lead model | Opus 5.5 under `/overnight`; no package is dispatched above Opus |

Still open, none of which blocks the engine run:

| Decision | When |
|---|---|
| Review of the `contracts` package (Gate C runs unattended; the summary is written for the owner) | any time after P0 |
| Engine freeze (Gate E) | end of the engine run |
| Play defaults chosen by eye: bend across or along the string, next-note rings, colour by finger or by role | when a renderer exists |
| Design direction A, B, C or D | **decided 2026-12-21: B, Overprint** |

---

## 3. Scope

**The first run: 31 work packages, P0 and P1.** Monorepo, contracts, ported legacy engine, test kit, fixtures, then every engine package: theory, fretboard, score model, Guitar Pro and MusicXML import, timeline compiler, clocks, hand positions and fingering, lenses, `frameAt`, generators (metronome, exercises, strumming, backing), practice log, audio plans, view-models, persistence codec, headless CLI, and a soak over the owner's real files. No browser code.

**After Gate E, when the owner schedules it:** a browser harness with audio, then the UI (chapter 04), then hardening.

**v1.x** (engine hooks exist): triad lab and trainers, full strumming curriculum, varied backing band, ear training and quizzes, timed neck circuits, tuner, exports, tab editor, engraved page view, whammy bar, chord-relative labels.

**v2** (needs something that does not exist yet): PDF import, sync to a recording or video, microphone play-along, seven and eight-string and bass UI polish, accounts.

**Out**: paywalls, bundled commercial song transcriptions, per-key SEO pages, streak pressure, a public language-model endpoint.

---

## 4. Numbers

| | |
|---|---|
| Work packages | 49 for v1; **31 in the engine-only run** |
| Engine tests specified | 196 named cases in chapter 03, plus property tests at 1,000 cases each |
| Usage windows for the engine run | 6 to 8 five-hour windows if nothing bounces; plan for 8 to 11 |
| alphaTab | 1.9.0, MPL-2.0, zero runtime dependencies, runs headless in Node |
| Owner's Guitar Pro files that parse today | 1,846 of 1,858 (99.4%), 15 seconds for all of them |
| Owner's tab folders the importer covers | 1,242 of 1,995 (62%); the other 38% are PDF only |
| Owner's files containing bends | 991 (54%) |
| Owner's files with fingering | 16 (0.9%): fingering must be inferred |
| Owner's files whose bend values need a guard | 133 (7%) |
| `frameAt` budget | median under 0.5 ms |

---

## 5. Risks worth knowing before the run

1. **PDF import is a separate project, and 38% of the library is waiting on it.** The engine prepares for it (a step clock that needs only note order, and confidence scores on every import) but does not attempt it.
2. **There is nothing to copy for the headline feature.** The depiction rules in chapter 02 section 5.2 are original decisions. Expect to tune three constants by eye once a renderer exists.
3. **Fingering is almost never in the file.** Colour-by-finger depends on hand-position inference (WP-34). If it is not good enough, the fallback is colour by scale role.
4. **Without a UI, "working" has to be proven another way.** The proof is the headless CLI printing frames as an ASCII neck, golden frames for every fixture, a test that the audio pitch curve and the visual pitch curve agree, and the soak over the real library.
5. **Two inputs only the owner can supply**, neither of which blocks the run: two small Guitar Pro saves that pin bend units, and the media drive being mounted for the soak. See `06-engine-run.md` section 6.
6. **The weekly usage cap ends a session; the 5-hour cap only pauses it.** After a weekly stop, restart with the same prompt. The ledger makes the restart safe.

---

## 6. What has and has not been verified

Verified on 2026-12-09 by measurement or from primary sources: alphaTab's version, licence, formats, model fields and headless operation; the parse rate, timings and articulation statistics for the owner's library; that no checked product animates articulations on a fretboard from score data.

Not verified, and not testable until a renderer exists: that pitch automation on sampled guitar sounds acceptable in a browser; that 60 fps holds with 40 context markers and two bends. Not verified until the engine exists: that hand-position inference reaches 90% agreement with a human's fingering (checked at Gate E).
