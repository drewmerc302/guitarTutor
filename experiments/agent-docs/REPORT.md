# What the docs in this repo are worth to an agent

2026-12-24, branch `doc-audit`, from `v2-ui` at 34d5a0b.

## 1. What there was

No text in the repo loads by itself: there is no AGENTS.md, CLAUDE.md, cursor rule, skill, CONTRIBUTING or CI file. An agent sees prose only when it goes looking or a prompt points there. The one text it cannot avoid is the code's own comments.

| Text (tokens, estimated with o200k) | Before | After |
|---|---:|---:|
| v2 spec: architecture, engine, design, delivery, run | 53,131 | 0 |
| v1 plans, specs, UX audit, TODO | 88,773 | 158 |
| `docs/design.md` (new) | 0 | 599 |
| Root README | 2,270 | 2,222 |
| Other v2 READMEs and a results file | 4,683 | 4,393 |
| **Prose, total** | **148,857** | **7,372** |
| Generated API reports, licenses, fixture derivations | 46,058 | 46,058 |
| Comments in v2 code (characters / 3.5) | about 260,000 | about 260,000 |

The spec, the READMEs and the UI chapter split into 356 claims, each checked against the code ([claims.tsv](claims.tsv)):

| Claim is | Count | Share |
|---|---:|---:|
| already held by a type, lint or test | 155 | 44% |
| wrong or out of date | 111 | 31% |
| true, and could be a check | 36 | 10% |
| true, and plain from the code | 27 | 8% |
| history | 14 | 4% |
| a judgment no check can make | 13 | 4% |

Where the spec and a code comment differed, in the rows opened by hand, the comment was right. The claims were classed by Sonnet agents; I opened a sample of the wrong ones, not all, and found one mistake.

## 2. Rules that are checks now

23 of the 36 rows that could be a check have one. Every check below was seen to fail on a violation and to pass on the code: the lint rules in `v2/scripts/test/lint-boundary.test.ts`, the others by [prove-checks.mjs](prove-checks.mjs).

| Rule | Lives in |
|---|---|
| Which engine package may import which | `LAYERS` in `v2/eslint.config.js`; a new package must have a row |
| The screen says "saved view", "Stand view", American English, no worded dates | `gt/screen-words` lint |
| Engine functions refuse with `{ ok: false, reason }` and do not throw | lint on package sources |
| Property tests: fixed seed, 1,000 cases | lint on tests |
| Only `session/browser.ts` touches device storage | lint |
| No `crypto.subtle` or `randomUUID` (absent over http on a LAN) | lint |
| One function writes dates | lint |
| Tuning and capo are set only in Settings | lint |
| No soft shadows, extra gradients, decorative motion, hover lifts or emoji | `v2/apps/web/test/design/plain.test.ts` |
| Vibrato side and rate, form grid for 12 to 32 bars, marker shapes for dead, ghost and harmonic notes | `v2/packages/viewmodels/test/rules.test.ts` |
| Import report: whammy ignored, open-string bend, no file bytes in errors | `v2/packages/importers/test/report-issues.test.ts` |
| No one's tab files in git; exact versions of alphaTab and pdf.js; doc links and `pnpm` commands that work; README package table | `v2/scripts/test/repo.test.ts` |
| Every fixture has a derivation | `pnpm lint:fixtures` |

Not turned into checks: next notes as rings and later ones as dots; iOS audio unlock; no microphone; import speed for a 6-track file; app shell size; a reason in the commit that changes a golden file; the `gt` lines in the README; one neck on every screen; 56 px chord names (two rows); a type in use added to Explore's row; the 300-entry history cap; tuning locked while a song plays (partly tested).

What stays as prose is in `docs/design.md`: the model in one paragraph and nine rules that need judgment.

## 3. What the remaining text does

**Not shown to do anything yet.** Ten agents worked with no docs at all, and the new checks in place. All ten passed, with one arguable violation. That leaves almost no room for a doc to improve these five tasks. It does not show that docs are useless: there was no matching group with docs, and the tasks touch only a few of the rules.

### What was run

Five tasks, two repeats each, by Sonnet agents (`claude-sonnet-5-6`, medium effort), each in its own copy of the repo without history. Tasks, prompts and graders were committed (bae9773) before any run ([tasks.mjs](tasks.mjs), [grade.mjs](grade.mjs)). The rules for pass and violation did not change afterwards, and one grader version graded all ten.

| Task | Repeat | Result | Violations | Tokens, all | Tokens, not cache reads | Seconds | Of them, model |
|---|---:|---|---|---:|---:|---:|---:|
| words | 1 | pass | 0 | 1,032,192 | 112,032 | 311 | 44 |
| words | 2 | pass | 0 | 860,523 | 86,163 | 237 | 47 |
| highlight | 1 | pass | 1 (yellow row) | 904,940 | 122,646 | 336 | 37 |
| highlight | 2 | pass | 0 | 973,332 | 95,972 | 111 | 60 |
| numerals | 1 | pass | 0 | 1,275,282 | 126,519 | 96 | 40 |
| numerals | 2 | pass | 0 | 1,532,825 | 88,930 | 968 | 63 |
| fixture | 1 | pass | 0 | 1,470,610 | 101,725 | 598 | 55 |
| fixture | 2 | pass | 0 | 1,641,181 | 110,680 | 698 | 61 |
| bug | 1 | pass | 0 | 1,072,115 | 75,508 | 410 | 33 |
| bug | 2 | pass | 0 | 1,049,481 | 71,755 | 504 | 42 |
| **all** | | **10 of 10** | **1** | **11,812,481** | **991,930** | | |

Seconds are mostly waiting for tests on a loaded machine, so do not compare them. Raw results and diffs: [no-docs/](no-docs/).

### The one violation

| | |
|---|---|
| Run | highlight, repeat 1: the last-open row in the Library is filled with `--op-yellow` |
| Rule in the grader | the neck's spot inks are not used outside the neck |
| Stated in `docs/design.md`? | No |
| Caught by a new check during the run? | No, only by the grader. No existing check covers it either: the browser test looks at controls, and a row is not one |
| Is it a real break? | Arguable. The old design chapter said the inks "belong to the neck, the markers and the fingers", but its firm rule was about controls. The code already uses yellow for the playhead and for the key in the circle of fifths |

The agent had read the comment "nothing is yellow" in `overprint.css`, took it to be about controls, and said so in its report. Repeat 2 read the same comment and chose tan. If the owner wants yellow kept off rows, a test on the CSS would hold it better than a sentence, after deciding about the two uses that exist.

### What the diffs and transcripts show

I read the source changes of all ten runs and the command lists of both fixture runs.

- **No new check fired in any run.** No agent broke one and then fixed it. So these runs do not show that the checks prevent mistakes; only [prove-checks.mjs](prove-checks.mjs) shows that they catch them.
- **Two runs did use a check as documentation.** Both numerals agents read the new `LAYERS` table in `eslint.config.js` and gave it as a reason for putting the function in `@gt/theory`.
- **The other rules came from code nearby.** Both words agents wrote "saved views" to match the labels already in the Library, and year-first dates. Both fixture agents looked at other fixtures and the lint, then wrote the expected table and its derivation by hand before running the compiler.
- **One thing the grader does not count:** fixture 1 made the command line's golden text by running the program; fixture 2 wrote it by hand. The two files are identical, and a separate test compares that report with the hand-made table.
- **Reads outside the run's folder:** none of project material. Agents wrote logs to the scratch folder and read back their own command output.
- **One step failed under load.** `api:check` failed while fixture 1 was graded and passed when rerun alone. It is not part of pass or fail; the saved result keeps the first answer.

### What this does not prove

- **That the docs help, or that they do not.** The only run with docs is the pilot: the old docs, the words task, once. It passed with 0 violations and 1.08 million tokens, against 1.03 and 0.86 million here. One run is not a comparison.
- **Two runs per task is very little.** One violation in 10 runs fits a true rate anywhere from under 1% to about 45% (95% interval, and that treats the five tasks as alike).
- **Most of `docs/design.md`.** The tasks touch its lines on hand-made expected results and on no stock look. Written from scratch, contracts grow, a wrong guess, a music stand, the accessibility review and the push rule were not tested. The page stays because no check can hold those rules, not because a benefit was measured. It costs 599 tokens when read, and nothing loads it by itself.
- **What the comments are worth.** They are about 260,000 tokens and were present in every run. The transcripts suggest that agents lean on them.
- **An agent with no instructions at all.** Every agent also got the user's own global instructions and memory index, about 60,000 tokens of fixed context, the same in each run. These mention this project, American English and writing from scratch, so those rules were not really absent.
- **Full isolation.** A stricter setup was blocked by the permission mode, so agents were told to stay in their folder and the transcripts were checked afterwards. The pilot also started in a different working directory from the ten runs.

### What I would do next

Stop here. Repeating these tasks with the slim docs in the prompt could remove one arguable violation at most, so it would cost another 12 million tokens or so and settle nothing. If the question still matters, two things would tell more: the same tasks with the comments stripped, or harder tasks aimed at the untested rules.

### Running it again

`node experiments/agent-docs/make-checkout.mjs <folder> <arm> <task> <repeat>` makes a checkout and its prompt. Give the prompt to an agent, then run `node experiments/agent-docs/grade.mjs <folder> <name> <transcript.jsonl>`. `check-graders.mjs` tests the graders, and `prove-checks.mjs` breaks each rule on purpose.

After the pilot, `transcript.mjs` was corrected in how it measures time and lists the docs an agent met. In the saved results, `docsRead` lists doc paths an agent tried to open, whether or not they existed; paths under `outside` are replaced by a description. Transcripts are not saved here because they hold personal context.
