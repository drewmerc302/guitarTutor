/**
 * The band of the Jam page: a player for each part, on the stage they share (stage.ts). What they play is given to it
 * as notes in beats (session/jamBallad.ts, jamRock.ts, jamShuffle.ts and jamFunk.ts write them); how it sounds is made here: the amps, the
 * electric piano with its sway from side to side, the organ and its turning speaker, the clavinet, and hands that are never quite the
 * same twice.
 */

import { roomImpulse } from "./amp";
import { keysSample, type KeysSample } from "./keysSamples";
import { drumTakes, nearestSampleMidi, type KitPiece, type PitchedSample, type SampleSet } from "./samples";
import { createStage, eachPiece, seeded, toolsFor } from "./stage";

/** What can be turned off by itself. */
export type BandPart = "drums" | "bass" | "keys" | "guitars";

interface Played {
  /** Beats from the start of the round. */
  readonly at: number;
}
interface Held extends Played {
  readonly midi: number;
  /** How long it is held, in beats. */
  readonly beats: number;
}

/** A note of the guitar that plays the solos, and the licks and the exercises. */
export interface LeadNote extends Held {
  readonly player: "lead";
  readonly level: number;
  /** Slides into the note, from two frets below or from so many frets away, lower ones under 0. */
  readonly slid?: boolean | number;
  /** Bent up so many half steps, and `back` down again. */
  readonly bend?: 1 | 2;
  readonly back?: boolean;
  /** Not picked: hammered on or pulled off. */
  readonly soft?: boolean;
  /** Through a clean amp. */
  readonly clean?: boolean;
  /** Shakes so many times a second from its start, and not at all at 0. Left out, a long note begins to shake after a while. */
  readonly shake?: number;
}

/** A note of one of the players. */
export type BandNote =
  | (Played & { readonly player: "drums"; readonly piece: KitPiece; /** 0 to 1. */ readonly velocity: number; /** Seconds behind the beat. */ readonly late?: number })
  | (Held & { readonly player: "bass" | "picked"; /** 1 is a firm stroke; over it the amp is driven more. */ readonly level: number; /** On the bass: a string that is hardly held down, a knock with no note in it. */ readonly dead?: boolean })
  | (Held & { readonly player: "keys"; /** 1 to 127. */ readonly velocity: number; /** Seconds after the first note of its chord. */ readonly late?: number; /** Of how loud it is otherwise, where it stands further back. */ readonly level?: number })
  /** A chord through the loud amps, played twice, once on each side; `muted` with the heel of the hand on the strings. */
  | (Played & { readonly player: "crunch"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly muted?: boolean })
  /** A strum on the jangly guitar; `up` is from the thin strings to the thick ones. */
  | (Played & { readonly player: "jangle"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly up: boolean })
  | (Held & { readonly player: "pad" })
  /** Two or three strings through an amp that is about to break up; `muted` with the heel of the hand on them. */
  | (Played & { readonly player: "boogie"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly muted: boolean })
  /** A short clean chord; `up` is from the thin strings to the thick ones. */
  | (Played & { readonly player: "chop"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly up: boolean })
  /** A held chord that swells or dies from one level to the other; `fast` sets the speed its speaker turns at from here on. */
  | (Played & { readonly player: "organ"; readonly midis: readonly number[]; readonly beats: number; readonly from: number; readonly level: number; readonly fast?: boolean })
  /** A stroke of a hand that never stops, over four strings: `dead` where the left hand only touches them, `slid` into the chord from the fret below. */
  | (Played & { readonly player: "scratch"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly up: boolean; readonly how: "plain" | "slid" | "dead" })
  /** One string with the heel of the hand on it. */
  | (Held & { readonly player: "line"; readonly level: number })
  /** The guitar that plays the solos. */
  | LeadNote
  /** What an exercise is played to; `accent` on the first beat of a bar. It is there whoever is off. */
  | (Played & { readonly player: "click"; readonly accent: boolean; readonly level?: number })
  /** Keys of the clavinet; `open` is how far its filter opens, 1 all the way. */
  | (Played & { readonly player: "clav"; readonly midis: readonly number[]; readonly beats: number; readonly level: number; readonly open: number });

/** The part each player is turned off with; a solo is asked for by itself, so it is there whoever else is. */
const PART_OF: Readonly<Record<BandNote["player"], BandPart | null>> = { lead: null, click: null, drums: "drums", bass: "bass", keys: "keys", pad: "keys", organ: "keys", picked: "guitars", crunch: "guitars", boogie: "guitars", chop: "guitars", scratch: "guitars", line: "guitars", clav: "keys", jangle: "guitars" };

export type BandParts = Readonly<Record<BandPart, boolean>>;

export interface Band {
  /** Plays notes whose beat 0 is at `origin` on the clock of the context. They come in the order they start. */
  play(notes: readonly BandNote[], origin: number): void;
  setPart(part: BandPart, on: boolean): void;
  /** The echo and the sway go by the tempo. */
  setTempo(bpm: number): void;
  /** Ends what sounds and takes the stage down. Nothing can be played after that. */
  end(): void;
}

/** Notes take this long to start after their time, seconds, so that a hand that is early is never before it. */
const AHEAD = 0.006;
/** The band goes silent with this time constant, seconds, and its nodes are let go when the room has too. */
const END_SECONDS = 0.03;
const TAKEN_DOWN_MS = 500;

/** The organ's drawbars: how much there is of each multiple of the note an octave down. Three are out, and a little of the rest. */
const DRAWBARS = [0, 0.8, 1, 0.72, 0.32, 0, 0.1, 0, 0.07] as const;
/** How fast the organ's speaker turns, slow and fast, in turns a second. */
const TURNS = [0.8, 6.4] as const;

const KIT_LEVELS: Readonly<Record<KitPiece, number>> = { kick: 1, snare: 1, "hat-closed": 0.5, "hat-open": 0.42, ride: 0.5, crash: 0.62, "tom-high": 0.95, "tom-low": 1 };

/** How long the lead guitar slides, and from what length on it lets a note shake, seconds. */
const SLIDE_SECONDS = 0.07;
const SHAKES_FROM = 0.6;
/** A bend starts this long after the stroke, and is up after so long; on a short note sooner, in parts of its length. */
const BEND_WAITS = 0.07;
const BEND_SECONDS = 0.28;
const BEND_PARTS = [0.12, 0.5] as const;

/** Where the phaser of the scratch guitar takes something away, in the middle of its way up and down, Hz. */
const PHASES = [700, 1100, 1700, 2600] as const;

/** How long a note of the clavinet is made, seconds: it is never held for longer. */
const CLAV_SECONDS = 1;
/**
 * A note of a clavinet: a struck string over a pickup near its end, which hardly hears some of its overtones, and the
 * knock of the key. The high overtones die away first.
 */
function clavNote(midi: number, rate: number): Float32Array<ArrayBuffer> {
  const x = new Float32Array(Math.round(CLAV_SECONDS * rate));
  const hz = 440 * 2 ** ((midi - 69) / 12);
  for (let n = 1; n * hz < Math.min(7500, rate / 2); n++) {
    const f = n * hz * Math.sqrt(1 + 0.00012 * n * n);
    const fade = Math.exp(-(1 + f / 1300) / (0.9 * Math.sqrt(110 / hz) * rate));
    const turn = (2 * Math.PI * f) / rate;
    const [cos, sin] = [Math.cos(turn) * fade, Math.sin(turn) * fade];
    // A wave that dies away is a point that turns and comes nearer to the middle: no sine has to be worked out for each sample.
    let [re, im] = [Math.sin(n * Math.PI * 0.13) * n ** -0.45 * Math.exp((-n * hz) / 4200), 0];
    const silent = Math.abs(re) * 0.0005;
    for (let i = 0; i < x.length && Math.abs(re) + Math.abs(im) > silent; i++) {
      x[i] = (x[i] ?? 0) + im;
      [re, im] = [re * cos - im * sin, re * sin + im * cos];
    }
  }
  const next = seeded(midi);
  for (let i = 0; i < 0.006 * rate; i++) x[i] = (x[i] ?? 0) + 0.5 * (2 * next() - 1) * Math.exp(-i / (0.0015 * rate));
  const top = x.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  return x.map((v) => v / top);
}

/** Made at the first call: a style that leaves a player out does not carry its amp. */
function once<T>(make: () => T): () => T {
  let made: { it: T } | undefined;
  return () => (made ??= { it: make() }).it;
}

export function createBand(ctx: BaseAudioContext, set: SampleSet, piano: readonly KeysSample[], to: AudioNode, options: { readonly bpm: number; readonly parts: BandParts }): Band {
  const { gain, eq, pan, shape, chain } = toolsFor(ctx);
  const stage = createStage(ctx, to);
  let beat = 60 / options.bpm;
  const on = { ...options.parts };
  const next = seeded(20270101);
  /** About 0, seldom over 1 either way. */
  const loose = (): number => next() + next() + next() - 1.5;
  /** What runs by itself and has to be stopped. */
  const running: AudioScheduledSourceNode[] = [];

  /** Each part has a switch on the way in, so that its echo and its room die away by themselves when it is turned off. */
  const switches: Readonly<Record<BandPart, GainNode[]>> = { drums: [], bass: [], keys: [], guitars: [] };
  const into = (part: BandPart, node: AudioNode): GainNode => {
    const g = gain(on[part] ? 1 : 0, node);
    switches[part].push(g);
    return g;
  };
  const kit = eachPiece((piece) => into("drums", stage.kit[piece]));
  const bassIn = into("bass", stage.bass);

  // The electric piano. It was recorded in one channel: a copy of it, a little late and never in tune for long, is added
  // on one side and taken away on the other, which makes it wide and cancels where there is only one speaker.
  const sway = ctx.createStereoPanner();
  const swaying = ctx.createOscillator();
  swaying.frequency.value = 1 / beat;
  swaying.connect(gain(0.28)).connect(sway.pan);
  swaying.start();
  running.push(swaying);
  const keysOut = gain(0.84, stage.master);
  keysOut.connect(gain(0.35, stage.room));
  sway.connect(keysOut);
  const keysAmp = eq("highshelf", 1800, 0.7, 6);
  const wide = ctx.createChannelMerger(2);
  keysAmp.connect(wide, 0, 0);
  keysAmp.connect(wide, 0, 1);
  const copy = ctx.createDelay(0.05);
  copy.delayTime.value = 0.014;
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.45;
  drift.connect(gain(0.0006)).connect(copy.delayTime);
  drift.start();
  running.push(drift);
  keysAmp.connect(copy);
  copy.connect(gain(0.4)).connect(wide, 0, 0);
  copy.connect(gain(-0.4)).connect(wide, 0, 1);
  wide.connect(sway);
  const keysIn = into("keys", chain(eq("highpass", 90), eq("peaking", 320, 0.9, -2.5), keysAmp));

  // The picked guitar: a clean amp in a small room on the left, and its echo on the right.
  const pickedOut = gain(1, pan(-0.45, stage.master));
  pickedOut.connect(gain(0.3, stage.room));
  const speaker = eq("lowpass", 5200);
  speaker.connect(pickedOut);
  const small = ctx.createConvolver();
  const impulse = roomImpulse(ctx.sampleRate);
  const smallBuffer = ctx.createBuffer(1, impulse.length, ctx.sampleRate);
  smallBuffer.copyToChannel(impulse, 0);
  small.buffer = smallBuffer;
  chain(speaker, small, gain(0.2), pickedOut);
  const echo = ctx.createDelay(2);
  echo.delayTime.value = Math.min(2, 0.75 * beat);
  chain(pickedOut, eq("highpass", 300), echo, eq("lowpass", 2800), gain(0.42), pan(0.55, stage.master));
  chain(echo, gain(0.34), echo);
  const pickedIn = into("guitars", chain(eq("highpass", 130), shape((x) => Math.tanh(1.8 * x) / 1.6), eq("peaking", 400, 0.8, -3), eq("peaking", 2400, 0.9, 4), speaker));

  // The loud guitar, one on each side. The strings meet before they are distorted, as in an amp.
  const loud = ([side, cents]: readonly [number, number]): { input: AudioNode; cents: number } => {
    const end = gain(0.101, pan(side, stage.master));
    end.connect(gain(0.35, stage.room));
    const amp = chain(
      gain(1.5),
      eq("highpass", 130),
      eq("peaking", 750, 0.7, 5),
      shape((x) => Math.tanh(5 * x + 0.25) - Math.tanh(0.25)),
      eq("highpass", 90),
      eq("lowpass", 6500),
      shape((x) => Math.tanh(3.2 * x)),
      // The speaker: a thump, a dip, a bite, and nothing over 5 kHz.
      eq("highpass", 85),
      eq("peaking", 130, 1.1, 2.5),
      eq("peaking", 420, 0.9, -4),
      eq("peaking", 2300, 1.1, 4),
      eq("lowpass", 4700, 0.9),
      eq("lowpass", 5000, 0.7),
      end,
    );
    return { input: into("guitars", amp), cents };
  };
  const amps = ([[-0.85, -3], [0.85, 4]] as const).map(loud);

  // A soft chord that is held under the full rounds, made in code.
  const padTone = eq("lowpass", 1100, 0.5);
  chain(padTone, eq("highpass", 240), gain(0.085), stage.master);
  padTone.connect(gain(0.05, stage.room));
  const padIn = into("keys", padTone);
  const padSides = [[-9, -0.7], [0, 0], [8, 0.7]].map(([cents = 0, at = 0]) => ({ cents, to: pan(at, padIn) }));

  // The shuffle guitar: an amp that is about to break up, in the small room, left of the middle.
  const boogieAmp = once(() => {
    const end = gain(0.39, pan(-0.55, stage.master));
    end.connect(gain(0.22, stage.room));
    const cabinet = chain(eq("highpass", 95), eq("peaking", 180, 1, 1.5), eq("peaking", 450, 0.9, -3), eq("peaking", 2100, 1, 4), eq("lowpass", 4600, 0.8), end);
    const near = ctx.createConvolver();
    near.buffer = smallBuffer;
    chain(cabinet, near, gain(0.16), end);
    return into("guitars", chain(eq("highpass", 110), eq("peaking", 800, 0.7, 3), shape((x) => (Math.tanh(3.4 * x + 0.18) - Math.tanh(0.18)) / 1.1), cabinet));
  });

  // The short chords: a clean amp on the right, with the one quick echo of a tape.
  const chopAmp = once(() => {
    const end = gain(0.68, pan(0.55, stage.master));
    end.connect(gain(0.4, stage.room));
    const cabinet = eq("lowpass", 5200);
    cabinet.connect(end);
    const tape = ctx.createDelay(0.5);
    tape.delayTime.value = 0.115;
    chain(cabinet, tape, eq("lowpass", 2600), gain(0.22), end);
    return into("guitars", chain(eq("highpass", 180), shape((x) => Math.tanh(2 * x) / 1.6), eq("peaking", 420, 0.8, -3), eq("peaking", 2600, 0.9, 3), cabinet));
  });

  // The organ, made in code. Its speaker turns: the sound comes nearer and goes away, which bends it a little, and
  // moves from side to side.
  const organ = once(() => {
    const end = gain(0.25, stage.master);
    end.connect(gain(0.5, stage.room));
    const side = ctx.createStereoPanner();
    side.connect(end);
    const nearness = gain(0.86, side);
    const horn = ctx.createDelay(0.05);
    horn.delayTime.value = 0.004;
    horn.connect(nearness);
    const speeds = TURNS.map((hz, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      o.start();
      running.push(o);
      const amount = gain(i === 0 ? 1 : 0);
      o.connect(amount);
      amount.connect(gain(0.00042)).connect(horn.delayTime);
      amount.connect(gain(0.5)).connect(side.pan);
      amount.connect(gain(0.13)).connect(nearness.gain);
      return amount;
    });
    return {
      input: into("keys", chain(shape((x) => Math.tanh(1.7 * x) / 1.5), eq("highpass", 150), eq("peaking", 900, 0.8, 2), eq("lowpass", 4200), horn)),
      wave: ctx.createPeriodicWave(new Float32Array(DRAWBARS.length), Float32Array.from(DRAWBARS), { disableNormalization: true }),
      /** It takes a while to come up to speed, and longer to slow down. */
      turn(at: number, fast: boolean): void {
        speeds[0]?.gain.setTargetAtTime(fast ? 0 : 1, at, 0.5);
        speeds[1]?.gain.setTargetAtTime(fast ? 1 : 0, at, fast ? 0.45 : 0.8);
      },
    };
  });

  // The jangly guitar: a clean, bright amp on one side, and on the other a copy that is never in tune for long.
  const jangleAmp = once(() => {
    const end = gain(0.62, stage.master);
    end.connect(gain(0.3, stage.room));
    const cabinet = eq("lowpass", 7200);
    cabinet.connect(pan(-0.65, end));
    const late = ctx.createDelay(0.05);
    late.delayTime.value = 0.013;
    const bends = ctx.createOscillator();
    bends.frequency.value = 0.7;
    bends.connect(gain(0.0016)).connect(late.delayTime);
    bends.start();
    running.push(bends);
    chain(cabinet, late, pan(0.65, end));
    return into("guitars", chain(eq("highpass", 240), shape((x) => Math.tanh(1.9 * x) / 1.5), eq("peaking", 450, 0.8, -3), eq("peaking", 3200, 0.8, 4), cabinet));
  });

  // The scratch guitar: a clean, bright amp on the right, through a slow phaser.
  const scratchAmp = once(() => {
    const end = gain(1.05, pan(0.5, stage.master));
    end.connect(gain(0.16, stage.room));
    const cabinet = eq("lowpass", 6800);
    cabinet.connect(gain(0.72, end));
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.32;
    sweep.start();
    running.push(sweep);
    const phases = PHASES.map((hz) => {
      const phase = eq("allpass", hz, 0.6);
      sweep.connect(gain(hz * 0.45)).connect(phase.frequency);
      return phase;
    });
    chain(cabinet, ...phases, gain(0.45, end));
    return into("guitars", chain(eq("highpass", 260), shape((x) => Math.tanh(2.6 * x) / 1.9), eq("peaking", 500, 0.8, -3), eq("peaking", 2800, 0.8, 4), eq("highshelf", 4500, 0.7, 3), cabinet));
  });

  // The guitar with one muted string, on the left.
  const lineAmp = once(() => {
    const end = gain(0.8, pan(-0.6, stage.master));
    end.connect(gain(0.2, stage.room));
    return into("guitars", chain(eq("highpass", 150), shape((x) => Math.tanh(2.8 * x) / 1.8), eq("peaking", 380, 0.8, -2), eq("peaking", 1500, 0.8, 3), eq("lowpass", 4200), end));
  });

  // The clavinet, made in code, into an amp that bites. Every stroke opens a filter of its own.
  const clavAmp = once(() => {
    const end = gain(0.33, pan(-0.3, stage.master));
    end.connect(gain(0.14, stage.room));
    return into("keys", chain(eq("highpass", 120), shape((x) => (Math.tanh(2.4 * x + 0.12) - Math.tanh(0.12)) / 1.5), eq("peaking", 900, 0.8, 2), eq("lowpass", 5600), end));
  });
  // The guitar that plays the solos: one amp in the middle, driven until it sings, with an echo on both sides.
  const leadAmp = once(() => {
    const end = gain(0.19, stage.master);
    end.connect(gain(0.3, stage.room));
    const cabinet = chain(eq("highpass", 140), eq("peaking", 420, 0.9, -3), eq("peaking", 1500, 0.8, 3), eq("lowpass", 4300, 0.8), end);
    for (const [seconds, side] of [[0.31, -0.6], [0.42, 0.6]] as const) {
      const again = ctx.createDelay(1);
      again.delayTime.value = seconds;
      chain(cabinet, again, eq("lowpass", 2400), gain(0.16), pan(side, end));
    }
    return chain(eq("highpass", 160), eq("peaking", 850, 0.7, 5), shape((x) => Math.tanh(4.2 * x + 0.2) - Math.tanh(0.2)), eq("lowpass", 5200), shape((x) => Math.tanh(1.8 * x)), cabinet);
  });
  // The same guitar through a clean amp in a small room, for what has to be heard note by note.
  const cleanAmp = once(() => {
    const end = gain(0.95, stage.master);
    end.connect(gain(0.22, stage.room));
    return chain(eq("highpass", 90), shape((x) => Math.tanh(1.8 * x) / 1.6), eq("peaking", 400, 0.8, -3), eq("peaking", 2400, 0.9, 3), eq("lowpass", 5200), end);
  });
  const clickOut = once(() => gain(0.5, stage.master));
  const clavs = new Map<number, AudioBuffer>();
  const clavOf = (midi: number): AudioBuffer => {
    let buffer = clavs.get(midi);
    if (buffer === undefined) {
      const note = clavNote(midi, ctx.sampleRate);
      buffer = ctx.createBuffer(1, note.length, ctx.sampleRate);
      buffer.copyToChannel(note, 0);
      clavs.set(midi, buffer);
    }
    return buffer;
  };

  const turns = new Map<string, number>();
  const turn = <T>(key: string, list: readonly T[]): T | undefined => {
    const n = turns.get(key) ?? 0;
    turns.set(key, n + 1);
    return list[n % list.length];
  };
  let openHat: { level: GainNode; at: number } | undefined;

  /** A source through a level of its own, which goes when it has ended. */
  const voice = (buffer: AudioBuffer, rate: number, to: AudioNode): { source: AudioBufferSourceNode; level: GainNode } => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = gain(0, to);
    source.connect(level);
    source.onended = () => level.disconnect();
    return { source, level };
  };

  function drum({ piece: wanted, velocity, late = 0 }: Extract<BandNote, { player: "drums" }>, at: number): void {
    const piece = set.kit[wanted] === undefined ? (wanted === "kick" || wanted === "snare" ? wanted : wanted.startsWith("tom") ? "snare" : "hat-closed") : wanted;
    const v = Math.min(1, Math.max(0.05, velocity * (1 + 0.07 * loose())));
    const { layer, takes } = drumTakes(set, piece, v);
    const take = turn(`${piece} ${layer}`, takes);
    if (take === undefined) return;
    const { source, level } = voice(take, 1 + 0.004 * loose(), kit[wanted]);
    level.gain.value = v * KIT_LEVELS[wanted];
    const t = at + late + 0.003 * loose() + AHEAD;
    source.start(Math.max(0, t));
    // A closed hat ends an open one.
    if (wanted === "hat-closed" && openHat !== undefined && openHat.at < t) {
      openHat.level.gain.setTargetAtTime(0, t, 0.02);
      openHat = undefined;
    }
    if (wanted === "hat-open") openHat = { level, at: t };
  }

  function plucked(key: string, samples: readonly PitchedSample[], midi: number, at: number, seconds: number, loudness: number, to: AudioNode, { soft = false, cents = 0, release = 0.06, bends, darkens }: { soft?: boolean; cents?: number; release?: number; /** What else is done to the speed the string is played back at, 1 being in tune. */ bends?: (speed: AudioParam, inTune: number, at: number) => void; /** From and to so many Hz, with a time constant: a string that is damped loses its top first. */ darkens?: readonly [number, number, number] } = {}): void {
    const { sampleMidi, shift } = nearestSampleMidi(midi, samples.map((s) => s.midi));
    const sample = samples.find((s) => s.midi === sampleMidi);
    if (sample === undefined) return;
    const take = turn(`${key} ${String(sampleMidi)}`, (soft ? sample.soft : undefined) ?? sample.loud ?? [sample.buffer]);
    if (take === undefined) return;
    const t = Math.max(0, at);
    const top = darkens === undefined ? undefined : eq("lowpass", darkens[0], 0.8);
    top?.connect(to);
    const { source, level } = voice(take, 2 ** ((shift + cents / 100) / 12), top ?? to);
    if (top !== undefined && darkens !== undefined) {
      top.frequency.setValueAtTime(Math.min(darkens[0], ctx.sampleRate / 2 - 1), t);
      top.frequency.setTargetAtTime(darkens[1], t, darkens[2]);
      source.onended = () => {
        level.disconnect();
        top.disconnect();
      };
    }
    bends?.(source.playbackRate, source.playbackRate.value, t);
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(loudness, t + 0.002);
    level.gain.setValueAtTime(loudness, t + Math.max(0.01, seconds));
    level.gain.linearRampToValueAtTime(0, t + Math.max(0.01, seconds) + release);
    source.start(t);
    source.stop(t + Math.max(0.01, seconds) + release + 0.01);
  }

  function key({ midi, beats, velocity, late = 0, level: back = 1 }: Extract<BandNote, { player: "keys" }>, at: number): void {
    const hard = Math.max(20, Math.min(127, velocity + 5 * loose()));
    const sample = keysSample(piano, midi, hard);
    if (sample === undefined) return;
    const { source, level } = voice(sample.buffer, 2 ** ((midi - sample.midi) / 12), keysIn);
    source.loop = true;
    [source.loopStart, source.loopEnd] = sample.loop;
    const loudness = (hard / 127) ** 1.3 * 0.42 * back;
    const t = Math.max(0, at + late + AHEAD + 0.006 * loose());
    const seconds = beats * beat;
    level.gain.setValueAtTime(loudness, t);
    // The loop does not die away by itself.
    if (seconds > 0.8) level.gain.setTargetAtTime(loudness * 0.35, t + 0.8, 2.2);
    level.gain.setTargetAtTime(0, t + seconds, 0.09);
    source.start(t);
    source.stop(t + seconds + 0.6);
  }

  function held(midi: number, at: number, seconds: number): void {
    for (const { cents, to } of padSides) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      o.detune.value = cents;
      const level = gain(0, to);
      level.gain.setTargetAtTime(0.3, at, 0.35);
      level.gain.setTargetAtTime(0, at + seconds - 0.1, 0.18);
      o.connect(level);
      o.onended = () => level.disconnect();
      o.start(at);
      o.stop(at + seconds + 1.2);
    }
  }

  function crunch({ midis, beats, level, muted = false }: Extract<BandNote, { player: "crunch" }>, at: number): void {
    amps.forEach(({ input, cents }, side) => {
      const t = at + AHEAD + side * 0.007 + 0.006 * loose();
      midis.forEach((midi, i) => plucked(`crunch ${String(side)}`, set.guitar, midi, t + i * 0.009, beats * beat, level * (i === 0 ? 1 : 0.85), input, { cents: cents + loose(), ...(muted ? { release: 0.035, darkens: [2400, 520, 0.045] } : { release: 0.05 }) }));
    });
  }

  function boogie({ midis, beats, level, muted }: Extract<BandNote, { player: "boogie" }>, at: number): void {
    const t = at + AHEAD + 0.005 * loose();
    const loudness = level * (1 + 0.08 * loose());
    midis.forEach((midi, i) => plucked("boogie", set.guitar, midi, t + i * 0.006, beats * beat, loudness, boogieAmp(), { release: 0.045, cents: loose(), darkens: muted ? [3400, 950, 0.05] : [5600, 3000, 0.25] }));
  }

  function chop({ midis, beats, level, up }: Extract<BandNote, { player: "chop" }>, at: number): void {
    const t = at + AHEAD + 0.004 * loose();
    const loudness = level * (1 + 0.08 * loose());
    midis.forEach((midi, i) => plucked("chop", set.guitar, midi, t + (up ? midis.length - 1 - i : i) * 0.007, beats * beat, loudness, chopAmp(), { soft: level < 0.3, release: 0.05 }));
  }

  function jangle({ midis, beats, level, up }: Extract<BandNote, { player: "jangle" }>, at: number): void {
    const t = at + AHEAD + 0.005 * loose();
    const loudness = level * (1 + 0.1 * loose());
    midis.forEach((midi, i) => plucked("jangle", set.guitar, midi, t + (up ? midis.length - 1 - i : i) * 0.008, beats * beat, loudness * (up && i === 0 ? 0.45 : 1), jangleAmp(), { soft: level < 0.3, release: 0.06, cents: loose() }));
  }

  function scratch({ midis, beats, level, up, how }: Extract<BandNote, { player: "scratch" }>, at: number): void {
    const t = at + AHEAD + 0.004 * loose();
    const loudness = level * (1 + 0.1 * loose());
    if (how === "dead") {
      const { source, level: knock } = voice(set.dead, (up ? 1.5 : 1.15) * (1 + 0.06 * loose()), scratchAmp());
      const from = Math.max(0, t);
      knock.gain.setValueAtTime(loudness * 0.5, from);
      knock.gain.setTargetAtTime(0, from + 0.018, up ? 0.012 : 0.018);
      source.start(from);
      source.stop(from + 0.14);
      midis.slice(up ? 1 : 0).forEach((midi, i) => plucked("scratch", set.guitar, midi, t + i * 0.003, 0.012, loudness * 0.4, scratchAmp(), { soft: true, release: 0.016 }));
      return;
    }
    midis.forEach((midi, i) => {
      const after = (up ? midis.length - 1 - i : i) * 0.0045;
      if (how === "slid") plucked("scratch", set.guitar, midi - 1, t + after - 0.07, 0.06, loudness * 0.7, scratchAmp(), { release: 0.015 });
      plucked("scratch", set.guitar, midi, t + after, beats * beat, loudness * (up && i === 0 ? 0.5 : 1), scratchAmp(), { release: 0.03, cents: loose() });
    });
  }

  function lead({ midi, beats, level, slid = false, bend, back = false, soft = false, clean = false, shake: waves }: LeadNote, at: number): void {
    const seconds = beats * beat;
    const from = slid === true ? -2 : slid === false ? 0 : slid;
    plucked("lead", set.guitar, midi, at + AHEAD + 0.005 * loose(), seconds, level * (1 + 0.06 * loose()), clean ? cleanAmp() : leadAmp(), {
      cents: 2 * loose(),
      release: 0.05,
      soft,
      bends(speed, inTune, t) {
        if (from !== 0) {
          speed.setValueAtTime(inTune * 2 ** (from / 12), t);
          speed.linearRampToValueAtTime(inTune, t + SLIDE_SECONDS);
        }
        if (bend !== undefined) {
          const waits = Math.min(BEND_WAITS, seconds * BEND_PARTS[0]);
          const up = t + waits + Math.min(BEND_SECONDS, seconds * BEND_PARTS[1] * (back ? 0.6 : 1));
          speed.setValueAtTime(inTune, t + waits);
          speed.linearRampToValueAtTime(inTune * 2 ** (bend / 12), up);
          if (back) {
            speed.setValueAtTime(inTune * 2 ** (bend / 12), t + seconds * 0.5);
            speed.linearRampToValueAtTime(inTune, t + seconds * 0.5 + (up - t - waits));
          }
        }
        if (waves === 0 || back || (waves === undefined && seconds < SHAKES_FROM)) return;
        // A note that is held begins to shake after a while, as far as a finger moves the string.
        const shake = ctx.createOscillator();
        shake.frequency.value = waves ?? 5.4;
        const width = gain(0);
        const [still, full, wide] = waves === undefined ? [0.22, 0.55, 0.011] : [0.02, 0.12, 0.016];
        width.gain.setValueAtTime(0, t + still);
        width.gain.linearRampToValueAtTime(inTune * wide, t + full);
        shake.connect(width).connect(speed);
        shake.onended = () => width.disconnect();
        shake.start(t);
        shake.stop(t + seconds + 0.06);
      },
    });
  }

  function click({ accent, level = 1 }: Extract<BandNote, { player: "click" }>, at: number): void {
    const { source, level: g } = voice(accent ? set.clicks.accent : set.clicks.normal, 1, clickOut());
    g.gain.value = level;
    source.start(Math.max(0, at + AHEAD));
  }

  function clav({ midis, beats, level, open }: Extract<BandNote, { player: "clav" }>, at: number): void {
    const t = Math.max(0, at + AHEAD + 0.004 * loose());
    const end = t + Math.min(CLAV_SECONDS - 0.1, beats * beat);
    const loudness = level * (1 + 0.1 * loose());
    const filter = eq("lowpass", 900, 2.2);
    filter.connect(clavAmp());
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.linearRampToValueAtTime(900 + 5200 * loudness * open, t + 0.018);
    filter.frequency.setTargetAtTime(1050, t + 0.018, 0.13);
    midis.forEach((midi, i) => {
      const { source, level: g } = voice(clavOf(midi), 2 ** ((0.03 * loose()) / 12), filter);
      g.gain.setValueAtTime(loudness * (i === 0 ? 1 : 0.8), t);
      g.gain.setTargetAtTime(0, end, 0.012);
      if (i === midis.length - 1) {
        source.onended = () => {
          g.disconnect();
          filter.disconnect();
        };
      }
      source.start(t + i * 0.002);
      source.stop(end + 0.09);
    });
  }

  function drawn({ midis, beats, from, level, fast }: Extract<BandNote, { player: "organ" }>, at: number): void {
    const { input, wave, turn: speed } = organ();
    const t = Math.max(0, at + AHEAD);
    const end = t + beats * beat;
    if (fast !== undefined) speed(t, fast);
    for (const midi of midis) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.frequency.value = 220 * 2 ** ((midi - 69) / 12);
      const g = gain(0, input);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(from * 0.22, t + 0.007);
      g.gain.linearRampToValueAtTime(level * 0.22, Math.max(t + 0.01, end - 0.03));
      g.gain.linearRampToValueAtTime(0, end);
      o.connect(g);
      o.onended = () => g.disconnect();
      o.start(t);
      o.stop(end + 0.02);
    }
  }

  let ended = false;
  return {
    play(notes, origin) {
      if (ended) return;
      for (const note of notes) {
        // A part that is off takes no work: turned on again, it comes in with its next note.
        const part = PART_OF[note.player];
        if (part !== null && !on[part]) continue;
        const at = origin + note.at * beat;
        switch (note.player) {
          case "drums":
            drum(note, at);
            break;
          case "jangle":
            jangle(note, at);
            break;
          case "scratch":
            scratch(note, at);
            break;
          case "line":
            plucked("line", set.guitar, note.midi, at + AHEAD + 0.004 * loose(), note.beats * beat, note.level * (1 + 0.1 * loose()), lineAmp(), { release: 0.03, cents: loose(), darkens: [4200, 1100, 0.045] });
            break;
          case "lead":
            lead(note, at);
            break;
          case "click":
            click(note, at);
            break;
          case "clav":
            clav(note, at);
            break;
          case "bass":
            if (note.dead === true) plucked("bass", set.bass, note.midi, at + AHEAD + 0.003 * loose(), 0.025, note.level, bassIn, { release: 0.02, darkens: [900, 300, 0.02] });
            else plucked("bass", set.bass, note.midi, at + AHEAD + 0.004 * loose(), note.beats * beat * 0.95, note.level * (1 + 0.05 * loose()), bassIn);
            break;
          case "keys":
            key(note, at);
            break;
          case "picked":
            plucked("picked", set.guitar, note.midi, at + 0.005 + 0.005 * loose(), note.beats * beat, note.level * (1 + 0.1 * loose()), pickedIn, { soft: true, release: 0.15 });
            break;
          case "crunch":
            crunch(note, at);
            break;
          case "boogie":
            boogie(note, at);
            break;
          case "chop":
            chop(note, at);
            break;
          case "organ":
            drawn(note, at);
            break;
          case "pad":
            held(note.midi, Math.max(0, at), note.beats * beat);
            break;
        }
      }
    },
    setPart(part, sounds) {
      on[part] = sounds;
      for (const g of switches[part]) g.gain.setTargetAtTime(sounds ? 1 : 0, ctx.currentTime, 0.02);
    },
    setTempo(bpm) {
      beat = 60 / bpm;
      swaying.frequency.setTargetAtTime(1 / beat, ctx.currentTime, 0.1);
      echo.delayTime.setTargetAtTime(Math.min(2, 0.75 * beat), ctx.currentTime, 0.1);
    },
    end() {
      if (ended) return;
      ended = true;
      stage.out.gain.setTargetAtTime(0, ctx.currentTime, END_SECONDS);
      globalThis.setTimeout(() => {
        for (const node of running) node.stop();
        stage.out.disconnect();
      }, TAKEN_DOWN_MS);
    },
  };
}
