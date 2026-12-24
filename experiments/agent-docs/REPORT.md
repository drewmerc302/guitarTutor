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

To be written from the results.
