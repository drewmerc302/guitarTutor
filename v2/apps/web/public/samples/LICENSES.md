# Sample licences

Every sound in this folder is our own work, generated in this repository by
`v2/apps/web/scripts/gen-samples.ts` from the synthesis code in
`v2/apps/web/src/audio/synth.ts`. Nothing here is a recording, a downloaded
sample set or any other third-party material: there is no third-party
material in this folder.

Licence: MIT, the same as the repository's LICENSE.

Regenerate with:

```
pnpm --dir v2 exec tsx apps/web/scripts/gen-samples.ts
```

The generator is deterministic (seeded noise, no clock): re-running it
reproduces byte-identical files, and `v2/apps/web/test/audio/gen-samples.test.ts`
checks that the committed files equal its output byte for byte.

Byte-identical regeneration assumes the repository's pinned Node and V8:
the synthesis uses Math.* functions (sin, cos, exp, pow), whose last-ulp
results the language leaves to the engine, so another Node or V8 build
can differ in the last bit of a sample. Regenerate with the pinned Node; on
another build the byte-equality test can fail without any audible change.

Format: mono 16-bit PCM WAV at 32000 Hz. `manifest.json` lists the files for the loader.

| File | Sound | MIDI |
|---|---|---|
| pluck-31.wav | plucked string (Karplus-Strong, seeded noise) | 31 |
| pluck-37.wav | plucked string (Karplus-Strong, seeded noise) | 37 |
| pluck-43.wav | plucked string (Karplus-Strong, seeded noise) | 43 |
| pluck-49.wav | plucked string (Karplus-Strong, seeded noise) | 49 |
| pluck-55.wav | plucked string (Karplus-Strong, seeded noise) | 55 |
| pluck-61.wav | plucked string (Karplus-Strong, seeded noise) | 61 |
| pluck-67.wav | plucked string (Karplus-Strong, seeded noise) | 67 |
| pluck-73.wav | plucked string (Karplus-Strong, seeded noise) | 73 |
| pluck-79.wav | plucked string (Karplus-Strong, seeded noise) | 79 |
| pluck-85.wav | plucked string (Karplus-Strong, seeded noise) | 85 |
| click-accent.wav | metronome click, accent (sine burst) |  |
| click-normal.wav | metronome click, normal (sine burst) |  |
| kick.wav | kick drum (swept sine) |  |
| snare.wav | snare drum (sine body and filtered noise) |  |
| hat.wav | hi-hat (filtered noise) |  |
| dead.wav | dead-note noise burst |  |
