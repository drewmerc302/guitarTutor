# prebend-release
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: half (0), half (1920, ends 3840).
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- `be prebendRelease (0 4 30 4 60 0)`: points (0, 2.0), (0.5, 2.0), (1, 0) over 1920 ticks: [(0, 2), (960, 2), (1920, 0)]. The curve starts at its value, 2.0 (TL-6, "pre-bends start at their value"): there is no (0, 0) point.
- Frame 1440 = 960 + 480, half of the release: 1.0.
