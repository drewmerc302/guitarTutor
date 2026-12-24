# Fixtures

Short original pieces in alphaTex, each with an expected timeline worked out by
hand. They say what is musically true, so never fill them in from what the
compiler printed. The numbers that are not obvious are explained in each
fixture's `derivation.md`.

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

`pnpm lint:fixtures` checks the shape of every folder; `lint.ts` is the list of what it checks.
