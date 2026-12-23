# Sample licenses

The guitar, bass and drum sounds in this folder are recordings from four
FreePats sample sets, trimmed and converted by
`v2/apps/web/scripts/samples/convert.ts`. The metronome clicks and the
dead-note burst are our own work, synthesized in this repository by
`v2/apps/web/src/audio/synth.ts` (MIT, the same as the repository's LICENSE).

## Credit for the drums (CC BY 4.0)

Drum samples: MuldjordKit by Lars Muldjord (recordings), FreePats version assembled by FreePats (https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html),
licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The samples were trimmed and converted for this app:
one velocity layer, mixed to mono, resampled, trimmed, faded and level-matched.

## Recorded sets

### Electric Guitar FSBS (clean), bridge pickup

- Source: https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html (FreePats; downloaded as `EGuitarFSBS-clean-SFZ+FLAC-20260807`)
- Made by: FreePats (direct sampling of a Fender electric guitar)
- License: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); the set's license text is in `licenses/electric-guitar-fsbs-LICENSE.txt`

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

## How the files were made

Regenerate with (the sets as downloaded, in a `guitarTutor-samples/sets` folder beside
the repository or the folder given as the argument; needs `ffmpeg`):

```
pnpm --dir v2 exec tsx apps/web/scripts/samples/convert.ts [sets-folder]
```

Every recording is mixed to mono, resampled with ffmpeg, cut to start at its attack,
capped in length with a fade to silence, and level-matched within its instrument;
the drums keep one velocity layer (the loudest but one) and one or two takes per piece.
The synthesized files are deterministic and byte-identical on every run with the
repository's pinned Node and V8 (the synthesis uses Math.* functions, whose last-ulp
results the language leaves to the engine).

Format: mono 16-bit PCM WAV at 32000 Hz. `manifest.json` lists the files for the loader.

| File | Sound | MIDI | From |
|---|---|---|---|
| guitar-electric-36.wav | electric guitar | 36 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-40.wav | electric guitar | 40 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-41.wav | electric guitar | 41 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-45.wav | electric guitar | 45 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-48.wav | electric guitar | 48 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-50.wav | electric guitar | 50 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-52.wav | electric guitar | 52 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-55.wav | electric guitar | 55 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-59.wav | electric guitar | 59 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-61.wav | electric guitar | 61 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-64.wav | electric guitar | 64 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-67.wav | electric guitar | 67 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-71.wav | electric guitar | 71 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-72.wav | electric guitar | 72 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-74.wav | electric guitar | 74 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-77.wav | electric guitar | 77 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-80.wav | electric guitar | 80 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-82.wav | electric guitar | 82 | Electric Guitar FSBS (clean), bridge pickup |
| guitar-electric-85.wav | electric guitar | 85 | Electric Guitar FSBS (clean), bridge pickup |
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
| drum-snare-1.wav | drum: snare |  | MuldjordKit (FreePats version) |
| drum-snare-2.wav | drum: snare |  | MuldjordKit (FreePats version) |
| drum-hat-closed-1.wav | drum: hat-closed |  | MuldjordKit (FreePats version) |
| drum-hat-closed-2.wav | drum: hat-closed |  | MuldjordKit (FreePats version) |
| drum-hat-open-1.wav | drum: hat-open |  | MuldjordKit (FreePats version) |
| drum-ride-1.wav | drum: ride |  | MuldjordKit (FreePats version) |
| drum-crash-1.wav | drum: crash |  | MuldjordKit (FreePats version) |
| drum-tom-high-1.wav | drum: tom-high |  | MuldjordKit (FreePats version) |
| drum-tom-low-1.wav | drum: tom-low |  | MuldjordKit (FreePats version) |
| click-accent.wav | metronome click, accent (sine burst) |  | synthesized (MIT) |
| click-normal.wav | metronome click, normal (sine burst) |  | synthesized (MIT) |
| dead.wav | dead-note noise burst |  | synthesized (MIT) |
