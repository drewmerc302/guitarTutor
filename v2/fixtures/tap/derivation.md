# tap
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Eight eighths at 480-tick steps.
- `tt` (beat tap) on beats 0, 3, 6 -> via tap. The fret-10 notes carry no `h`, so the following tap is not also a hammer destination; there is no via conflict.
- 14 -> 7 is a pull (lower fret), 7 -> 10 a hammer (higher fret).
