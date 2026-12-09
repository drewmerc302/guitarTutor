# slide-out-down
Units at 100 bpm: a quarter note is 960 ticks = 0.6 s, so 1 tick = 0.625 ms; 150 ms = 240 ticks; 120 ms = 192 ticks.

- Beats: quarter (0), quarter rest (beat 1, no event), half (1920, beat 2, ends 3840).
- Slide out down: fromFret 7, toFret 7 - 2 = 5, occupying the last span of the note.
- Span = min(25% of 960 = 240, 120 ms = 192) = 192; startTick 960 - 192 = 768, endTick 960.
