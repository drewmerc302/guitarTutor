# unison-bend
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: half chord (0), half (1920, ends 3840).
- String 3 fret 9 = 55 + 9 = 64; bent 2.0 -> 66 = string 2 fret 7 (59 + 7). The held note has no bend, so no `pitch`.
- Curve over 1920 ticks from `be bend (0 0 30 4 60 4)`: [(0, 0), (960, 2), (1920, 2)].
