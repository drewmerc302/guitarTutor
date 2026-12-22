/**
 * What public/samples is made of, as pure data and functions shared by
 * scripts/samples/convert.ts (which writes the folder) and the unit tests
 * (which check the committed files):
 *
 * - the synthesized WAVs still shipped: the metronome clicks and the dead
 *   note (from synth.ts, mono 16-bit at {@link SAMPLE_RATE}, deterministic);
 * - the recorded sets the script converts, with their sources and licenses;
 * - the manifest and LICENSES.md built from the entries the script wrote.
 *
 * Not exported from the audio index: the runtime only reads the files.
 */

import type { SampleEntry, SampleManifest } from "./samples";
import { SAMPLE_RATE, synthClick, synthDeadNoise } from "./synth";
import { encodeWav } from "./wav";

/** One file of public/samples. */
export interface SampleFile {
  name: string;
  bytes: Uint8Array;
}

/** A recorded sample set the conversion script reads, and how it is credited. */
export interface RecordedSet {
  id: "electric" | "nylon" | "bass" | "kit";
  /** Name in LICENSES.md. */
  title: string;
  /** Folder of the set as downloaded (the version is part of the name). */
  folder: string;
  /** The set's FreePats page. */
  url: string;
  license: "CC0 1.0" | "CC BY 4.0";
  licenseUrl: string;
  /** The set's license file, relative to its folder. */
  licenseFile: string;
  /** Where the conversion script copies it, relative to public/samples. */
  licenseCopy: string;
  /** Who made the recordings, as the set's readme states it. */
  author: string;
}

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const CC_BY = "https://creativecommons.org/licenses/by/4.0/";

/** The recorded sets of public/samples, in the order LICENSES.md lists them. */
export const RECORDED_SETS: readonly RecordedSet[] = Object.freeze([
  {
    id: "electric",
    title: "Electric Guitar FSBS (clean), bridge pickup, small build",
    folder: "EGuitarFSBS-clean-bridge-small-SFZ+FLAC-20260807/EGuitarFSBS-clean bridge small SFZ+FLAC-20260807",
    url: "https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html",
    license: "CC0 1.0",
    licenseUrl: CC0,
    licenseFile: "LICENSE.txt",
    licenseCopy: "licenses/electric-guitar-fsbs-LICENSE.txt",
    author: "FreePats (direct sampling of a Fender electric guitar)",
  },
  {
    id: "nylon",
    title: "Spanish classical guitar",
    folder: "SpanishClassicalGuitar-SFZ+FLAC-20190618/SpanishClassicalGuitar-SFZ+FLAC-20190618",
    url: "https://freepats.zenvoid.org/Guitar/acoustic-guitar.html",
    license: "CC0 1.0",
    licenseUrl: CC0,
    licenseFile: "cc0.txt",
    licenseCopy: "licenses/spanish-classical-guitar-cc0.txt",
    author: "roberto@zenvoid.org for FreePats",
  },
  {
    id: "bass",
    title: "Finger Bass YR",
    folder: "FingerBassYR-SFZ+FLAC-20190930/FingerBassYR SFZ+FLAC-20190930",
    url: "https://freepats.zenvoid.org/ElectricGuitar/clean-electric-bass.html",
    license: "CC0 1.0",
    licenseUrl: CC0,
    licenseFile: "LICENSE.txt",
    licenseCopy: "licenses/finger-bass-yr-LICENSE.txt",
    author: "Andrea Biasior (Yamaha RBX bass), edited by roberto@zenvoid.org for FreePats",
  },
  {
    id: "kit",
    title: "MuldjordKit (FreePats version)",
    folder: "MuldjordKit-SFZ+FLAC-20201018/MuldjordKit SFZ+FLAC-20201018",
    url: "https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html",
    license: "CC BY 4.0",
    licenseUrl: CC_BY,
    licenseFile: "LICENSE.txt",
    licenseCopy: "licenses/muldjord-kit-LICENSE.txt",
    author: "Lars Muldjord (recordings), assembled by FreePats",
  },
]);

/** The synthesized files still shipped, in manifest order. */
const SYNTH: readonly { entry: SampleEntry; pcm: () => Float32Array; sound: string }[] = [
  { entry: { file: "click-accent.wav", kind: "click-accent" }, pcm: () => synthClick("accent"), sound: "metronome click, accent (sine burst)" },
  { entry: { file: "click-normal.wav", kind: "click-normal" }, pcm: () => synthClick("normal"), sound: "metronome click, normal (sine burst)" },
  { entry: { file: "dead.wav", kind: "dead" }, pcm: () => synthDeadNoise(), sound: "dead-note noise burst" },
];

/** The synthesized WAVs (clicks and dead note): deterministic, byte-identical on every run with the pinned Node. */
export function synthSampleFiles(): SampleFile[] {
  return SYNTH.map((s) => ({ name: s.entry.file, bytes: encodeWav(s.pcm(), SAMPLE_RATE) }));
}

/** The manifest: the recorded entries the script wrote, then the synthesized ones. */
export function manifestFor(recorded: readonly SampleEntry[]): SampleManifest {
  return { version: 2, sampleRate: SAMPLE_RATE, samples: [...recorded, ...SYNTH.map((s) => s.entry)] };
}

/** manifest.json as written: two-space JSON and a final newline. */
export function manifestBytes(manifest: SampleManifest): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

const setOf = (e: SampleEntry): RecordedSet["id"] | undefined =>
  e.kind === "guitar" ? (e.sound === "nylon" ? "nylon" : "electric") : e.kind === "bass" ? "bass" : e.kind === "drum" ? "kit" : undefined;

/** LICENSES.md for `manifest`: each recorded set with its source, license and credit, then every file. */
export function licensesMarkdown(manifest: SampleManifest): string {
  const kit = RECORDED_SETS.find((s) => s.id === "kit") as RecordedSet;
  const sets = RECORDED_SETS.flatMap((s) => [
    `### ${s.title}`,
    "",
    `- Source: ${s.url} (FreePats; downloaded as \`${s.folder.split("/")[0] as string}\`)`,
    `- Made by: ${s.author}`,
    `- License: ${s.license} (${s.licenseUrl}); the set's license text is in \`${s.licenseCopy}\``,
    "",
  ]);
  const rows = manifest.samples.map((e) => {
    const set = setOf(e);
    const what =
      e.kind === "guitar"
        ? `${e.sound} guitar`
        : e.kind === "bass"
          ? "finger bass"
          : e.kind === "drum"
            ? `drum: ${e.piece}`
            : (SYNTH.find((s) => s.entry.file === e.file)?.sound ?? e.kind);
    const from = set === undefined ? "synthesized (MIT)" : (RECORDED_SETS.find((s) => s.id === set) as RecordedSet).title;
    return `| ${e.file} | ${what} | ${e.midi ?? ""} | ${from} |`;
  });
  return [
    "# Sample licenses",
    "",
    "The guitar, bass and drum sounds in this folder are recordings from four",
    "FreePats sample sets, trimmed and converted by",
    "`v2/apps/web/scripts/samples/convert.ts`. The metronome clicks and the",
    "dead-note burst are our own work, synthesized in this repository by",
    "`v2/apps/web/src/audio/synth.ts` (MIT, the same as the repository's LICENSE).",
    "",
    "## Credit for the drums (CC BY 4.0)",
    "",
    `Drum samples: MuldjordKit by Lars Muldjord (recordings), FreePats version assembled by FreePats (${kit.url}),`,
    `licensed under CC BY 4.0 (${kit.licenseUrl}). The samples were trimmed and converted for this app:`,
    "one velocity layer, mixed to mono, resampled, trimmed, faded and level-matched.",
    "",
    "## Recorded sets",
    "",
    ...sets,
    "## How the files were made",
    "",
    "Regenerate with (the sets as downloaded, in a `guitarTutor-samples/sets` folder beside",
    "the repository or the folder given as the argument; needs `ffmpeg`):",
    "",
    "```",
    "pnpm --dir v2 exec tsx apps/web/scripts/samples/convert.ts [sets-folder]",
    "```",
    "",
    "Every recording is mixed to mono, resampled with ffmpeg, cut to start at its attack,",
    "capped in length with a fade to silence, and level-matched within its instrument;",
    "the drums keep one velocity layer (the loudest but one) and one or two takes per piece.",
    "The synthesized files are deterministic and byte-identical on every run with the",
    "repository's pinned Node and V8 (the synthesis uses Math.* functions, whose last-ulp",
    "results the language leaves to the engine).",
    "",
    `Format: mono 16-bit PCM WAV at ${manifest.sampleRate} Hz. \`manifest.json\` lists the files for the loader.`,
    "",
    "| File | Sound | MIDI | From |",
    "|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}
