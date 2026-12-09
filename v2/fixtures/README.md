# Fixtures (WP-04)

Short original pieces in alphaTex, each with a hand-derived expected timeline.
The timeline compiler (WP-21) is tested against these tables (TL-1), so they
encode musical truth, not the output of any implementation. Every number in an
expected table is derived by hand from the compiler rules in
`docs/specs/2026-12-09-guitartutor-v2/03-engine-modules.md` section 5.1; the
non-obvious ones are explained in the fixture's `derivation.md`.

## Folder format

One kebab-case folder per fixture:

| File | Content |
|---|---|
| `source.atex` | alphaTex source (alphaTab 1.9 syntax) |
| `meta.json` | `{ "name", "description", "features": [..], "track": 0, "key"?: Key, "frames": [{ "tick", "why" }] }`, at least 3 frame ticks where the feature is visible |
| `expected.events.json` | `{ "ppq": 960, "instrument": Instrument, "tempo": TempoPoint[], "bars": BarSpan[], "events": FretEvent[], "groups": EventGroup[] }`, field names and shapes exactly as in `@gt/contracts` |
| `derivation.md` | how each non-trivial number (ticks, curve points, slide and vibrato starts, grace steals, let-ring ends) was derived |
| `expected.fingering.json` | optional: `{ "events": [{ "id", "finger" }] }`, hand-annotated fingering |
| `expected.lens.json` | optional: `{ "segments": [{ "startTick", "endTick", "title", "lens" }] }`, the lens track `autoLens` must produce |

`real/` is not a fixture: it holds Guitar Pro files only the owner can supply
(see `real/README.md`).

Conventions are the contracts': string 1 is the highest-pitched string, ticks
are 960 per quarter note, `FretEvent.id` is `"<tick>/<string>"`, pitch is in
semitones, frets are relative to the capo.

## Lint

```
pnpm --dir v2 exec tsx fixtures/lint.ts
```

Checks every fixture folder: the three required files exist and parse; events
are sorted by tick then string; each id is `<tick>/<string>`;
`midi = tuning[string - 1] + capo + fret`; no two events overlap on one string;
pitch curves start at tick 0, end at the event duration and never go back in
time; bars are contiguous, in order and match their time signature; the tempo
map is continuous; frame ticks lie inside the piece; groups reference existing
events, share their tick and cover every event once. It imports no alphaTab and
compiles nothing.
