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
 * frames, pitch with a YIN-style detector on a window centred on the
 * analysis time, energy above 2 kHz with an FFT.
 *
 * Every exported value is an async function returning plain data, so the
 * spec can call it by name through `page.evaluate`.
 */

import { guitarEvents, planWindow } from "@gt/audioplan";
import type { AudioEvent, BarSpan, FretEvent, FretEventId, GuitarAudioEvent, Key, Timeline } from "@gt/contracts";
import { resolveMetronome } from "@gt/generators";
import { frameAt } from "@gt/lens";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { prepare, type Prepared } from "../../../cli/src/pipeline";
import { STRUM_SPREAD_SECONDS, createSink, loadSampleSet, type SampleSet } from "../../src/audio";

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
  strumIndexOf?: (id: FretEventId) => number | undefined;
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
  sink.schedule(events, origin, opts.strumIndexOf === undefined ? {} : { strumIndexOf: opts.strumIndexOf });
  const buffer = await ctx.startRendering();
  return { pcm: buffer.getChannelData(0), source: set.source };
}

/** Renders one event alone, starting at LEAD seconds. */
function renderAlone(e: AudioEvent, opts: RenderOptions = {}) {
  return render([e], LEAD - e.time, LEAD + e.duration + TAIL, opts);
}

// ---------------------------------------------------------------------------
// Analysis

/** Onset times in seconds: the high-passed signal's energy in 2 ms frames (1 ms hop) jumping 6x over its recent maximum. */
function detectOnsets(x: Float32Array, sr: number): number[] {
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

/**
 * Pitch in Hz at sample `centre` with a YIN-style detector: the difference
 * function over a 20 ms window centred on `centre` for every lag (the two
 * compared stretches sit symmetrically around the centre, so the estimate
 * belongs to the centre whatever the period), cumulative-mean normalised,
 * first dip under 0.15 (else the global minimum), parabolic refinement.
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
  const a = cmnd[best - 1] as number;
  const b = cmnd[best] as number;
  const c = cmnd[best + 1] as number;
  const den = a - 2 * b + c;
  const tau = den > 0 ? best + (0.5 * (a - c)) / den : best;
  return sr / tau;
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
    maxErrorMs: errors.reduce((m, e) => Math.max(m, Math.abs(e) * 1000), 0),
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
  const strumIndexOf = (id: FretEventId): number | undefined => byId.get(id)?.strum?.index;
  const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: StrumRow[] = [];
  for (const e of events) {
    const strum = byId.get(e.eventId)?.strum;
    if (strum === undefined) continue;
    const { pcm } = await renderAlone(e, { strumIndexOf });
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
    meanAbs: frames > 0 ? sum / frames : Number.NaN,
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

/** Renders each palm-muted note of a fixture alone, and the same note with the mute removed, and compares their energy above 2 kHz. */
export async function palmReport(name: string): Promise<{ fixture: string; rows: { eventId: string; muted: number; open: number; ratio: number }[] }> {
  const p = fixture(name);
  const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
  const rows: { eventId: string; muted: number; open: number; ratio: number }[] = [];
  for (const e of planned) {
    if (e.voice !== "guitar" || e.mute !== "palm") continue;
    const open: GuitarAudioEvent = { ...e };
    delete open.mute;
    const muted = energyAbove((await renderAlone(e)).pcm, SR, 2000);
    const unmuted = energyAbove((await renderAlone(open)).pcm, SR, 2000);
    rows.push({ eventId: e.eventId, muted, open: unmuted, ratio: muted / unmuted });
  }
  return { fixture: name, rows };
}
