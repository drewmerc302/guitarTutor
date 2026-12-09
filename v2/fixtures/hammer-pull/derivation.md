# hammer-pull
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Four eighths at 0, 480, 960, 1440, a quarter at 1920, a quarter rest at 2880 (no event).
- `h` marks the origin; the destination's via is hammer when its fret is higher, pull when lower: 5->7 hammer, 7->8 hammer, 8->7 pull, 7->5 pull.
- TL-9: the 5 h 7 h 8 chain is three events, the second and third with via hammer, each ending where the next begins (480, 960, 1440).
