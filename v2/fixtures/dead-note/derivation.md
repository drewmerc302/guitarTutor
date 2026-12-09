# dead-note
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Six eighths at 480-tick steps, then a quarter at 2880 (ends 3840).
- Dead notes keep their written fret, so `midi = tuning + capo + fret` still holds (string 5 fret 7 = 52, string 4 fret 9 = 59); only `flags.dead` is set.
