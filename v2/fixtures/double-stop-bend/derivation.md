# double-stop-bend
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Beats: quarter (0), half chord (960), quarter (2880, ends 3840).
- Both chord notes carry `be bend (0 0 30 4 60 4)` over 1920 ticks: [(0, 0), (960, 2), (1920, 2)], identical curves.
- The two notes start together, so they form one group (events 1 and 2, sorted by string: 960/1 before 960/2).
