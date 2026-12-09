# let-ring
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Bar 0: eight let-ring eighths at 0, 480, ..., 3360 on strings 6, 4, 3, 2, 1, 2, 3, 4. Bar 1: one whole-note chord at 3840, no let ring.
- Let ring (step 7): each event extends to the next event on its string, or to the end of the let-ring span, whichever comes first. The span is all of bar 0 and ends at 3840, which is also the end of the bar, so "end of the let-ring marking" and "end of the bar" give the same numbers here.
  - 0/6: no later string-6 event before 3840 -> 3840 - 0 = 3840.
  - 480/4: next string-4 event at 3360 -> 2880.
  - 960/3: next string-3 event at 2880 -> 1920.
  - 1440/2: next string-2 event at 2400 -> 960 (string exclusivity: the re-strike of the same fret cuts it).
  - 1920/1: span end 3840 -> 1920.
  - 2400/2: span end -> 1440.
  - 2880/3: span end -> 960.
  - 3360/4: span end -> 480 (its written length).
- The chord's notes are not let ring and keep their whole-note duration 3840.
