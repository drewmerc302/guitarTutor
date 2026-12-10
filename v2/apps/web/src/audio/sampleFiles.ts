/**
 * The contents of public/samples, generated: every WAV (from synth.ts, mono
 * 16-bit at {@link SAMPLE_RATE}), manifest.json and LICENSES.md. Pure and
 * deterministic, so scripts/gen-samples.ts (which writes the files) and the
 * unit test (which compares them with the committed ones byte for byte) share
 * it. Not exported from the audio index: the runtime only reads the files.
 */

import type { SampleEntry, SampleManifest } from "./samples";
import { PLUCK_SAMPLE_MIDIS, SAMPLE_RATE, synthClick, synthDeadNoise, synthDrum, synthPluck } from "./synth";
import { encodeWav } from "./wav";

/** One generated file of public/samples. */
export interface SampleFile {
  name: string;
  bytes: Uint8Array;
}

const DESCRIPTIONS: Record<SampleEntry["kind"], string> = {
  pluck: "plucked string (Karplus-Strong, seeded noise)",
  "click-accent": "metronome click, accent (sine burst)",
  "click-normal": "metronome click, normal (sine burst)",
  kick: "kick drum (swept sine)",
  snare: "snare drum (sine body and filtered noise)",
  hat: "hi-hat (filtered noise)",
  dead: "dead-note noise burst",
};

function licences(entries: readonly SampleEntry[]): string {
  const rows = entries.map((e) => `| ${e.file} | ${DESCRIPTIONS[e.kind]} | ${e.midi ?? ""} |`);
  return [
    "# Sample licences",
    "",
    "Every sound in this folder is our own work, generated in this repository by",
    "`v2/apps/web/scripts/gen-samples.ts` from the synthesis code in",
    "`v2/apps/web/src/audio/synth.ts`. Nothing here is a recording, a downloaded",
    "sample set or any other third-party material: there is no third-party",
    "material in this folder.",
    "",
    "Licence: MIT, the same as the repository's LICENSE.",
    "",
    "Regenerate with:",
    "",
    "```",
    "pnpm --dir v2 exec tsx apps/web/scripts/gen-samples.ts",
    "```",
    "",
    "The generator is deterministic (seeded noise, no clock): re-running it",
    "reproduces byte-identical files, and `v2/apps/web/test/audio/gen-samples.test.ts`",
    "checks that the committed files equal its output byte for byte.",
    "",
    "Byte-identical regeneration assumes the repository's pinned Node and V8:",
    "the synthesis uses Math.* functions (sin, cos, exp, pow), whose last-ulp",
    "results the language leaves to the engine, so another Node or V8 build",
    "can differ in the last bit of a sample. Regenerate with the pinned Node; on",
    "another build the byte-equality test can fail without any audible change.",
    "",
    `Format: mono 16-bit PCM WAV at ${SAMPLE_RATE} Hz. \`manifest.json\` lists the files for the loader.`,
    "",
    "| File | Sound | MIDI |",
    "|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

/** Every file of public/samples, WAVs first (pluck samples ascending), then manifest.json and LICENSES.md. */
export function generateSampleFiles(): SampleFile[] {
  const sounds: { entry: SampleEntry; pcm: Float32Array }[] = [
    ...PLUCK_SAMPLE_MIDIS.map((midi) => ({ entry: { file: `pluck-${midi}.wav`, kind: "pluck" as const, midi }, pcm: synthPluck(midi) })),
    { entry: { file: "click-accent.wav", kind: "click-accent" }, pcm: synthClick("accent") },
    { entry: { file: "click-normal.wav", kind: "click-normal" }, pcm: synthClick("normal") },
    { entry: { file: "kick.wav", kind: "kick" }, pcm: synthDrum("kick") },
    { entry: { file: "snare.wav", kind: "snare" }, pcm: synthDrum("snare") },
    { entry: { file: "hat.wav", kind: "hat" }, pcm: synthDrum("hat") },
    { entry: { file: "dead.wav", kind: "dead" }, pcm: synthDeadNoise() },
  ];
  const manifest: SampleManifest = { version: 1, sampleRate: SAMPLE_RATE, samples: sounds.map((s) => s.entry) };
  const text = new TextEncoder();
  return [
    ...sounds.map((s) => ({ name: s.entry.file, bytes: encodeWav(s.pcm, SAMPLE_RATE) })),
    { name: "manifest.json", bytes: text.encode(`${JSON.stringify(manifest, null, 2)}\n`) },
    { name: "LICENSES.md", bytes: text.encode(licences(manifest.samples)) },
  ];
}
