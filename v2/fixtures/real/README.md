# Real Guitar Pro saves (owner-supplied)

These files pin bend units against what Guitar Pro itself writes (IM-10). They
cannot be authored in alphaTex, so only the owner can supply them. Drop them
here:

| File | Saved from | Content |
|---|---|---|
| `bends.gp5` | Guitar Pro, saved as GP5 | one track, three bent notes: a half-step bend, a full-step bend and a one-and-a-half-step bend |
| `bends.gp` | Guitar Pro 7 or later, saved as `.gp` | the same three bends |

Expected import: the three bends peak at 1.0, 2.0 and 3.0 semitones. While the
files are absent, IM-10 is registered as a pending test and listed in the
Gate E report as not checked. This folder is not a fixture: the fixture lint
and the test kit's fixture list skip it.
