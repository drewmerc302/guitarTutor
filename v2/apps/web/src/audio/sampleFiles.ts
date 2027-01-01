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

import type { KeysEntry, KeysManifest } from "./keysSamples";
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
  id: "gretsch" | "nylon" | "bass" | "kit" | "keys";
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
  /** Who published it; FreePats when absent. */
  from?: string;
}

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const CC_BY = "https://creativecommons.org/licenses/by/4.0/";

/** The recorded sets of public/samples, in the order LICENSES.md lists them. */
export const RECORDED_SETS: readonly RecordedSet[] = Object.freeze([
  {
    id: "gretsch",
    title: "Black And Green Guitars, the green one (Gretsch Anniversary)",
    folder: "karoryfer.black-and-green-guitars",
    url: "https://github.com/sfzinstruments/karoryfer.black-and-green-guitars",
    from: "Karoryfer Samples",
    license: "CC0 1.0",
    licenseUrl: CC0,
    licenseFile: "LICENSE",
    licenseCopy: "licenses/black-and-green-guitars-LICENSE.txt",
    author: "Brian Wood (recordings), for Karoryfer Samples",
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
  {
    id: "keys",
    title: "jRhodes3c (1977 Rhodes Mark I)",
    folder: "jlearman.jRhodes3c",
    url: "https://github.com/sfzinstruments/jlearman.jRhodes3c",
    from: "sfzinstruments",
    license: "CC BY 4.0",
    licenseUrl: CC_BY,
    licenseFile: "LICENSE",
    licenseCopy: "licenses/jrhodes3c-LICENSE.txt",
    author: "Jeff Learman",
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

/** keys.json: the electric piano, which has a list of its own (keysSamples.ts). */
export function keysBytes(samples: readonly KeysEntry[]): Uint8Array {
  const manifest: KeysManifest = { version: 1, samples: [...samples] };
  return new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

const setOf = (e: SampleEntry): RecordedSet["id"] | undefined =>
  e.kind === "guitar" ? (e.sound === "nylon" ? "nylon" : "gretsch") : e.kind === "bass" ? "bass" : e.kind === "drum" ? "kit" : undefined;

/** LICENSES.md for the two lists: each recorded set with its source, license and credit, then every file. */
export function licensesMarkdown(manifest: SampleManifest, keys: readonly KeysEntry[]): string {
  const kit = RECORDED_SETS.find((s) => s.id === "kit") as RecordedSet;
  const piano = RECORDED_SETS.find((s) => s.id === "keys") as RecordedSet;
  const sets = RECORDED_SETS.flatMap((s) => [
    `### ${s.title}`,
    "",
    `- Source: ${s.url} (${s.from ?? "FreePats"}; downloaded as \`${s.folder.split("/")[0] as string}\`)`,
    `- Made by: ${s.author}`,
    `- License: ${s.license} (${s.licenseUrl}); the set's license text is in \`${s.licenseCopy}\``,
    "",
  ]);
  const rows = manifest.samples.map((e) => {
    const set = setOf(e);
    const what =
      e.kind === "guitar"
        ? `${e.sound} guitar${e.layer === undefined ? "" : `, picked ${e.layer === "loud" ? "hard" : "softly"}`}`
        : e.kind === "bass"
          ? "finger bass"
          : e.kind === "drum"
            ? `drum: ${e.piece}${e.layer === undefined ? "" : e.layer === "soft" ? ", hit softly" : ", hit less hard"}`
            : (SYNTH.find((s) => s.entry.file === e.file)?.sound ?? e.kind);
    const from = set === undefined ? "synthesized (MIT)" : (RECORDED_SETS.find((s) => s.id === set) as RecordedSet).title;
    return `| ${e.file} | ${what} | ${e.midi ?? ""} | ${from} |`;
  });
  return [
    "# Sample licenses",
    "",
    "The guitar, bass, drum and electric piano sounds in this folder are recordings from five",
    "sample sets, one by Karoryfer Samples, three by FreePats and one by Jeff Learman, trimmed and converted by",
    "`v2/apps/web/scripts/samples/convert.ts`. The metronome clicks and the",
    "dead-note burst are our own work, synthesized in this repository by",
    "`v2/apps/web/src/audio/synth.ts` (MIT, the same as the repository's LICENSE).",
    "",
    "## Credit for the drums (CC BY 4.0)",
    "",
    `Drum samples: MuldjordKit by Lars Muldjord (recordings), FreePats version assembled by FreePats (${kit.url}),`,
    `licensed under CC BY 4.0 (${kit.licenseUrl}). The samples were trimmed and converted for this app:`,
    "one to three velocity layers, mixed to mono, resampled, trimmed, faded and level-matched.",
    "",
    "## Credit for the electric piano (CC BY 4.0)",
    "",
    `Electric piano samples: jRhodes3c by Jeff Learman (${piano.url}),`,
    `licensed under CC BY 4.0 (${piano.licenseUrl}). The samples were converted for this app:`,
    "some of the notes and three of the five velocity layers, mixed to mono and resampled.",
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
    "the electric guitar keeps two velocity layers, two or three takes of each, with the sharpest snap of the pick rounded off;",
    "the drums keep the loudest velocity layer but one, in one or two takes per piece, and the kick, snare and closed hat",
    "a third take of it and two or three takes each of softer layers.",
    "The electric piano keeps its own levels and its loops, whose times are in `keys.json`.",
    "The synthesized files are deterministic and byte-identical on every run with the",
    "repository's pinned Node and V8 (the synthesis uses Math.* functions, whose last-ulp",
    "results the language leaves to the engine).",
    "",
    `Format: mono 16-bit PCM WAV at ${manifest.sampleRate} Hz. \`manifest.json\` lists the files for the loader, \`keys.json\` those of the electric piano.`,
    "",
    "| File | Sound | MIDI | From |",
    "|---|---|---|---|",
    ...rows,
    ...keys.map((e) => `| ${e.file} | electric piano, velocity ${String(e.velocities[0])} to ${String(e.velocities[1])} | ${String(e.midi)} | ${piano.title} |`),
    "",
  ].join("\n");
}
