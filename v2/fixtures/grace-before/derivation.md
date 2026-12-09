# grace-before
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Written beats: 0 = 7.2 quarter (0), 1 = 9.3 quarter (960), 2 = grace 7.3 (`gr bb`, written as a thirty-second), 3 = 9.3 half (1920, ends 3840).
- Step 8: a before-the-beat grace takes 1/32 of a quarter = 960 / 32 = 30 ticks, at most half the previous event (960 / 2 = 480), so 30.
- The grace ends where the main note starts: tick 1920 - 30 = 1890, duration 30. The main note stays at 1920 (TL-11).
- The previous event (960/3, same string) is shortened by 30: 960 - 30 = 930, ending at 1890.
- The written duration of the grace (a thirty-second, 120 ticks) is not used. alphaTab's own playback values place the grace at 1800 with 120 ticks and cut the previous beat to 840; those are NOT the expected values.
