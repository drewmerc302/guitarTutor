# Design notes for v2

Only what no check can hold. Every rule a machine can judge is a type, a lint rule or a test, and `pnpm verify` in `v2/` tells you when you break one. What a module does is in its types, its tests and the comments beside the code.

## The model

A **Lens** decides what theory is drawn on the neck. A **Timeline** decides what sounds at time t. `frameAt(timeline, lensTrack, t)` returns everything the neck draws. Practice shows a lens and makes a timeline from it, and Play compiles one from a file and lets the lens follow it. There is one neck and one player for all of them. The other tracks of a song come along as a `SongBand`: notes and drum hits on the same ticks, heard and never drawn.

Each screen owns its subject (root, key, position). One screen passes it to another only when the player presses a command that copies it.

## Rules that need judgment

- **Written from scratch.** Work every algorithm, constant and table out from music theory and how a hand moves. Never ship anything cut from commercial material.
- **Contracts grow.** Add to `v2/packages/contracts`; ask the owner before changing or removing what is there.
- **Expected results are worked out by hand.** The tables in `v2/fixtures` say what is musically true. Never paste in what the code printed. A commit that changes a golden file says why the new answer is right.
- **A wrong guess is worse than none.** Where the music or the file is not clear, say so (a report issue, a refusal with a reason) and do not show a guess as a fact.
- **Nothing on the screen without an engine field.** If a mockup shows something no view model holds, the mockup is wrong.
- **Readable from a music stand.** Play, Stand view and the metronome are read from about 1 meter away with a guitar on the lap. The neck comes first and the controls stay small.
- **No stock look.** No cream page with a serif headline, no near-black with one acid accent, no icon-only navigation, no fake device frames. A dark look has inks of its own, not the light one's turned round.
- **A look is one place to change.** Every color, corner, line weight, shadow and font of the app is in `v2/apps/web/src/design/themes.ts`, one entry a look. Stylesheets and drawings ask for them by name (`--op-ink`, `color.ink`); a test fails on a color written anywhere else, and on a look with text that is hard to read.
- **Motion answers the player.** Apart from the music and the stripe of a file being read, three things move: a sheet slides in from its own edge as the page dims (250 ms), a message unrolls from its top edge where there was none (200 ms), and chords glide to their new places when dragged or moved with Earlier and Later (200 ms). Closing, replacing a message and the arrow keys are instant, and so is everything for a player who asks for less motion. No entrance of a screen or a card, no fold, no change of mode. This replaces what the old design says of motion (04 section 7).
- **Accessibility review.** A change to a screen gets one; tests catch only part of it.
- Do not push or merge to the default branch unless the owner asks.

## Older references

Comments cite codes such as `DX-02` or `J82`, and chapters such as "(04 section 6.2)". The sentence beside the code is the rule. The full design they come from was removed on 2026-12-24 and is in git: `git show 34d5a0b:docs/specs/2026-12-09-guitartutor-v2/04-ui-design.md`.
