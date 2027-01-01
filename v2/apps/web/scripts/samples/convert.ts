/**
 * Converts the recorded sample sets into v2/apps/web/public/samples: the
 * Gretsch (a note every 3 semitones, two layers, two or three takes), the nylon
 * guitar (thinned to a sample every 2 to 3 semitones), the finger bass,
 * eight pieces of the Muldjord drum kit and the middle of the jRhodes3c
 * electric piano, plus the synthesized clicks and dead
 * note (src/audio/sampleFiles.ts), manifest.json, keys.json, LICENSES.md and a copy of
 * each set's license in licenses/. Rerunnable: it removes the WAVs and
 * license copies it did not just write, nothing else.
 *
 *   pnpm --dir v2 exec tsx apps/web/scripts/samples/convert.ts [sets-folder]
 *
 * `sets-folder` holds the sets as downloaded (default: guitarTutor-samples/sets
 * beside the repository). Needs ffmpeg on the PATH. For every recording: the
 * note mapping comes from the set's .sfz; ffmpeg mixes it to mono and
 * resamples it to the app's rate; then it is cut to start 2 ms before its
 * attack (with a 2 ms fade-in), ended where it falls 60 dB under its peak or
 * at the instrument's length cap, faded out, and level-matched within its
 * instrument. Drums keep one velocity layer, the loudest but one, and one or
 * two takes per piece; the kick, snare and closed hat also softer ones.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeysEntry } from "../../src/audio/keysSamples";
import { RECORDED_SETS, keysBytes, licensesMarkdown, manifestBytes, manifestFor, synthSampleFiles, type RecordedSet } from "../../src/audio/sampleFiles";
import type { KitPiece, SampleEntry } from "../../src/audio/samples";
import { SAMPLE_RATE } from "../../src/audio/synth";
import { encodeWav } from "../../src/audio/wav";

const outDir = fileURLToPath(new URL("../../public/samples/", import.meta.url));
const setsDir = process.argv[2] ?? fileURLToPath(new URL("../../../../../../guitarTutor-samples/sets/", import.meta.url));

// ---------------------------------------------------------------------------
// SFZ

interface Region {
  /** Opcodes in force: global, then group, then the region's own. */
  op: Record<string, string>;
  /** The `//` comment line that last preceded the region's group (the kit names its pieces this way). */
  section: string;
  /** Index of the region's group in the file. */
  group: number;
}

/** The regions of an .sfz file (headers <global>, <group>, <region>; `//` comments; `sample=` runs to the end of its line). */
function parseSfz(text: string): Region[] {
  const regions: Region[] = [];
  let global: Record<string, string> = {};
  let group: Record<string, string> = {};
  let current: Record<string, string> | undefined;
  let header = "";
  let section = "";
  let groupSection = "";
  let groupIndex = -1;
  const flush = (): void => {
    if (header === "region" && current !== undefined) regions.push({ op: { ...global, ...group, ...current }, section: groupSection, group: groupIndex });
  };
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (line.startsWith("//")) {
      const note = line.replace(/^\/\/\+?/, "").trim();
      if (!raw.trim().startsWith("//+") && note !== "") section = note;
      continue;
    }
    const cut = line.indexOf("//");
    if (cut >= 0) line = line.slice(0, cut).trim();
    while (line !== "") {
      const h = /^<(\w+)>\s*/.exec(line);
      if (h !== null) {
        flush();
        header = h[1] as string;
        current = {};
        if (header === "global") global = current;
        if (header === "group") {
          group = current;
          groupIndex++;
          groupSection = section;
        }
        line = line.slice(h[0].length);
        continue;
      }
      const s = /^sample=(.*)$/.exec(line);
      if (s !== null) {
        (current ??= {}).sample = (s[1] as string).trim();
        break;
      }
      const o = /^(\w+)=(\S*)\s*/.exec(line);
      if (o === null) throw new Error(`cannot read sfz line: ${raw}`);
      (current ??= {})[o[1] as string] = o[2] as string;
      line = line.slice(o[0].length);
    }
  }
  flush();
  return regions;
}

/** The note a region's sample sounds: pitch_keycenter, else key. */
const rootOf = (r: Region): number => Number(r.op.pitch_keycenter ?? r.op.key);

function setFolder(id: RecordedSet["id"]): { dir: string; regions: Region[] } {
  const set = RECORDED_SETS.find((s) => s.id === id) as RecordedSet;
  const dir = join(setsDir, set.folder);
  const sfz = readdirSync(dir).find((n) => n.endsWith(".sfz"));
  if (sfz === undefined) throw new Error(`no .sfz in ${dir}`);
  return { dir, regions: parseSfz(readFileSync(join(dir, sfz), "utf8")) };
}

// ---------------------------------------------------------------------------
// Audio

/** The file as mono float PCM at the app's rate: ffmpeg averages the channels (stereo to mono) and resamples. */
function decode(path: string): Float32Array {
  const channels = Number(
    execFileSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", path], {
      encoding: "utf8",
    }).trim(),
  );
  const mix = channels === 1 ? "anull" : `pan=mono|c0=${Array.from({ length: channels }, (_, i) => `${1 / channels}*c${i}`).join("+")}`;
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", path, "-af", `${mix},aresample=${SAMPLE_RATE}:filter_size=64:cutoff=0.95`, "-f", "f32le", "-acodec", "pcm_f32le", "-"],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

const peakOf = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

function rms(x: Float32Array, from: number, to: number): number {
  let s = 0;
  const end = Math.min(to, x.length);
  for (let i = from; i < end; i++) s += (x[i] as number) ** 2;
  return Math.sqrt(s / Math.max(1, end - from));
}

const ms = (t: number): number => Math.round((t / 1000) * SAMPLE_RATE);

/**
 * Cuts `x` to start 2 ms before the first sample within 12 dB of its peak
 * (fading in over those 2 ms: the quieter pick, finger or fret noise some notes
 * have up to 40 ms ahead of the attack goes, so the attack is at the start), and
 * to end where its 20 ms RMS last reaches
 * 60 dB under the loudest 20 ms, or at `capSeconds`, whichever is first; the
 * last quarter (at most 250 ms) fades to 0 with a raised cosine.
 */
function trim(x: Float32Array, capSeconds: number): Float32Array<ArrayBuffer> {
  const peak = peakOf(x);
  let onset = 0;
  while (onset < x.length && Math.abs(x[onset] as number) < 0.25 * peak) onset++;
  const start = Math.max(0, onset - ms(2));
  const win = ms(20);
  let loudest = 0;
  const levels: number[] = [];
  for (let i = start; i < x.length; i += win) {
    const l = rms(x, i, i + win);
    levels.push(l);
    loudest = Math.max(loudest, l);
  }
  let last = levels.length - 1;
  while (last > 0 && (levels[last] as number) < loudest * 1e-3) last--;
  const end = Math.min(x.length, start + (last + 1) * win, start + Math.round(capSeconds * SAMPLE_RATE));
  const out = new Float32Array(end - start);
  out.set(x.subarray(start, end));
  const fadeIn = onset - start;
  for (let i = 0; i < fadeIn; i++) out[i] = (out[i] as number) * 0.5 * (1 - Math.cos((Math.PI * i) / fadeIn));
  const fade = Math.min(ms(250), Math.floor(out.length / 4));
  for (let i = 0; i < fade; i++) {
    const j = out.length - fade + i;
    out[j] = (out[j] as number) * 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / fade));
  }
  return out;
}

/** Highest peak a written sample may have (headroom under full scale). */
const PEAK = 0.89;

interface Take {
  entry: SampleEntry;
  pcm: Float32Array<ArrayBuffer>;
  source: string;
}

/**
 * Scales every take by `gain(take)`; with `fit`, then all of them by one
 * factor so the loudest peak is {@link PEAK}, else only as far down as
 * needed to keep every peak at or under it.
 */
function level(takes: Take[], gain: (t: Take) => number, fit: boolean): void {
  const gains = takes.map(gain);
  const top = Math.max(...takes.map((t, i) => peakOf(t.pcm) * (gains[i] as number)));
  const all = fit || top > PEAK ? PEAK / top : 1;
  takes.forEach((t, i) => {
    const k = (gains[i] as number) * all;
    for (let j = 0; j < t.pcm.length; j++) t.pcm[j] = (t.pcm[j] as number) * k;
  });
}

/**
 * RMS of a pitched note's first 400 ms, dBFS: the guitars at about the
 * loudness of the old synthesized pluck (a solo played at the default master
 * gain measures as it did), the bass 2 dB under them, so the backing (kick,
 * bass and a six-string comping strum on one beat) keeps its peaks under full
 * scale.
 */
const NOTE_RMS_DB = { gretsch: -17.5, nylon: -17.5, bass: -19.5 } as const;

/** Pitched takes: every note's first 400 ms at `rmsDb`, lowered together if a peak would pass {@link PEAK}. */
const matchLoudness = (takes: Take[], rmsDb: number): void => level(takes, (t) => 10 ** (rmsDb / 20) / rms(t.pcm, 0, ms(400)), false);

// ---------------------------------------------------------------------------
// The sets

/** Length caps in seconds. */
const CAP = { nylon: 3.5, bass: 3 } as const;

function pitched(id: "nylon" | "bass", pick: (roots: number[]) => number[]): Take[] {
  const { dir, regions } = setFolder(id);
  // One sample per recorded pitch: from its loudest velocity layer (highest `lovel`), and its first take.
  const byRoot = new Map<number, string>();
  const vel = (r: Region): number => Number(r.op.lovel ?? 0);
  const take = (r: Region): number => Number(r.op.lorand ?? 0);
  const ranked = [...regions].sort((a, b) => vel(b) - vel(a) || take(a) - take(b));
  for (const r of ranked) if (!byRoot.has(rootOf(r))) byRoot.set(rootOf(r), r.op.sample as string);
  const roots = pick([...byRoot.keys()].sort((a, b) => a - b));
  const takes = roots.map((midi) => {
    const source = byRoot.get(midi) as string;
    const entry: SampleEntry =
      id === "bass" ? { file: `bass-${midi}.wav`, kind: "bass", midi } : { file: `guitar-${id}-${midi}.wav`, kind: "guitar", sound: id, midi };
    return { entry, pcm: trim(decode(join(dir, source)), CAP[id]), source };
  });
  matchLoudness(takes, NOTE_RMS_DB[id]);
  return takes;
}

/** The lowest note kept of the Gretsch, its highest, and the semitones between two. */
const GRETSCH = { low: 40, high: 85, step: 3 } as const;
/** The takes kept of a note picked hard and softly: a third hard one costs less than it gives, a third soft one does not. */
const GRETSCH_LAYERS = [
  { layer: "loud", mark: "f", takes: 3 },
  { layer: "soft", mark: "mf", takes: 2 },
] as const;
const FLAT_NAMES = ["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"] as const;

/** Rounds off what passes 3.6 times the note's own level (its pick), never letting it past 5: the snap of a high string is up to 9. */
function roundOff(x: Float32Array): void {
  const body = rms(x, 0, ms(400));
  const [knee, top] = [3.6 * body, 5 * body];
  for (let i = 0; i < x.length; i++) {
    const v = x[i] as number;
    if (Math.abs(v) > knee) x[i] = Math.sign(v) * (knee + (top - knee) * Math.tanh((Math.abs(v) - knee) / (top - knee)));
  }
}

/** The Gretsch. Its files say what they hold (twang_a3_f_rr1.wav), an octave over the usual numbering: its e3 is the low E string. */
function gretsch(): Take[] {
  const dir = join(setsDir, (RECORDED_SETS.find((s) => s.id === "gretsch") as RecordedSet).folder, "Samples/green/ord");
  const out: Take[] = [];
  for (let midi = GRETSCH.low; midi <= GRETSCH.high; midi += GRETSCH.step) {
    for (const { layer, mark, takes } of GRETSCH_LAYERS) {
      for (let take = 1; take <= takes; take++) {
        const source = `twang_${FLAT_NAMES[midi % 12] as string}${String(Math.floor(midi / 12))}_${mark}_rr${String(take)}.wav`;
        // The highest notes have two takes.
        if (!existsSync(join(dir, source))) continue;
        // A low string rings on, a high one is soon over.
        const cap = 3.6 - (1.6 * (midi - GRETSCH.low)) / (GRETSCH.high - GRETSCH.low);
        const pcm = trim(decode(join(dir, source)), cap);
        roundOff(pcm);
        out.push({ entry: { file: `guitar-gretsch-${String(midi)}-${layer}-${String(take)}.wav`, kind: "guitar", sound: "gretsch", midi, layer }, pcm, source });
      }
    }
  }
  matchLoudness(out, NOTE_RMS_DB.gretsch);
  return out;
}

/** Thins ascending `roots` to a sample at most `step` semitones after the last, always keeping the lowest and highest. */
function thin(roots: number[], step: number): number[] {
  const out = [roots[0] as number];
  const top = roots[roots.length - 1] as number;
  while ((out[out.length - 1] as number) < top) {
    const last = out[out.length - 1] as number;
    const next = roots.filter((r) => r > last && r - last <= step).pop() ?? roots.find((r) => r > last);
    if (next === undefined) break;
    out.push(next);
  }
  return out;
}

/**
 * The kit pieces kept: the .sfz section each comes from, its takes and its
 * length cap. The kick, snare and closed hat the backing plays are cut to
 * about half a second (silent by 0.55 s, as the synthesized drums were by
 * 0.45 s), so a hit does not smear into the next one; the room tail of the
 * recording beyond that is 30 dB or more down. `more` names further
 * recordings of the piece by their number, which grows with how hard the hit was.
 */
const KIT: readonly { piece: KitPiece; section: string; takes: number; cap: number; more?: readonly { layer?: "medium" | "soft"; numbers: readonly number[] }[] }[] = [
  { piece: "kick", section: "Kick drum left", takes: 2, cap: 0.55, more: [{ numbers: [23] }, { layer: "medium", numbers: [17, 19] }] },
  { piece: "snare", section: "Snare 1", takes: 2, cap: 0.55, more: [{ numbers: [55] }, { layer: "medium", numbers: [42, 45] }, { layer: "soft", numbers: [30, 33, 36] }] },
  { piece: "hat-closed", section: "Hi-hat closed", takes: 2, cap: 0.5, more: [{ numbers: [28] }, { layer: "medium", numbers: [20, 22] }, { layer: "soft", numbers: [12, 14, 16] }] },
  { piece: "hat-open", section: "Hi-hat open", takes: 1, cap: 1.5 },
  { piece: "ride", section: "Ride right", takes: 1, cap: 3 },
  { piece: "crash", section: "Crash left", takes: 1, cap: 3.5 },
  { piece: "tom-high", section: "Tom 1", takes: 1, cap: 1.5 },
  { piece: "tom-low", section: "Tom 4", takes: 1, cap: 1.5 },
];

/**
 * The kit: per piece, the velocity layer second from the top (the group
 * with the second-highest `lovel` of its section) and its first takes. The
 * takes of a piece get equal peaks, those of its softer layers too (the
 * velocity of a hit makes its loudness); the pieces keep the balance they were
 * recorded with, the loudest at {@link PEAK}.
 */
function kit(): { takes: Take[]; layers: string[] } {
  const { dir, regions } = setFolder("kit");
  const takes: Take[] = [];
  const layers: string[] = [];
  const pieceLevel = new Map<KitPiece, number>();
  for (const k of KIT) {
    const mine = regions.filter((r) => r.section === k.section);
    if (mine.length === 0) throw new Error(`no "${k.section}" in the kit's .sfz`);
    const groups = [...new Set(mine.map((r) => r.group))].sort((a, b) => Number(mine.find((r) => r.group === a)?.op.lovel) - Number(mine.find((r) => r.group === b)?.op.lovel));
    const layer = groups[Math.max(0, groups.length - 2)] as number;
    const inLayer = mine.filter((r) => r.group === layer);
    const files = [...new Set(inLayer.map((r) => r.op.sample as string))].slice(0, k.takes);
    layers.push(`${k.piece}: layer ${groups.indexOf(layer) + 1} of ${groups.length} (vel ${inLayer[0]?.op.lovel}-${inLayer[0]?.op.hivel}), ${files.join(", ")}`);
    const mineTakes = files.map((source, i) => ({
      entry: { file: `drum-${k.piece}-${i + 1}.wav`, kind: "drum" as const, piece: k.piece },
      pcm: trim(decode(join(dir, source)), k.cap),
      source,
    }));
    pieceLevel.set(k.piece, mineTakes.reduce((s, t) => s + peakOf(t.pcm), 0) / mineTakes.length);
    takes.push(...mineTakes);
    let hard = files.length;
    for (const { layer: soft, numbers } of k.more ?? []) {
      numbers.forEach((n, i) => {
        const source = mine.map((r) => r.op.sample as string).find((f) => f.includes(`/${String(n)}-`));
        if (source === undefined || files.includes(source)) throw new Error(`no further ${k.piece} number ${String(n)}`);
        const name = soft === undefined ? String(++hard) : `${soft}-${String(i + 1)}`;
        takes.push({
          entry: { file: `drum-${k.piece}-${name}.wav`, kind: "drum", piece: k.piece, ...(soft === undefined ? {} : { layer: soft }) },
          pcm: trim(decode(join(dir, source)), k.cap),
          source,
        });
      });
      layers.push(`${k.piece}: ${soft ?? "hard"}, also numbers ${numbers.join(", ")}`);
    }
  }
  level(takes, (t) => (pieceLevel.get(t.entry.piece as KitPiece) as number) / peakOf(t.pcm), true);
  return { takes, layers };
}

// ---------------------------------------------------------------------------
// The electric piano

/** The notes kept: what the band plays is between E2 and F#5. */
const KEYS = { low: 40, high: 76 } as const;
/** The velocity layers kept, by the softest velocity of each: under the first and over the last the nearest one is played. */
const KEYS_LAYERS: readonly number[] = [48, 73, 96];
const LETTERS: Readonly<Record<string, number>> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** A note by its name in the .sfz: c4 is 60. */
function midiOf(name: string): number {
  const m = /^([a-g])(#?)(-?\d+)$/.exec(name);
  if (m === null) throw new Error(`no note: ${name}`);
  return 12 * (Number(m[3]) + 1) + (LETTERS[m[1] as string] as number) + (m[2] === "#" ? 1 : 0);
}

/** The loop a FLAC carries over from its WAV, in samples: the `smpl` chunk in an APPLICATION block of id "riff". */
function loopOf(bytes: Buffer): { rate: number; loop: readonly [number, number] } {
  for (let at = 4; ; ) {
    const head = bytes[at] as number;
    const size = bytes.readUIntBE(at + 1, 3);
    const body = bytes.subarray(at + 4, at + 4 + size);
    if ((head & 127) === 2 && body.toString("latin1", 0, 8) === "riffsmpl") {
      const d = body.subarray(12);
      if (d.readUInt32LE(28) > 0) return { rate: bytes.readUIntBE(18, 3) >> 4, loop: [d.readUInt32LE(36 + 8), d.readUInt32LE(36 + 12) + 1] };
    }
    at += 4 + size;
    if ((head & 128) !== 0) throw new Error("a recording of the electric piano has no loop");
  }
}

/** PCM through ffmpeg: what goes in (a file, or floats on its input) as mono floats. */
function floats(args: readonly string[], input?: Uint8Array): Float32Array<ArrayBuffer> {
  const raw = execFileSync("ffmpeg", ["-v", "error", ...args, "-f", "f32le", "-acodec", "pcm_f32le", "-"], { maxBuffer: 1 << 30, ...(input === undefined ? {} : { input }) });
  const out = new Float32Array(raw.byteLength / 4);
  new Uint8Array(out.buffer).set(raw);
  return out;
}

/**
 * A recording of the piano in mono at the app's rate. Its loop is drawn out first, so that the resampling has no edge
 * to ring at where it goes round; a few samples stay past it, for the browser to go smoothly round.
 */
function decodeLooped(path: string, rate: number, [start, end]: readonly [number, number]): Float32Array<ArrayBuffer> {
  const x = floats(["-i", path, "-af", "pan=mono|c0=0.5*c0+0.5*c1"]);
  const long = Float32Array.from({ length: end + Math.round(rate / 10) }, (_, i) => x[i < end ? i : start + ((i - start) % (end - start))] as number);
  const y = floats(["-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", "-", "-af", `aresample=${String(SAMPLE_RATE)}:filter_size=64:cutoff=0.95`], new Uint8Array(long.buffer));
  return y.slice(0, Math.ceil((end / rate) * SAMPLE_RATE) + 8);
}

/** The electric piano: at the levels it was made with. */
function piano(): { entry: KeysEntry; pcm: Float32Array<ArrayBuffer>; source: string }[] {
  const dir = join(setsDir, (RECORDED_SETS.find((s) => s.id === "keys") as RecordedSet).folder, "jRhodes3c-looped-flac-sfz");
  const kept = parseSfz(readFileSync(join(dir, "_jRhodes-stereo-looped.sfz"), "latin1"))
    .map(({ op }) => ({
      source: op.sample as string,
      midi: midiOf(op.pitch_keycenter as string),
      notes: [midiOf(op.lokey as string), midiOf(op.hikey as string)] as const,
      velocities: [Number(op.lovel), Number(op.hivel ?? 127)] as const,
    }))
    .filter((r) => r.midi >= KEYS.low && r.midi <= KEYS.high && KEYS_LAYERS.includes(r.velocities[0]));
  // The high notes have one recording for two layers.
  return [...new Set(kept.map((r) => r.source))].map((source) => {
    const mine = kept.filter((r) => r.source === source);
    const { midi, notes } = mine[0] as (typeof mine)[number];
    const velocities = [Math.min(...mine.map((r) => r.velocities[0])), Math.max(...mine.map((r) => r.velocities[1]))] as const;
    const { rate, loop } = loopOf(readFileSync(join(dir, source)));
    const at = (sample: number): number => Math.round((sample / rate) * 1e6) / 1e6;
    return { entry: { file: `keys-${String(midi)}-${String(velocities[0])}.wav`, midi, notes, velocities, loop: [at(loop[0]), at(loop[1])] as const }, pcm: decodeLooped(join(dir, source), rate, loop), source };
  });
}

// ---------------------------------------------------------------------------
// Write

if (!existsSync(setsDir)) throw new Error(`no sample sets at ${setsDir} (pass the folder as the first argument)`);
mkdirSync(join(outDir, "licenses"), { recursive: true });

const electric = gretsch();
const nylon = pitched("nylon", (r) => thin(r, 3));
const bass = pitched("bass", (r) => r);
const drums = kit();
const keys = piano();
const recorded = [...electric, ...nylon, ...bass, ...drums.takes];

const manifest = manifestFor(recorded.map((t) => t.entry));
const files: { name: string; bytes: Uint8Array; seconds?: number; peak?: number; rmsDb?: number; source?: string }[] = [
  ...recorded.map((t) => ({
    name: t.entry.file,
    bytes: encodeWav(t.pcm, SAMPLE_RATE),
    seconds: t.pcm.length / SAMPLE_RATE,
    peak: peakOf(t.pcm),
    rmsDb: 20 * Math.log10(rms(t.pcm, 0, ms(400))),
    source: t.source,
  })),
  ...keys.map((t) => ({
    name: t.entry.file,
    bytes: encodeWav(t.pcm, SAMPLE_RATE),
    seconds: t.pcm.length / SAMPLE_RATE,
    peak: peakOf(t.pcm),
    rmsDb: 20 * Math.log10(rms(t.pcm, 0, ms(400))),
    source: t.source,
  })),
  ...synthSampleFiles(),
  { name: "manifest.json", bytes: manifestBytes(manifest) },
  { name: "keys.json", bytes: keysBytes(keys.map((t) => t.entry)) },
  { name: "LICENSES.md", bytes: new TextEncoder().encode(licensesMarkdown(manifest, keys.map((t) => t.entry))) },
];

const written = new Set(files.map((f) => f.name));
for (const old of readdirSync(outDir, { withFileTypes: true })) {
  if (old.isFile() && old.name.endsWith(".wav") && !written.has(old.name)) {
    rmSync(join(outDir, old.name));
    console.log(`removed ${old.name}`);
  }
}
for (const f of files) writeFileSync(join(outDir, f.name), f.bytes);

const copies = new Set(RECORDED_SETS.map((s) => s.licenseCopy));
for (const old of readdirSync(join(outDir, "licenses"))) if (!copies.has(`licenses/${old}`)) rmSync(join(outDir, "licenses", old));
for (const s of RECORDED_SETS) copyFileSync(join(setsDir, s.folder, s.licenseFile), join(outDir, s.licenseCopy));

const kb = (n: number): string => `${(n / 1024).toFixed(0).padStart(5)} KB`;
const group = (name: string): string =>
  name.startsWith("guitar-gretsch") ? "electric guitar" : name.startsWith("guitar-nylon") ? "nylon guitar" : name.startsWith("bass") ? "bass" : name.startsWith("drum") ? "drums" : name.startsWith("keys-") ? "electric piano" : "other";
const totals = new Map<string, { count: number; bytes: number }>();
for (const f of files) {
  const t = totals.get(group(f.name)) ?? { count: 0, bytes: 0 };
  totals.set(group(f.name), { count: t.count + 1, bytes: t.bytes + f.bytes.byteLength });
  const detail =
    f.seconds === undefined
      ? ""
      : `${f.seconds.toFixed(2).padStart(5)} s  peak ${(20 * Math.log10(f.peak as number)).toFixed(1).padStart(5)} dBFS  rms(400 ms) ${(f.rmsDb as number).toFixed(1).padStart(6)} dB  from ${f.source}`;
  console.log(`${f.name.padEnd(26)} ${kb(f.bytes.byteLength)}  ${detail}`);
}
for (const s of RECORDED_SETS) console.log(`copied ${s.licenseCopy}`);
console.log("\nDrum velocity layers kept:");
for (const l of drums.layers) console.log(`  ${l}`);
console.log(`\nMono 16-bit PCM WAV at ${SAMPLE_RATE} Hz in ${outDir}`);
for (const [g, t] of totals) console.log(`  ${g.padEnd(16)} ${String(t.count).padStart(3)} files ${kb(t.bytes)}`);
const total = files.reduce((n, f) => n + f.bytes.byteLength, 0);
console.log(`  ${"total".padEnd(16)} ${String(files.length).padStart(3)} files ${kb(total)}`);
