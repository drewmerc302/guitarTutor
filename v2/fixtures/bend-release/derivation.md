# bend-release
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: half (0), half (1920, ends 3840).
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- `be bendRelease (0 0 20 4 40 4 60 0)`: at = 0, 1/3, 2/3, 1; values 0, 2, 2, 0 semitones. Over 1920 ticks: 0, 640, 1280, 1920. Curve [(0, 0), (640, 2), (1280, 2), (1920, 0)]: returns to 0 at the end (TL-5).
- Frame 320 = half of the 640-tick rise (1.0). Frame 1600 = 1280 + 320, half of the fall (1.0).
