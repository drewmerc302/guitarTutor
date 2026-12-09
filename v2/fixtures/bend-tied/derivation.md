# bend-tied
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats in source order: 0 = 7.3 quarter (0), 1 = 9.3 quarter bend origin (960), 2 = 9.3 tie destination (1920), 3 = 7.3 quarter (2880).
- Tie merge (step 2): the destination at 1920 is merged into the origin at 960; duration 960 + 960 = 1920 (TL-4). The merged event keeps the origin's `src` (beat 1); there is no event with id 1920/3.
- Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).
- Origin `be bend (0 0 60 4)`: (0, 0), (1, 2.0) across its own 960 ticks -> (0, 0), (960, 2).
- Destination `be hold (0 4 60 4)` (alphaTab marks it isContinuedBend): (0, 2.0), (1, 2.0) across its own 960 ticks, offset by 960 -> (960, 2), (1920, 2).
- Concatenated, with the duplicate point at 960 (same tick, same value) collapsed: [(0, 0), (960, 2), (1920, 2)]. The curve holds 2.0 through the tie.
- Interpretation used: each tied note's points are mapped across that note's own span inside the merged event (not the origin's points across the whole merged duration).
