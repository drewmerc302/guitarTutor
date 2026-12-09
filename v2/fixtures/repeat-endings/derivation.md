# repeat-endings
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Source bars: 0 (repeat open), 1, 2 (ending 1), 3 (ending 1, repeat close, 2 plays), 4 (ending 2).
- Unroll: pass 1 plays 0, 1, 2, 3 and jumps back at the close; pass 2 plays 0, 1, skips bars 2 and 3 (their endings do not include pass 2), then plays bar 4. Playback order of source bars: 0, 1, 2, 3, 0, 1, 4 = 7 bars (SC-4, TL-7).
- Unrolled bar i spans i x 3840 to (i + 1) x 3840. Event ticks = unrolled bar start + beat offset; `src.bar` is the unrolled bar index, `src.beat` the beat index inside the source bar.
- alphaTex: `\ae 1` on each bar of the first ending (alphaTab stores endings as a bitmask: 1 = ending 1, 2 = ending 2).
