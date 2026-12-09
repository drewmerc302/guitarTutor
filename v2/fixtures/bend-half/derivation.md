# bend-half
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: quarter (0), quarter (960), half (1920, ends 3840).
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- `be bend (0 0 30 2 60 2)`: points (0, 0), (0.5, 1.0), (1, 1.0) over 960 ticks: [(0, 0), (480, 1), (960, 1)].
- Frame 1200 = 960 + 240, half of the 480-tick rise: pitchOffset 0.5.
