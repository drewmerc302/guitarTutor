/**
 * Where a band plays: each player with a way of their own to the same room and the same master, placed from left to
 * right. The band of the Jam page (band.ts) and the one that plays along with a progression (sink.ts) share it. All of
 * it is made here, in code.
 */

import type { KitPiece } from "./samples";

/** Short ways to make and join nodes of one context. */
export interface Tools {
  gain(value: number, to?: AudioNode): GainNode;
  eq(type: BiquadFilterType, hz: number, q?: number, db?: number): BiquadFilterNode;
  pan(at: number, to: AudioNode): StereoPannerNode;
  /** Bends the signal by a function from -1 to 1. */
  shape(bend: (x: number) => number): WaveShaperNode;
  squeeze(threshold: number, ratio: number, attack: number, release: number): DynamicsCompressorNode;
  /** Joins nodes one after the other and gives the first. */
  chain<T extends AudioNode>(first: T, ...rest: readonly AudioNode[]): T;
}

const CURVE_POINTS = 4097;

export function toolsFor(ctx: BaseAudioContext): Tools {
  return {
    gain(value, to) {
      const g = ctx.createGain();
      g.gain.value = value;
      if (to !== undefined) g.connect(to);
      return g;
    },
    eq(type, hz, q = 0.707, db = 0) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = Math.min(hz, ctx.sampleRate / 2 - 1);
      f.Q.value = q;
      f.gain.value = db;
      return f;
    },
    pan(at, to) {
      const p = ctx.createStereoPanner();
      p.pan.value = at;
      p.connect(to);
      return p;
    },
    shape(bend) {
      const s = ctx.createWaveShaper();
      const half = (CURVE_POINTS - 1) / 2;
      s.curve = Float32Array.from({ length: CURVE_POINTS }, (_, i) => bend(i / half - 1));
      s.oversample = "4x";
      return s;
    },
    squeeze(threshold, ratio, attack, release) {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = threshold;
      c.ratio.value = ratio;
      c.attack.value = attack;
      c.release.value = release;
      c.knee.value = 8;
      return c;
    },
    chain(first, ...rest) {
      let last: AudioNode = first;
      for (const node of rest) {
        last.connect(node);
        last = node;
      }
      return first;
    },
  };
}

/** Numbers from 0 to 1, the same on every run. */
export function seeded(seed: number): () => number {
  let at = seed >>> 0;
  return () => {
    at = (Math.imul(at, 1664525) + 1013904223) >>> 0;
    return at / 2 ** 32;
  };
}

const HALL_SECONDS = 2.4;
/** The first of the room comes this long after the note, seconds: what is played stays in front of it. */
const HALL_GAP = 0.018;
let hallOf: { rate: number; sides: readonly Float32Array<ArrayBuffer>[] } | undefined;

/** The room as an impulse: noise of its own on each side, darker as it dies away. */
function hall(ctx: BaseAudioContext): AudioBuffer {
  if (hallOf?.rate !== ctx.sampleRate) {
    const next = seeded(20270101);
    const sides = [0, 1].map(() => {
      let low = 0;
      return Float32Array.from({ length: Math.round(HALL_SECONDS * ctx.sampleRate) }, (_, i) => {
        const t = i / ctx.sampleRate;
        low += (0.5 - 0.42 * Math.min(1, t / 1.2)) * (2 * next() - 1 - low);
        return t < HALL_GAP ? 0 : low * Math.exp(-t / 0.42);
      });
    });
    hallOf = { rate: ctx.sampleRate, sides };
  }
  const buffer = ctx.createBuffer(2, Math.round(HALL_SECONDS * ctx.sampleRate), ctx.sampleRate);
  hallOf.sides.forEach((x, side) => buffer.copyToChannel(x, side));
  return buffer;
}

/** Where each piece of the kit stands, as its player faces the room: -1 is left and 1 is right. */
const KIT_PLACES: Readonly<Record<KitPiece, number>> = { kick: 0, snare: 0, "hat-closed": 0.3, "hat-open": 0.3, ride: -0.35, crash: -0.25, "tom-high": 0.25, "tom-low": -0.3 };

/** Something for every piece of the kit. */
export const eachPiece = <T>(make: (piece: KitPiece) => T): Record<KitPiece, T> => ({
  kick: make("kick"),
  snare: make("snare"),
  "hat-closed": make("hat-closed"),
  "hat-open": make("hat-open"),
  ride: make("ride"),
  crash: make("crash"),
  "tom-high": make("tom-high"),
  "tom-low": make("tom-low"),
});

export interface Stage {
  /** What goes straight to the master. */
  readonly master: AudioNode;
  /** The way to the room. */
  readonly room: AudioNode;
  /** The drums, each piece in its place. */
  readonly kit: Readonly<Record<KitPiece, AudioNode>>;
  readonly bass: AudioNode;
  /** All of it, at the end of the way. */
  readonly out: GainNode;
}

/** A stage into `to`. */
export function createStage(ctx: BaseAudioContext, to: AudioNode): Stage {
  const { gain, eq, pan, shape, squeeze, chain } = toolsFor(ctx);
  const out = gain(1, to);
  // A light hand on all of it, and some air on top.
  const master = chain(gain(0.7), squeeze(-16, 1.8, 0.02, 0.2), eq("highpass", 30), eq("highshelf", 6000, 0.7, 3), out);

  const reverb = ctx.createConvolver();
  reverb.buffer = hall(ctx);
  const room = chain(eq("highpass", 220), reverb, gain(0.55), master);

  const drums = chain(gain(1), squeeze(-18, 3, 0.012, 0.12), eq("peaking", 300, 1, -2), eq("highshelf", 4500, 0.7, 5), gain(1.75), master);
  drums.connect(gain(0.22, room));
  const kit = eachPiece((piece) => pan(KIT_PLACES[piece], drums));

  // A little drive, so that it is heard on small speakers.
  const bass = chain(gain(1), eq("highpass", 38), shape((x) => Math.tanh(1.9 * x) / 1.5), eq("peaking", 750, 1, 2.5), eq("lowpass", 2600), squeeze(-20, 4, 0.01, 0.15), gain(0.4), master);
  return { master, room, kit, bass, out };
}
