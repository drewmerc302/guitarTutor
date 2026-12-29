import { describe, expect, it } from "vitest";
import {
  PLUCK_SAMPLE_MIDIS,
  SAMPLE_RATE,
  midiToHz,
  synthClick,
  synthClickSound,
  synthDeadNoise,
  synthDrum,
  synthPluck,
} from "../../src/audio/synth";

/** Cents between two frequencies. */
const cents = (f: number, ref: number): number => 1200 * Math.log2(f / ref);

function autocorr(x: Float32Array, from: number, length: number, lag: number): number {
  let s = 0;
  for (let i = from; i < from + length; i++) s += (x[i] ?? 0) * (x[i + lag] ?? 0);
  return s;
}

/** Peak of the autocorrelation near `lag` (searching +-`radius`), refined by a parabola through the three samples around it. */
function refinePeak(x: Float32Array, from: number, length: number, lag: number, radius: number): number {
  let best = Math.max(1, Math.round(lag - radius));
  let bestVal = -Infinity;
  for (let l = best; l <= Math.round(lag + radius); l++) {
    const v = autocorr(x, from, length, l);
    if (v > bestVal) {
      bestVal = v;
      best = l;
    }
  }
  const a = autocorr(x, from, length, best - 1);
  const b = bestVal;
  const c = autocorr(x, from, length, best + 1);
  const den = a - 2 * b + c;
  return den === 0 ? best : best + (0.5 * (a - c)) / den;
}

/**
 * Fundamental frequency by autocorrelation, with no prior on the pitch: the
 * first lag (from 2000 Hz down to 40 Hz) whose autocorrelation reaches 90% of
 * the best one gives the period; it is then refined at a lag of many periods so
 * the parabola's sub-sample error is divided by the number of periods.
 */
function fundamental(x: Float32Array, sampleRate: number): number {
  const from = Math.round(0.3 * sampleRate);
  const length = Math.round(0.25 * sampleRate);
  const minLag = Math.floor(sampleRate / 2000);
  const maxLag = Math.ceil(sampleRate / 40);
  const values: number[] = [];
  let max = -Infinity;
  for (let l = minLag; l <= maxLag; l++) {
    const v = autocorr(x, from, length, l);
    values.push(v);
    max = Math.max(max, v);
  }
  let coarse = -1;
  for (let i = 1; i < values.length - 1; i++) {
    const v = values[i] as number;
    if (v >= 0.9 * max && v >= (values[i - 1] as number) && v >= (values[i + 1] as number)) {
      coarse = i + minLag;
      break;
    }
  }
  if (coarse < 0) return NaN;
  const p0 = refinePeak(x, from, length, coarse, 1);
  const periods = Math.max(1, Math.floor((0.05 * sampleRate) / p0));
  const far = refinePeak(x, from, length, p0 * periods, 2);
  return sampleRate / (far / periods);
}

function rms(x: Float32Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += (x[i] ?? 0) ** 2;
  return Math.sqrt(s / Math.max(1, to - from));
}

function finiteInRange(x: Float32Array): boolean {
  for (const v of x) if (!Number.isFinite(v) || v < -1 || v > 1) return false;
  return true;
}

describe("synthPluck", () => {
  const notes = [...new Set([28, 33, 40, 45, 52, 59, 64, 71, 76, 83, 88, ...PLUCK_SAMPLE_MIDIS])].sort((a, b) => a - b);

  it("has sample notes to test", () => {
    expect(PLUCK_SAMPLE_MIDIS.length).toBeGreaterThan(0);
  });

  it.each(notes)("MIDI %i: the fundamental is at the requested pitch within 5 cents (autocorrelation)", (midi) => {
    const x = synthPluck(midi);
    const f = fundamental(x, SAMPLE_RATE);
    expect(Number.isFinite(f)).toBe(true);
    expect(Math.abs(cents(f, midiToHz(midi)))).toBeLessThan(5);
  });

  it.each([31, 55, 85])("MIDI %i is finite, inside [-1, 1] and decays", (midi) => {
    const x = synthPluck(midi);
    expect(x.length).toBeGreaterThan(SAMPLE_RATE);
    expect(finiteInRange(x)).toBe(true);
    const quarter = Math.round(0.25 * SAMPLE_RATE);
    const start = rms(x, 0, quarter);
    const end = rms(x, x.length - quarter, x.length);
    expect(start).toBeGreaterThan(0.05);
    expect(end).toBeLessThan(start * 0.1);
    expect(Math.abs(x[x.length - 1] ?? 1)).toBeLessThan(1e-3);
  });

  it("is deterministic for a seed and changes with the seed", () => {
    const a = synthPluck(52, { seed: 7 });
    const b = synthPluck(52, { seed: 7 });
    const c = synthPluck(52, { seed: 8 });
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it("honours sampleRate and seconds", () => {
    const x = synthPluck(64, { sampleRate: 48000, seconds: 0.5 });
    expect(x.length).toBe(24000);
    expect(Math.abs(cents(midiToHz(64), 329.6275569))).toBeLessThan(0.01);
  });
});

describe("clicks, drums and the dead-note noise", () => {
  const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

  it("the accent click is louder than the normal click; both are short and in range", () => {
    const accent = synthClick("accent");
    const normal = synthClick("normal");
    expect(peak(accent)).toBeGreaterThan(peak(normal));
    expect(peak(normal)).toBeGreaterThan(0.1);
    for (const x of [accent, normal]) {
      expect(finiteInRange(x)).toBe(true);
      expect(x.length / SAMPLE_RATE).toBeLessThanOrEqual(0.06);
    }
  });

  it.each(["kick", "snare", "hat"] as const)("%s is finite, in range, audible and decays", (piece) => {
    const x = synthDrum(piece);
    expect(finiteInRange(x)).toBe(true);
    expect(peak(x)).toBeGreaterThan(0.1);
    expect(x.length / SAMPLE_RATE).toBeLessThanOrEqual(0.6);
    expect(Math.abs(x[x.length - 1] ?? 1)).toBeLessThan(1e-3);
  });

  it("the dead-note noise lasts at most 60 ms", () => {
    const x = synthDeadNoise();
    expect(finiteInRange(x)).toBe(true);
    expect(peak(x)).toBeGreaterThan(0.1);
    expect(x.length / SAMPLE_RATE).toBeLessThanOrEqual(0.06);
  });

  it("every generator is deterministic", () => {
    expect(Array.from(synthClick("accent"))).toEqual(Array.from(synthClick("accent")));
    expect(Array.from(synthDrum("snare"))).toEqual(Array.from(synthDrum("snare")));
    expect(Array.from(synthDrum("hat"))).toEqual(Array.from(synthDrum("hat")));
    expect(Array.from(synthDeadNoise())).toEqual(Array.from(synthDeadNoise()));
  });
});

describe("click sounds", () => {
  it.each(["wood", "chime", "drum", "snare"] as const)("%s: starts and ends in silence, the accent is the louder, and it is over before a fast beat is", (sound) => {
    const [accent, normal] = [synthClickSound(sound, "accent"), synthClickSound(sound, "normal")];
    const peak = (x: Float32Array): number => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    expect(peak(accent)).toBeCloseTo(0.9, 5);
    expect(peak(normal)).toBeCloseTo(0.6, 5);
    for (const x of [accent, normal]) {
      expect(Math.abs(x.at(-1) ?? 1)).toBeLessThan(1e-4);
      expect(peak(x.slice(Math.round(0.4 * SAMPLE_RATE)))).toBeLessThan(0.1);
    }
  });
});
