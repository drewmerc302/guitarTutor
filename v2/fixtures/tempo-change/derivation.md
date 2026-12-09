# tempo-change

- Ticks do not depend on tempo: eight quarters at 960-tick steps.
- Tempo map: tick 0 at 60 bpm, 0 s. A quarter at 60 bpm lasts 1 s, so bar 0 (4 quarters) lasts 4 s: tick 3840 starts 120 bpm at 4 s.
- Bar 1 at 120 bpm lasts 2 s, half of bar 0 (TL-8). Frame seconds: 1920 -> 2.0 s; 3840 -> 4.0 s; 5760 -> 4 + 2 x 0.5 = 5.0 s; end 7680 -> 6.0 s.
