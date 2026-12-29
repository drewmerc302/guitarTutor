/**
 * Pure sound generators for the audio sink (02 section 7): a plucked string,
 * metronome clicks, drums and the dead-note noise, as mono PCM in [-1, 1].
 *
 * No Web Audio and no DOM: the same code writes the committed click and
 * dead-note files (scripts/samples/convert.ts through sampleFiles.ts) and
 * builds the runtime fallback when the files have not loaded (samples.ts:
 * the pluck for guitar and bass, the three drums). Every generator is
 * deterministic: noise comes from a seeded generator, so a given seed always
 * gives the same samples.
 */

import type { DrumPiece } from "@gt/contracts";

/** Sample rate of every generated sound, Hz. 32 kHz keeps the payload small and still covers every guitar fundamental and its useful overtones. */
export const SAMPLE_RATE = 32000;

/**
 * MIDI notes of the pluck samples: every 6 semitones from 31 (G1) to 85
 * (C#6), so every note from 28 (E1, a 4-string bass's low string) to 88
 * (E6, the 24th fret of the high E string) is within 3 semitones of a sample.
 */
export const PLUCK_SAMPLE_MIDIS: readonly number[] = Object.freeze([31, 37, 43, 49, 55, 61, 67, 73, 79, 85]);

/** Seed of the generators when none is given. */
export const DEFAULT_SEED = 1;

/** Options of {@link synthPluck}. */
export interface PluckOptions {
  /** Default {@link SAMPLE_RATE}. */
  sampleRate?: number;
  /** Length in seconds; default {@link pluckSeconds}. */
  seconds?: number;
  /** Noise seed; default {@link DEFAULT_SEED} plus the MIDI note. */
  seed?: number;
}

/** Frequency of a MIDI note, A4 (69) = 440 Hz. */
export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Length of a pluck sample: 4 s up to MIDI 43, falling linearly to 2.5 s at MIDI 79 and above (high strings ring shorter). */
export function pluckSeconds(midi: number): number {
  return Math.min(4, Math.max(2.5, 4 - ((midi - 43) * 1.5) / 36));
}

/** A xorshift32 generator of uniform values in [-1, 1). A seed of 0 is replaced by a fixed non-zero state. */
function noise(seed: number): () => number {
  let s = Math.trunc(seed) >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 2147483648 - 1;
  };
}

/** Scales `x` in place so its largest magnitude is `peak` (no-op on silence). */
function normalise(x: Float32Array, peak: number): void {
  let max = 0;
  for (const v of x) max = Math.max(max, Math.abs(v));
  if (max === 0) return;
  const k = peak / max;
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * k;
}

/** Raised-cosine fade to exactly 0 over the last `seconds`. */
function fadeOut(x: Float32Array, sampleRate: number, seconds: number): void {
  const n = Math.min(x.length, Math.round(seconds * sampleRate));
  for (let i = 0; i < n; i++) {
    const j = x.length - n + i;
    const g = 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / n));
    x[j] = (x[j] as number) * g;
  }
}

/**
 * A plucked string at `midi` by the Karplus-Strong idea: a delay line filled
 * with a burst of seeded noise, fed back through a two-point average (a
 * lowpass that dulls the overtones over time, delay exactly half a sample)
 * and a first-order allpass that supplies the fractional part of the period,
 * so the loop delay is exactly `sampleRate / f0` at the fundamental and the
 * pitch is exact rather than rounded to a whole-sample period. A loop gain
 * below 1 makes the note die away by 60 dB over 1.3 times its length; the
 * last 60 ms fade to 0. Peak 0.9.
 */
export function synthPluck(midi: number, opts: PluckOptions = {}): Float32Array<ArrayBuffer> {
  const sampleRate = opts.sampleRate ?? SAMPLE_RATE;
  const seconds = opts.seconds ?? pluckSeconds(midi);
  const random = noise(opts.seed ?? DEFAULT_SEED + Math.round(midi));
  const out = new Float32Array(Math.max(1, Math.round(seconds * sampleRate)));

  const f0 = midiToHz(midi);
  const period = sampleRate / f0;
  // Loop delay = n (delay line) + 0.5 (average) + frac (allpass), with frac in [0.1, 1.1) for a well-behaved allpass.
  const n = Math.max(2, Math.floor(period - 0.6));
  const frac = period - 0.5 - n;
  const w = (2 * Math.PI * f0) / sampleRate;
  // First-order allpass (c + z^-1) / (1 + c z^-1) has phase -2 atan(((1 - c) / (1 + c)) tan(w / 2)); solve for a phase delay of `frac` at w.
  const r = Math.tan((frac * w) / 2) / Math.tan(w / 2);
  const c = (1 - r) / (1 + r);
  const t60 = 1.3 * seconds;
  const loopGain = 10 ** (-3 / (f0 * t60));

  // Excitation: seeded noise, softened by a one-pole lowpass, mean removed.
  const line = new Float64Array(n);
  let smooth = 0;
  let mean = 0;
  for (let i = 0; i < n; i++) {
    smooth += 0.55 * (random() - smooth);
    line[i] = smooth;
    mean += smooth;
  }
  mean /= n;
  for (let i = 0; i < n; i++) line[i] = (line[i] as number) - mean;

  let idx = 0;
  let prev = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = 0; i < out.length; i++) {
    const cur = line[idx] as number;
    out[i] = cur;
    const lp = loopGain * 0.5 * (cur + prev);
    prev = cur;
    const ap = c * lp + apIn - c * apOut;
    apIn = lp;
    apOut = ap;
    line[idx] = ap;
    idx = idx + 1 === n ? 0 : idx + 1;
  }
  normalise(out, 0.9);
  fadeOut(out, sampleRate, 0.06);
  return out;
}

/**
 * A metronome click: a short sine burst (accent 1800 Hz with its octave,
 * normal 1200 Hz), 0.5 ms attack, 6 ms decay, 40 ms long. The accent peaks at
 * 0.9, the normal click at 0.6.
 */
export function synthClick(level: "accent" | "normal", sampleRate: number = SAMPLE_RATE): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(0.04 * sampleRate));
  const f = level === "accent" ? 1800 : 1200;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.0005) * Math.exp(-t / 0.006);
    const tone = Math.sin(2 * Math.PI * f * t) + (level === "accent" ? 0.4 * Math.sin(4 * Math.PI * f * t) : 0);
    out[i] = env * tone;
  }
  normalise(out, level === "accent" ? 0.9 : 0.6);
  fadeOut(out, sampleRate, 0.005);
  return out;
}

/** What a click can sound like: the short beep, or something struck. */
export type ClickSound = "click" | "wood" | "chime" | "drum" | "snare";

/** A struck thing as its partials: how many times the pitch, how loud, and how fast each dies away (seconds). */
const PARTIALS: Readonly<Record<"wood" | "chime", readonly (readonly [ratio: number, level: number, decay: number])[]>> = {
  // A hollow block: its pitch and one overtone, both gone at once.
  wood: [
    [1, 1, 0.022],
    [2.55, 0.5, 0.009],
  ],
  // The overtones of a bar that is free at both ends, the high ones first to go.
  chime: [
    [1, 1, 0.16],
    [2.76, 0.45, 0.07],
    [5.4, 0.2, 0.03],
  ],
};

/**
 * One click in the sound `sound`. The accent is higher than the normal one and peaks at 0.9, the other at 0.6, as in
 * {@link synthClick}. Wood block and chime are sines that die away; the drum is a tom whose pitch falls, with the tick
 * of the stick; the snare is a short body under bright noise.
 */
export function synthClickSound(sound: ClickSound, level: "accent" | "normal", sampleRate: number = SAMPLE_RATE): Float32Array<ArrayBuffer> {
  if (sound === "click") return synthClick(level, sampleRate);
  const accent = level === "accent";
  const seconds = { wood: 0.14, chime: 0.6, drum: 0.26, snare: 0.18 }[sound];
  const random = noise(DEFAULT_SEED + 301);
  const out = new Float32Array(Math.round(seconds * sampleRate));
  let phase = 0;
  let before = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const white = random();
    const bright = white - before;
    before = white;
    const tick = white * Math.exp(-t / 0.0015);
    if (sound === "drum") {
      phase += (2 * Math.PI * (accent ? 150 : 110) * (1 + 0.9 * Math.exp(-t / 0.03))) / sampleRate;
      out[i] = Math.sin(phase) * Math.exp(-t / 0.075) + 0.35 * tick;
    } else if (sound === "snare") {
      out[i] = 0.6 * Math.sin(2 * Math.PI * (accent ? 220 : 185) * t) * Math.exp(-t / 0.035) + 0.6 * bright * Math.exp(-t / (accent ? 0.05 : 0.03));
    } else {
      const f = sound === "wood" ? (accent ? 1150 : 820) : accent ? 1568 : 1175;
      let v = sound === "wood" ? 0.25 * tick : 0;
      for (const [ratio, loud, decay] of PARTIALS[sound]) v += loud * Math.sin(2 * Math.PI * f * ratio * t) * Math.exp(-t / decay);
      out[i] = v * Math.min(1, t / 0.0005);
    }
  }
  normalise(out, accent ? 0.9 : 0.6);
  fadeOut(out, sampleRate, 0.02);
  return out;
}

/**
 * A drum hit. Kick: a sine sweeping from 160 Hz down to 50 Hz with a short
 * noise click, 0.45 s. Snare: a 185 Hz body plus high-passed noise, 0.3 s.
 * Hat: twice-differenced noise (bright), 0.12 s. Seeded noise; every hit
 * ends at 0.
 */
export function synthDrum(piece: DrumPiece, sampleRate: number = SAMPLE_RATE): Float32Array<ArrayBuffer> {
  const random = noise(DEFAULT_SEED + (piece === "kick" ? 101 : piece === "snare" ? 102 : 103));
  const seconds = piece === "kick" ? 0.45 : piece === "snare" ? 0.3 : 0.12;
  const out = new Float32Array(Math.round(seconds * sampleRate));
  let phase = 0;
  let prevNoise = 0;
  let prevDiff = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const white = random();
    const diff = white - prevNoise;
    prevNoise = white;
    if (piece === "kick") {
      const f = 50 + 110 * Math.exp(-t / 0.04);
      phase += (2 * Math.PI * f) / sampleRate;
      out[i] = Math.sin(phase) * Math.exp(-t / 0.15) + 0.3 * white * Math.exp(-t / 0.003);
    } else if (piece === "snare") {
      const body = 0.6 * Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t / 0.05);
      out[i] = body + 0.7 * diff * Math.exp(-t / 0.07);
    } else {
      out[i] = (diff - prevDiff) * Math.exp(-t / 0.025);
    }
    prevDiff = diff;
  }
  normalise(out, piece === "kick" ? 0.9 : piece === "snare" ? 0.8 : 0.6);
  fadeOut(out, sampleRate, 0.02);
  return out;
}

/** The dead-note burst: seeded noise, lowpassed (no pitch), 1 ms attack, 12 ms decay, 50 ms long, ending at 0. Peak 0.8. */
export function synthDeadNoise(sampleRate: number = SAMPLE_RATE): Float32Array<ArrayBuffer> {
  const random = noise(DEFAULT_SEED + 200);
  const out = new Float32Array(Math.round(0.05 * sampleRate));
  let smooth = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    smooth += 0.3 * (random() - smooth);
    out[i] = smooth * Math.min(1, t / 0.001) * Math.exp(-t / 0.012);
  }
  normalise(out, 0.8);
  fadeOut(out, sampleRate, 0.01);
  return out;
}
