# strum-chord
Units at 120 bpm: a quarter note is 960 ticks = 0.5 s, so 1 ms = 1.92 ticks; 150 ms = 288 ticks; 120 ms = 230.4 ticks.

- Two half-note chords at 0 and 1920; each is one group of six events (step 9).
- Strum order: `index` is the order in which the pick reaches the string. A downstroke (`bd`, alphaTab BrushDown) moves from the lowest-pitched string to the highest: string 6 index 0 ... string 1 index 5. An upstroke (`bu`) is the reverse: string 1 index 0 ... string 6 index 5. `of` = 6.
- Strumming does not move event ticks: all six events of a group start at the group tick (alphaTab's brush duration is a playback spread only).
