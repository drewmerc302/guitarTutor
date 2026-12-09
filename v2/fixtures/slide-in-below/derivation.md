# slide-in-below
Units at 100 bpm: a quarter note is 960 ticks = 0.6 s, so 1 tick = 0.625 ms; 150 ms = 240 ticks; 120 ms = 192 ticks.

- Beats: quarter rest (beat 0, no event), half (960, beat 1), quarter (2880, beat 2, ends 3840).
- Slide in uses a two-fret travel: fromFret 7 - 2 = 5, toFret 7 (the event's fret), startTick 0.
- endTick = min(25% of 1920 = 480 ticks, 120 ms = 192 ticks) = 192.
- Frame 1056 = 960 + 96, half the travel.
