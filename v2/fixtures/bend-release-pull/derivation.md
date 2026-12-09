# bend-release-pull
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Each bar: half (bar start), half (bar start + 1920). Bar 1 starts at 3840.
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- Bar 0: `be bendRelease (0 0 20 4 40 4 60 0)` over 1920: [(0, 0), (640, 2), (1280, 2), (1920, 0)].
- Bar 1: `be bendRelease (0 0 20 4 40 4 60 2)`: last value 2 quarter tones = 1.0 semitone: [(0, 0), (640, 2), (1280, 2), (1920, 1)]. The curve is NOT back at 0 at the hand-off.
- `h` on fret 10 into fret 7 (lower fret on the same string) is a pull-off: the destinations get `via: "pull"`.
- No truncation is needed: each bent note ends exactly where its pull-off starts.
