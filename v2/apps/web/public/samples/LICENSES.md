# Sample licenses

The guitar, bass, drum and electric piano sounds in this folder are recordings from five
sample sets, one by Karoryfer Samples, three by FreePats and one by Jeff Learman, trimmed and converted by
`v2/apps/web/scripts/samples/convert.ts`. The metronome clicks and the
dead-note burst are our own work, synthesized in this repository by
`v2/apps/web/src/audio/synth.ts` (MIT, the same as the repository's LICENSE).

## Credit for the drums (CC BY 4.0)

Drum samples: MuldjordKit by Lars Muldjord (recordings), FreePats version assembled by FreePats (https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html),
licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The samples were trimmed and converted for this app:
one to three velocity layers, mixed to mono, resampled, trimmed, faded and level-matched.

## Credit for the electric piano (CC BY 4.0)

Electric piano samples: jRhodes3c by Jeff Learman (https://github.com/sfzinstruments/jlearman.jRhodes3c),
licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The samples were converted for this app:
some of the notes and three of the five velocity layers, mixed to mono and resampled.

## Recorded sets

### Black And Green Guitars, the green one (Gretsch Anniversary)

- Source: https://github.com/sfzinstruments/karoryfer.black-and-green-guitars (Karoryfer Samples; downloaded as `karoryfer.black-and-green-guitars`)
- Made by: Brian Wood (recordings), for Karoryfer Samples
- License: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); the set's license text is in `licenses/black-and-green-guitars-LICENSE.txt`

### Spanish classical guitar

- Source: https://freepats.zenvoid.org/Guitar/acoustic-guitar.html (FreePats; downloaded as `SpanishClassicalGuitar-SFZ+FLAC-20190618`)
- Made by: roberto@zenvoid.org for FreePats
- License: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); the set's license text is in `licenses/spanish-classical-guitar-cc0.txt`

### Finger Bass YR

- Source: https://freepats.zenvoid.org/ElectricGuitar/clean-electric-bass.html (FreePats; downloaded as `FingerBassYR-SFZ+FLAC-20190930`)
- Made by: Andrea Biasior (Yamaha RBX bass), edited by roberto@zenvoid.org for FreePats
- License: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); the set's license text is in `licenses/finger-bass-yr-LICENSE.txt`

### MuldjordKit (FreePats version)

- Source: https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html (FreePats; downloaded as `MuldjordKit-SFZ+FLAC-20201018`)
- Made by: Lars Muldjord (recordings), assembled by FreePats
- License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); the set's license text is in `licenses/muldjord-kit-LICENSE.txt`

### jRhodes3c (1977 Rhodes Mark I)

- Source: https://github.com/sfzinstruments/jlearman.jRhodes3c (sfzinstruments; downloaded as `jlearman.jRhodes3c`)
- Made by: Jeff Learman
- License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); the set's license text is in `licenses/jrhodes3c-LICENSE.txt`

## How the files were made

Regenerate with (the sets as downloaded, in a `guitarTutor-samples/sets` folder beside
the repository or the folder given as the argument; needs `ffmpeg`):

```
pnpm --dir v2 exec tsx apps/web/scripts/samples/convert.ts [sets-folder]
```

Every recording is mixed to mono, resampled with ffmpeg, cut to start at its attack,
capped in length with a fade to silence, and level-matched within its instrument;
the electric guitar keeps two velocity layers, two or three takes of each, with the sharpest snap of the pick rounded off;
the drums keep the loudest velocity layer but one, in one or two takes per piece, and the kick, snare and closed hat
a third take of it and two or three takes each of softer layers.
The electric piano keeps its own levels and its loops, whose times are in `keys.json`.
The synthesized files are deterministic and byte-identical on every run with the
repository's pinned Node and V8 (the synthesis uses Math.* functions, whose last-ulp
results the language leaves to the engine).

Format: mono 16-bit PCM WAV at 32000 Hz. `manifest.json` lists the files for the loader, `keys.json` those of the electric piano.

| File | Sound | MIDI | From |
|---|---|---|---|
| guitar-gretsch-40-loud-1.wav | gretsch guitar, picked hard | 40 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-40-loud-2.wav | gretsch guitar, picked hard | 40 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-40-loud-3.wav | gretsch guitar, picked hard | 40 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-40-soft-1.wav | gretsch guitar, picked softly | 40 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-40-soft-2.wav | gretsch guitar, picked softly | 40 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-43-loud-1.wav | gretsch guitar, picked hard | 43 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-43-loud-2.wav | gretsch guitar, picked hard | 43 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-43-loud-3.wav | gretsch guitar, picked hard | 43 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-43-soft-1.wav | gretsch guitar, picked softly | 43 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-43-soft-2.wav | gretsch guitar, picked softly | 43 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-46-loud-1.wav | gretsch guitar, picked hard | 46 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-46-loud-2.wav | gretsch guitar, picked hard | 46 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-46-loud-3.wav | gretsch guitar, picked hard | 46 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-46-soft-1.wav | gretsch guitar, picked softly | 46 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-46-soft-2.wav | gretsch guitar, picked softly | 46 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-49-loud-1.wav | gretsch guitar, picked hard | 49 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-49-loud-2.wav | gretsch guitar, picked hard | 49 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-49-loud-3.wav | gretsch guitar, picked hard | 49 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-49-soft-1.wav | gretsch guitar, picked softly | 49 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-49-soft-2.wav | gretsch guitar, picked softly | 49 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-52-loud-1.wav | gretsch guitar, picked hard | 52 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-52-loud-2.wav | gretsch guitar, picked hard | 52 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-52-loud-3.wav | gretsch guitar, picked hard | 52 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-52-soft-1.wav | gretsch guitar, picked softly | 52 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-52-soft-2.wav | gretsch guitar, picked softly | 52 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-55-loud-1.wav | gretsch guitar, picked hard | 55 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-55-loud-2.wav | gretsch guitar, picked hard | 55 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-55-loud-3.wav | gretsch guitar, picked hard | 55 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-55-soft-1.wav | gretsch guitar, picked softly | 55 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-55-soft-2.wav | gretsch guitar, picked softly | 55 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-58-loud-1.wav | gretsch guitar, picked hard | 58 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-58-loud-2.wav | gretsch guitar, picked hard | 58 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-58-loud-3.wav | gretsch guitar, picked hard | 58 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-58-soft-1.wav | gretsch guitar, picked softly | 58 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-58-soft-2.wav | gretsch guitar, picked softly | 58 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-61-loud-1.wav | gretsch guitar, picked hard | 61 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-61-loud-2.wav | gretsch guitar, picked hard | 61 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-61-loud-3.wav | gretsch guitar, picked hard | 61 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-61-soft-1.wav | gretsch guitar, picked softly | 61 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-61-soft-2.wav | gretsch guitar, picked softly | 61 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-64-loud-1.wav | gretsch guitar, picked hard | 64 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-64-loud-2.wav | gretsch guitar, picked hard | 64 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-64-loud-3.wav | gretsch guitar, picked hard | 64 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-64-soft-1.wav | gretsch guitar, picked softly | 64 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-64-soft-2.wav | gretsch guitar, picked softly | 64 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-67-loud-1.wav | gretsch guitar, picked hard | 67 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-67-loud-2.wav | gretsch guitar, picked hard | 67 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-67-loud-3.wav | gretsch guitar, picked hard | 67 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-67-soft-1.wav | gretsch guitar, picked softly | 67 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-67-soft-2.wav | gretsch guitar, picked softly | 67 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-70-loud-1.wav | gretsch guitar, picked hard | 70 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-70-loud-2.wav | gretsch guitar, picked hard | 70 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-70-loud-3.wav | gretsch guitar, picked hard | 70 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-70-soft-1.wav | gretsch guitar, picked softly | 70 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-70-soft-2.wav | gretsch guitar, picked softly | 70 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-73-loud-1.wav | gretsch guitar, picked hard | 73 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-73-loud-2.wav | gretsch guitar, picked hard | 73 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-73-loud-3.wav | gretsch guitar, picked hard | 73 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-73-soft-1.wav | gretsch guitar, picked softly | 73 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-73-soft-2.wav | gretsch guitar, picked softly | 73 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-76-loud-1.wav | gretsch guitar, picked hard | 76 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-76-loud-2.wav | gretsch guitar, picked hard | 76 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-76-loud-3.wav | gretsch guitar, picked hard | 76 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-76-soft-1.wav | gretsch guitar, picked softly | 76 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-76-soft-2.wav | gretsch guitar, picked softly | 76 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-79-loud-1.wav | gretsch guitar, picked hard | 79 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-79-loud-2.wav | gretsch guitar, picked hard | 79 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-79-soft-1.wav | gretsch guitar, picked softly | 79 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-79-soft-2.wav | gretsch guitar, picked softly | 79 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-82-loud-1.wav | gretsch guitar, picked hard | 82 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-82-loud-2.wav | gretsch guitar, picked hard | 82 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-82-soft-1.wav | gretsch guitar, picked softly | 82 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-82-soft-2.wav | gretsch guitar, picked softly | 82 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-85-loud-1.wav | gretsch guitar, picked hard | 85 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-85-loud-2.wav | gretsch guitar, picked hard | 85 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-85-soft-1.wav | gretsch guitar, picked softly | 85 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-gretsch-85-soft-2.wav | gretsch guitar, picked softly | 85 | Black And Green Guitars, the green one (Gretsch Anniversary) |
| guitar-nylon-31.wav | nylon guitar | 31 | Spanish classical guitar |
| guitar-nylon-34.wav | nylon guitar | 34 | Spanish classical guitar |
| guitar-nylon-37.wav | nylon guitar | 37 | Spanish classical guitar |
| guitar-nylon-40.wav | nylon guitar | 40 | Spanish classical guitar |
| guitar-nylon-43.wav | nylon guitar | 43 | Spanish classical guitar |
| guitar-nylon-45.wav | nylon guitar | 45 | Spanish classical guitar |
| guitar-nylon-48.wav | nylon guitar | 48 | Spanish classical guitar |
| guitar-nylon-50.wav | nylon guitar | 50 | Spanish classical guitar |
| guitar-nylon-53.wav | nylon guitar | 53 | Spanish classical guitar |
| guitar-nylon-56.wav | nylon guitar | 56 | Spanish classical guitar |
| guitar-nylon-59.wav | nylon guitar | 59 | Spanish classical guitar |
| guitar-nylon-62.wav | nylon guitar | 62 | Spanish classical guitar |
| guitar-nylon-65.wav | nylon guitar | 65 | Spanish classical guitar |
| guitar-nylon-67.wav | nylon guitar | 67 | Spanish classical guitar |
| guitar-nylon-70.wav | nylon guitar | 70 | Spanish classical guitar |
| guitar-nylon-73.wav | nylon guitar | 73 | Spanish classical guitar |
| guitar-nylon-76.wav | nylon guitar | 76 | Spanish classical guitar |
| guitar-nylon-79.wav | nylon guitar | 79 | Spanish classical guitar |
| guitar-nylon-82.wav | nylon guitar | 82 | Spanish classical guitar |
| guitar-nylon-84.wav | nylon guitar | 84 | Spanish classical guitar |
| bass-28.wav | finger bass | 28 | Finger Bass YR |
| bass-29.wav | finger bass | 29 | Finger Bass YR |
| bass-30.wav | finger bass | 30 | Finger Bass YR |
| bass-31.wav | finger bass | 31 | Finger Bass YR |
| bass-32.wav | finger bass | 32 | Finger Bass YR |
| bass-33.wav | finger bass | 33 | Finger Bass YR |
| bass-34.wav | finger bass | 34 | Finger Bass YR |
| bass-35.wav | finger bass | 35 | Finger Bass YR |
| bass-36.wav | finger bass | 36 | Finger Bass YR |
| bass-37.wav | finger bass | 37 | Finger Bass YR |
| bass-38.wav | finger bass | 38 | Finger Bass YR |
| bass-39.wav | finger bass | 39 | Finger Bass YR |
| drum-kick-1.wav | drum: kick |  | MuldjordKit (FreePats version) |
| drum-kick-2.wav | drum: kick |  | MuldjordKit (FreePats version) |
| drum-kick-3.wav | drum: kick |  | MuldjordKit (FreePats version) |
| drum-kick-medium-1.wav | drum: kick, hit less hard |  | MuldjordKit (FreePats version) |
| drum-kick-medium-2.wav | drum: kick, hit less hard |  | MuldjordKit (FreePats version) |
| drum-snare-1.wav | drum: snare |  | MuldjordKit (FreePats version) |
| drum-snare-2.wav | drum: snare |  | MuldjordKit (FreePats version) |
| drum-snare-3.wav | drum: snare |  | MuldjordKit (FreePats version) |
| drum-snare-medium-1.wav | drum: snare, hit less hard |  | MuldjordKit (FreePats version) |
| drum-snare-medium-2.wav | drum: snare, hit less hard |  | MuldjordKit (FreePats version) |
| drum-snare-soft-1.wav | drum: snare, hit softly |  | MuldjordKit (FreePats version) |
| drum-snare-soft-2.wav | drum: snare, hit softly |  | MuldjordKit (FreePats version) |
| drum-snare-soft-3.wav | drum: snare, hit softly |  | MuldjordKit (FreePats version) |
| drum-hat-closed-1.wav | drum: hat-closed |  | MuldjordKit (FreePats version) |
| drum-hat-closed-2.wav | drum: hat-closed |  | MuldjordKit (FreePats version) |
| drum-hat-closed-3.wav | drum: hat-closed |  | MuldjordKit (FreePats version) |
| drum-hat-closed-medium-1.wav | drum: hat-closed, hit less hard |  | MuldjordKit (FreePats version) |
| drum-hat-closed-medium-2.wav | drum: hat-closed, hit less hard |  | MuldjordKit (FreePats version) |
| drum-hat-closed-soft-1.wav | drum: hat-closed, hit softly |  | MuldjordKit (FreePats version) |
| drum-hat-closed-soft-2.wav | drum: hat-closed, hit softly |  | MuldjordKit (FreePats version) |
| drum-hat-closed-soft-3.wav | drum: hat-closed, hit softly |  | MuldjordKit (FreePats version) |
| drum-hat-open-1.wav | drum: hat-open |  | MuldjordKit (FreePats version) |
| drum-ride-1.wav | drum: ride |  | MuldjordKit (FreePats version) |
| drum-crash-1.wav | drum: crash |  | MuldjordKit (FreePats version) |
| drum-tom-high-1.wav | drum: tom-high |  | MuldjordKit (FreePats version) |
| drum-tom-low-1.wav | drum: tom-low |  | MuldjordKit (FreePats version) |
| click-accent.wav | metronome click, accent (sine burst) |  | synthesized (MIT) |
| click-normal.wav | metronome click, normal (sine burst) |  | synthesized (MIT) |
| dead.wav | dead-note noise burst |  | synthesized (MIT) |
| keys-40-48.wav | electric piano, velocity 48 to 72 | 40 | jRhodes3c (1977 Rhodes Mark I) |
| keys-40-73.wav | electric piano, velocity 73 to 95 | 40 | jRhodes3c (1977 Rhodes Mark I) |
| keys-40-96.wav | electric piano, velocity 96 to 111 | 40 | jRhodes3c (1977 Rhodes Mark I) |
| keys-45-48.wav | electric piano, velocity 48 to 72 | 45 | jRhodes3c (1977 Rhodes Mark I) |
| keys-45-73.wav | electric piano, velocity 73 to 95 | 45 | jRhodes3c (1977 Rhodes Mark I) |
| keys-45-96.wav | electric piano, velocity 96 to 111 | 45 | jRhodes3c (1977 Rhodes Mark I) |
| keys-50-48.wav | electric piano, velocity 48 to 72 | 50 | jRhodes3c (1977 Rhodes Mark I) |
| keys-50-73.wav | electric piano, velocity 73 to 95 | 50 | jRhodes3c (1977 Rhodes Mark I) |
| keys-50-96.wav | electric piano, velocity 96 to 111 | 50 | jRhodes3c (1977 Rhodes Mark I) |
| keys-55-48.wav | electric piano, velocity 48 to 72 | 55 | jRhodes3c (1977 Rhodes Mark I) |
| keys-55-73.wav | electric piano, velocity 73 to 95 | 55 | jRhodes3c (1977 Rhodes Mark I) |
| keys-55-96.wav | electric piano, velocity 96 to 111 | 55 | jRhodes3c (1977 Rhodes Mark I) |
| keys-59-48.wav | electric piano, velocity 48 to 72 | 59 | jRhodes3c (1977 Rhodes Mark I) |
| keys-59-73.wav | electric piano, velocity 73 to 95 | 59 | jRhodes3c (1977 Rhodes Mark I) |
| keys-59-96.wav | electric piano, velocity 96 to 111 | 59 | jRhodes3c (1977 Rhodes Mark I) |
| keys-62-48.wav | electric piano, velocity 48 to 72 | 62 | jRhodes3c (1977 Rhodes Mark I) |
| keys-62-73.wav | electric piano, velocity 73 to 95 | 62 | jRhodes3c (1977 Rhodes Mark I) |
| keys-62-96.wav | electric piano, velocity 96 to 111 | 62 | jRhodes3c (1977 Rhodes Mark I) |
| keys-65-48.wav | electric piano, velocity 48 to 72 | 65 | jRhodes3c (1977 Rhodes Mark I) |
| keys-65-73.wav | electric piano, velocity 73 to 95 | 65 | jRhodes3c (1977 Rhodes Mark I) |
| keys-65-96.wav | electric piano, velocity 96 to 111 | 65 | jRhodes3c (1977 Rhodes Mark I) |
| keys-71-48.wav | electric piano, velocity 48 to 95 | 71 | jRhodes3c (1977 Rhodes Mark I) |
| keys-71-96.wav | electric piano, velocity 96 to 111 | 71 | jRhodes3c (1977 Rhodes Mark I) |
| keys-76-48.wav | electric piano, velocity 48 to 95 | 76 | jRhodes3c (1977 Rhodes Mark I) |
| keys-76-96.wav | electric piano, velocity 96 to 111 | 76 | jRhodes3c (1977 Rhodes Mark I) |
