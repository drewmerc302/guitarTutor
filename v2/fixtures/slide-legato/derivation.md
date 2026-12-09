# slide-legato
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: eighth (0), eighth (480), quarter (960), half rest (1920; no event).
- Slide span = min(25% of the origin's duration, 120 ms): 25% of 480 = 120 ticks (62.5 ms); 120 ms = 230.4 ticks; span 120 (the 25% branch, an integer).
- Origin slide: fromFret 7, toFret 9, startTick 480 - 120 = 360, endTick 480 (= duration), kind legato (TL-10). Destination via slide.
- Frame 420 = 360 + 60, half the span.
