/**
 * The web audio sink (02 section 7): renders pure audio plans from
 * `@gt/audioplan` into any BaseAudioContext (a live AudioContext or an
 * OfflineAudioContext). What the neck shows is what you hear: a guitar
 * event's pitch automation, the same curve `frameAt` reports as
 * `pitchOffset`, drives the voice's `detune` as piecewise-linear automation.
 *
 * The sink does not own time. The transport runtime plans windows with
 * `planWindow` and calls {@link Sink.schedule} with an origin: an event's
 * context time is `origin + event.time`.
 */

import type {
  AudioEvent,
  BassAudioEvent,
  ClickAudioEvent,
  CompingAudioEvent,
  DrumAudioEvent,
  EventStrum,
  FretEventId,
  GuitarAudioEvent,
  PitchAutomation,
} from "@gt/contracts";
import { DRUM_KIT_PIECE, GM_KIT, drumGain, drumTakes, nearestSampleMidi, type KitPiece, type PitchedSample, type SampleSet } from "./samples";
import { createGuitarBus } from "./amp";
import { createStage, eachPiece, toolsFor } from "./stage";
import { midiToHz } from "./synth";

/**
 * Seconds between the starts of successive notes of a strummed guitar chord,
 * in strum order (02 section 7: 15 to 25 ms per string). A fixed wall-clock
 * spread: not scaled by playback speed.
 */
export const STRUM_SPREAD_SECONDS = 0.02;

/**
 * What tells a stroke from the other by ear. In order alone, at 20 ms a string, the two sound the same: the hand leans
 * on the strings it meets first. A downstroke has its weight on the low strings. An upstroke catches the high ones,
 * is lighter, loses more on the way, and has little body: a highpass takes the low end and a shelf adds the pick.
 */
export const STROKE = Object.freeze({
  down: Object.freeze({ first: 1.1, last: 0.6 }),
  up: Object.freeze({ first: 0.85, last: 0.35, highpassHz: 420, shelfHz: 2200, shelfDb: 6 }),
});

/** A guitar note at this velocity or over is played from the recordings that were picked hard, one under it from the soft ones, as an upstroke is. */
export const HARD_VELOCITY = 0.7;

/** How loud a note of a strum is against the same note picked alone; 1 for a strum of one string. */
export function strokeLevel(strum: EventStrum): number {
  if (!(strum.of > 1)) return 1;
  const { first, last } = STROKE[strum.dir];
  return first + (last - first) * Math.min(1, Math.max(0, strum.index / (strum.of - 1)));
}

/** Linear fade-in of every pitched note, seconds (no click at the start). */
export const ATTACK_SECONDS = 0.002;
/** Linear fade-out after a note's planned end, seconds (no ringing past the duration beyond this). */
export const RELEASE_SECONDS = 0.03;
/** Fade used when a note is cut (a new note on its string, stop, cancel), seconds. */
export const CUT_SECONDS = 0.005;
/** Lowpass cutoff of a palm-muted note, Hz. */
export const PALM_CUTOFF_HZ = 900;
/** Time constant of a palm-muted note's extra decay, seconds. */
export const PALM_DECAY_SECONDS = 0.12;
/** Longest a dead note sounds, seconds (the same cap as audioplan's AP-4). */
export const DEAD_MAX_SECONDS = 0.06;
/**
 * An event that started more than this many seconds before the context's
 * current time is skipped at schedule time (it would otherwise re-attack at
 * offset 0 with its pitch curve out of phase); a slightly late one still plays.
 */
export const MAX_LATE_SECONDS = 0.02;
/** Longest a note is held, seconds; a longer duration is clamped to this. */
export const MAX_NOTE_SECONDS = 30;
/**
 * The master limiter: a WaveShaper after the master gain that passes the
 * signal unchanged up to {@link LIMITER_KNEE} and bends anything louder
 * smoothly toward {@link LIMITER_CEILING}, so dense material (a groove with
 * a lead on top, at full gain) never clips. It works sample by sample, so it
 * adds no delay and catches every peak; Chromium's DynamicsCompressorNode
 * delays its whole output by 6 ms of look-ahead, adds makeup gain under its
 * threshold and lets the first milliseconds of an attack through. One note
 * at full velocity and full gain peaks under the knee (samples are leveled to
 * at most 0.89), so only overlapping peaks are ever shaped.
 */
export const LIMITER_KNEE = 0.9;
/** The limiter's output never reaches this level (-0.26 dBFS). */
export const LIMITER_CEILING = 0.97;
/** Input level the limiter's curve covers (+12 dBFS); louder input gets the curve's end, just under the ceiling. */
export const LIMITER_RANGE = 4;
/** Points of the WaveShaper curve: odd, so that 0 maps to a point. */
const LIMITER_POINTS = 2 ** 14 + 1;

/** The limiter's transfer function: odd, unity up to the knee, then a tanh bend (slope 1 at the knee) toward the ceiling. */
export function limit(x: number): number {
  const a = Math.abs(x);
  if (!(a > LIMITER_KNEE)) return x;
  const span = LIMITER_CEILING - LIMITER_KNEE;
  return Math.sign(x) * Math.min(LIMITER_CEILING, LIMITER_KNEE + span * Math.tanh((a - LIMITER_KNEE) / span));
}

/** The WaveShaper curve of {@link limit} over inputs -LIMITER_RANGE to LIMITER_RANGE (the shaper is fed the signal times 1 / LIMITER_RANGE). */
export function limiterCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(LIMITER_POINTS);
  const mid = (LIMITER_POINTS - 1) / 2;
  // The largest float32 at or under the ceiling (0.97 itself rounds up in float32).
  const top = new Float32Array([LIMITER_CEILING]);
  if ((top[0] as number) > LIMITER_CEILING) new Uint32Array(top.buffer)[0] = (new Uint32Array(top.buffer)[0] as number) - 1;
  for (let i = 1; i <= mid; i++) {
    const y = Math.min(limit((LIMITER_RANGE * i) / mid), top[0] as number);
    curve[mid + i] = y;
    curve[mid - i] = -y;
  }
  return curve;
}

/** Master gain when `SinkOptions.gain` is missing or not a number. */
const DEFAULT_GAIN = 0.8;
/** Highest MIDI note an event may carry (events with a note outside 0 to 127 are skipped). */
const MIDI_MAX = 127;
/** Lowpass cutoff of the bass voice, Hz. */
const BASS_CUTOFF_HZ = 1200;
/** Level of a comping note relative to its velocity (backing sits under the guitar). */
const COMPING_LEVEL = 0.6;

/** How loud the other tracks of a song are when the balance is even: under the chosen one, so that it is heard among them. */
const OTHERS_LEVEL = 0.5;
/** The strings of the other tracks are counted on from here, so many to a track: none is one of the chosen track's. */
const STRINGS_PER_TRACK = 100;

/** A level of a band moves with this time constant, seconds: at once to the ear, and no click. */
const MIX_SECONDS = 0.008;

/** Options of {@link createSink}. */
export interface SinkOptions {
  /** Where the master limiter goes; default `ctx.destination`. */
  destination?: AudioNode;
  /** Initial master gain, clamped to 0 to 1; default 0.8. */
  gain?: number;
}

/** How loud each player of a band is, as a gain from 0 to 1. */
export interface Mix {
  readonly drums: number;
  readonly bass: number;
  readonly guitar: number;
}

/** How loud the chosen track of a song and its other tracks are, as gains from 0 to 1. */
export interface Balance {
  readonly mine: number;
  readonly others: number;
}

/** Options of {@link Sink.schedule}. */
export interface ScheduleOptions {
  /** The events are those of a band: its drums, bass and guitar go through the levels of {@link Sink.setMix}. */
  mix?: boolean;
  /** The events are those of a song that has other tracks: its own track goes through the level `mine` of {@link Sink.setBalance}. The others always go through theirs. */
  balance?: boolean;
  /** The clicks are those of the metronome: they have the sound of {@link Sink.setClicks}, where there is one. */
  metronome?: boolean;
  /**
   * The stroke a guitar event is part of and its place in it (0 first), or
   * `undefined` when it is not strummed: `timeline.events[].strum`. Note i of
   * a strum starts `i * STRUM_SPREAD_SECONDS` late and sounds as {@link STROKE} has it.
   */
  strumOf?: (eventId: FretEventId) => EventStrum | undefined;
}

/** A sink bound to one audio context. */
export interface Sink {
  /** The master gain node (through the master limiter to the destination). */
  readonly output: GainNode;
  /**
   * Schedules events; an event sounds at context time `origin + event.time`
   * (event times are on the playback clock, already scaled by speed).
   * Events must come in time order across calls (as `planWindow` windows
   * do). An event that started more than {@link MAX_LATE_SECONDS} before the
   * context's current time is skipped. Every numeric field of an event is
   * validated first: an event with a non-finite time, duration, velocity,
   * automation point or vibrato field, or a MIDI note outside 0 to 127, is
   * skipped without creating a node; velocity is clamped to 0 to 1, duration
   * to {@link MAX_NOTE_SECONDS}, automation points are sorted by time. One bad
   * event never aborts the rest of the batch and `schedule` does not throw.
   */
  schedule(events: readonly AudioEvent[], origin: number, options?: ScheduleOptions): void;
  /** Silences everything sounding or scheduled from `atCtxTime` (default now), with a short fade: pause and seek. */
  stopAll(atCtxTime?: number): void;
  /** Cancels every voice that starts at or after `ctxTime`; voices that started earlier keep sounding. */
  cancelAfter(ctxTime: number): void;
  /** Sets the master gain (0 to 1) from `atCtxTime` (default now), smoothed over a few ms. */
  setGain(value: number, atCtxTime?: number): void;
  /** Replaces the sample set for voices scheduled from now on (for example when the files finish loading). */
  setBuffers(buffers: SampleSet): void;
  /** Another sound for the clicks scheduled with `metronome` from now on, whatever the sample set; `undefined` is the set's own, which every other click has. */
  setClicks(clicks: SampleSet["clicks"] | undefined): void;
  /** The levels of a band, what sounds of it now included: a part at 0 is silent at once. Only what is scheduled with `mix` goes through them. */
  setMix(mix: Mix): void;
  /** The balance of a song with its other tracks, what sounds of it now included. At 0 the other tracks are not made at all. */
  setBalance(balance: Balance): void;
  /** Whether the guitar goes through a clean amp and a small room (amp.ts), what sounds now included; off at first. */
  setAmp(on: boolean): void;
}

interface Voice {
  /** Context time the voice starts. */
  start: number;
  /** Context time it is silent from. */
  end: number;
  /** When a cut has been scheduled. */
  cutAt?: number;
  sources: AudioScheduledSourceNode[];
  cut: GainNode;
  /** Every node of the voice, disconnected when its sources have all ended. */
  nodes: AudioNode[];
}

const isMidi = (m: number): boolean => Number.isFinite(m) && m >= 0 && m <= MIDI_MAX;
const unit = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * A validated, clamped copy of `e`, or `undefined` when it must be skipped:
 * every numeric field finite, MIDI note within 0 to 127, velocity clamped to
 * 0..1, duration to 0..MAX_NOTE_SECONDS, automation points sorted by time.
 * Never mutates `e`.
 */
function sanitize(e: AudioEvent): AudioEvent | undefined {
  if (!Number.isFinite(e.time) || !Number.isFinite(e.duration) || !Number.isFinite(e.velocity)) return undefined;
  const common = { time: e.time, duration: Math.min(Math.max(e.duration, 0), MAX_NOTE_SECONDS), velocity: unit(e.velocity) };
  switch (e.voice) {
    case "guitar": {
      if (!isMidi(e.midi) || !Number.isFinite(e.string)) return undefined;
      const a = e.pitchAutomation;
      if (a === undefined) return { ...e, ...common };
      if (!Array.isArray(a.points)) return undefined;
      for (const p of a.points) if (!Number.isFinite(p.time) || !Number.isFinite(p.semitones)) return undefined;
      const v = a.vibrato;
      if (v !== undefined && !(Number.isFinite(v.depth) && Number.isFinite(v.rate) && Number.isFinite(v.startTime))) return undefined;
      const points = a.points.map((p) => ({ time: p.time, semitones: p.semitones })).sort((x, y) => x.time - y.time);
      return {
        ...e,
        ...common,
        pitchAutomation: v === undefined ? { points } : { points, vibrato: { depth: v.depth, rate: v.rate, startTime: v.startTime } },
      };
    }
    case "bass":
    case "comping":
      return isMidi(e.midi) ? { ...e, ...common } : undefined;
    case "click":
    case "drum":
      return { ...e, ...common };
  }
}

/** Where the notes of each player go. */
interface Ways {
  drums(piece: KitPiece): AudioNode;
  bass: AudioNode;
  guitar: AudioNode;
  click: AudioNode;
}

const MIX_PARTS = ["drums", "bass", "guitar"] as const;
/** What the recordings are at, so that the band is as loud on its stage as the guitar alone is off it. */
const ALONG = { drums: 1, bass: 1.8, guitar: 1.15 } as const;
/** The guitar stands a little to the left, with some of the room behind it: the hat is on the other side. */
const ALONG_GUITAR = { place: -0.25, room: 0.3 } as const;

/** The band that plays along with a progression or a song sheet, on the stage of the Jam page's. */
interface Along extends Ways {
  /** By player: the kit has one for each piece. */
  levels: Readonly<Record<(typeof MIX_PARTS)[number], readonly GainNode[]>>;
  setAmp(on: boolean): void;
}

function createAlong(ctx: BaseAudioContext, output: AudioNode): Along {
  const { gain, pan } = toolsFor(ctx);
  const stage = createStage(ctx, output);
  const kit = eachPiece((piece) => gain(1, gain(ALONG.drums, stage.kit[piece])));
  const bass = gain(1, gain(ALONG.bass, stage.bass));
  const stand = gain(ALONG.guitar, pan(ALONG_GUITAR.place, stage.master));
  stand.connect(gain(ALONG_GUITAR.room, stage.room));
  const bus = createGuitarBus(ctx, stand);
  const guitar = gain(1, bus.input);
  // The stage is a few milliseconds behind: the click goes that way too, or it would be early.
  return { drums: (piece) => kit[piece], bass, guitar, click: stage.master, levels: { drums: Object.values(kit), bass: [bass], guitar: [guitar] }, setAmp: bus.setAmp };
}

/**
 * A sink for `ctx` playing `buffers`.
 *
 * Rendering, per voice:
 * - guitar and comping: the nearest guitar sample (the recorded electric
 *   by default); bass: the nearest bass sample; transposed by
 *   `playbackRate`. A guitar event's `pitchAutomation.points` become
 *   `detune` automation in cents: `setValueAtTime` at the start, then a
 *   linear ramp to each point (a vertical step, two points at one time, is a
 *   `setValueAtTime`), exactly the piecewise-linear curve `frameAt` reads.
 *   Vibrato adds `depth * (1 - cos(2 pi phase)) / 2` semitones, phase
 *   advancing at `rate` Hz from `startTime`: one-sided, pitch only rises,
 *   the same shape the neck draws (viewmodels `placeActive`). It is an
 *   oscillator with a cosine wave plus a constant, both summed into `detune`.
 * - envelope: 2 ms attack, level = velocity, held to the planned end, then a
 *   30 ms release. A new guitar note on a string cuts the previous one on
 *   that string with a 5 ms fade.
 * - `mute: "palm"`: a 900 Hz lowpass and an extra decay (time constant
 *   120 ms). `mute: "dead"`: the noise burst, no pitch, silent by
 *   `min(duration, 60 ms)` after its start. `harmonic`: the note at `midi`
 *   (the fret event's pitch, as the audioplan TSDoc defines it) through a
 *   bandpass at its fundamental, a purer bell-like tone.
 * - strum: note i of a strum (from `strumOf`) starts `i * 20 ms` late, and is as loud and as
 *   bright as {@link STROKE} makes it for a downstroke or an upstroke.
 * - click: the accent or normal sample (soft plays the normal one) at its
 *   velocity. Drums: the kit piece of {@link DRUM_KIT_PIECE} (kick, snare,
 *   closed hat) at gain {@link drumGain} of its velocity, alternating
 *   between the piece's takes. Bass: through a 1.2 kHz lowpass. Comping:
 *   the guitar sample at 0.6 of its velocity (the planner has already
 *   staggered a comping strum).
 * - the other tracks of a song (`band` on a note, `key` on a drum hit): as the
 *   guitar, or on the bass samples, with strings of their own; a hit plays
 *   the piece {@link GM_KIT} has for its key, and a closed hat ends an open one.
 */
export function createSink(ctx: BaseAudioContext, buffers: SampleSet, opts: SinkOptions = {}): Sink {
  const output = ctx.createGain();
  output.gain.value = Number.isFinite(opts.gain) ? unit(opts.gain as number) : DEFAULT_GAIN;
  const drive = ctx.createGain();
  drive.gain.value = 1 / LIMITER_RANGE;
  const limiter = ctx.createWaveShaper();
  limiter.curve = limiterCurve();
  output.connect(drive);
  drive.connect(limiter);
  limiter.connect(opts.destination ?? ctx.destination);

  let set = buffers;
  let otherClicks: SampleSet["clicks"] | undefined;
  let voices: Voice[] = [];
  const onString = new Map<number, Voice>();
  let cosine: PeriodicWave | undefined;
  /** Hits so far per kit piece, to alternate between its takes. */
  const hits = new Map<string, number>();
  /** Notes so far from each list of takes, to go round them. */
  const turns = new WeakMap<AudioBuffer[], number>();
  // The guitar and its comping have a way of their own to the master, with or without the amp.
  const guitarBus = createGuitarBus(ctx, output);
  /** The players of a band stand on a stage, each with a level of their own on the way: made when they first play. */
  let along: Along | undefined;
  const mix = { drums: 1, bass: 1, guitar: 1 };
  let amp = false;
  // The chosen track of a song, and its other tracks: a level each. Their guitars have an amp of their own, which would else squash all of them as one.
  const mine = ctx.createGain();
  mine.connect(guitarBus.input);
  const others = ctx.createGain();
  others.gain.value = OTHERS_LEVEL;
  others.connect(output);
  const othersBus = createGuitarBus(ctx, others);
  let othersHeard = true;
  /** The open hat that rings: closing the hat ends it. */
  let openHat: Voice | undefined;
  /** Where the events of the batch being scheduled go. */
  const straight: Ways = { drums: () => output, bass: output, guitar: guitarBus.input, click: output };
  const balanced: Ways = { ...straight, guitar: mine };
  let to = straight;
  /** The nodes the event being scheduled has created so far (torn down if building it fails). */
  let made: AudioNode[] = [];
  const track = <T extends AudioNode>(node: T): T => {
    made.push(node);
    return node;
  };

  const prune = (): void => {
    const now = ctx.currentTime;
    if (voices.length > 0 && voices.some((v) => v.end < now)) voices = voices.filter((v) => v.end >= now);
    for (const [s, v] of onString) if (v.end < now) onString.delete(s);
  };

  /** Silences a voice from `at` (no earlier than now): before it starts it never sounds; once started it fades out over CUT_SECONDS. */
  const silence = (v: Voice, at: number): void => {
    if (v.end <= at || (v.cutAt !== undefined && v.cutAt <= at)) return;
    const g = v.cut.gain;
    g.cancelScheduledValues(at);
    if (at <= v.start) {
      g.setValueAtTime(0, at);
      for (const s of v.sources) s.stop(v.start);
      v.end = at;
    } else {
      g.setValueAtTime(1, at);
      g.linearRampToValueAtTime(0, at + CUT_SECONDS);
      for (const s of v.sources) s.stop(at + CUT_SECONDS + 0.002);
      v.end = at + CUT_SECONDS;
    }
    v.cutAt = at;
  };

  /** Silences and disconnects what a failed event had built, ignoring errors from nodes that never started. */
  const teardown = (nodes: AudioNode[]): void => {
    for (const n of nodes) {
      try {
        (n as Partial<AudioScheduledSourceNode>).stop?.();
      } catch {
        // Not started (or already stopped): nothing to stop.
      }
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  };

  const alongside = (): Along => {
    if (along === undefined) {
      along = createAlong(ctx, output);
      along.setAmp(amp);
      for (const part of MIX_PARTS) for (const g of along.levels[part]) g.gain.value = mix[part];
    }
    return along;
  };

  const voiceOut = (node: AudioNode, start: number, end: number, sources: AudioScheduledSourceNode[], to: AudioNode = output): Voice => {
    const cut = track(ctx.createGain());
    node.connect(cut);
    cut.connect(to);
    const nodes = made;
    const v: Voice = { start, end, sources, cut, nodes };
    // Once every source has ended nothing flows through the voice any more: release its nodes.
    let running = sources.length;
    for (const s of sources) {
      s.onended = () => {
        running--;
        if (running > 0) return;
        for (const n of nodes) {
          try {
            n.disconnect();
          } catch {
            // Already disconnected.
          }
        }
      };
    }
    voices.push(v);
    return v;
  };

  const automate = (param: AudioParam, a: PitchAutomation, at: number): void => {
    const pts = a.points;
    // Value at the start: right-continuous at time 0, held flat before the first point.
    let initial = pts[0]?.semitones ?? 0;
    for (const p of pts) if (p.time <= 0) initial = p.semitones;
    param.setValueAtTime(100 * initial, at);
    let prev = 0;
    for (const p of pts) {
      if (p.time <= 0) continue;
      if (p.time === prev) param.setValueAtTime(100 * p.semitones, at + p.time);
      else param.linearRampToValueAtTime(100 * p.semitones, at + p.time);
      prev = p.time;
    }
  };

  const vibrato = (param: AudioParam, v: NonNullable<PitchAutomation["vibrato"]>, at: number, stopAt: number): AudioScheduledSourceNode[] => {
    const begin = at + Math.max(0, v.startTime);
    if (!(v.depth > 0) || !(v.rate > 0) || begin >= stopAt) return [];
    cosine ??= ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]), { disableNormalization: true });
    const osc = track(ctx.createOscillator());
    osc.setPeriodicWave(cosine);
    osc.frequency.value = v.rate;
    const swing = track(ctx.createGain());
    swing.gain.value = -50 * v.depth;
    osc.connect(swing);
    swing.connect(param);
    const lift = track(ctx.createConstantSource());
    lift.offset.value = 50 * v.depth;
    lift.connect(param);
    osc.start(begin);
    lift.start(begin);
    osc.stop(stopAt);
    lift.stop(stopAt);
    return [osc, lift];
  };

  interface Pitched {
    /** The samples to pick from (guitar or bass). */
    samples: readonly PitchedSample[];
    at: number;
    duration: number;
    midi: number;
    level: number;
    automation?: PitchAutomation | undefined;
    palm?: boolean;
    harmonic?: boolean;
    lowpass?: number;
    upstroke?: boolean;
    /** From the soft recordings, where there are any. */
    soft?: boolean;
    /** Where the voice goes; default the master. */
    to?: AudioNode;
  }

  /** The recording a note is played from: the next take of its loudness, so that a note that comes again is not the same sound again. */
  const takeOf = (sample: PitchedSample, soft: boolean): AudioBuffer => {
    const takes = (soft ? sample.soft : undefined) ?? sample.loud;
    if (takes === undefined) return sample.buffer;
    const turn = turns.get(takes) ?? 0;
    turns.set(takes, turn + 1);
    return takes[turn % takes.length] ?? sample.buffer;
  };

  const pitched = (n: Pitched): Voice | undefined => {
    const { sampleMidi, shift } = nearestSampleMidi(
      n.midi,
      n.samples.map((p) => p.midi),
    );
    const sample = n.samples.find((p) => p.midi === sampleMidi);
    if (sample === undefined) return undefined;
    const src = track(ctx.createBufferSource());
    src.buffer = takeOf(sample, n.soft === true);
    src.playbackRate.value = 2 ** (shift / 12);

    let node: AudioNode = src;
    const filter = (type: BiquadFilterType, hz: number, q: number, db = 0): void => {
      const f = track(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = Math.min(hz, ctx.sampleRate / 2 - 1);
      f.Q.value = q;
      f.gain.value = db;
      node.connect(f);
      node = f;
    };
    let level = n.level;
    if (n.palm === true) filter("lowpass", PALM_CUTOFF_HZ, 0.707);
    if (n.lowpass !== undefined) filter("lowpass", n.lowpass, 0.707);
    if (n.upstroke === true) {
      filter("highpass", STROKE.up.highpassHz, 0.5);
      filter("highshelf", STROKE.up.shelfHz, 0, STROKE.up.shelfDb);
    }
    if (n.harmonic === true) {
      filter("bandpass", midiToHz(n.midi), 2);
      // The bandpass thins the tone: make up for it, but never past unity.
      level = Math.min(1, level * 2);
    }

    const env = track(ctx.createGain());
    node.connect(env);
    const at = n.at;
    const end = at + Math.max(n.duration, ATTACK_SECONDS);
    const g = env.gain;
    g.setValueAtTime(0, at);
    g.linearRampToValueAtTime(level, at + ATTACK_SECONDS);
    if (n.palm === true) {
      g.setTargetAtTime(0, at + ATTACK_SECONDS, PALM_DECAY_SECONDS);
      g.setValueAtTime(level * Math.exp(-(end - at - ATTACK_SECONDS) / PALM_DECAY_SECONDS), end);
    } else {
      g.setValueAtTime(level, end);
    }
    g.linearRampToValueAtTime(0, end + RELEASE_SECONDS);

    const stopAt = end + RELEASE_SECONDS + 0.002;
    const sources: AudioScheduledSourceNode[] = [src];
    if (n.automation !== undefined) {
      automate(src.detune, n.automation, at);
      if (n.automation.vibrato !== undefined) sources.push(...vibrato(src.detune, n.automation.vibrato, at, stopAt));
    }
    src.start(at);
    src.stop(stopAt);
    return voiceOut(env, at, stopAt, sources, n.to);
  };

  const oneShot = (buffer: AudioBuffer, at: number, level: number, out: AudioNode = output): Voice => {
    const src = track(ctx.createBufferSource());
    src.buffer = buffer;
    const g = track(ctx.createGain());
    g.gain.value = level;
    src.connect(g);
    src.start(at);
    return voiceOut(g, at, at + buffer.duration, [src], out);
  };

  const dead = (e: GuitarAudioEvent, at: number, out: AudioNode): Voice => {
    const src = track(ctx.createBufferSource());
    src.buffer = set.dead;
    const env = track(ctx.createGain());
    src.connect(env);
    const length = Math.min(Math.max(e.duration, 0.002), DEAD_MAX_SECONDS, set.dead.duration);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(e.velocity, at + Math.min(0.001, length / 2));
    env.gain.linearRampToValueAtTime(0, at + length);
    src.start(at);
    src.stop(at + length);
    return voiceOut(env, at, at + length, [src], out);
  };

  /** The stroke a note is part of. The ids of another track's notes may be those of the chosen one: such a note brings its own. */
  const strumIn = (e: GuitarAudioEvent, options: ScheduleOptions): EventStrum | undefined => (e.band === undefined ? options.strumOf?.(e.eventId) : e.band.strum);

  /** Start of a guitar event: its time plus the strum spread of its position in the strum. */
  const guitarStart = (e: GuitarAudioEvent, origin: number, options: ScheduleOptions): number => {
    const index = strumIn(e, options)?.index;
    const delay = index !== undefined && Number.isFinite(index) && index > 0 ? index * STRUM_SPREAD_SECONDS : 0;
    return origin + e.time + delay;
  };

  const guitar = (event: GuitarAudioEvent, at: number, strum: EventStrum | undefined): void => {
    const e = strum === undefined ? event : { ...event, velocity: unit(event.velocity * strokeLevel(strum)) };
    // A new note cuts the previous one on its string, also when both start at the same time.
    const { band } = e;
    const string = band === undefined ? e.string : (band.track + 1) * STRINGS_PER_TRACK + e.string;
    const onBass = band?.voice === "bass";
    const out = band === undefined ? to.guitar : onBass ? others : othersBus.input;
    const previous = onString.get(string);
    if (previous !== undefined && previous.start <= at) silence(previous, at);
    const v =
      e.mute === "dead"
        ? dead(e, at, out)
        : pitched({
            samples: onBass ? set.bass : set.guitar,
            at,
            duration: e.duration,
            midi: e.midi,
            level: e.velocity,
            ...(onBass ? { lowpass: BASS_CUTOFF_HZ } : {}),
            automation: e.pitchAutomation,
            palm: e.mute === "palm",
            harmonic: e.harmonic,
            upstroke: strum?.dir === "up" && strum.of > 1,
            soft: strum?.dir === "up" || event.velocity < HARD_VELOCITY,
            to: out,
          });
    if (v !== undefined) onString.set(string, v);
  };

  const bass = (e: BassAudioEvent, at: number): void => {
    pitched({ samples: set.bass, at, duration: e.duration, midi: e.midi, level: e.velocity, ...(to === along ? {} : { lowpass: BASS_CUTOFF_HZ }), to: to.bass });
  };

  const comping = (e: CompingAudioEvent, at: number): void => {
    pitched({ samples: set.guitar, at, duration: e.duration, midi: e.midi, level: e.velocity * COMPING_LEVEL, soft: true, to: to.guitar });
  };

  const click = (e: ClickAudioEvent, at: number, options: ScheduleOptions): void => {
    const clicks = (options.metronome === true ? otherClicks : undefined) ?? set.clicks;
    oneShot(e.level === "accent" ? clicks.accent : clicks.normal, at, e.velocity, to.click);
  };

  /** Whether a hit is one of a song's drum track. The band of a progression names a key too, for the pieces it seldom plays. */
  const ofSong = (e: DrumAudioEvent): boolean => e.key !== undefined && to !== along;

  const drum = (e: DrumAudioEvent, at: number): void => {
    const nearest = e.key === undefined ? ([DRUM_KIT_PIECE[e.piece], 1] as const) : GM_KIT.get(e.key);
    if (nearest === undefined) return;
    const [wanted, level] = nearest;
    // The made kit has only the pieces the engine plays.
    const piece = set.kit[wanted] === undefined ? DRUM_KIT_PIECE[e.piece] : wanted;
    const gain = drumGain(e.velocity) * level;
    const { layer, takes } = drumTakes(set, piece, gain);
    if (takes.length === 0) return;
    const n = hits.get(`${piece} ${layer}`) ?? 0;
    hits.set(`${piece} ${layer}`, n + 1);
    if (wanted === "hat-closed" && openHat !== undefined && openHat.start < at) {
      silence(openHat, at);
      openHat = undefined;
    }
    const hit = oneShot(takes[n % takes.length] as AudioBuffer, at, gain, ofSong(e) ? others : to.drums(piece));
    if (piece === "hat-open") openHat = hit;
  };

  /** Schedules one validated event. */
  const play = (e: AudioEvent, origin: number, now: number, options: ScheduleOptions): void => {
    if (!othersHeard && ((e.voice === "guitar" && e.band !== undefined) || (e.voice === "drum" && ofSong(e)))) return;
    const at = e.voice === "guitar" ? guitarStart(e, origin, options) : origin + e.time;
    // Started long ago: playing it now would re-attack from offset 0 with its pitch curve out of phase.
    if (!Number.isFinite(at) || at < now - MAX_LATE_SECONDS) return;
    switch (e.voice) {
      case "guitar":
        guitar(e, at, strumIn(e, options));
        break;
      case "bass":
        bass(e, at);
        break;
      case "comping":
        comping(e, at);
        break;
      case "click":
        click(e, at, options);
        break;
      case "drum":
        drum(e, at);
        break;
    }
  };

  return {
    output,
    schedule(events, origin, options = {}) {
      prune();
      to = options.mix === true ? alongside() : options.balance === true ? balanced : straight;
      const now = ctx.currentTime;
      for (const raw of events) {
        made = [];
        try {
          const e = sanitize(raw);
          if (e !== undefined) play(e, origin, now, options);
        } catch {
          // A bad event (or a node the context refused) must not abort the batch or leave half a voice behind.
          teardown(made);
        }
      }
      made = [];
    },
    stopAll(atCtxTime) {
      const at = Math.max(atCtxTime ?? ctx.currentTime, ctx.currentTime);
      for (const v of voices) silence(v, at);
      prune();
    },
    cancelAfter(ctxTime) {
      const now = ctx.currentTime;
      for (const v of voices) if (v.start >= ctxTime) silence(v, Math.max(now, Math.min(ctxTime, v.start)));
      prune();
    },
    setGain(value, atCtxTime) {
      const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
      output.gain.setTargetAtTime(v, Math.max(atCtxTime ?? ctx.currentTime, ctx.currentTime), 0.005);
    },
    setBuffers(next) {
      set = next;
    },
    setClicks(clicks) {
      otherClicks = clicks;
    },
    setMix(next) {
      for (const part of MIX_PARTS) {
        if (!Number.isFinite(next[part])) continue;
        mix[part] = unit(next[part]);
        for (const g of along?.levels[part] ?? []) g.gain.setTargetAtTime(mix[part], ctx.currentTime, MIX_SECONDS);
      }
    },
    setBalance(next) {
      const now = ctx.currentTime;
      if (Number.isFinite(next.mine)) mine.gain.setTargetAtTime(unit(next.mine), now, MIX_SECONDS);
      if (!Number.isFinite(next.others)) return;
      others.gain.setTargetAtTime(unit(next.others) * OTHERS_LEVEL, now, MIX_SECONDS);
      othersHeard = next.others > 0;
    },
    setAmp(on) {
      amp = on;
      guitarBus.setAmp(on);
      othersBus.setAmp(on);
      along?.setAmp(on);
    },
  };
}
