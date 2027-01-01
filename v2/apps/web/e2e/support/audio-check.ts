/**
 * Page-side support for e2e/audio.spec.ts. The spec loads it inside the page
 * through the Vite dev server (`page.evaluate(() => import("/e2e/support/audio-check.ts"))`
 * after `page.goto("/")`), so `import.meta.glob`, `?raw` and the engine
 * packages work here; the spec file itself runs in Node and only calls the
 * exported functions and asserts on what they return.
 *
 * Every check runs the real pipeline (`prepare` from apps/cli: import,
 * compile, hand positions, fingers, key, autoLens, resolveLens), plans audio
 * with `@gt/audioplan`, renders it through the real sink into an
 * `OfflineAudioContext` at 48 kHz, and analyses the rendered PCM here:
 * onsets from the energy of the first difference (a high-pass) in 2 ms
 * frames and from the spectral flux, pitch with a YIN-style detector (with
 * an octave check) on a window centred on the analysis time, energy above
 * 2 kHz with an FFT.
 *
 * Every exported value is an async function returning plain data, so the
 * spec can call it by name through `page.evaluate`.
 */

import { guitarEvents, planWindow } from "@gt/audioplan";
import type {
  AudioEvent,
  BarSpan,
  BassAudioEvent,
  ClickAudioEvent,
  CompingAudioEvent,
  DrumAudioEvent,
  FretEvent,
  FretEventId,
  GuitarAudioEvent,
  Key,
  Timeline,
} from "@gt/contracts";
import { TUNINGS, makeInstrument, selectVoicings, voicings } from "@gt/fretboard";
import { GROOVES, backing, parsePattern, resolveMetronome } from "@gt/generators";
import { frameAt } from "@gt/lens";
import { parseChord } from "@gt/theory";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { prepare, type Prepared } from "../../../cli/src/pipeline";
import {
  MAX_LATE_SECONDS,
  MAX_NOTE_SECONDS,
  RELEASE_SECONDS,
  STRUM_SPREAD_SECONDS,
  createBand,
  createSink,
  loadKeys,
  loadSampleSet,
  type BandNote,
  type BandPart,
  type SampleSet,
  type Sink,
} from "../../src/audio";
import { LIMITER_KNEE } from "../../src/audio/sink";
import { BALLAD, BEATS_TO_A_BAR, balladRound } from "../../src/session/jamBallad";
import { FUNK, funkRound } from "../../src/session/jamFunk";
import { ROCK, rockRound } from "../../src/session/jamRock";
import { SHUFFLE, shuffleRound } from "../../src/session/jamShuffle";
import type { JamStyle } from "../../src/session/types";

/** Render rate of every check. */
const SR = 48000;
/** Silence before the first rendered event, seconds. */
const LEAD = 0.1;
/** Silence rendered after the last event ends (release tail), seconds. */
const TAIL = 0.25;
/** Pitch analysis step, seconds. */
const STEP = 0.01;
/** Frames this close to an event's onset or release are not compared, seconds. */
const EDGE = 0.03;

const sources = import.meta.glob<string>("../../../../fixtures/*/source.atex", {
  query: "?raw",
  import: "default",
  eager: true,
});
const metas = import.meta.glob<{ track: number; key?: Key }>("../../../../fixtures/*/meta.json", {
  import: "default",
  eager: true,
});

const prepared = new Map<string, Prepared>();

/** The golden pipeline for one fixture (track and key from its meta.json, as the lens goldens use). */
function fixture(name: string): Prepared {
  const hit = prepared.get(name);
  if (hit !== undefined) return hit;
  const source = sources[`../../../../fixtures/${name}/source.atex`];
  const meta = metas[`../../../../fixtures/${name}/meta.json`];
  if (source === undefined || meta === undefined) throw new Error(`no fixture ${name}`);
  const p = prepare(new TextEncoder().encode(source), `${name}.atex`, meta.track, meta.key);
  prepared.set(name, p);
  return p;
}

/** A playback time past every event at `speed`. */
const horizon = (t: Timeline, speed: number): number => ticksToSeconds(t.tempo, t.endTick) / speed + 10;

const midiHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

// ---------------------------------------------------------------------------
// Rendering

let loaded: Promise<SampleSet> | undefined;
let failed: Promise<SampleSet> | undefined;

/** The sample set: loaded from /samples/, or with every fetch forced to fail (the fallback path). */
function sampleSet(failLoading: boolean): Promise<SampleSet> {
  // AudioBuffers are not tied to a context, so one load serves every render.
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: SR });
  if (failLoading) {
    failed ??= loadSampleSet(ctx, { fetch: () => Promise.reject(new Error("forced sample load failure")) });
    return failed;
  }
  loaded ??= loadSampleSet(ctx);
  return loaded;
}

interface RenderOptions {
  failLoading?: boolean;
  strumOf?: (id: FretEventId) => FretEvent["strum"];
  /** The events are those of a band, which has these levels, and the other tracks of a song are off. */
  mix?: Parameters<Sink["setMix"]>[0];
}

/** Renders `events` with the event at playback time `t` landing at `origin + t` seconds of the render. */
async function render(
  events: readonly AudioEvent[],
  origin: number,
  seconds: number,
  opts: RenderOptions = {},
): Promise<{ pcm: Float32Array; source: SampleSet["source"] }> {
  const set = await sampleSet(opts.failLoading === true);
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: Math.ceil(seconds * SR), sampleRate: SR });
  const sink = createSink(ctx, set, { gain: 1 });
  if (opts.mix !== undefined) {
    sink.setMix(opts.mix);
    sink.setBalance({ mine: 1, others: 0 });
  }
  sink.schedule(events, origin, { ...(opts.strumOf === undefined ? {} : { strumOf: opts.strumOf }), ...(opts.mix === undefined ? {} : { mix: true }) });
  const buffer = await ctx.startRendering();
  return { pcm: buffer.getChannelData(0), source: set.source };
}

/** Renders one event alone, starting at LEAD seconds. */
function renderAlone(e: AudioEvent, opts: RenderOptions = {}) {
  return render([e], LEAD - e.time, LEAD + e.duration + TAIL, opts);
}

// ---------------------------------------------------------------------------
// Analysis

/** Onsets where the high-passed signal's energy in 2 ms frames (1 ms hop) jumps 6x over its recent maximum, refined to 2 ms (a note out of silence or over a quiet one). */
function energyOnsets(x: Float32Array, sr: number): number[] {
  const hop = Math.round(sr * 0.001);
  const win = 2 * hop;
  const h = new Float32Array(x.length);
  for (let i = 1; i < x.length; i++) h[i] = (x[i] as number) - (x[i - 1] as number);
  const frames = Math.max(0, Math.floor((h.length - win) / hop));
  const energy = new Float64Array(frames);
  let peak = 0;
  for (let k = 0; k < frames; k++) {
    let s = 0;
    for (let i = k * hop; i < k * hop + win; i++) s += (h[i] as number) ** 2;
    energy[k] = s;
    peak = Math.max(peak, s);
  }
  const floor = peak * 1e-4;
  const out: number[] = [];
  let last = -Infinity;
  for (let k = 0; k < frames; k++) {
    const e = energy[k] as number;
    if (e <= floor || k - last < 30) continue;
    let ref = 0;
    for (let j = Math.max(0, k - 25); j <= k - 3; j++) ref = Math.max(ref, energy[j] as number);
    if (e <= 6 * ref) continue;
    last = k;
    // Refine to the first sample that reaches a fifth of the attack's peak slope.
    const lo = Math.max(0, k * hop - win);
    let local = 0;
    for (let i = k * hop; i < Math.min(h.length, k * hop + 5 * hop); i++) local = Math.max(local, Math.abs(h[i] as number));
    let at = k * hop;
    for (let i = lo; i <= k * hop + win; i++) {
      if (Math.abs(h[i] as number) >= 0.2 * local) {
        at = i;
        break;
      }
    }
    out.push(at / sr);
  }
  return out;
}

/** Log-compressed magnitudes, 60 Hz to 6 kHz, of the Hann-windowed `n` samples from `start` (zeros outside the signal). */
function logSpectrum(x: Float32Array, sr: number, n: number, start: number): Float64Array {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    if (j >= 0 && j < x.length) re[i] = (x[j] as number) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  }
  fft(re, im);
  const lo = Math.floor((60 * n) / sr);
  const hi = Math.ceil((6000 * n) / sr);
  const out = new Float64Array(hi - lo);
  for (let k = lo; k < hi; k++) out[k - lo] = Math.log1p(1000 * Math.hypot(re[k] as number, im[k] as number));
  return out;
}

/**
 * Spectral flux of frame `a` over an earlier frame `b`: the summed rise of
 * every bin over the largest of its neighbors in `b` (so a partial that
 * drifts by a bin, in a bend or vibrato, is not a rise).
 */
function flux(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let k = 0; k < a.length; k++) {
    const prev = Math.max(b[k] as number, k > 0 ? (b[k - 1] as number) : 0, k + 1 < b.length ? (b[k + 1] as number) : 0);
    const d = (a[k] as number) - prev;
    if (d > 0) s += d;
  }
  return s;
}

/**
 * Onsets from the spectral flux: a note's new partials appear in the
 * spectrum even where its attack adds little energy over a note still
 * ringing (the recorded clean electric is compressed by its amp, so its
 * attack carries no more high-frequency energy than its sustain). Found on
 * 1024-sample frames every 2 ms against the frame 4 ms earlier (a local
 * maximum within 15 ms, over 2% of the signal's largest flux), then placed
 * where the flux of 512-sample frames every 1 ms against 4 ms earlier peaks,
 * from 4 ms before to 12 ms after (the log flux of the long frames peaks a
 * few ms early).
 */
function fluxOnsets(x: Float32Array, sr: number): number[] {
  const n = 1024;
  const hop = Math.round(0.002 * sr);
  const lag = 2;
  const frames = Math.floor((x.length - n) / hop);
  const spectra: Float64Array[] = [];
  for (let f = 0; f < frames; f++) spectra.push(logSpectrum(x, sr, n, f * hop));
  const fx = new Float64Array(frames);
  let max = 0;
  for (let f = lag; f < frames; f++) {
    fx[f] = flux(spectra[f] as Float64Array, spectra[f - lag] as Float64Array);
    max = Math.max(max, fx[f] as number);
  }
  const reach = Math.round((0.015 * sr) / hop);
  const out: number[] = [];
  for (let f = lag; f < frames; f++) {
    const v = fx[f] as number;
    if (!(v > 0.02 * max)) continue;
    let top = true;
    for (let j = Math.max(0, f - reach); j <= Math.min(frames - 1, f + reach) && top; j++) {
      if ((fx[j] as number) > v || ((fx[j] as number) === v && j < f)) top = false;
    }
    if (!top) continue;
    const coarse = f * hop + n / 2;
    const fine = 512;
    const step = Math.round(0.001 * sr);
    const back = 4 * step;
    let best = coarse;
    let bestFlux = -1;
    for (let c = coarse - 4 * step; c <= coarse + 12 * step; c += step) {
      const v2 = flux(logSpectrum(x, sr, fine, c - fine / 2), logSpectrum(x, sr, fine, c - fine / 2 - back));
      if (v2 > bestFlux) {
        bestFlux = v2;
        best = c;
      }
    }
    out.push(best / sr);
  }
  return out;
}

/**
 * Onset times in seconds: every onset of {@link energyOnsets}, plus each
 * onset of {@link fluxOnsets} with no energy onset within 15 ms (a note
 * starting over a ringing one).
 */
function detectOnsets(x: Float32Array, sr: number): number[] {
  const energy = energyOnsets(x, sr);
  const extra = fluxOnsets(x, sr).filter((t) => !energy.some((e) => Math.abs(e - t) <= 0.015));
  return [...energy, ...extra].sort((a, b) => a - b);
}

/**
 * Pitch in Hz at sample `centre` with a YIN-style detector: the difference
 * function over a 20 ms window centred on `centre` for every lag (the two
 * compared stretches sit symmetrically around the centre, so the estimate
 * belongs to the centre whatever the period), cumulative-mean normalised,
 * first dip under 0.15 (else the global minimum), the octave check below, parabolic refinement.
 * Searches 70 Hz to 2 kHz. `undefined` when the window leaves the signal or
 * is silent.
 */
function pitchAt(x: Float32Array, sr: number, centre: number): number | undefined {
  const half = Math.round(0.01 * sr);
  const tauMin = Math.floor(sr / 2000);
  const tauMax = Math.ceil(sr / 70);
  if (centre - half - tauMax < 0 || centre + half + tauMax >= x.length) return undefined;
  const d = new Float64Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    const shift = Math.floor(tau / 2);
    let s = 0;
    for (let j = centre - half; j < centre + half; j++) {
      const a = x[j - shift] as number;
      const b = x[j - shift + tau] as number;
      s += (a - b) * (a - b);
    }
    d[tau] = s;
  }
  let energy = 0;
  for (let j = centre - half; j < centre + half; j++) energy += (x[j] as number) ** 2;
  if (energy < 1e-10) return undefined;
  const cmnd = new Float64Array(tauMax + 2);
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    running += d[tau] as number;
    cmnd[tau] = running > 0 ? ((d[tau] as number) * tau) / running : 1;
  }
  let best = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if ((cmnd[tau] as number) < 0.15) {
      while (tau + 1 <= tauMax && (cmnd[tau + 1] as number) < (cmnd[tau] as number)) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) {
    let min = Infinity;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if ((cmnd[tau] as number) < min) {
        min = cmnd[tau] as number;
        best = tau;
      }
    }
  }
  // Octave check: a strong second harmonic (the bridge pickup's) can put a dip under 0.15 at half the period.
  // The true period then leaves a far deeper dip at twice the lag (the difference at half the period keeps
  // the odd harmonics; at the period nothing is left), while for a note whose period is the lag found, the dip
  // at twice the lag is about as deep. Twice the lag wins when its dip is under a quarter of the first and
  // 0.05 lower: slipped frames of the recorded electric measure 0.002 to 0.008 against 0.145, true ones
  // never differ by more than 0.008.
  const twice = dipNear(cmnd, 2 * best, tauMax);
  if (twice !== undefined && (cmnd[twice] as number) < 0.25 * (cmnd[best] as number) && (cmnd[best] as number) - (cmnd[twice] as number) > 0.05) {
    best = twice;
  }
  const a = cmnd[best - 1] as number;
  const b = cmnd[best] as number;
  const c = cmnd[best + 1] as number;
  const den = a - 2 * b + c;
  const tau = den > 0 ? best + (0.5 * (a - c)) / den : best;
  return sr / tau;
}

/** The local minimum of `cmnd` reached by descending from the lowest point within 3 lags of `tau`; `undefined` past `tauMax`. */
function dipNear(cmnd: Float64Array, tau: number, tauMax: number): number | undefined {
  if (tau + 3 > tauMax) return undefined;
  let at = tau - 3;
  for (let t = tau - 2; t <= tau + 3; t++) if ((cmnd[t] as number) < (cmnd[at] as number)) at = t;
  while (at + 1 <= tauMax && (cmnd[at + 1] as number) < (cmnd[at] as number)) at++;
  while (at - 1 > tau / 2 && (cmnd[at - 1] as number) < (cmnd[at] as number)) at--;
  return at;
}

/** Semitones of `hz` above `midi`. */
const semitonesAbove = (hz: number, midi: number): number => 12 * Math.log2(hz / midiHz(midi));

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ar = re[i + k] as number;
        const ai = im[i + k] as number;
        const br = re[i + k + len / 2] as number;
        const bi = im[i + k + len / 2] as number;
        const tr = br * wr - bi * wi;
        const ti = br * wi + bi * wr;
        re[i + k] = ar + tr;
        im[i + k] = ai + ti;
        re[i + k + len / 2] = ar - tr;
        im[i + k + len / 2] = ai - ti;
      }
    }
  }
}

/** Energy of `x` above `hz` (FFT of the whole signal, zero-padded to a power of two). */
function energyAbove(x: Float32Array, sr: number, hz: number): number {
  let n = 1;
  while (n < x.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(x);
  fft(re, im);
  let s = 0;
  for (let k = Math.ceil((hz * n) / sr); k <= n / 2; k++) s += (re[k] as number) ** 2 + (im[k] as number) ** 2;
  return s / n;
}

/** Greedy nearest matching of detected onsets to expected times within `tolerance` seconds. */
function matchOnsets(expected: readonly number[], detected: readonly number[], tolerance: number) {
  const used = new Set<number>();
  const errors: number[] = [];
  const missing: number[] = [];
  for (const t of expected) {
    let best = -1;
    for (let i = 0; i < detected.length; i++) {
      if (used.has(i)) continue;
      if (best < 0 || Math.abs((detected[i] as number) - t) < Math.abs((detected[best] as number) - t)) best = i;
    }
    if (best >= 0 && Math.abs((detected[best] as number) - t) <= tolerance) {
      used.add(best);
      errors.push((detected[best] as number) - t);
    } else {
      missing.push(t);
    }
  }
  const extra = detected.filter((_, i) => !used.has(i));
  return {
    matched: errors.length,
    missing: missing.map(ms),
    extra: extra.map(ms),
    maxErrorMs: ms(errors.reduce((m, e) => Math.max(m, Math.abs(e)), 0)),
  };
}

const ms = (s: number): number => Math.round(s * 1e5) / 100;

function uniqueSorted(times: readonly number[]): number[] {
  const out: number[] = [];
  for (const t of [...times].sort((a, b) => a - b)) if (out.length === 0 || t - (out[out.length - 1] as number) > 0.001) out.push(t);
  return out;
}

// ---------------------------------------------------------------------------
// Checks

/** Result of {@link onsetReport} and {@link clickReport}. */
export interface OnsetReport {
  fixture: string;
  source: SampleSet["source"];
  expected: number;
  detected: number;
  matched: number;
  /** Render times in ms of expected starts with no onset within 10 ms. */
  missing: number[];
  /** Render times in ms of detected onsets that match no expected start. */
  extra: number[];
  maxErrorMs: number;
}

/** Renders every guitar event of a fixture together and matches the detected onsets to the planned starts (10 ms). */
export async function onsetReport(name: string): Promise<OnsetReport> {
  const p = fixture(name);
  const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const end = events.reduce((m, e) => Math.max(m, e.time + e.duration), 0);
  const { pcm, source } = await render(events, LEAD, LEAD + end + TAIL);
  const expected = uniqueSorted(events.map((e) => LEAD + e.time));
  const detected = detectOnsets(pcm, SR);
  return { fixture: name, source, expected: expected.length, detected: detected.length, ...matchOnsets(expected, detected, 0.01) };
}

/** Ticks per counted beat: a quarter, an eighth in simple x/8, a dotted quarter in compound meters. */
function beatTicksOf(bar: BarSpan): number {
  const [beats, unit] = bar.timeSig;
  const compound = beats > 3 && beats % 3 === 0;
  if (unit === 8) return compound ? 1440 : 480;
  if (unit === 16) return compound ? 720 : 240;
  return (960 * 4) / unit;
}

/** Renders the click track planned with a fixture's timeline and matches its onsets to the beats of the timeline's bars. */
export async function clickReport(name: string): Promise<OnsetReport & { accentPeak: number; normalPeak: number }> {
  const p = fixture(name);
  const metronome = resolveMetronome({ countInBars: 0 });
  const clicks = planWindow({ timeline: p.timeline, metronome, speed: 1 }, -1, horizon(p.timeline, 1)).filter(
    (e) => e.voice === "click",
  );
  const beats: number[] = [];
  for (const bar of p.timeline.bars) {
    const step = beatTicksOf(bar);
    for (let t = bar.startTick; t < bar.endTick; t += step) beats.push(LEAD + ticksToSeconds(p.timeline.tempo, t));
  }
  const end = clicks.reduce((m, e) => Math.max(m, e.time + e.duration), 0);
  const { pcm, source } = await render(clicks, LEAD, LEAD + end + TAIL);
  const detected = detectOnsets(pcm, SR);
  const peakNear = (t: number): number => {
    let m = 0;
    for (let i = Math.round(t * SR); i < Math.round((t + 0.03) * SR) && i < pcm.length; i++) m = Math.max(m, Math.abs(pcm[i] as number));
    return m;
  };
  const accent = clicks.find((c) => c.voice === "click" && c.level === "accent");
  const normal = clicks.find((c) => c.voice === "click" && c.level === "normal");
  return {
    fixture: name,
    source,
    expected: beats.length,
    detected: detected.length,
    ...matchOnsets(uniqueSorted(beats), detected, 0.01),
    accentPeak: accent === undefined ? 0 : peakNear(LEAD + accent.time),
    normalPeak: normal === undefined ? 0 : peakNear(LEAD + normal.time),
  };
}

/** Result of {@link strumReport}: one row per strummed note. */
export interface StrumRow {
  eventId: string;
  dir: string;
  index: number;
  /** Detected onset after the group's planned start, ms. */
  onsetMs: number;
  /** index * STRUM_SPREAD_SECONDS, ms. */
  expectedMs: number;
}

/**
 * For every strummed note of a fixture: renders it alone with the strum
 * lookup the runtime builds (`timeline.events[].strum.index`) and measures its
 * onset after the planned start of its group. Rendering each note alone keeps
 * six 20 ms-apart attacks from masking each other in the detector.
 */
export async function strumReport(name: string): Promise<{ fixture: string; spreadMs: number; rows: StrumRow[] }> {
  const p = fixture(name);
  const byId = new Map<string, FretEvent>(p.timeline.events.map((e) => [e.id, e]));
  const strumOf = (id: FretEventId): FretEvent["strum"] => byId.get(id)?.strum;
  const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: StrumRow[] = [];
  for (const e of events) {
    const strum = byId.get(e.eventId)?.strum;
    if (strum === undefined) continue;
    const { pcm } = await renderAlone(e, { strumOf });
    const onset = detectOnsets(pcm, SR)[0];
    rows.push({
      eventId: e.eventId,
      dir: strum.dir,
      index: strum.index,
      onsetMs: onset === undefined ? Number.NaN : ms(onset - LEAD),
      expectedMs: ms(strum.index * STRUM_SPREAD_SECONDS),
    });
  }
  return { fixture: name, spreadMs: STRUM_SPREAD_SECONDS * 1000, rows };
}

/** Result of {@link bendReport}. */
export interface BendReport {
  fixture: string;
  speed: number;
  source: SampleSet["source"];
  /** Bent events checked. */
  events: number;
  /** Analysis frames compared. */
  frames: number;
  /** Frames where the detector found no pitch (counted as failures by the spec). */
  undetected: number;
  maxAbs: number;
  meanAbs: number;
  worst?: { eventId: string; tick: number; expected: number; detected: number };
}

/**
 * Renders each bent event of a fixture alone, detects its pitch every 10 ms,
 * and compares the pitch (semitones above the event's MIDI note) with
 * `frameAt`'s `pitchOffset` for that event at the tick of the analysis
 * window's centre (playback seconds times speed, through the tempo map).
 * Frames within 30 ms of the onset or the release are skipped. Bent events:
 * a pitch curve that leaves 0, no slide (frameAt reports a slide separately),
 * not dead.
 */
export async function bendReport(name: string, opts: { speed?: number; failLoading?: boolean } = {}): Promise<BendReport> {
  const p = fixture(name);
  const speed = opts.speed ?? 1;
  const byId = new Map<string, FretEvent>(p.timeline.events.map((e) => [e.id, e]));
  const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, speed) }, { speed });
  const bent = planned.filter((e): e is GuitarAudioEvent => {
    const f = byId.get(e.eventId);
    return f?.pitch !== undefined && f.slide === undefined && !f.flags.dead && f.pitch.points.some((pt) => pt.semitones !== 0);
  });
  let frames = 0;
  let undetected = 0;
  let sum = 0;
  let maxAbs = 0;
  let worst: BendReport["worst"];
  let source: SampleSet["source"] = "synth";
  for (const e of bent) {
    const r = await renderAlone(e, opts.failLoading === true ? { failLoading: true } : {});
    source = r.source;
    const origin = LEAD - e.time;
    for (let c = LEAD + EDGE; c <= LEAD + e.duration - EDGE + 1e-9; c += STEP) {
      const tick = secondsToTicks(p.timeline.tempo, (c - origin) * speed);
      const active = frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "off" }).active.find((m) => m.eventId === e.eventId);
      if (active === undefined) continue;
      frames++;
      const hz = pitchAt(r.pcm, SR, Math.round(c * SR));
      if (hz === undefined) {
        undetected++;
        continue;
      }
      const detected = semitonesAbove(hz, e.midi);
      const err = Math.abs(detected - active.pitchOffset);
      if (!Number.isFinite(err)) {
        // A NaN error would slip past every `>` comparison: count it as a miss.
        undetected++;
        continue;
      }
      sum += err;
      if (err > maxAbs) {
        maxAbs = err;
        worst = { eventId: e.eventId, tick: Math.round(tick), expected: active.pitchOffset, detected: Math.round(detected * 1000) / 1000 };
      }
    }
  }
  return {
    fixture: name,
    speed,
    source,
    events: bent.length,
    frames,
    undetected,
    maxAbs,
    meanAbs: frames - undetected > 0 ? sum / (frames - undetected) : Number.NaN,
    ...(worst === undefined ? {} : { worst }),
  };
}

/** One vibrato event of {@link vibratoReport}. */
export interface VibratoRow {
  eventId: string;
  plannedRate: number;
  plannedDepth: number;
  /** Rate of the best-fitting sinusoid (offset + cos + sin, least squares over 2 to 12 Hz). */
  detectedRate: number;
  /** Largest detected deviation in semitones. */
  peak: number;
  /** Smallest detected deviation in semitones (negative would mean the pitch went below the note). */
  min: number;
  frames: number;
  undetected: number;
}

/** Renders each vibrato event alone and measures its pitch every 10 ms from the vibrato's start to 30 ms before the release. */
export async function vibratoReport(name: string): Promise<{ fixture: string; rows: VibratoRow[] }> {
  const p = fixture(name);
  const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: VibratoRow[] = [];
  for (const e of planned) {
    const vib = e.voice === "guitar" ? e.pitchAutomation?.vibrato : undefined;
    if (vib === undefined) continue;
    const { pcm } = await renderAlone(e);
    const times: number[] = [];
    const values: number[] = [];
    let undetected = 0;
    let peak = -Infinity;
    let min = Infinity;
    for (let c = LEAD + EDGE; c <= LEAD + e.duration - EDGE + 1e-9; c += STEP) {
      const hz = pitchAt(pcm, SR, Math.round(c * SR));
      if (hz === undefined) {
        undetected++;
        continue;
      }
      const v = semitonesAbove(hz, e.midi);
      peak = Math.max(peak, v);
      min = Math.min(min, v);
      const local = c - LEAD - vib.startTime;
      if (local >= 0) {
        times.push(local);
        values.push(v);
      }
    }
    rows.push({
      eventId: e.eventId,
      plannedRate: vib.rate,
      plannedDepth: vib.depth,
      detectedRate: bestRate(times, values),
      peak,
      min,
      frames: values.length,
      undetected,
    });
  }
  return { fixture: name, rows };
}

/** The frequency in [2, 12] Hz whose offset + cos + sin least-squares fit leaves the smallest residual. */
function bestRate(t: readonly number[], y: readonly number[]): number {
  let best = Number.NaN;
  let bestResidual = Infinity;
  for (let f = 2; f <= 12; f += 0.005) {
    // Normal equations for y = a + b cos + c sin.
    const m = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const v = [0, 0, 0];
    for (let i = 0; i < t.length; i++) {
      const row = [1, Math.cos(2 * Math.PI * f * (t[i] as number)), Math.sin(2 * Math.PI * f * (t[i] as number))];
      for (let r = 0; r < 3; r++) {
        v[r] = (v[r] as number) + (row[r] as number) * (y[i] as number);
        for (let c = 0; c < 3; c++) (m[r] as number[])[c] = ((m[r] as number[])[c] as number) + (row[r] as number) * (row[c] as number);
      }
    }
    const coef = solve3(m, v);
    if (coef === undefined) continue;
    let residual = 0;
    for (let i = 0; i < t.length; i++) {
      const fit =
        coef[0] + coef[1] * Math.cos(2 * Math.PI * f * (t[i] as number)) + coef[2] * Math.sin(2 * Math.PI * f * (t[i] as number));
      residual += ((y[i] as number) - fit) ** 2;
    }
    if (residual < bestResidual) {
      bestResidual = residual;
      best = f;
    }
  }
  return best;
}

function solve3(m: number[][], v: number[]): [number, number, number] | undefined {
  const a = m.map((row, i) => [...row, v[i] as number]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs((a[r] as number[])[col] as number) > Math.abs((a[pivot] as number[])[col] as number)) pivot = r;
    if (Math.abs((a[pivot] as number[])[col] as number) < 1e-12) return undefined;
    [a[col], a[pivot]] = [a[pivot] as number[], a[col] as number[]];
    const p = a[col] as number[];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const row = a[r] as number[];
      const k = (row[col] as number) / (p[col] as number);
      for (let c = col; c < 4; c++) row[c] = (row[c] as number) - k * (p[c] as number);
    }
  }
  return [0, 1, 2].map((i) => ((a[i] as number[])[3] as number) / ((a[i] as number[])[i] as number)) as [number, number, number];
}

/** Renders each dead note of a fixture alone and measures how long it sounds (first to last sample above -60 dB of its peak). */
export async function deadReport(name: string): Promise<{ fixture: string; rows: { eventId: string; plannedMs: number; soundMs: number; peak: number }[] }> {
  const p = fixture(name);
  const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: { eventId: string; plannedMs: number; soundMs: number; peak: number }[] = [];
  for (const e of planned) {
    if (e.voice !== "guitar" || e.mute !== "dead") continue;
    const { pcm } = await renderAlone(e);
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    const threshold = peak * 1e-3;
    let first = -1;
    let last = -1;
    for (let i = 0; i < pcm.length; i++) {
      if (Math.abs(pcm[i] as number) > threshold) {
        if (first < 0) first = i;
        last = i;
      }
    }
    rows.push({ eventId: e.eventId, plannedMs: ms(e.duration), soundMs: first < 0 ? 0 : ms((last - first + 1) / SR), peak });
  }
  return { fixture: name, rows };
}

/** Sum of squares of `x` from `fromSeconds` to its end. */
function energyFrom(x: Float32Array, fromSeconds: number): number {
  let s = 0;
  for (let i = Math.round(fromSeconds * SR); i < x.length; i++) s += (x[i] as number) ** 2;
  return s;
}

/** One palm-muted note of {@link palmReport}. */
export interface PalmRow {
  eventId: string;
  /** Energy above 2 kHz, muted and unmuted, and their ratio. */
  muted: number;
  open: number;
  ratio: number;
  /** Total energy from 150 ms after the onset on, muted and unmuted. */
  lateMuted: number;
  lateOpen: number;
}

/** Renders each palm-muted note of a fixture alone, and the same note with the mute removed, and compares their energy above 2 kHz and their late energy (from 150 ms after the onset). */
export async function palmReport(name: string): Promise<{ fixture: string; rows: PalmRow[] }> {
  const p = fixture(name);
  const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: PalmRow[] = [];
  for (const e of planned) {
    if (e.voice !== "guitar" || e.mute !== "palm") continue;
    const open: GuitarAudioEvent = { ...e };
    delete open.mute;
    const mutedPcm = (await renderAlone(e)).pcm;
    const openPcm = (await renderAlone(open)).pcm;
    const muted = energyAbove(mutedPcm, SR, 2000);
    const unmuted = energyAbove(openPcm, SR, 2000);
    rows.push({
      eventId: e.eventId,
      muted,
      open: unmuted,
      ratio: muted / unmuted,
      lateMuted: energyFrom(mutedPcm, LEAD + 0.15),
      lateOpen: energyFrom(openPcm, LEAD + 0.15),
    });
  }
  return { fixture: name, rows };
}

// ---------------------------------------------------------------------------
// Sink behaviour on synthetic events (stop, cancel, gain, same-string cut,
// voices, hostile input): rendered through an OfflineAudioContext like the
// fixture checks, and measured on the rendered PCM.

type AnyFn = (...args: unknown[]) => unknown;

/** Nodes the sink created after the spy was installed, which of them were disconnected, and every `stop` time. */
interface Spy {
  nodes: AudioNode[];
  disconnected: Set<AudioNode>;
  stops: number[];
}

/** Records every node the context creates from now on (not the sink's master gain, which exists already). */
function spyOn(ctx: BaseAudioContext): Spy {
  const spy: Spy = { nodes: [], disconnected: new Set(), stops: [] };
  const target = ctx as unknown as Record<string, AnyFn>;
  for (const key of ["createGain", "createBufferSource", "createBiquadFilter", "createOscillator", "createConstantSource"]) {
    const make = target[key] as AnyFn;
    target[key] = (...args: unknown[]) => {
      const node = make.apply(ctx, args) as AudioNode;
      spy.nodes.push(node);
      const patch = node as unknown as Record<string, AnyFn | undefined>;
      const disconnect = patch.disconnect as AnyFn;
      patch.disconnect = (...a: unknown[]) => {
        spy.disconnected.add(node);
        return disconnect.apply(node, a);
      };
      const stop = patch.stop;
      if (stop !== undefined) {
        patch.stop = (...a: unknown[]) => {
          spy.stops.push(typeof a[0] === "number" ? a[0] : 0);
          return stop.apply(node, a);
        };
      }
      return node;
    };
  }
  return spy;
}

interface Harness {
  ctx: OfflineAudioContext;
  sink: Sink;
  spy: Spy;
  /** Messages of every error thrown inside `attempt`. */
  errors: string[];
  /** Runs `f`, recording instead of propagating anything it throws. */
  attempt: (f: () => void) => void;
}

interface Step {
  /** Context time the step runs at (the render is suspended there; quantised to 128 frames). */
  at: number;
  run: (h: Harness) => void;
}

/** Renders `seconds` of a fresh sink (gain 1 unless `gain`): `build` runs before rendering, each step when the render reaches its time. */
async function runSink(
  seconds: number,
  build: (h: Harness) => void,
  opts: { steps?: Step[]; gain?: number } = {},
): Promise<{ pcm: Float32Array; h: Harness }> {
  const set = await sampleSet(false);
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: Math.ceil(seconds * SR), sampleRate: SR });
  const sink = createSink(ctx, set, { gain: opts.gain ?? 1 });
  const errors: string[] = [];
  const h: Harness = {
    ctx,
    sink,
    spy: spyOn(ctx),
    errors,
    attempt: (f) => {
      try {
        f();
      } catch (err) {
        errors.push(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
    },
  };
  h.attempt(() => build(h));
  for (const step of opts.steps ?? []) {
    void ctx.suspend(step.at).then(() => {
      h.attempt(() => step.run(h));
      void ctx.resume();
    });
  }
  const buffer = await ctx.startRendering();
  return { pcm: buffer.getChannelData(0), h };
}

const frame = (seconds: number): number => Math.round(seconds * SR);

function peakIn(x: Float32Array, from: number, to: number): number {
  let m = 0;
  for (let i = frame(from); i < Math.min(x.length, frame(to)); i++) m = Math.max(m, Math.abs(x[i] as number));
  return m;
}

function rmsIn(x: Float32Array, from: number, to: number): number {
  let s = 0;
  let n = 0;
  for (let i = frame(from); i < Math.min(x.length, frame(to)); i++, n++) s += (x[i] as number) ** 2;
  return n === 0 ? 0 : Math.sqrt(s / n);
}

/** rms(x - y) over a window, relative to rms(y) there. */
function relativeDiff(x: Float32Array, y: Float32Array, from: number, to: number): number {
  let s = 0;
  let n = 0;
  for (let i = frame(from); i < Math.min(x.length, y.length, frame(to)); i++, n++) s += ((x[i] as number) - (y[i] as number)) ** 2;
  const ref = rmsIn(y, from, to);
  return n === 0 || ref === 0 ? Number.NaN : Math.sqrt(s / n) / ref;
}

const allFinite = (x: Float32Array): boolean => x.every((v) => Number.isFinite(v));

const guitarNote = (o: Partial<GuitarAudioEvent> & { time: number }): GuitarAudioEvent => ({
  voice: "guitar",
  duration: 0.5,
  velocity: 1,
  midi: 52,
  string: 3,
  eventId: "0/1",
  harmonic: false,
  ...o,
});

/** Messages of the errors a harness collected (empty when nothing threw). */
const errorsOf = (r: { h: Harness }): string[] => r.h.errors;

/** stopAll: mid-note, at a future context time, before a note starts; and a note scheduled after stopAll still sounds. */
export async function stopAllReport() {
  const note = guitarNote({ time: 0.1, duration: 3 });
  const mid = await runSink(1.2, (h) => h.sink.schedule([note], 0), { steps: [{ at: 0.4, run: (h) => h.sink.stopAll() }] });
  const timed = await runSink(1.2, (h) => {
    h.sink.schedule([note], 0);
    h.sink.stopAll(0.5);
  });
  const early = guitarNote({ time: 0.6, duration: 0.15, string: 2 });
  const after = guitarNote({ time: 0.85, duration: 0.3, string: 4 });
  const before = await runSink(1.3, (h) => h.sink.schedule([early], 0), {
    steps: [
      {
        at: 0.2,
        run: (h) => {
          h.sink.stopAll();
          h.sink.schedule([after], 0);
        },
      },
    ],
  });
  return {
    midNote: { before: peakIn(mid.pcm, 0.15, 0.38), after: peakIn(mid.pcm, 0.45, 1.2) },
    atFutureTime: { before: peakIn(timed.pcm, 0.15, 0.49), after: peakIn(timed.pcm, 0.52, 1.2) },
    beforeStart: { cancelledNote: peakIn(before.pcm, 0.6, 0.84), noteScheduledAfterStopAll: peakIn(before.pcm, 0.86, 1.1) },
    errors: [...errorsOf(mid), ...errorsOf(timed), ...errorsOf(before)],
  };
}

/** cancelAfter: a note that started earlier keeps sounding exactly as if nothing else was scheduled; later notes are silent. */
export async function cancelAfterReport() {
  const e0 = guitarNote({ time: 0.1, duration: 0.9, string: 1 });
  const e1 = guitarNote({ time: 0.5, duration: 0.1, string: 2, midi: 59 });
  const e2 = guitarNote({ time: 1.3, duration: 0.2, string: 3 });
  const cancelled = await runSink(1.7, (h) => h.sink.schedule([e0, e1, e2], 0), {
    steps: [{ at: 0.3, run: (h) => h.sink.cancelAfter(0.4) }],
  });
  const alone = await runSink(1.7, (h) => h.sink.schedule([e0], 0));
  const control = await runSink(1.7, (h) => h.sink.schedule([e0, e1, e2], 0));
  return {
    e0Peak: peakIn(cancelled.pcm, 0.7, 0.95),
    /** The cancelled render against e0 alone: 0 when only e0 is left. */
    diffFromE0Alone: relativeDiff(cancelled.pcm, alone.pcm, 0.1, 1.7),
    /** The same schedule without the cancel: clearly different from e0 alone (the check can tell). */
    controlDiffFromE0Alone: relativeDiff(control.pcm, alone.pcm, 0.1, 1.7),
    lateWindowPeak: peakIn(cancelled.pcm, 1.3, 1.7),
    errors: [...errorsOf(cancelled), ...errorsOf(alone), ...errorsOf(control)],
  };
}

/** setGain: scales what plays after it (ratio of the rms with and without), clamps above 1, NaN is silence; the sink's initial gain is clamped too. */
export async function gainReport() {
  const note = guitarNote({ time: 0.1, duration: 3 });
  const plain = await runSink(1, (h) => h.sink.schedule([note], 0));
  const quarter = await runSink(1, (h) => {
    h.sink.schedule([note], 0);
    h.sink.setGain(0.25, 0.4);
  });
  const above = await runSink(1, (h) => {
    h.sink.schedule([note], 0);
    h.sink.setGain(5, 0.4);
  });
  const nan = await runSink(1, (h) => {
    h.sink.schedule([note], 0);
    h.sink.setGain(Number.NaN, 0.4);
  });
  const loud = await runSink(1, (h) => h.sink.schedule([note], 0), { gain: 5 });
  return {
    beforeRatio: rmsIn(quarter.pcm, 0.15, 0.35) / rmsIn(plain.pcm, 0.15, 0.35),
    afterRatio: rmsIn(quarter.pcm, 0.6, 0.7) / rmsIn(plain.pcm, 0.6, 0.7),
    aboveOneRatio: rmsIn(above.pcm, 0.6, 0.7) / rmsIn(plain.pcm, 0.6, 0.7),
    nanAfter: peakIn(nan.pcm, 0.6, 1),
    plainPeak: peakIn(plain.pcm, 0, 1),
    initialGainFivePeak: peakIn(loud.pcm, 0, 1),
    errors: [...errorsOf(plain), ...errorsOf(quarter), ...errorsOf(above), ...errorsOf(nan), ...errorsOf(loud)],
  };
}

/** The same-string cut: the old note is gone after the new one starts (also at equal start times); other strings do not cut. */
export async function sameStringReport() {
  const first = guitarNote({ time: 0.1, duration: 1, midi: 52, string: 3 });
  const second = guitarNote({ time: 0.5, duration: 0.3, midi: 59, string: 3 });
  const cut = await runSink(1, (h) => h.sink.schedule([first, second], 0));
  const secondAlone = await runSink(1, (h) => h.sink.schedule([second], 0));
  const otherString = await runSink(1, (h) => h.sink.schedule([{ ...first, string: 4 }, second], 0));
  const a = guitarNote({ time: 0.1, duration: 0.5, midi: 52, string: 3 });
  const b = guitarNote({ time: 0.1, duration: 0.5, midi: 59, string: 3 });
  const equal = await runSink(1, (h) => h.sink.schedule([a, b], 0));
  const bAlone = await runSink(1, (h) => h.sink.schedule([b], 0));
  const equalOtherString = await runSink(1, (h) => h.sink.schedule([{ ...a, string: 4 }, b], 0));
  return {
    /** rms(difference from the new note alone) / rms(new note alone), after the cut. */
    laterStart: relativeDiff(cut.pcm, secondAlone.pcm, 0.52, 0.8),
    laterStartControlOtherString: relativeDiff(otherString.pcm, secondAlone.pcm, 0.52, 0.8),
    equalStart: relativeDiff(equal.pcm, bAlone.pcm, 0.1, 0.6),
    equalStartControlOtherString: relativeDiff(equalOtherString.pcm, bAlone.pcm, 0.1, 0.6),
    errors: [...errorsOf(cut), ...errorsOf(equal)],
  };
}

/** Peak of a rendered one-shot in the 300 ms after `at` and the 40 ms before it. */
const shot = (pcm: Float32Array, at: number): { before: number; after: number } => ({
  before: peakIn(pcm, at - 0.04, at - 0.001),
  after: peakIn(pcm, at, at + 0.3),
});

/** Drums, bass, comping and harmonic voices each produce sound, at the right pitch and level. */
export async function voicesReport() {
  const drum = (piece: DrumAudioEvent["piece"], time: number, velocity = 1): DrumAudioEvent => ({
    voice: "drum",
    piece,
    time,
    duration: 0.1,
    velocity,
  });
  const drums = await runSink(2.6, (h) =>
    h.sink.schedule([drum("kick", 0.1), drum("snare", 0.7), drum("hat", 1.3), drum("kick", 1.9, 0.5)], 0),
  );
  const bassEvent: BassAudioEvent = { voice: "bass", time: 0.1, duration: 0.6, velocity: 1, midi: 40 };
  const bass = await runSink(1, (h) => h.sink.schedule([bassEvent], 0));
  const guitar40 = await runSink(1, (h) => h.sink.schedule([guitarNote({ time: 0.1, duration: 0.6, midi: 40 })], 0));
  const compEvent: CompingAudioEvent = { voice: "comping", time: 0.1, duration: 0.6, velocity: 1, midi: 60, strumIndex: 0 };
  const comping = await runSink(1, (h) => h.sink.schedule([compEvent], 0));
  const guitar60 = await runSink(1, (h) => h.sink.schedule([guitarNote({ time: 0.1, duration: 0.6, midi: 60 })], 0));
  const harmonic = await runSink(1, (h) => h.sink.schedule([guitarNote({ time: 0.1, duration: 0.8, midi: 64, harmonic: true })], 0));
  const pitchOf = (pcm: Float32Array, midi: number): number => {
    const hz = pitchAt(pcm, SR, frame(0.4));
    return hz === undefined ? Number.NaN : semitonesAbove(hz, midi);
  };
  const highShare = (pcm: Float32Array): number => energyAbove(pcm, SR, 1500) / energyAbove(pcm, SR, 0);
  const kick = shot(drums.pcm, 0.1);
  const kickSoft = shot(drums.pcm, 1.9);
  return {
    kick,
    snare: shot(drums.pcm, 0.7),
    hat: shot(drums.pcm, 1.3),
    /** Peak of the velocity 0.5 kick over the velocity 1 kick. */
    kickVelocityRatio: kickSoft.after / kick.after,
    bass: { peak: peakIn(bass.pcm, 0.1, 0.7), pitchError: pitchOf(bass.pcm, 40), highShare: highShare(bass.pcm), guitarHighShare: highShare(guitar40.pcm) },
    comping: {
      peak: peakIn(comping.pcm, 0.1, 0.7),
      pitchError: pitchOf(comping.pcm, 60),
      /** Peak over the same note played by the guitar voice at the same velocity. */
      levelVsGuitar: peakIn(comping.pcm, 0.1, 0.7) / peakIn(guitar60.pcm, 0.1, 0.7),
    },
    harmonic: { peak: peakIn(harmonic.pcm, 0.1, 0.9), pitchError: pitchOf(harmonic.pcm, 64) },
    errors: [...errorsOf(drums), ...errorsOf(bass), ...errorsOf(comping), ...errorsOf(harmonic)],
  };
}

/** One hostile event of {@link hostileReport}. */
export interface HostileRow {
  label: string;
  /** What `schedule` threw, if anything. */
  errors: string[];
  /** Peak of the good event scheduled after the hostile one in the same batch (it must still sound). */
  goodPeak: number;
  /** Peak of the whole render, and whether every sample is finite. */
  peak: number;
  finite: boolean;
  /** Nodes the hostile event alone created. */
  nodes: number;
  /** Whether the event is invalid (and so must be skipped without creating a node), against merely out of range (clamped). */
  invalid: boolean;
}

/** Events with a bad value in one numeric field each (NaN, Infinity, out of range), scheduled before a good event in the same batch. */
export async function hostileReport(): Promise<{ rows: HostileRow[]; batch: HostileRow }> {
  const guitar = (): GuitarAudioEvent =>
    guitarNote({
      time: 0.1,
      duration: 0.4,
      pitchAutomation: {
        points: [
          { time: 0, semitones: 0 },
          { time: 0.2, semitones: 1 },
        ],
        vibrato: { depth: 0.3, rate: 5.5, startTime: 0.1 },
      },
    });
  const bass = (): BassAudioEvent => ({ voice: "bass", time: 0.1, duration: 0.4, velocity: 0.8, midi: 40 });
  const comping = (): CompingAudioEvent => ({ voice: "comping", time: 0.1, duration: 0.4, velocity: 0.8, midi: 60, strumIndex: 0 });
  const click = (): ClickAudioEvent => ({ voice: "click", time: 0.1, duration: 0.05, velocity: 0.8, level: "accent" });
  const drum = (): DrumAudioEvent => ({ voice: "drum", time: 0.1, duration: 0.1, velocity: 0.8, piece: "snare" });

  interface Case {
    label: string;
    event: AudioEvent;
    invalid: boolean;
  }
  const cases: Case[] = [];
  const bad = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const guitarFields: [string, (e: GuitarAudioEvent, v: number) => void][] = [
    ["time", (e, v) => void (e.time = v)],
    ["duration", (e, v) => void (e.duration = v)],
    ["velocity", (e, v) => void (e.velocity = v)],
    ["midi", (e, v) => void (e.midi = v)],
    ["point 0 time", (e, v) => void ((e.pitchAutomation as { points: { time: number }[] }).points[0]!.time = v)],
    ["point 1 time", (e, v) => void ((e.pitchAutomation as { points: { time: number }[] }).points[1]!.time = v)],
    ["point 0 semitones", (e, v) => void ((e.pitchAutomation as { points: { semitones: number }[] }).points[0]!.semitones = v)],
    ["point 1 semitones", (e, v) => void ((e.pitchAutomation as { points: { semitones: number }[] }).points[1]!.semitones = v)],
    ["vibrato depth", (e, v) => void (e.pitchAutomation!.vibrato!.depth = v)],
    ["vibrato rate", (e, v) => void (e.pitchAutomation!.vibrato!.rate = v)],
    ["vibrato startTime", (e, v) => void (e.pitchAutomation!.vibrato!.startTime = v)],
  ];
  for (const [field, set] of guitarFields) {
    for (const v of bad) {
      const event = guitar();
      set(event, v);
      cases.push({ label: `guitar ${field} ${v}`, event, invalid: true });
    }
  }
  for (const [label, set, invalid] of [
    ["velocity 5", (e: GuitarAudioEvent) => void (e.velocity = 5), false],
    ["velocity -1", (e: GuitarAudioEvent) => void (e.velocity = -1), false],
    ["midi 1e9", (e: GuitarAudioEvent) => void (e.midi = 1e9), true],
    ["midi -5", (e: GuitarAudioEvent) => void (e.midi = -5), true],
    ["midi 128", (e: GuitarAudioEvent) => void (e.midi = 128), true],
  ] as const) {
    const event = guitar();
    set(event);
    cases.push({ label: `guitar ${label}`, event, invalid });
  }
  const dead = guitar();
  dead.mute = "dead";
  dead.velocity = Number.NaN;
  cases.push({ label: "guitar dead velocity NaN", event: dead, invalid: true });
  const palm = guitar();
  palm.mute = "palm";
  palm.pitchAutomation!.points[1]!.semitones = Number.NaN;
  cases.push({ label: "guitar palm point 1 semitones NaN", event: palm, invalid: true });

  for (const v of bad) {
    for (const [name, make] of [
      ["bass", bass],
      ["comping", comping],
      ["click", click],
      ["drum", drum],
    ] as const) {
      for (const field of ["time", "duration", "velocity"] as const) {
        const event: AudioEvent = make();
        event[field] = v;
        cases.push({ label: `${name} ${field} ${v}`, event, invalid: true });
      }
    }
    const b = bass();
    b.midi = v;
    cases.push({ label: `bass midi ${v}`, event: b, invalid: true });
    const c = comping();
    c.midi = v;
    cases.push({ label: `comping midi ${v}`, event: c, invalid: true });
  }
  for (const [label, event] of [
    ["bass midi 1e9", { ...bass(), midi: 1e9 }],
    ["comping midi 1e9", { ...comping(), midi: 1e9 }],
  ] as const) {
    cases.push({ label, event, invalid: true });
  }
  for (const make of [bass, comping, click, drum]) {
    const event = make();
    event.velocity = 5;
    cases.push({ label: `${event.voice} velocity 5`, event, invalid: false });
  }

  const good = guitarNote({ time: 0.5, duration: 0.3, string: 5, eventId: "1/1" });
  const measure = async (label: string, events: AudioEvent[], invalid: boolean): Promise<HostileRow> => {
    const r = await runSink(1, (h) => h.sink.schedule([...events, good], 0));
    const alone = await runSink(0.3, (h) => h.sink.schedule(events, 0));
    return {
      label,
      errors: [...r.h.errors, ...alone.h.errors],
      goodPeak: peakIn(r.pcm, 0.52, 0.8),
      peak: peakIn(r.pcm, 0, 1),
      finite: allFinite(r.pcm),
      nodes: alone.h.spy.nodes.length,
      invalid,
    };
  };
  const rows: HostileRow[] = [];
  for (const c of cases) rows.push(await measure(c.label, [c.event], c.invalid));
  const batch = await measure(
    "every hostile event in one batch",
    cases.map((c) => c.event),
    false,
  );
  return { rows, batch };
}

/** Automation points given out of order sound like the sorted ones. */
export async function unsortedPointsReport() {
  const render = async (points: { time: number; semitones: number }[]) => {
    const r = await runSink(0.8, (h) => h.sink.schedule([guitarNote({ time: 0.1, duration: 0.5, pitchAutomation: { points } })], 0));
    return r.pcm;
  };
  const shuffled = await render([
    { time: 0.4, semitones: 0 },
    { time: 0.2, semitones: 1 },
    { time: 0, semitones: 0 },
  ]);
  const sorted = await render([
    { time: 0, semitones: 0 },
    { time: 0.2, semitones: 1 },
    { time: 0.4, semitones: 0 },
  ]);
  // A point before the start and the one at 0: the value at 0 is the later one in time, wherever it sits in the array.
  const earlyShuffled = await render([
    { time: 0, semitones: 0 },
    { time: -0.1, semitones: 2 },
    { time: 0.3, semitones: 1 },
  ]);
  const earlySorted = await render([
    { time: -0.1, semitones: 2 },
    { time: 0, semitones: 0 },
    { time: 0.3, semitones: 1 },
  ]);
  return {
    shuffledDiff: relativeDiff(shuffled, sorted, 0.1, 0.6),
    earlyShuffledDiff: relativeDiff(earlyShuffled, earlySorted, 0.1, 0.6),
    sortedPeak: peakIn(sorted, 0.1, 0.6),
  };
}

/** Events that started long ago are skipped at schedule time; a slightly late one still plays. */
export async function lateEventReport() {
  const play = async (lateBy: number) => {
    let now = 0;
    const r = await runSink(1.2, () => undefined, {
      steps: [
        {
          at: 0.5,
          run: (h) => {
            now = h.ctx.currentTime;
            h.sink.schedule([guitarNote({ time: now - lateBy, duration: 0.5 })], 0);
          },
        },
      ],
    });
    return { peak: peakIn(r.pcm, now, now + 0.3), errors: r.h.errors };
  };
  return {
    maxLateSeconds: MAX_LATE_SECONDS,
    late100ms: await play(0.1),
    late10ms: await play(0.01),
    upcoming: await play(-0.05),
  };
}

/** A huge duration is clamped: no source is stopped later than MAX_NOTE_SECONDS plus the release after the note's start. */
export async function durationClampReport() {
  const r = await runSink(0.5, (h) =>
    h.sink.schedule(
      [
        guitarNote({
          time: 0.1,
          duration: 1e6,
          pitchAutomation: { points: [{ time: 0, semitones: 0 }], vibrato: { depth: 0.3, rate: 5.5, startTime: 0.05 } },
        }),
        { voice: "bass", time: 0.1, duration: 1e6, velocity: 1, midi: 40 },
      ],
      0,
    ),
  );
  return {
    start: 0.1,
    maxNoteSeconds: MAX_NOTE_SECONDS,
    releaseSeconds: RELEASE_SECONDS,
    stops: r.h.spy.stops.length,
    latestStop: Math.max(...r.h.spy.stops),
    peak: peakIn(r.pcm, 0.1, 0.4),
    errors: r.h.errors,
  };
}

/** After a voice has ended, every node of it is disconnected (voices of every kind, and a voice cancelled before it started). */
export async function disconnectReport() {
  const events: AudioEvent[] = [
    guitarNote({ time: 0.1, duration: 0.2, string: 1 }),
    guitarNote({
      time: 0.3,
      duration: 0.3,
      string: 2,
      mute: "palm",
      pitchAutomation: { points: [{ time: 0, semitones: 0 }, { time: 0.1, semitones: 1 }], vibrato: { depth: 0.3, rate: 5.5, startTime: 0.05 } },
    }),
    guitarNote({ time: 0.5, duration: 0.3, string: 3, harmonic: true }),
    guitarNote({ time: 0.7, duration: 0.1, string: 4, mute: "dead" }),
    { voice: "bass", time: 0.9, duration: 0.2, velocity: 1, midi: 40 },
    { voice: "comping", time: 1.1, duration: 0.2, velocity: 1, midi: 60, strumIndex: 0 },
    { voice: "click", time: 1.3, duration: 0.05, velocity: 1, level: "accent" },
    { voice: "drum", time: 1.4, duration: 0.1, velocity: 1, piece: "kick" },
    // Cut by the next note on its string.
    guitarNote({ time: 1.5, duration: 0.5, string: 5 }),
    guitarNote({ time: 1.6, duration: 0.2, string: 5, midi: 59 }),
  ];
  const played = await runSink(3, (h) => h.sink.schedule(events, 0));
  const cancelled = await runSink(1.5, (h) => {
    h.sink.schedule([guitarNote({ time: 0.5, duration: 0.3, string: 2 })], 0);
    h.sink.stopAll();
  });
  // `ended` is dispatched on the main thread after the render.
  await new Promise<void>((resolve) => setTimeout(resolve, 300));
  const left = (r: { h: Harness }): number => r.h.spy.nodes.filter((n) => !r.h.spy.disconnected.has(n)).length;
  return {
    played: { nodes: played.h.spy.nodes.length, notDisconnected: left(played) },
    cancelled: { nodes: cancelled.h.spy.nodes.length, notDisconnected: left(cancelled) },
    errors: [...played.h.errors, ...cancelled.h.errors],
  };
}

/** Level limits: velocity above 1 and a harmonic never go over unity, and the initial gain is clamped. */
export async function levelReport() {
  const peakOf = async (e: GuitarAudioEvent) => peakIn((await runSink(1, (h) => h.sink.schedule([e], 0))).pcm, 0, 1);
  return {
    unity: await peakOf(guitarNote({ time: 0.1, duration: 0.6 })),
    velocity5: await peakOf(guitarNote({ time: 0.1, duration: 0.6, velocity: 5 })),
    harmonic: await peakOf(guitarNote({ time: 0.1, duration: 0.6, harmonic: true })),
    harmonicVelocity5: await peakOf(guitarNote({ time: 0.1, duration: 0.6, harmonic: true, velocity: 5 })),
  };
}


function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }, what: string): T {
  if (!r.ok) throw new Error(`${what}: ${String(r.reason)}`);
  return r.value;
}

/**
 * The densest material the app plays, at full master gain: the shuffle groove
 * (drums, bass, comping strummed "D.DuD.Du") on a 12-bar blues in B at 96 bpm
 * with the lead guitar of blues-12bar-bm on top, rendered through one sink at
 * gain 1. Reports the output's peak and how many samples reach full scale.
 */
export async function denseReport() {
  const shuffle = GROOVES.find((g) => g.id === "shuffle");
  if (shuffle === undefined) throw new Error("no shuffle groove");
  const names = ["B7", "B7", "B7", "B7", "E7", "E7", "B7", "B7", "F#7", "E7", "B7", "F#7"];
  const chords = names.map((n) => must(parseChord(n), `chord ${n}`));
  const instrument = must(makeInstrument(TUNINGS.standard.tuning, 0, 22), "instrument");
  const candidates = chords.map((c, i) => must(voicings(instrument, c), `voicings of ${names[i]}`));
  const voiced = must(selectVoicings(chords, candidates, { loop: true }), "voice leading");
  const strum = must(parsePattern("D.DuD.Du", { meter: [4, 4], slotsPerBeat: 2, swing: 66.7 }), "strum pattern");
  const plan = must(
    backing({ meter: [4, 4], chords: chords.map((chord) => ({ chord, beats: 4 })) }, shuffle, {
      strum,
      voicings: voiced.voicings,
      instrument,
      seed: 1,
      played: { firstBar: 0 },
    }),
    "backing",
  );
  const bpm = 96;
  const seconds = (names.length * 4 * 60) / bpm;
  const groove = planWindow({ backing: plan, tempo: { points: [{ tick: 0, bpm, seconds: 0 }] }, speed: 1 }, 0, seconds);
  const lead = guitarEvents(fixture("blues-12bar-bm").timeline, { t0: 0, t1: seconds });
  const events = [...groove, ...lead].sort((a, b) => a.time - b.time);
  const voices = new Set(events.map((e) => e.voice));
  const { pcm, source } = await render(events, LEAD, LEAD + seconds + 2, { mix: { drums: 1, bass: 1, guitar: 1 } });
  // The toms, the open hat and the crash of the band alone, with its drums on and off.
  const fills = groove.filter((e) => e.voice === "drum" && e.key !== undefined);
  const heard = async (drums: number): Promise<number> => {
    const r = await render(fills, LEAD, LEAD + seconds + 2, { mix: { drums, bass: 1, guitar: 1 } });
    return r.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  };
  const [fillsOn, fillsOff] = [await heard(1), await heard(0)];
  let peak = 0;
  let atFullScale = 0;
  let finite = true;
  for (const v of pcm) {
    if (!Number.isFinite(v)) finite = false;
    const a = Math.abs(v);
    peak = Math.max(peak, a);
    if (a >= 1) atFullScale++;
  }
  return { source, events: events.length, voices: [...voices].sort(), seconds, peak, peakDb: 20 * Math.log10(peak), atFullScale, finite, fills: fills.length, fillsOn, fillsOff };
}

/** A chorus of the ballad of the Jam page in A minor: its peak and loudness on each side at full volume, and how much of it the limiter bends, whole and with one player at a time. */
export async function jamReport(style: JamStyle) {
  const bpm = 120;
  const key: Key = { tonic: { letter: "A", accidental: 0 }, mode: style === "shuffle" ? "ionian" : "aeolian" };
  const chords = { ballad: ["Am", "F", "C", "G"], rock: ["Am", "F", "C", "G"], shuffle: ["A7", "D7", "A7", "E7"], funk: ["Am7", "Am7", "D7", "D7"] }[style].map((name) => must(parseChord(name), name));
  const fullest = {
    ballad: () => balladRound(chords, key, BALLAD.findIndex((r) => r.name === "Chorus") + 1),
    rock: () => rockRound(chords, key, ROCK.length - 1),
    shuffle: () => shuffleRound(chords, key, SHUFFLE.length - 1),
    funk: () => funkRound(chords, key, FUNK.length - 1),
  };
  const notes = fullest[style]();
  const seconds = (chords.length * BEATS_TO_A_BAR * 60) / bpm;
  const set = await sampleSet(false);
  /** A solo of the band's guitar over it: a note to a beat, each slid into. */
  const solo = Array.from({ length: chords.length * BEATS_TO_A_BAR }, (_, at): BandNote => ({ player: "lead", at, midi: [69, 72, 74, 76][at % 4] ?? 69, beats: 0.9, level: 0.95, slid: true }));
  const heard = async (...players: (BandPart | "solo")[]) => {
    const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil((LEAD + seconds) * SR), sampleRate: SR });
    const on = (part: BandPart): boolean => players.includes(part);
    const band = createBand(ctx, set, await loadKeys(ctx), createSink(ctx, set, { gain: 1 }).output, { bpm, parts: { drums: on("drums"), bass: on("bass"), keys: on("keys"), guitars: on("guitars") } });
    band.play(players.includes("solo") ? [...notes, ...solo].sort((a, b) => a.at - b.at) : notes, LEAD);
    const buffer = await ctx.startRendering();
    return [0, 1].map((side) => {
      const pcm = buffer.getChannelData(side);
      return { peak: pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0), rms: Math.sqrt(pcm.reduce((m, v) => m + v * v, 0) / pcm.length), bent: pcm.reduce((n, v) => n + (Math.abs(v) > LIMITER_KNEE ? 1 : 0), 0) / pcm.length, finite: pcm.every(Number.isFinite) };
    });
  };
  const [all, withSolo, soloAlone, drums, bass, keys, guitars, nobody] = await Promise.all([heard("drums", "bass", "keys", "guitars"), heard("drums", "bass", "keys", "guitars", "solo"), heard("solo"), heard("drums"), heard("bass"), heard("keys"), heard("guitars"), heard()]);
  return { all, withSolo, alone: { drums, bass, keys, guitars, solo: soloAlone }, nobody };
}

/** One note played four times a second apart, dry and through the amp: how far each time is from the first (0 is the same sound), and what is left just after the note has ended. */
export async function takesReport() {
  const set = await sampleSet(false);
  const one = async (amp: boolean): Promise<{ apart: number[]; after: number; peak: number }> => {
    const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: Math.ceil((LEAD + 4) * SR), sampleRate: SR });
    const sink = createSink(ctx, set, { gain: 1 });
    sink.setAmp(amp);
    const note = { voice: "guitar", duration: 0.5, velocity: 0.7, midi: 57, string: 3, harmonic: false } as const;
    sink.schedule([0, 1, 2, 3].map((time) => ({ ...note, time, eventId: `n${String(time)}` as FretEventId })), LEAD);
    const pcm = (await ctx.startRendering()).getChannelData(0);
    const part = (from: number, to: number): Float32Array => pcm.subarray(Math.round((LEAD + from) * SR), Math.round((LEAD + to) * SR));
    const level = (x: Float32Array): number => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
    const first = part(0, 0.4);
    const apart = [1, 2, 3].map((t) => level(part(t, t + 0.4).map((v, i) => v - (first[i] as number))) / level(first));
    return { apart, after: level(part(0.56, 0.6)) / level(first), peak: pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
  };
  return { source: set.source, dry: await one(false), amp: await one(true) };
}

// ---------------------------------------------------------------------------
// A song with its other tracks

/** The largest difference between two renders, sample by sample. */
const apart = (a: Float32Array, b: Float32Array): number => a.reduce((most, v, i) => Math.max(most, Math.abs(v - (b[i] ?? 0))), 0);

/** A second of my part with a bass, a guitar on the same string and drums, at each end of the balance, against each side alone. */
export async function balanceReport(): Promise<{ onlyMine: number; onlyBand: number; loudest: number; openHat: number; closedOn: number }> {
  const base = { duration: 0.9, velocity: 0.7, harmonic: false } as const;
  const id = "0/3" as FretEventId;
  const mine: AudioEvent[] = [{ ...base, voice: "guitar", time: 0, midi: 62, string: 3, eventId: id }];
  const band: AudioEvent[] = [
    { ...base, voice: "guitar", time: 0, midi: 33, string: 3, eventId: id, band: { track: 0, voice: "bass" } },
    { ...base, voice: "guitar", time: 0.3, midi: 67, string: 3, eventId: id, band: { track: 1, voice: "guitar" } },
    { voice: "drum", time: 0, duration: 0.1, velocity: 0.7, piece: "kick", key: 36 },
  ];
  const set = await sampleSet(false);
  const play = async (events: readonly AudioEvent[], balance: { mine: number; others: number }): Promise<Float32Array> => {
    const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: SR * 1.5, sampleRate: SR });
    const sink = createSink(ctx, set, { gain: 0.5 });
    sink.setBalance(balance);
    // After the levels have settled.
    sink.schedule(events, 0.2, { balance: true });
    return (await ctx.startRendering()).getChannelData(0);
  };
  const all = [...mine, ...band].sort((a, b) => a.time - b.time);
  const [left, right, me, them] = await Promise.all([play(all, { mine: 1, others: 0 }), play(all, { mine: 0, others: 1 }), play(mine, { mine: 1, others: 1 }), play(band, { mine: 1, others: 1 })]);
  const open: AudioEvent = { voice: "drum", time: 0, duration: 0.1, velocity: 0.7, piece: "hat", key: 46 };
  const energy = (x: Float32Array): number => x.subarray(Math.round(0.45 * SR), Math.round(0.6 * SR)).reduce((sum, v) => sum + v * v, 0);
  const rings = await play([open], { mine: 1, others: 1 });
  // A closed hat too soft to be heard: what is left is the open one, cut.
  const cut = await play([open, { ...open, time: 0.15, velocity: 0, key: 42 }], { mine: 1, others: 1 });
  return { onlyMine: apart(left, me), onlyBand: apart(right, them), loudest: Math.min(apart(me, new Float32Array(me.length)), apart(them, new Float32Array(them.length))), openHat: energy(rings), closedOn: energy(cut) };
}
