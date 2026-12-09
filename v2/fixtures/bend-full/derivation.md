# bend-full
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Bar 0 beats: quarter (0), quarter (960), half (1920). Bar 1: quarter (3840), quarter (4800), half (5760, ends 7680).
- Bent note: string 3 fret 9, tuning G3 = 55, midi 64 (E4). Duration 1920 (half note).
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- `be bend (0 0 30 4 60 4)` gives points (0, 0), (0.5, 2.0), (1, 2.0). Ticks: 0, 0.5 x 1920 = 960, 1920. Curve [(0, 0), (960, 2), (1920, 2)]: the TL-3 shape with end of rise = 960.
- The explicit type `bend` is required: with no type (or `custom`) alphaTab 1.9 drops the (30, 4) hold point and reports (0, 0), (60, 4), a rise across the whole note.
- Frame 2400 = 1920 + 480, half of the 960-tick rise, so pitchOffset = 1.0. Frame 3360 = 1920 + 1440, inside the hold.
