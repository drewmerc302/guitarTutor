/**
 * The sounds a sink plays, as AudioBuffers: decoded from the generated files
 * in public/samples (manifest.json plus WAVs), or synthesized at runtime from
 * synth.ts when loading fails or has not finished (02 section 7:
 * "Karplus-Strong is the fallback when samples have not loaded").
 *
 * AudioBuffers are not tied to the context that made them, so one set can
 * serve several contexts.
 */

import type { DrumPiece } from "@gt/contracts";
import { PLUCK_SAMPLE_MIDIS, SAMPLE_RATE, synthClick, synthDeadNoise, synthDrum, synthPluck } from "./synth";
import { decodeWav } from "./wav";

/** What a sample file holds. */
export type SampleKind = "pluck" | "click-accent" | "click-normal" | "kick" | "snare" | "hat" | "dead";

/** One entry of public/samples/manifest.json. */
export interface SampleEntry {
  /** File name inside the samples folder. */
  file: string;
  kind: SampleKind;
  /** The note a pluck sample sounds; present exactly for `pluck`. */
  midi?: number;
}

/** public/samples/manifest.json. */
export interface SampleManifest {
  version: 1;
  /** Sample rate of every file, Hz. */
  sampleRate: number;
  samples: SampleEntry[];
}

/** The decoded sounds a sink plays. */
export interface SampleSet {
  /** Pluck samples, ascending by MIDI note. */
  plucks: { midi: number; buffer: AudioBuffer }[];
  clicks: { accent: AudioBuffer; normal: AudioBuffer };
  drums: Record<DrumPiece, AudioBuffer>;
  /** The dead-note noise burst. */
  dead: AudioBuffer;
  /** `samples` when decoded from the files, `synth` for the runtime fallback. */
  source: "samples" | "synth";
  /** Why the files were not used, when loading failed. */
  reason?: string;
}

/** Options of {@link loadSampleSet}. */
export interface LoadOptions {
  /** URL of the samples folder, ending in `/`; default `<base>samples/`. */
  baseUrl?: string;
  /** Fetch to use (default the global `fetch`); tests force failures with it. */
  fetch?: (url: string) => Promise<Response>;
}

/**
 * The sample to play `midi` from: the nearest note in `available`, a tie
 * going to the lower sample (transposing up keeps the sample's attack
 * shorter, not longer), and the shift in semitones from it (`midi -
 * sampleMidi`). With no samples at all it returns `midi` itself and shift 0.
 */
export function nearestSampleMidi(
  midi: number,
  available: readonly number[] = PLUCK_SAMPLE_MIDIS,
): { sampleMidi: number; shift: number } {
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

/** The runtime fallback: every sound synthesized by synth.ts (the same generators the files come from), as buffers for `ctx`. */
export function synthSampleSet(ctx: BaseAudioContext, reason?: string): SampleSet {
  const pcm = synthesized();
  return {
    plucks: pcm.plucks.map((p) => ({ midi: p.midi, buffer: toBuffer(ctx, p.data, SAMPLE_RATE) })),
    clicks: { accent: toBuffer(ctx, pcm.accent, SAMPLE_RATE), normal: toBuffer(ctx, pcm.normal, SAMPLE_RATE) },
    drums: {
      kick: toBuffer(ctx, pcm.drums.kick, SAMPLE_RATE),
      snare: toBuffer(ctx, pcm.drums.snare, SAMPLE_RATE),
      hat: toBuffer(ctx, pcm.drums.hat, SAMPLE_RATE),
    },
    dead: toBuffer(ctx, pcm.dead, SAMPLE_RATE),
    source: "synth",
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * The last resort when even the synthesized buffers cannot be created on
 * this context: no pluck samples, and placeholder buffers no source node
 * accepts, so a sink built on it plays nothing (it skips each event that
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
    plucks: [],
    clicks: { accent: none, normal: none },
    drums: { kick: none, snare: none, hat: none },
    dead: none,
    source: "synth",
    reason,
  };
}

/** The highest MIDI note a pluck sample may claim. */
const MIDI_MAX = 127;

const KINDS: readonly SampleKind[] = ["pluck", "click-accent", "click-normal", "kick", "snare", "hat", "dead"];
/** File names the loader accepts: plain names inside the samples folder, nothing that could leave it. */
const FILE_NAME = /^[a-z0-9][a-z0-9-]*\.wav$/;

/** Checks the shape of a parsed manifest; throws on anything unexpected. */
function checkManifest(value: unknown): SampleManifest {
  const m = value as Partial<SampleManifest> | null;
  if (m === null || typeof m !== "object" || m.version !== 1 || !Array.isArray(m.samples)) throw new Error("bad manifest");
  for (const s of m.samples as unknown[]) {
    const e = s as Partial<SampleEntry> | null;
    if (e === null || typeof e !== "object" || typeof e.file !== "string" || !FILE_NAME.test(e.file)) throw new Error("bad manifest entry");
    if (!KINDS.includes(e.kind as SampleKind)) throw new Error(`bad sample kind in ${e.file}`);
    if (e.kind === "pluck" && !(typeof e.midi === "number" && e.midi >= 0 && e.midi <= MIDI_MAX)) {
      throw new Error(`pluck ${e.file} has no MIDI note from 0 to ${MIDI_MAX}`);
    }
  }
  return m as SampleManifest;
}

/**
 * Loads public/samples into buffers for `ctx`: fetches manifest.json, then
 * every WAV it lists, and decodes them (16-bit PCM). Never rejects: on any
 * failure (network, HTTP status, malformed manifest or WAV, a pluck MIDI note
 * outside 0 to 127, a kind missing) it resolves to {@link synthSampleSet}
 * with `reason` set, so the caller can always play; if even that cannot be
 * built on `ctx` it resolves to a set with no usable sounds (a sink on it is
 * silent) and the reason says so. While it is pending, start with `synthSampleSet(ctx)` and hand
 * the result to `sink.setBuffers` when it resolves.
 */
export async function loadSampleSet(ctx: BaseAudioContext, opts: LoadOptions = {}): Promise<SampleSet> {
  const base = opts.baseUrl ?? `${import.meta.env.BASE_URL}samples/`;
  const get = opts.fetch ?? ((url: string) => fetch(url));
  try {
    const res = await get(`${base}manifest.json`);
    if (!res.ok) throw new Error(`manifest.json: HTTP ${res.status}`);
    const manifest = checkManifest(await res.json());
    const decoded = await Promise.all(
      manifest.samples.map(async (entry) => {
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
    const plucks = decoded
      .filter((d) => d.entry.kind === "pluck")
      .map((d) => ({ midi: d.entry.midi as number, buffer: d.buffer }))
      .sort((a, b) => a.midi - b.midi);
    if (plucks.length === 0) throw new Error("no pluck samples");
    return {
      plucks,
      clicks: { accent: one("click-accent"), normal: one("click-normal") },
      drums: { kick: one("kick"), snare: one("snare"), hat: one("hat") },
      dead: one("dead"),
      source: "samples",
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
