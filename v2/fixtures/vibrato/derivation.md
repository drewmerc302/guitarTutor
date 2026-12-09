# vibrato
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: half (0), quarter (1920), quarter rest (2880; no event).
- Vibrato start = min(150 ms, 25% of the duration):
  - Slight, half note, 1920 ticks: 25% = 480 ticks; 150 ms = 288 ticks; start 288 (the 150 ms branch).
  - Wide, quarter note, 960 ticks: 25% = 240 ticks; 150 ms = 288 ticks; start 240 (the 25% branch).
