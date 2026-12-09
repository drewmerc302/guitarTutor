# slide-shift
Units at 100 bpm: a quarter note is 960 ticks = 0.6 s, so 1 tick = 0.625 ms; 150 ms = 240 ticks; 120 ms = 192 ticks.

- Beats: quarter (0), quarter (960), half (1920, ends 3840). Tempo 100 bpm is chosen so the 120 ms branch is an integer number of ticks.
- Slide span = min(25% of 960 = 240 ticks, 120 ms = 192 ticks) = 192 (the 120 ms branch).
- Origin slide: fromFret 7, toFret 9, startTick 960 - 192 = 768, endTick 960, kind shift.
- Destination via: pick. A shift slide re-strikes the target note; step 4 only gives the legato destination `via: "slide"`.
- Frame 864 = 768 + 96, half the span.
