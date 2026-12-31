/**
 * The sounds a sink plays, as AudioBuffers: decoded from the files in
 * public/samples (manifest.json plus WAVs: recorded guitar, bass and drum
 * samples, converted by scripts/samples/convert.ts, and the synthesized
 * clicks and dead note), or synthesized at runtime from synth.ts when loading
 * fails or has not finished (02 section 7: "Karplus-Strong is the fallback
 * when samples have not loaded").
 *
 * AudioBuffers are not tied to the context that made them, so one set can
 * serve several contexts.
 */

import type { DrumPiece } from "@gt/contracts";
import { PLUCK_SAMPLE_MIDIS, SAMPLE_RATE, synthClick, synthClickSound, synthDeadNoise, synthDrum, synthPluck, type ClickSound } from "./synth";
import { decodeWav } from "./wav";

/** A recorded guitar sound: the hollow-body electric (the default) or the nylon-string classical guitar. */
export type GuitarSound = "gretsch" | "nylon";

/** The guitar sound {@link loadSampleSet} loads when none is asked for. */
export const DEFAULT_GUITAR_SOUND: GuitarSound = "gretsch";

const GUITAR_SOUNDS: readonly GuitarSound[] = ["gretsch", "nylon"];

/** A piece of the recorded drum kit. */
export type KitPiece = "kick" | "snare" | "hat-closed" | "hat-open" | "ride" | "crash" | "tom-high" | "tom-low";

/** Every piece of the recorded kit. */
export const KIT_PIECES: readonly KitPiece[] = Object.freeze(["kick", "snare", "hat-closed", "hat-open", "ride", "crash", "tom-high", "tom-low"]);

/** The kit piece that plays each of the engine's drum pieces. */
export const DRUM_KIT_PIECE: Readonly<Record<DrumPiece, KitPiece>> = Object.freeze({ kick: "kick", snare: "snare", hat: "hat-closed" });

/** The kit piece that is nearest to a General MIDI percussion key, and how loud beside a full hit. What is like none of them is not there: it stays silent. */
export const GM_KIT: ReadonlyMap<number, readonly [piece: KitPiece, level: number]> = new Map(
  (
    [
      // Kicks; the side stick, snares and the clap.
      [[35, 36], "kick", 1],
      [[37], "snare", 0.45],
      [[38, 40], "snare", 1],
      [[39], "snare", 0.7],
      // Hats: closed, with the foot, open.
      [[42], "hat-closed", 0.75],
      [[44], "hat-closed", 0.5],
      [[46], "hat-open", 0.75],
      // Toms, then bongos, congas and timbales.
      [[41, 43, 45], "tom-low", 1],
      [[47, 48, 50], "tom-high", 1],
      [[61, 64, 66], "tom-low", 0.5],
      [[60, 62, 63, 65], "tom-high", 0.5],
      // Crashes, the china and the splash; rides.
      [[49, 52, 55, 57], "crash", 0.8],
      [[51, 53, 59], "ride", 0.8],
      // Tambourine, cabasa, maracas and shaker.
      [[54, 69, 70, 82], "hat-closed", 0.35],
    ] as const
  ).flatMap(([keys, piece, level]) => keys.map((key) => [key, [piece, level]] as const)),
);

/** Kit pieces a sample set must have: the ones the engine plays. */
const REQUIRED_PIECES: readonly KitPiece[] = [...new Set(Object.values(DRUM_KIT_PIECE))];

/** What a sample file holds. */
export type SampleKind = "guitar" | "bass" | "drum" | "click-accent" | "click-normal" | "dead";

/** How hard a string was picked or a drum hit (`medium` is for drums). All are leveled alike: they differ in tone, and the velocity makes the loudness. */
export type SampleLayer = "loud" | "medium" | "soft";

/** One entry of public/samples/manifest.json. */
export interface SampleEntry {
  /** File name inside the samples folder. */
  file: string;
  kind: SampleKind;
  /** The note a guitar or bass sample sounds; present exactly for those. */
  midi?: number;
  /** Which guitar; present exactly for `guitar`. */
  sound?: GuitarSound;
  /** How hard the string was picked or the drum hit, where it was recorded in more than one way (several takes may be listed); absent is `loud`. */
  layer?: SampleLayer;
  /** Which kit piece; present exactly for `drum` (several takes of one piece may be listed). */
  piece?: KitPiece;
}

/** public/samples/manifest.json. */
export interface SampleManifest {
  version: 2;
  /** Sample rate of every file, Hz. */
  sampleRate: number;
  samples: SampleEntry[];
}

/** A pitched sample: the note it sounds and its buffer. */
export interface PitchedSample {
  midi: number;
  buffer: AudioBuffer;
  /** Every take of the note picked hard, `buffer` the first of them, when there is more than one. The sink goes round them. */
  loud?: AudioBuffer[];
  /** The takes of the note picked softly, when it was recorded so. */
  soft?: AudioBuffer[];
}

/** The decoded sounds a sink plays. */
export interface SampleSet {
  /** Guitar samples (the guitar and comping voices), ascending by MIDI note. */
  guitar: PitchedSample[];
  /** Bass samples, ascending by MIDI note. */
  bass: PitchedSample[];
  clicks: { accent: AudioBuffer; normal: AudioBuffer };
  /** Takes of each kit piece (at least one for each piece of {@link DRUM_KIT_PIECE}); a missing piece is absent. */
  kit: Partial<Record<KitPiece, AudioBuffer[]>>;
  /** Takes of the pieces that were also recorded hit less hard; those of `kit` are the hard ones. */
  kitLayers?: Partial<Record<KitPiece, Partial<Record<Exclude<SampleLayer, "loud">, AudioBuffer[]>>>>;
  /** The dead-note noise burst. */
  dead: AudioBuffer;
  /** `samples` when decoded from the files, `synth` for the runtime fallback. */
  source: "samples" | "synth";
  /** The recorded guitar the set holds; absent for the synthesized fallback. */
  guitarSound?: GuitarSound;
  /** Why the files were not used, when loading failed. */
  reason?: string;
}

/** Options of {@link loadSampleSet}. */
export interface LoadOptions {
  /** URL of the samples folder, ending in `/`; default `<base>samples/`. */
  baseUrl?: string;
  /** Which recorded guitar to load; default {@link DEFAULT_GUITAR_SOUND}. Only its files are fetched. */
  guitar?: GuitarSound;
  /** Fetch to use (default the global `fetch`); tests force failures with it. */
  fetch?: (url: string) => Promise<Response>;
}

/**
 * The sample to play `midi` from: the nearest note in `available`, a tie
 * going to the lower sample (transposing up keeps the sample's attack
 * shorter, not longer), and the shift in semitones from it (`midi -
 * sampleMidi`). With no samples at all it returns `midi` itself and shift 0.
 */
export function nearestSampleMidi(midi: number, available: readonly number[]): { sampleMidi: number; shift: number } {
  let best: number | undefined;
  for (const s of available) {
    if (best === undefined) best = s;
    else {
      const d = Math.abs(midi - s);
      const b = Math.abs(midi - best);
      if (d < b || (d === b && s < best)) best = s;
    }
  }
  if (best === undefined) return { sampleMidi: midi, shift: 0 };
  return { sampleMidi: best, shift: midi - best };
}

/**
 * Gain of a drum hit at `velocity`: the velocity itself, clamped to 0 to 1
 * (0 for a non-number). All takes of a piece are leveled alike, so this alone
 * makes the loudness; {@link drumTakes} picks the tone that goes with it.
 */
export function drumGain(velocity: number): number {
  return Number.isFinite(velocity) ? Math.min(1, Math.max(0, velocity)) : 0;
}

/** Up to which gain a hit of a piece sounds soft, and up to which medium: halfway between how loud the recordings of the layers were. */
const LAYER_TOPS: Partial<Record<KitPiece, readonly [soft: number, medium: number]>> = { kick: [0, 0.9], snare: [0.55, 0.85], "hat-closed": [0.45, 0.85] };

/** The takes a hit of a piece at `gain` goes round, and the name of their layer: those hit as hard, else the hard ones. */
export function drumTakes(set: SampleSet, piece: KitPiece, gain: number): { layer: SampleLayer; takes: readonly AudioBuffer[] } {
  const [soft, medium] = LAYER_TOPS[piece] ?? [0, 0];
  const layer = gain <= soft ? "soft" : gain <= medium ? "medium" : "loud";
  const takes = layer === "loud" ? undefined : set.kitLayers?.[piece]?.[layer];
  return takes === undefined || takes.length === 0 ? { layer: "loud", takes: set.kit[piece] ?? [] } : { layer, takes };
}

function toBuffer(ctx: BaseAudioContext, data: Float32Array<ArrayBuffer>, sampleRate: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.max(1, data.length), sampleRate);
  buffer.copyToChannel(data, 0);
  return buffer;
}

interface Pcm {
  plucks: { midi: number; data: Float32Array<ArrayBuffer> }[];
  accent: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  drums: Record<DrumPiece, Float32Array<ArrayBuffer>>;
  dead: Float32Array<ArrayBuffer>;
}

let synthPcm: Pcm | undefined;

/** The synthesized sounds (computed once; pure data). */
function synthesized(): Pcm {
  synthPcm ??= {
    plucks: PLUCK_SAMPLE_MIDIS.map((midi) => ({ midi, data: synthPluck(midi) })),
    accent: synthClick("accent"),
    normal: synthClick("normal"),
    drums: { kick: synthDrum("kick"), snare: synthDrum("snare"), hat: synthDrum("hat") },
    dead: synthDeadNoise(),
  };
  return synthPcm;
}

/** The clicks in another sound than the sample set has; `undefined` for the click itself, which is the set's own. */
export function synthClicks(ctx: BaseAudioContext, sound: ClickSound): SampleSet["clicks"] | undefined {
  if (sound === "click") return undefined;
  const one = (level: "accent" | "normal"): AudioBuffer => toBuffer(ctx, synthClickSound(sound, level), SAMPLE_RATE);
  return { accent: one("accent"), normal: one("normal") };
}

/**
 * The runtime fallback: every sound synthesized by synth.ts, as buffers for
 * `ctx`. The Karplus-Strong pluck serves both the guitar and the bass, and
 * the kit has only the three pieces the engine plays.
 */
export function synthSampleSet(ctx: BaseAudioContext, reason?: string): SampleSet {
  const pcm = synthesized();
  const plucks = pcm.plucks.map((p) => ({ midi: p.midi, buffer: toBuffer(ctx, p.data, SAMPLE_RATE) }));
  return {
    guitar: plucks,
    bass: plucks,
    clicks: { accent: toBuffer(ctx, pcm.accent, SAMPLE_RATE), normal: toBuffer(ctx, pcm.normal, SAMPLE_RATE) },
    kit: {
      kick: [toBuffer(ctx, pcm.drums.kick, SAMPLE_RATE)],
      snare: [toBuffer(ctx, pcm.drums.snare, SAMPLE_RATE)],
      "hat-closed": [toBuffer(ctx, pcm.drums.hat, SAMPLE_RATE)],
    },
    dead: toBuffer(ctx, pcm.dead, SAMPLE_RATE),
    source: "synth",
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * The last resort when even the synthesized buffers cannot be created on
 * this context: no pitched samples or kit, and placeholder buffers no source
 * node accepts, so a sink built on it plays nothing (it skips each event that
 * fails) instead of the loader rejecting.
 */
function emptySampleSet(reason: string): SampleSet {
  const none = {
    length: 0,
    duration: 0,
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    getChannelData: () => new Float32Array(0),
    copyFromChannel: () => undefined,
    copyToChannel: () => undefined,
  } as unknown as AudioBuffer;
  return {
    guitar: [],
    bass: [],
    clicks: { accent: none, normal: none },
    kit: {},
    dead: none,
    source: "synth",
    reason,
  };
}

/** The highest MIDI note a pitched sample may claim. */
const MIDI_MAX = 127;

const KINDS: readonly SampleKind[] = ["guitar", "bass", "drum", "click-accent", "click-normal", "dead"];
/** File names the loader accepts: plain names inside the samples folder, nothing that could leave it. */
const FILE_NAME = /^[a-z0-9][a-z0-9-]*\.wav$/;

/** Checks the shape of a parsed manifest; throws on anything unexpected. */
function checkManifest(value: unknown): SampleManifest {
  const m = value as Partial<SampleManifest> | null;
  if (m === null || typeof m !== "object" || m.version !== 2 || !Array.isArray(m.samples)) throw new Error("bad manifest");
  for (const s of m.samples as unknown[]) {
    const e = s as Partial<SampleEntry> | null;
    if (e === null || typeof e !== "object" || typeof e.file !== "string" || !FILE_NAME.test(e.file)) throw new Error("bad manifest entry");
    if (!KINDS.includes(e.kind as SampleKind)) throw new Error(`bad sample kind in ${e.file}`);
    const pitched = e.kind === "guitar" || e.kind === "bass";
    if (pitched && !(typeof e.midi === "number" && Number.isInteger(e.midi) && e.midi >= 0 && e.midi <= MIDI_MAX)) {
      throw new Error(`${e.kind} sample ${e.file} has no whole MIDI note from 0 to ${MIDI_MAX}`);
    }
    if (e.kind === "guitar" && !GUITAR_SOUNDS.includes(e.sound as GuitarSound)) throw new Error(`guitar sample ${e.file} has no known sound`);
    const layers: readonly unknown[] = e.kind === "guitar" ? ["loud", "soft"] : e.kind === "drum" ? ["medium", "soft"] : [];
    if (e.layer !== undefined && !layers.includes(e.layer)) throw new Error(`sample ${e.file} has no known layer`);
    if (e.kind === "drum" && !KIT_PIECES.includes(e.piece as KitPiece)) throw new Error(`drum sample ${e.file} has no known kit piece`);
  }
  return m as SampleManifest;
}

/**
 * Loads public/samples into buffers for `ctx`: fetches manifest.json, then
 * every WAV it lists except the guitar sound not asked for, and decodes them
 * (16-bit PCM). Never rejects: on any failure (network, HTTP status,
 * malformed manifest or WAV, a MIDI note outside 0 to 127, no guitar or bass
 * sample, a kit piece the engine plays missing, a click or the dead note
 * missing) it resolves to {@link synthSampleSet} with `reason` set, so the
 * caller can always play; if even that cannot be built on `ctx` it resolves
 * to a set with no usable sounds (a sink on it is silent) and the reason says
 * so. While it is pending, start with `synthSampleSet(ctx)` and hand the
 * result to `sink.setBuffers` when it resolves.
 */
export async function loadSampleSet(ctx: BaseAudioContext, opts: LoadOptions = {}): Promise<SampleSet> {
  const base = opts.baseUrl ?? `${import.meta.env.BASE_URL}samples/`;
  const get = opts.fetch ?? ((url: string) => fetch(url));
  const sound = opts.guitar ?? DEFAULT_GUITAR_SOUND;
  try {
    const res = await get(`${base}manifest.json`);
    if (!res.ok) throw new Error(`manifest.json: HTTP ${res.status}`);
    const manifest = checkManifest(await res.json());
    const wanted = manifest.samples.filter((e) => e.kind !== "guitar" || e.sound === sound);
    const decoded = await Promise.all(
      wanted.map(async (entry) => {
        const r = await get(`${base}${entry.file}`);
        if (!r.ok) throw new Error(`${entry.file}: HTTP ${r.status}`);
        const wav = decodeWav(new Uint8Array(await r.arrayBuffer()));
        if (wav === undefined) throw new Error(`${entry.file}: not a 16-bit PCM WAV`);
        return { entry, buffer: toBuffer(ctx, wav.data, wav.sampleRate) };
      }),
    );
    const one = (kind: SampleKind): AudioBuffer => {
      const hit = decoded.find((d) => d.entry.kind === kind);
      if (hit === undefined) throw new Error(`no ${kind} sample`);
      return hit.buffer;
    };
    const pitched = (kind: "guitar" | "bass"): PitchedSample[] => {
      const takes = new Map<number, Record<"loud" | "soft", AudioBuffer[]>>();
      for (const { entry, buffer } of decoded) {
        if (entry.kind !== kind) continue;
        const midi = entry.midi as number;
        const at = takes.get(midi) ?? { loud: [], soft: [] };
        at[entry.layer === "soft" ? "soft" : "loud"].push(buffer);
        takes.set(midi, at);
      }
      const list = [...takes]
        .flatMap(([midi, { loud, soft }]): PitchedSample[] => {
          const buffer = loud[0] ?? soft[0];
          return buffer === undefined ? [] : [{ midi, buffer, ...(loud.length > 1 ? { loud } : {}), ...(soft.length > 0 ? { soft } : {}) }];
        })
        .sort((a, b) => a.midi - b.midi);
      if (list.length === 0) throw new Error(kind === "guitar" ? `no ${sound} guitar samples` : "no bass samples");
      return list;
    };
    const kit: Partial<Record<KitPiece, AudioBuffer[]>> = {};
    const kitLayers: NonNullable<SampleSet["kitLayers"]> = {};
    for (const { entry, buffer } of decoded) {
      if (entry.kind !== "drum") continue;
      const piece = entry.piece as KitPiece;
      if (entry.layer === "medium" || entry.layer === "soft") ((kitLayers[piece] ??= {})[entry.layer] ??= []).push(buffer);
      else (kit[piece] ??= []).push(buffer);
    }
    // The first hard take is the least hard of them: it goes round with the medium ones too.
    for (const piece of KIT_PIECES) {
      const first = kit[piece]?.[0];
      if (first !== undefined) kitLayers[piece]?.medium?.push(first);
    }
    for (const piece of REQUIRED_PIECES) if (kit[piece] === undefined) throw new Error(`no ${piece} drum sample`);
    return {
      guitar: pitched("guitar"),
      bass: pitched("bass"),
      clicks: { accent: one("click-accent"), normal: one("click-normal") },
      kit,
      kitLayers,
      dead: one("dead"),
      source: "samples",
      guitarSound: sound,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    try {
      return synthSampleSet(ctx, reason);
    } catch (fallback) {
      return emptySampleSet(`${reason}; the synthesized fallback failed too: ${fallback instanceof Error ? fallback.message : String(fallback)}`);
    }
  }
}
