# natural-harmonic
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: quarter (0), quarter (960), half (1920, ends 3840).
- Fret 12 is used on purpose: the octave harmonic sounds exactly the fretted pitch, so `midi = tuning + fret` (67, 71, 76) is both the fret pitch and the sounding pitch. At other touch points (7, 5) the two differ and the contracts do not say which one `midi` holds.
- alphaTab reports harmonicType Natural, harmonicValue 12 -> `{ kind: "natural", value: 12 }`.
