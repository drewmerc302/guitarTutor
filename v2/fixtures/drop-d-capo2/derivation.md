# drop-d-capo2
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Tuning string 1 to 6: E4 B3 G3 D3 A2 D2 = [64, 59, 55, 50, 45, 38]; capo 2 (IM-4).
- Frets are relative to the capo: midi = tuning + 2 + fret. String 6 fret 0 = 40, fret 3 = 43, fret 5 = 45; chord: string 4 = 52, string 5 = 47, string 6 = 40.
- `frets` = 22: alphaTex carries no fret count, so a 24-fret neck is assumed and 24 - 2 frets remain above the capo.
- Bar 0: six eighths at 480 steps, a quarter at 2880. Bar 1: whole-note chord at 3840.
