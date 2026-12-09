# blues-12bar-bm
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

Bar b (1-based) starts at (b - 1) x 3840. All notes are inside B minor pentatonic box 1 (frets 7 to 10) in bars 1 to 4 and 9 to 12, and box 3 (frets 12 to 15) in bars 5 to 8. No open strings.

## Ticks
Written durations only: eighth 480, quarter 960, half 1920. Every bar sums to 3840. Beat indices count every written beat of the bar.

## Bends (Bend points: alphaTex `be` offsets run 0 to 60 and values are quarter tones; the importer maps `at = offset / 60` and `semitones = value / 2`, and the compiler maps `at` across the note's duration (tick = at x duration).)
- Bar 1, 0/3 (string 3 fret 9, E to F#): `be bend (0 0 30 4 60 4)` on a half note: [(0, 0), (960, 2), (1920, 2)].
- Bar 5, 15360/3 (string 3 fret 14, A to B): same shape: [(0, 0), (960, 2), (1920, 2)].
- Bar 7, 23040/3: `be bendRelease (0 0 20 4 40 4 60 0)` on a half note: [(0, 0), (640, 2), (1280, 2), (1920, 0)].
- Bar 10, 34560/3: `be bend (0 0 30 4 60 4)` on a quarter: [(0, 0), (480, 2), (960, 2)].

## Slide
- Bar 3, 9600/3: legato 7 to 9 from an eighth. Span = min(25% of 480 = 120 ticks, 120 ms = 230.4 ticks) = 120. Slide { fromFret 7, toFret 9, startTick 360, endTick 480 }; destination 10080/3 via slide. Frame 10020 = 9600 + 360 + 60, half the span.

## Hammer-ons and pull-offs
- `h` on the origin; destination via hammer if its fret is higher, pull if lower: 4320/1 pull (10 to 7), 8160/3 hammer (7 to 9), 9120/4 hammer (7 to 9), 19680/1 pull (14 to 12), 20640/2 pull (15 to 12), 38880/1, 39840/2, 40800/3 pull.

## Vibrato (start = min(150 ms = 288 ticks, 25% of duration))
- 13440/5 slight, half note: 25% = 480 -> 288.
- 30720/2 slight, half note -> 288.
- 44160/4 wide, half note -> 288.

## Hand positions (02 section 5.3; a position covers anchor - 1 to anchor + 4)
- Bars 1 to 4 use frets {7, 9, 10}: one position, anchor 7 (frets 6 to 11). Bars 5 to 8 use frets {12, 14, 15}: anchor 12 (11 to 16). Bars 9 to 12: frets {7, 9, 10}, anchor 7.
- The boundaries are forced: any anchor covering fret 15 is at least 11 and so cannot cover fret 9 (the last note of bar 4, 13440/5) or fret 7 (the first note of bar 9, 30720/2); any anchor covering fret 7 is at most 8 and so cannot cover fret 14 (the first note of bar 5, 15360/3, and the last of bar 8, 29760/3). The changes therefore fall exactly on the first notes of bars 5 and 9, ticks 15360 and 30720, which are also bar lines; the notes either side of each change sustain to the bar line.
- Expected hand positions (not part of the event table): [0, 15360) anchor 7; [15360, 30720) anchor 12; [30720, 46080) anchor 7.

## Lens track (expected.lens.json)
- One segment per hand position, pattern chosen from B minor pentatonic boxes first.
- Bars 1 to 4 and 9 to 12: box 1 (string 6 frets 7, 10; strings 5 to 3 frets 7, 9; strings 2 and 1 frets 7, 10) covers every note. Box 2 (frets 9 to 12) misses the fret-7 notes and box 5 (frets 4 to 7) misses the fret-9 and fret-10 notes, so box 1 is the unique best.
- Bars 5 to 8: box 3 (strings 6, 5, 4, 1 frets 12, 14; string 3 frets 11, 14; string 2 frets 12, 15) covers every note. Box 2 misses the fret-14 and fret-15 notes; box 4 (frets 14 to 17) misses the fret-12 notes.
- Titles per LE-6, with the CAGED letter of each minor pentatonic box (box 1 E, box 2 D, box 3 C, box 4 A, box 5 G): "B minor pentatonic, box 1 (E shape)", "B minor pentatonic, box 3 (C shape)", "B minor pentatonic, box 1 (E shape)".
- Segments are contiguous: the first starts at 0, the last ends at the end of the piece (46080), the boundaries are the hand-position changes.
- Lens fields beyond key, scale and position are not specified by 03 section 6.1; the values used are degreesRelativeTo "key", labels "degree", colorBy "role", ghosts false.

## Fingering (expected.fingering.json)
- Hand-annotated as a player would finger it: in box 1, fret 7 index (1), fret 9 ring (3), fret 10 pinky (4); in box 3, fret 12 index (1), fret 14 ring (3), fret 15 pinky (4). Every bend is made with the ring finger (string 3 fret 9 at anchor 7 + 2; string 3 fret 14 at anchor 12 + 2, HP-5).
- One deliberate difference from "fret - anchor + 1": the legato slide 9600/3 (fret 7 to 9) is played with the ring finger sliding up, so 9600/3 is annotated 3, not 1. 55 of 56 notes agree with the plain rule.
